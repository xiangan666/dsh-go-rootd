/*
 * rootd - DSH Go local root channel daemon (KernelSU module)
 *
 * Listens on 127.0.0.1 only. Every request carries the shared token and a
 * base64-encoded Android shell command. Each connection forks a worker, so
 * long-running commands never block status queries or other AI tool calls.
 *
 * Wire protocol (one request line, one reply line):
 *   <token> <base64(command)> <timeout_ms>\n
 *   @R <exit_code> <timed_out 0|1> <base64(stdout)|-> <base64(stderr)|-> <truncated 0|1>\n
 *   @E <reason>\n
 *
 * Internal commands (not executed as shell):
 *   __rootd_ping__     -> "rootd-ok"
 *   __rootd_version__  -> ROOTD_VERSION
 *   __rootd_stop__     -> stop daemon
 */
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <sys/prctl.h>
#include <time.h>
#include <unistd.h>

#define ROOTD_VERSION "2.0.0"
#define DEFAULT_PORT 39271
#define DEFAULT_TOKEN_FILE "/sdcard/Download/DSH-Go/rootd.token"
#define MAX_LINE (4 * 1024 * 1024)
#define MAX_OUT (2 * 1024 * 1024)
#define CMD_LOG_MAX 400
#define MIN_TIMEOUT_MS 100L
#define MAX_TIMEOUT_MS 3600000L

static char g_token[256];
static volatile sig_atomic_t g_stop = 0;
static const char *g_history = NULL;
static int g_ctl_pipe[2] = {-1, -1}; /* stop notification from worker children */

static long now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1000L + ts.tv_nsec / 1000000L;
}

static void set_sig(int sig, void (*handler)(int), int restart) {
    struct sigaction sa;
    memset(&sa, 0, sizeof(sa));
    sa.sa_handler = handler;
    sigemptyset(&sa.sa_mask);
    sa.sa_flags = restart ? SA_RESTART : 0;
    sigaction(sig, &sa, NULL);
}

static void on_term(int sig) {
    (void)sig;
    g_stop = 1;
}

/* ------------------------------ base64 ------------------------------ */

static const char b64tab[] =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

static char *b64enc(const unsigned char *in, size_t n) {
    size_t olen = 4 * ((n + 2) / 3);
    char *out = malloc(olen + 1);
    if (!out) return NULL;
    size_t o = 0, i = 0;
    while (i < n) {
        size_t rem = n - i;
        unsigned int a = in[i];
        unsigned int b = rem > 1 ? in[i + 1] : 0;
        unsigned int c = rem > 2 ? in[i + 2] : 0;
        unsigned int v = (a << 16) | (b << 8) | c;
        out[o++] = b64tab[(v >> 18) & 63];
        out[o++] = b64tab[(v >> 12) & 63];
        out[o++] = rem > 1 ? b64tab[(v >> 6) & 63] : '=';
        out[o++] = rem > 2 ? b64tab[v & 63] : '=';
        i += rem >= 3 ? 3 : rem;
    }
    out[o] = '\0';
    return out;
}

static int b64val(int c) {
    if (c >= 'A' && c <= 'Z') return c - 'A';
    if (c >= 'a' && c <= 'z') return c - 'a' + 26;
    if (c >= '0' && c <= '9') return c - '0' + 52;
    if (c == '+') return 62;
    if (c == '/') return 63;
    return -1;
}

static unsigned char *b64dec(const char *s, size_t *outlen) {
    size_t len = strlen(s);
    unsigned char *out = malloc(len * 3 / 4 + 4);
    if (!out) return NULL;
    size_t o = 0;
    int buf = 0, bits = 0;
    for (size_t i = 0; i < len; i++) {
        int v = b64val((unsigned char)s[i]);
        if (v < 0) continue;
        buf = (buf << 6) | v;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out[o++] = (unsigned char)((buf >> bits) & 0xff);
        }
    }
    out[o] = '\0';
    *outlen = o;
    return out;
}

/* ------------------------------ helpers ------------------------------ */

static int write_all(int fd, const char *p, size_t n) {
    size_t o = 0;
    while (o < n) {
        ssize_t w = write(fd, p + o, n - o);
        if (w < 0) {
            if (errno == EINTR) continue;
            return -1;
        }
        if (w == 0) return -1;
        o += (size_t)w;
    }
    return 0;
}

/* Reads a line without its '\n'. Returns length, or -1 on EOF/error. */
static ssize_t read_line(int fd, char *buf, size_t cap) {
    size_t n = 0;
    for (;;) {
        char c;
        ssize_t r = read(fd, &c, 1);
        if (r == 0) break;
        if (r < 0) {
            if (errno == EINTR) continue;
            return -1;
        }
        if (c == '\n') break;
        if (n + 1 < cap) buf[n++] = c;
        else {
            /* line too long: drain until newline, then reject */
            char d;
            while (read(fd, &d, 1) == 1 && d != '\n') {}
            buf[n] = '\0';
            return -2;
        }
    }
    buf[n] = '\0';
    return (ssize_t)n;
}

static void trim(char *s) {
    size_t n = strlen(s);
    while (n && (s[n - 1] == '\n' || s[n - 1] == '\r' || s[n - 1] == ' ' || s[n - 1] == '\t'))
        s[--n] = '\0';
    char *p = s;
    while (*p == ' ' || *p == '\t') p++;
    if (p != s) memmove(s, p, strlen(p) + 1);
}

static int mkdir_p(const char *path) {
    char tmp[1024];
    if (!path || !*path || strlen(path) >= sizeof(tmp)) return -1;
    snprintf(tmp, sizeof(tmp), "%s", path);
    size_t len = strlen(tmp);
    if (len > 1 && tmp[len - 1] == '/') tmp[len - 1] = '\0';
    for (char *p = tmp + 1; *p; p++) {
        if (*p == '/') {
            *p = '\0';
            mkdir(tmp, 0700);
            *p = '/';
        }
    }
    if (mkdir(tmp, 0700) != 0 && errno != EEXIST) return -1;
    return 0;
}

static void mkdir_parent(const char *file) {
    char dir[1024];
    char *slash;
    if (!file || strlen(file) >= sizeof(dir)) return;
    strcpy(dir, file);
    slash = strrchr(dir, '/');
    if (!slash || slash == dir) return;
    *slash = '\0';
    mkdir_p(dir);
}

static int load_token(const char *path) {
    FILE *f = fopen(path, "r");
    if (f) {
        if (fgets(g_token, sizeof(g_token), f)) trim(g_token);
        else g_token[0] = '\0';
        fclose(f);
    }
    if (!g_token[0]) {
        unsigned char rnd[16];
        int fd = open("/dev/urandom", O_RDONLY);
        if (fd >= 0) {
            ssize_t n = read(fd, rnd, sizeof(rnd));
            close(fd);
            if (n != (ssize_t)sizeof(rnd)) return -1;
        } else {
            return -1;
        }
        static const char hx[] = "0123456789abcdef";
        for (int i = 0; i < 16; i++) {
            g_token[i * 2] = hx[rnd[i] >> 4];
            g_token[i * 2 + 1] = hx[rnd[i] & 15];
        }
        g_token[32] = '\0';
        mkdir_parent(path);
        char tmp[1200];
        snprintf(tmp, sizeof(tmp), "%s.tmp.%d", path, (int)getpid());
        f = fopen(tmp, "w");
        if (!f) return -1;
        fputs(g_token, f);
        fclose(f);
        if (rename(tmp, path) != 0) { unlink(tmp); return -1; }
    }
    return 0;
}

/* Move the daemon out of the caller's app cgroup so Android's App Freezer
 * cannot suspend it when the launching app (e.g. the KernelSU manager) goes
 * to the background. Best effort: failure is logged and ignored. */
static void escape_app_freezer(void) {
    char buf[512];
    char before[300] = "?";
    char after[300] = "?";
    FILE *f = fopen("/proc/self/cgroup", "r");
    if (f) {
        while (fgets(buf, sizeof(buf), f)) {
            if (strncmp(buf, "0::", 3) == 0) {
                trim(buf);
                snprintf(before, sizeof(before), "%s", buf);
                break;
            }
        }
        fclose(f);
    }
    f = fopen("/sys/fs/cgroup/cgroup.procs", "w");
    if (f) {
        fprintf(f, "%d", (int)getpid());
        fclose(f);
    }
    f = fopen("/proc/self/cgroup", "r");
    if (f) {
        while (fgets(buf, sizeof(buf), f)) {
            if (strncmp(buf, "0::", 3) == 0) {
                trim(buf);
                snprintf(after, sizeof(after), "%s", buf);
                break;
            }
        }
        fclose(f);
    }
    fprintf(stderr, "rootd: cgroup %s -> %s\n", before, after);
    fflush(stderr);
}

static int ct_equal(const char *a, const char *b) {
    size_t la = strlen(a), lb = strlen(b);
    if (la != lb) return 0;
    unsigned char d = 0;
    for (size_t i = 0; i < la; i++) d |= (unsigned char)(a[i] ^ b[i]);
    return d == 0;
}

static void append_history(const char *cmd, int code, long elapsed) {
    if (!g_history || !*g_history) return;
    FILE *f = fopen(g_history, "a");
    if (!f) return;
    char ts[64];
    time_t t = time(NULL);
    struct tm tmv;
    localtime_r(&t, &tmv);
    strftime(ts, sizeof(ts), "%Y-%m-%d %H:%M:%S", &tmv);
    char clean[CMD_LOG_MAX + 1];
    size_t j = 0;
    for (const unsigned char *p = (const unsigned char *)cmd; *p && j < CMD_LOG_MAX; p++) {
        unsigned char c = *p;
        if (c == '\n' || c == '\r' || c == '\t') c = ' ';
        else if (c < 32 || c == 127) c = ' ';
        clean[j++] = (char)c;
    }
    clean[j] = '\0';
    fprintf(f, "%s\t%d\t%ld\t%s\n", ts, code, elapsed, clean);
    fclose(f);
}

/* --------------------------- command runner --------------------------- */

typedef struct {
    int code;
    int timed_out;
    int truncated;
    char *out_b64;
    char *err_b64;
} run_result;

static void run_cmd(const char *cmd, long timeout_ms, run_result *res) {
    memset(res, 0, sizeof(*res));
    res->out_b64 = NULL;
    res->err_b64 = NULL;

    int op[2] = {-1, -1}, ep[2] = {-1, -1};
    if (pipe(op) != 0 || pipe(ep) != 0) {
        res->code = 127;
        res->out_b64 = strdup("");
        res->err_b64 = strdup("");
        if (op[0] >= 0) { close(op[0]); close(op[1]); }
        if (ep[0] >= 0) { close(ep[0]); close(ep[1]); }
        return;
    }
    pid_t pid = fork();
    if (pid == 0) {
        setpgid(0, 0);
        dup2(op[1], STDOUT_FILENO);
        dup2(ep[1], STDERR_FILENO);
        close(op[0]); close(op[1]);
        close(ep[0]); close(ep[1]);
        execl("/system/bin/sh", "sh", "-c", cmd, (char *)NULL);
        _exit(127);
    }
    if (pid < 0) {
        close(op[0]); close(op[1]);
        close(ep[0]); close(ep[1]);
        res->code = 127;
        res->out_b64 = strdup("");
        res->err_b64 = strdup("");
        return;
    }
    setpgid(pid, pid);
    close(op[1]);
    close(ep[1]);
    fcntl(op[0], F_SETFL, fcntl(op[0], F_GETFL) | O_NONBLOCK);
    fcntl(ep[0], F_SETFL, fcntl(ep[0], F_GETFL) | O_NONBLOCK);

    unsigned char *obuf = malloc(MAX_OUT);
    unsigned char *ebuf = malloc(MAX_OUT);
    size_t on = 0, en = 0;
    size_t ototal = 0, etotal = 0;
    long deadline = now_ms() + timeout_ms;
    int timed_out = 0;
    int o1 = 1, o2 = 1;
    long kill_deadline = 0;

    while (o1 || o2) {
        long now = now_ms();
        if (!timed_out && now > deadline) {
            timed_out = 1;
            kill(-pid, SIGKILL);
            kill(pid, SIGKILL);
            kill_deadline = now + 1500;
        }
        if (timed_out && kill_deadline && now > kill_deadline) break;

        struct pollfd pf[2];
        pf[0].fd = o1 ? op[0] : -1;
        pf[0].events = POLLIN;
        pf[0].revents = 0;
        pf[1].fd = o2 ? ep[0] : -1;
        pf[1].events = POLLIN;
        pf[1].revents = 0;
        int pr = poll(pf, 2, 100);
        if (pr < 0) {
            if (errno == EINTR) continue;
            break;
        }
        if (o1 && (pf[0].revents & (POLLIN | POLLHUP | POLLERR))) {
            unsigned char tmp[16384];
            ssize_t r = read(op[0], tmp, sizeof(tmp));
            if (r > 0) {
                ototal += (size_t)r;
                if (on < MAX_OUT && obuf) {
                    size_t take = (size_t)r;
                    if (on + take > MAX_OUT) take = MAX_OUT - on;
                    memcpy(obuf + on, tmp, take);
                    on += take;
                }
            } else if (r == 0 || (errno != EAGAIN && errno != EINTR)) {
                o1 = 0;
            }
        }
        if (o2 && (pf[1].revents & (POLLIN | POLLHUP | POLLERR))) {
            unsigned char tmp[16384];
            ssize_t r = read(ep[0], tmp, sizeof(tmp));
            if (r > 0) {
                etotal += (size_t)r;
                if (en < MAX_OUT && ebuf) {
                    size_t take = (size_t)r;
                    if (en + take > MAX_OUT) take = MAX_OUT - en;
                    memcpy(ebuf + en, tmp, take);
                    en += take;
                }
            } else if (r == 0 || (errno != EAGAIN && errno != EINTR)) {
                o2 = 0;
            }
        }
    }
    close(op[0]);
    close(ep[0]);

    int st = 0;
    while (waitpid(pid, &st, 0) < 0 && errno == EINTR) {}
    int code = 0;
    if (timed_out) code = 124;
    else if (WIFEXITED(st)) code = WEXITSTATUS(st);
    else if (WIFSIGNALED(st)) code = 128 + WTERMSIG(st);

    if (ototal > MAX_OUT || etotal > MAX_OUT) res->truncated = 1;
    res->code = code;
    res->timed_out = timed_out;
    res->out_b64 = obuf ? b64enc(obuf, on) : NULL;
    res->err_b64 = ebuf ? b64enc(ebuf, en) : NULL;
    if (!res->out_b64) res->out_b64 = strdup("");
    if (!res->err_b64) res->err_b64 = strdup("");
    free(obuf);
    free(ebuf);
}

/* ----------------------------- connection ----------------------------- */

static void send_reply(int fd, int code, int timed_out, int truncated,
                       const char *out_b64, const char *err_b64) {
    const char *o = (out_b64 && out_b64[0]) ? out_b64 : "-";
    const char *e = (err_b64 && err_b64[0]) ? err_b64 : "-";
    size_t cap = strlen(o) + strlen(e) + 128;
    char *buf = malloc(cap);
    if (!buf) return;
    int n = snprintf(buf, cap, "@R %d %d %s %s %d\n", code, timed_out, o, e, truncated);
    if (n > 0) write_all(fd, buf, (size_t)n);
    free(buf);
}

static void send_internal_text(int fd, const char *text) {
    char *b = b64enc((const unsigned char *)text, strlen(text));
    send_reply(fd, 0, 0, 0, b ? b : "", NULL);
    free(b);
}

static void handle_client(int fd, pid_t parent_pid) {
    char *line = malloc(MAX_LINE);
    if (!line) return;
    ssize_t n = read_line(fd, line, MAX_LINE);
    if (n <= 0) {
        if (n == -2) write_all(fd, "@E toolong\n", 11);
        free(line);
        return;
    }

    char *sp1 = strchr(line, ' ');
    if (!sp1) {
        write_all(fd, "@E badreq\n", 10);
        free(line);
        return;
    }
    *sp1 = '\0';
    char *tok = line;
    char *b64 = sp1 + 1;
    char *sp2 = strchr(b64, ' ');
    long timeout_ms = 30000;
    if (sp2) {
        *sp2 = '\0';
        char *end = NULL;
        long v = strtol(sp2 + 1, &end, 10);
        if (end && end != sp2 + 1) timeout_ms = v;
    }
    if (timeout_ms < MIN_TIMEOUT_MS) timeout_ms = MIN_TIMEOUT_MS;
    if (timeout_ms > MAX_TIMEOUT_MS) timeout_ms = MAX_TIMEOUT_MS;

    if (!ct_equal(tok, g_token)) {
        write_all(fd, "@E badtoken\n", 12);
        free(line);
        return;
    }

    size_t clen = 0;
    unsigned char *cmd = b64dec(b64, &clen);
    if (!cmd) {
        write_all(fd, "@E nomem\n", 9);
        free(line);
        return;
    }
    char *cmdz = malloc(clen + 1);
    if (!cmdz) {
        free(cmd);
        write_all(fd, "@E nomem\n", 9);
        free(line);
        return;
    }
    memcpy(cmdz, cmd, clen);
    cmdz[clen] = '\0';
    free(cmd);

    int stop_after = 0;
    if (strcmp(cmdz, "__rootd_ping__") == 0) {
        send_internal_text(fd, "rootd-ok");
    } else if (strcmp(cmdz, "__rootd_version__") == 0) {
        send_internal_text(fd, ROOTD_VERSION);
    } else if (strcmp(cmdz, "__rootd_stop__") == 0) {
        send_reply(fd, 0, 0, 0, NULL, NULL);
        stop_after = 1;
    } else {
        long t0 = now_ms();
        run_result r;
        run_cmd(cmdz, timeout_ms, &r);
        long elapsed = now_ms() - t0;
        append_history(cmdz, r.code, elapsed);
        send_reply(fd, r.code, r.timed_out, r.truncated, r.out_b64, r.err_b64);
        free(r.out_b64);
        free(r.err_b64);
    }
    free(cmdz);
    free(line);

    if (stop_after) {
        /* Ask the daemon parent to shut down; this worker still returns first. */
        if (g_ctl_pipe[1] >= 0) {
            char b = 'x';
            (void)!write(g_ctl_pipe[1], &b, 1);
        }
        kill(parent_pid, SIGTERM);
    }
}

/* -------------------------------- main -------------------------------- */

int main(int argc, char **argv) {
    int port = DEFAULT_PORT;
    const char *token_file = DEFAULT_TOKEN_FILE;
    const char *pid_file = NULL;
    g_history = NULL;

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "-p") == 0 && i + 1 < argc) {
            port = atoi(argv[++i]);
        } else if (strcmp(argv[i], "-t") == 0 && i + 1 < argc) {
            token_file = argv[++i];
        } else if (strcmp(argv[i], "-P") == 0 && i + 1 < argc) {
            pid_file = argv[++i];
        } else if (strcmp(argv[i], "-H") == 0 && i + 1 < argc) {
            g_history = argv[++i];
        } else if (strcmp(argv[i], "-v") == 0 || strcmp(argv[i], "--version") == 0) {
            printf("rootd %s\n", ROOTD_VERSION);
            return 0;
        } else if (strcmp(argv[i], "-h") == 0 || strcmp(argv[i], "--help") == 0) {
            printf("usage: rootd [-p PORT] [-t TOKEN_FILE] [-P PID_FILE] [-H HISTORY_FILE]\n");
            return 0;
        }
    }
    if (port < 1 || port > 65535) {
        fprintf(stderr, "rootd: invalid port %d\n", port);
        return 1;
    }

    /* A proot/busybox parent may leave almost every signal blocked; clear the mask. */
    sigset_t empty;
    sigemptyset(&empty);
    sigprocmask(SIG_SETMASK, &empty, NULL);
    set_sig(SIGPIPE, SIG_IGN, 1);
    set_sig(SIGTERM, on_term, 0);
    set_sig(SIGINT, on_term, 0);

    if (load_token(token_file) != 0) {
        fprintf(stderr, "rootd: cannot read/create token file %s\n", token_file);
        return 1;
    }
    escape_app_freezer();
    if (g_history) mkdir_parent(g_history);

    int s = socket(AF_INET, SOCK_STREAM, 0);
    if (s < 0) {
        perror("socket");
        return 1;
    }
    int one = 1;
    setsockopt(s, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    struct sockaddr_in a;
    memset(&a, 0, sizeof(a));
    a.sin_family = AF_INET;
    a.sin_port = htons((uint16_t)port);
    a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (bind(s, (struct sockaddr *)&a, sizeof(a)) < 0) {
        perror("bind");
        close(s);
        return 1;
    }
    if (listen(s, 32) < 0) {
        perror("listen");
        close(s);
        return 1;
    }

    if (pid_file && *pid_file) {
        mkdir_parent(pid_file);
        FILE *f = fopen(pid_file, "w");
        if (f) {
            fprintf(f, "%d\n", (int)getpid());
            fclose(f);
        }
    }

    if (pipe(g_ctl_pipe) != 0) {
        perror("pipe");
        close(s);
        return 1;
    }
    fcntl(g_ctl_pipe[0], F_SETFL, fcntl(g_ctl_pipe[0], F_GETFL) | O_NONBLOCK);
    fcntl(s, F_SETFL, fcntl(s, F_GETFL) | O_NONBLOCK);

    fprintf(stderr, "rootd %s listening on 127.0.0.1:%d (pid %d, token %s)\n",
            ROOTD_VERSION, port, (int)getpid(), token_file);
    fflush(stderr);

    while (!g_stop) {
        while (waitpid(-1, NULL, WNOHANG) > 0) {}
        struct pollfd pf[2];
        pf[0].fd = s;
        pf[0].events = POLLIN;
        pf[0].revents = 0;
        pf[1].fd = g_ctl_pipe[0];
        pf[1].events = POLLIN;
        pf[1].revents = 0;
        int pr = poll(pf, 2, 500);
        if (pr < 0) {
            if (errno == EINTR) continue;
            break;
        }
        if (pr == 0) continue;
        if (pf[1].revents & POLLIN) break;
        if (!(pf[0].revents & POLLIN)) continue;

        int c = accept(s, NULL, NULL);
        if (c < 0) {
            if (errno == EINTR || errno == EAGAIN || errno == EWOULDBLOCK) continue;
            if (errno == EBADF || errno == EINVAL) break;
            sleep(1);
            continue;
        }
        pid_t parent = getpid();
        pid_t pid = fork();
        if (pid == 0) {
            prctl(PR_SET_NAME, "rootdw", 0, 0, 0);
            close(s);
            handle_client(c, parent);
            close(c);
            _exit(0);
        }
        close(c);
        if (pid < 0) {
            fprintf(stderr, "rootd: fork failed: %s\n", strerror(errno));
            sleep(1);
        }
    }

    close(s);
    if (g_ctl_pipe[0] >= 0) close(g_ctl_pipe[0]);
    if (g_ctl_pipe[1] >= 0) close(g_ctl_pipe[1]);
    if (pid_file && *pid_file) unlink(pid_file);
    return 0;
}
