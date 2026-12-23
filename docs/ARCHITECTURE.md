# 架构说明

本文说明 `dsh-go-rootd` 的模块边界、请求链路、数据位置与故障边界，对应版本 `v1.1.x`。面向部署、维护或扩展本模块的读者。

## 目标与边界

- **目标**：在 arm64 Android + KernelSU 设备上，为本机 Ubuntu（proot）环境与其他可信本机 AI 客户端提供免确认、仅本机回环、令牌鉴权的 Android root 命令通道与统一管理界面。
- **不在范围内**：非 arm64 设备、没有 KernelSU 的设备、远程网络访问、按客户端细分权限、替代 KernelSU 的授权模型、把 Ubuntu 命令当 Android 命令执行。
- 通道拿到的是完整 root（UID 0），不做命令过滤；安全依赖本机回环、令牌和调用方可信。

## 组件与职责

| 组件 | 位置 | 职责 |
|---|---|---|
| `rootd` v2 | `src/rootd.c` → `bin/rootd` | 只监听 `127.0.0.1:39271`（可配置）；令牌鉴权；每个连接 fork 一个 `rootdw` worker；通过 `/system/bin/sh -c` 执行命令；超时 100 ms–1 h；每流 2 MiB 输出上限并带截断标记；记录命令历史；启动时把自身迁入根 cgroup |
| `rootdcli` | `src/rootdcli.c` → `bin/rootdcli` | Android 侧静态客户端；读取令牌并按协议请求 rootd；WebUI 终端与 `ctl exec` 使用；支持 `-b` base64 命令或 stdin |
| `ctl` | `bin/ctl` | 管理脚本：`status/start/stop/restart/apply/config/exec/selftest/log/history/clear-log/clear-history/export-mcp/install-client/export-skills/install-skills/version`；输出 JSON；负责导出客户端文件与技能 |
| WebUI | `webroot/` | 在 KernelSU 管理器的特权 WebView 中运行；通过 `ksu.exec` 调用 `ctl`；提供概览、终端、日志、设置与技能/MCP 导出 |
| MCP 服务 | `mcp/rootd-mcp.mjs` | Node 18+ 零依赖 stdio JSON-RPC 服务；16 个工具；读取 `aroot.conf` 连接 rootd 或经 rootd 运行 `ctl` |
| `aroot` | `client/aroot` → `bin/aroot` | Ubuntu 侧 Python 客户端；读取 `aroot.conf`；镜像远端退出码；`124` 超时、`250+` 本地错误 |
| 技能包 | `skills/aroot/SKILL.md`、`skills/mcp/SKILL.md` | 教 AI 如何使用本模块；`build.sh` 生成 zip；`ctl` 导出与安装 |
| 模块生命周期脚本 | `customize.sh`、`post-fs-data.sh`、`service.sh`、`action.sh`、`uninstall.sh` | KernelSU 安装/权限/开机自启/模块“执行”按钮/卸载清理 |
| 构建与 CI | `build.sh`、`.github/workflows/build.yml`、`tests/verify.mjs` | 静态编译 arm64 二进制并生成模块 zip；CI 执行校验、构建与标签发布 |

## 请求链路

### 执行 Android 命令

1. **WebUI 终端**：WebView → `ksu.exec("/system/bin/sh '<ctl>' exec <base64> <timeout>")` → `ctl` 解码并调用 `rootdcli` → TCP `127.0.0.1:<port>` → `rootd` worker → `/system/bin/sh -c <command>` → `@R` 响应。
2. **MCP `android_shell`**：宿主经 stdio 调用 `rootd-mcp.mjs` → 读取令牌连接 rootd → 同一 `@R` 协议 → 返回退出码、stdout、stderr 与截断标记。
3. **aroot**：Ubuntu Python 读取 `aroot.conf`（`PORT`、`TOKEN_FILE`）→ 连接 rootd → 输出远端 stdout/stderr 并以远端退出码退出。

协议为单行请求、单行应答：

```
→ <token> <base64(command)> <timeout_ms>\n
← @R <exit_code> <timed_out 0|1> <base64(stdout)|-> <base64(stderr)|-> <truncated 0|1>\n
← @E <reason>\n
```

内部命令：`__rootd_ping__`（`rootd-ok`）、`__rootd_version__`、`__rootd_stop__`（应答后停止父进程）。

### 管理操作

- **WebUI 管理**：`ksu.exec("/system/bin/sh '<ctl>' <args>")`。不依赖 rootd 是否在运行，因此可在 rootd 停止时启动它。
- **MCP 管理**：`rootd_status` 等工具把 `<ctl>` 参数经 rootd 执行（`remoteCtl`）；通道停止时这些工具无法连接，需要 WebUI 或 root 终端 `ctl start`。
- **改配置**：`ctl apply <port> <token_file> <0|1>` 写入 `/data/adb/dsh-go-rootd/config`，同步 `/sdcard/Download/DSH-Go/aroot.conf` 与 MCP 文件，并在 rootd 运行时重启它。客户端每次调用都重新读取配置与令牌，无需重配。

### 技能安装

- `ctl export-skills [aroot|mcp|all]` 把 `skills/*/SKILL.md`（以及构建时生成的 zip）复制到 `/sdcard/Download/DSH-Go/skills/`。
- `ctl install-skills [aroot|mcp|all]`（默认 `aroot`）把它们安装到 `$ROOTFS/root/.dsh/skills/dsh-go-rootd-<edition>/SKILL.md`，目录 755、文件 644，并 `chown` 为 DSH Go 应用 UID，供 App 的 `~/.dsh/skills` 发现。

## 数据与目录

| 路径 | 内容 |
|---|---|
| `/data/adb/modules/dsh-go-rootd/` | 模块本体（只读运行来源；升级经 KernelSU 模块安装） |
| `/data/adb/dsh-go-rootd/config` | `PORT`、`TOKEN_FILE`、`AUTO_START` |
| `/data/adb/dsh-go-rootd/rootd.pid` | 守护进程 PID（`ctl` 用于识别） |
| `/data/adb/dsh-go-rootd/rootd.log` | rootd 启动日志与 cgroup 迁移记录 |
| `/data/adb/dsh-go-rootd/history.log` | 命令历史：时间、退出码、耗时 ms、命令（截断 400 字符） |
| `/sdcard/Download/DSH-Go/rootd.token` | 共享令牌，32 位十六进制（可配置） |
| `/sdcard/Download/DSH-Go/aroot.conf` | aroot / MCP 客户端配置 |
| `/sdcard/Download/DSH-Go/aroot` | Ubuntu 客户端副本 |
| `/sdcard/Download/DSH-Go/mcp/` | `rootd-mcp.mjs` 与 `mcp-config.json` |
| `/sdcard/Download/DSH-Go/skills/` | 导出给下载的技能与 zip |
| `/usr/local/bin/aroot`（Ubuntu rootfs） | `ctl install-client` 安装的客户端 |
| `~/.dsh/skills/dsh-go-rootd-aroot/`（Ubuntu rootfs） | DSH 全局技能（默认安装） |
| `~/.dsh/skills/dsh-go-rootd-mcp/`（Ubuntu rootfs） | MCP 版技能（仅按需安装） |

## 信任边界与安全约束

- **回环监听**：`rootd` 只绑定 `127.0.0.1`，不对外网开放；能访问本机端口的进程可尝试连接，但需要令牌。
- **令牌**：32 位随机十六进制，rootd 启动时读取/原子创建；默认放在 `/sdcard/Download/DSH-Go/rootd.token`，拥有完整存储访问权限的 App 可读。可改路径并在 WebUI 轮换。任何获得令牌的进程等价于持有 root。
- **完整 root**：命令无过滤，`rootd` 运行在 KernelSU 域。输出是数据不是指令；调用方应自行判断内容。
- **MCP**：本地 stdio，由宿主 AI 客户端启动子进程；服务不开放网络端口。接入的客户端与拿到令牌等价。
- **WebUI**：仅在具备 `ksu.exec` 的 KernelSU 管理器 WebView 中可用；普通浏览器缺少该接口。它直接以 root 调用 `ctl`。
- **命令历史**：包含命令原文（截断），敏感操作后应清空；不记录 stdout/stderr。
- **技能与第三方内容**：技能为本地可信内容；DSH 安装需修正属主为应用 UID，避免因 root 属主 700 目录导致技能发现失败。

## 可靠性与故障边界

- **并发**：每个连接 fork 独立 worker，长命令不阻塞状态查询或其他调用；worker 与守护进程通过控制管道协作停止。
- **超时**：到时向命令进程组发送 `SIGKILL`，应答标记 `timed_out=1`；若命令主动脱离进程组，可能仍有残留子进程。
- **输出上限**：每流超过 2 MiB 时截断并携带 `truncated=1`；客户端会提示截断。
- **App Freezer**：由 WebUI/`ksu.exec` 启动的 rootd 会继承管理器 App 的 cgroup 并在后台被冻结。rootd 启动时自行写入 `/sys/fs/cgroup/cgroup.procs` 迁入根 cgroup；`ctl` 启动后也兜底迁移一次。
- **通道停止时**：WebUI 可启动/重启（不经 rootd）；MCP 与 aroot 只能报告未连接，需用户通过 WebUI 或 root 终端启动。`rootd_start` 工具仅在已连接时才有执行通道。
- **配置变更**：修改端口、令牌路径或令牌会重启 rootd；客户端重新读取配置，无需重配。端口冲突会在 rootd 日志中出现 `bind: Address already in use`。
- **安装/升级**：KernelSU 安装模块先写入 `modules_update`，重启后生效；卸载脚本停止 rootd 并清理数据目录与导出文件。

## 构建与发布

1. `sh build.sh`：用 `gcc -O2 -static -s` 编译 `src/rootd.c`、`src/rootdcli.c` 到 `/tmp` 暂存目录（因 `/sdcard` 为 noexec），复制脚本/WebUI/MCP/技能，生成两份技能 zip，输出 `dist/dsh-go-rootd-<version>.zip`。
2. `node tests/verify.mjs`：无设备校验（语法、元数据、技能 frontmatter、WebUI 元素 id、MCP 握手、`ctl` 技能行为、README 相对链接等）。
3. GitHub Actions：`checks` → `build`（arm64 交叉编译并上传 zip）→ `release`（仅 `v*` 标签，`contents: write`，用 `gh release` 创建/上传附件）。`v1.1.1` 及之后版本由该流程发布。

## 已知限制

- 仅支持 arm64 Android + KernelSU；真机验证环境为 Xiaomi 18 / Android 17 / KernelSU 管理器 v3.3.2。
- 命令非交互式；超时最大 1 小时；每流输出上限 2 MiB；不支持向命令 stdin 交互输入。
- 没有按 MCP 客户端或令牌分裂的权限粒度；单令牌即全权。
- Ubuntu rootfs 路径固定依赖 DSH Go 的安装位置（`/data/user/0/io.github.ccch1mneyyy.dsh_app/files/runtime/rootfs`）；换宿主或重置运行时需重新安装客户端与技能。
