/*
 * rootdcli - Android-side client for rootd (static, arm64).
 *
 * Usage:
 *   rootdcli [-p PORT] [-t TOKEN_FILE] [-T TIMEOUT_MS] [-b BASE64_CMD] [--] [COMMAND...]
 *
 * If neither -b nor COMMAND is given, the command is read from stdin (raw UTF-8).
 * stdout/stderr and the exit code mirror the remote command; exit 124 means the
 * remote command timed out, and exit 250+ means the local channel failed.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>
#include <arpa/inet.h>

#define DEFAULT_PORT 39271
#define DEFAULT_TOKEN "/sdcard/Download/DSH-Go/rootd.token"
#define DEFAULT_TIMEOUT_MS 30000L
#define MAX_REPLY (16 * 1024 * 1024)

static long now_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec * 1000L + ts.tv_nsec / 1000000L;
}

static const char b64tab[] =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

static char *b64enc(const unsigned char *in, size_t n) {
    size_t olen = 4 * ((n + 2) / 3);
    char *out = malloc(olen + 1);
    if (!out) return NULL;
    size_t o = 0, i = 0;
    while (i < n) {
        size_t rem = n - i;
        unsigned int v = ((unsigned int)in[i] << 16) |
                         ((rem > 1 ? (unsigned int)in[i + 1] : 0U) << 8) |
                         (rem > 2 ? in[i + 2] : 0U);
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

static unsigned char *b64dec(const char *s, size_t len, size_t *outlen) {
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

static int write_all(int fd, const void *p, size_t n) {
    const char *b = p;
    size_t o = 0;
    while (o < n) {
        ssize_t w = write(fd, b + o, n - o);
        if (w < 0) {
            if (errno == EINTR) continue;
            return -1;
        }
        if (w == 0) return -1;
        o += (size_t)w;
    }
    return 0;
}

static void trim(char *s) {
    size_t n = strlen(s);
    while (n && (s[n - 1] == '\n' || s[n - 1] == '\r' || s[n - 1] == ' ' || s[n - 1] == '\t'))
        s[--n] = '\0';
    char *p = s;
    while (*p == ' ' || *p == '\t') p++;
    if (p != s) memmove(s, p, strlen(p) + 1);
}

static char *read_file(const char *path, size_t *len_out) {
    FILE *f = fopen(path, "rb");
    if (!f) return NULL;
    size_t cap = 4096, len = 0;
    char *buf = malloc(cap + 1);
    if (!buf) { fclose(f); return NULL; }
    for (;;) {
        if (len == cap) {
            cap *= 2;
            char *nb = realloc(buf, cap + 1);
            if (!nb) { free(buf); fclose(f); return NULL; }
            buf = nb;
        }
        size_t r = fread(buf + len, 1, cap - len, f);
        len += r;
        if (r == 0) break;
    }
    fclose(f);
    buf[len] = '\0';
    if (len_out) *len_out = len;
    return buf;
}

static int connect_port(int port) {
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    if (fd < 0) return -1;
    fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK);
    struct sockaddr_in a;
    memset(&a, 0, sizeof(a));
    a.sin_family = AF_INET;
    a.sin_port = htons((uint16_t)port);
    a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    int r = connect(fd, (struct sockaddr *)&a, sizeof(a));
    if (r < 0 && errno == EINPROGRESS) {
        struct pollfd pf;
        pf.fd = fd;
        pf.events = POLLOUT;
        pf.revents = 0;
        int pr = poll(&pf, 1, 5000);
        if (pr <= 0) {
            close(fd);
            return -1;
        }
        int soerr = 0;
        socklen_t sl = sizeof(soerr);
        getsockopt(fd, SOL_SOCKET, SO_ERROR, &soerr, &sl);
        if (soerr != 0) {
            close(fd);
            return -1;
        }
    } else if (r < 0) {
        close(fd);
        return -1;
    }
    fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) & ~O_NONBLOCK);
    return fd;
}

static void usage(FILE *out) {
    fprintf(out,
            "usage: rootdcli [-p PORT] [-t TOKEN_FILE] [-T TIMEOUT_MS] [-b BASE64_CMD] [--] [COMMAND...]\n"
            "  -b   base64-encoded UTF-8 command (recommended for WebUI)\n"
            "  no COMMAND/-b: read command from stdin\n");
}

int main(int argc, char **argv) {
    int port = DEFAULT_PORT;
    const char *token_file = DEFAULT_TOKEN;
    long timeout_ms = DEFAULT_TIMEOUT_MS;
    const char *b64_arg = NULL;
    int first_cmd = argc;

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "-p") == 0 && i + 1 < argc) {
            port = atoi(argv[++i]);
        } else if (strcmp(argv[i], "-t") == 0 && i + 1 < argc) {
            token_file = argv[++i];
        } else if (strcmp(argv[i], "-T") == 0 && i + 1 < argc) {
            timeout_ms = strtol(argv[++i], NULL, 10);
        } else if (strcmp(argv[i], "-b") == 0 && i + 1 < argc) {
            b64_arg = argv[++i];
        } else if (strcmp(argv[i], "-h") == 0 || strcmp(argv[i], "--help") == 0) {
            usage(stdout);
            return 0;
        } else if (strcmp(argv[i], "--") == 0) {
            first_cmd = i + 1;
            break;
        } else {
            first_cmd = i;
            break;
        }
    }
    if (port < 1 || port > 65535) {
        fprintf(stderr, "rootdcli: invalid port\n");
        return 252;
    }
    if (timeout_ms < 100) timeout_ms = 100;
    if (timeout_ms > 3600000) timeout_ms = 3600000;

    /* ---- build command ---- */
    unsigned char *cmd = NULL;
    size_t cmdlen = 0;
    if (b64_arg) {
        cmd = b64dec(b64_arg, strlen(b64_arg), &cmdlen);
        if (!cmd) {
            fprintf(stderr, "rootdcli: bad base64\n");
            return 252;
        }
    } else if (first_cmd < argc) {
        size_t total = 0;
        for (int i = first_cmd; i < argc; i++) total += strlen(argv[i]) + 1;
        cmd = malloc(total + 1);
        if (!cmd) return 252;
        cmdlen = 0;
        for (int i = first_cmd; i < argc; i++) {
            if (i > first_cmd) cmd[cmdlen++] = ' ';
            size_t l = strlen(argv[i]);
            memcpy(cmd + cmdlen, argv[i], l);
            cmdlen += l;
        }
        cmd[cmdlen] = '\0';
    } else {
        size_t cap = 4096, len = 0;
        unsigned char *buf = malloc(cap + 1);
        if (!buf) return 252;
        for (;;) {
            if (len == cap) {
                cap *= 2;
                unsigned char *nb = realloc(buf, cap + 1);
                if (!nb) { free(buf); return 252; }
                buf = nb;
            }
            ssize_t r = read(STDIN_FILENO, buf + len, cap - len);
            if (r < 0) {
                if (errno == EINTR) continue;
                free(buf);
                fprintf(stderr, "rootdcli: failed to read stdin\n");
                return 252;
            }
            if (r == 0) break;
            len += (size_t)r;
        }
        buf[len] = '\0';
        cmd = buf;
        cmdlen = len;
    }

    /* ---- token ---- */
    size_t tlen = 0;
    char *token = read_file(token_file, &tlen);
    if (!token || tlen == 0) {
        fprintf(stderr, "rootdcli: cannot read token file %s\n", token_file);
        free(cmd);
        free(token);
        return 250;
    }
    trim(token);
    if (!token[0]) {
        fprintf(stderr, "rootdcli: token file %s is empty\n", token_file);
        free(cmd);
        free(token);
        return 250;
    }

    /* ---- connect ---- */
    int fd = connect_port(port);
    if (fd < 0) {
        fprintf(stderr,
                "rootdcli: rootd not reachable on 127.0.0.1:%d. 请在 WebUI 或 root 终端启动 rootd"
                "（/data/adb/modules/dsh-go-rootd/bin/ctl start）\n", port);
        free(cmd);
        free(token);
        return 250;
    }

    char *cmd_b64 = b64enc(cmd, cmdlen);
    free(cmd);
    if (!cmd_b64) {
        close(fd);
        free(token);
        return 252;
    }
    size_t plen = strlen(token) + strlen(cmd_b64) + 64;
    char *payload = malloc(plen);
    if (!payload) {
        close(fd);
        free(cmd_b64);
        free(token);
        return 252;
    }
    int pl = snprintf(payload, plen, "%s %s %ld\n", token, cmd_b64, timeout_ms);
    free(cmd_b64);
    free(token);
    if (pl <= 0 || write_all(fd, payload, (size_t)pl) != 0) {
        fprintf(stderr, "rootdcli: failed to send request\n");
        free(payload);
        close(fd);
        return 250;
    }
    free(payload);

    /* ---- read reply line ---- */
    size_t cap = 262144, len = 0;
    char *reply = malloc(cap);
    if (!reply) {
        close(fd);
        return 252;
    }
    long deadline = now_ms() + timeout_ms + 15000;
    int got = 0;
    while (!got) {
        long left = deadline - now_ms();
        if (left <= 0) break;
        struct pollfd pf;
        pf.fd = fd;
        pf.events = POLLIN;
        pf.revents = 0;
        int pr = poll(&pf, 1, left > 1000 ? 1000 : (int)left);
        if (pr < 0) {
            if (errno == EINTR) continue;
            break;
        }
        if (pr == 0) continue;
        if (len == cap) {
            if (cap >= MAX_REPLY) break;
            cap *= 2;
            char *nb = realloc(reply, cap);
            if (!nb) break;
            reply = nb;
        }
        ssize_t r = read(fd, reply + len, cap - len - 1);
        if (r < 0) {
            if (errno == EINTR || errno == EAGAIN) continue;
            break;
        }
        if (r == 0) break;
        len += (size_t)r;
        for (size_t i = 0; i < len; i++) {
            if (reply[i] == '\n') {
                reply[i] = '\0';
                got = 1;
                break;
            }
        }
    }
    close(fd);
    if (!got) {
        fprintf(stderr, "rootdcli: no reply from rootd (timeout or connection closed)\n");
        free(reply);
        return 250;
    }
    reply[len] = '\0';

    if (strncmp(reply, "@E ", 3) == 0) {
        fprintf(stderr, "rootdcli: rootd error: %s\n", reply + 3);
        free(reply);
        return 251;
    }
    if (strncmp(reply, "@R ", 3) != 0) {
        fprintf(stderr, "rootdcli: malformed reply\n");
        free(reply);
        return 251;
    }

    /* fields: @R code timed_out out err [truncated] */
    char *fields[8];
    int nf = 0;
    char *save = NULL;
    for (char *tok = strtok_r(reply, " ", &save); tok && nf < 8; tok = strtok_r(NULL, " ", &save)) {
        fields[nf++] = tok;
    }
    if (nf < 5) {
        fprintf(stderr, "rootdcli: malformed reply\n");
        free(reply);
        return 251;
    }
    int code = atoi(fields[1]);
    int timed_out = atoi(fields[2]);
    int truncated = nf >= 6 ? atoi(fields[5]) : 0;

    size_t olen = 0, elen = 0;
    unsigned char *ob = NULL, *eb = NULL;
    if (strcmp(fields[3], "-") != 0) ob = b64dec(fields[3], strlen(fields[3]), &olen);
    if (strcmp(fields[4], "-") != 0) eb = b64dec(fields[4], strlen(fields[4]), &elen);
    if (ob && olen) write_all(STDOUT_FILENO, ob, olen);
    if (eb && elen) write_all(STDERR_FILENO, eb, elen);
    if (truncated) write_all(STDERR_FILENO, "\n[rootd] 输出超过上限，已截断\n", (size_t)strlen("\n[rootd] 输出超过上限，已截断\n"));
    free(ob);
    free(eb);
    free(reply);
    if (timed_out) return 124;
    if (code < 0 || code > 255) return 1;
    return code;
}
