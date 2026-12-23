# dsh-go-rootd · DSH Go Root 通道

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![GitHub release](https://img.shields.io/github/v/release/xiangan666/dsh-go-rootd)
[![CI](https://github.com/xiangan666/dsh-go-rootd/actions/workflows/build.yml/badge.svg)](https://github.com/xiangan666/dsh-go-rootd/actions/workflows/build.yml)
![GitHub issues](https://img.shields.io/github/issues/xiangan666/dsh-go-rootd)
![GitHub pull requests](https://img.shields.io/github/issues-pr/xiangan666/dsh-go-rootd)
![GitHub stars](https://img.shields.io/github/stars/xiangan666/dsh-go-rootd)

> KernelSU 模块：本机 rootd 守护进程 + 精美 WebUI 控制台 + 完整 MCP 服务 + Ubuntu `aroot` 客户端
>
> 作者：**相安** · 3199912548@qq.com · MIT License

为 Android 手机上的 DSH Go / Ubuntu (proot) 环境提供一条**免确认、令牌鉴权、仅本机回环**的 root 命令通道。
装上模块后，打开 KernelSU 管理器里的模块 WebUI 即可完成所有管理；其他 AI 则可以通过 **MCP 协议统一调用全部能力**——命令执行、启停、配置、令牌、日志、客户端安装、自检，权限完整（Android UID 0）。

## 适用范围

- **设备**：arm64 Android + KernelSU root。已在 Xiaomi 18 / Android 17 / KernelSU 管理器 v3.3.2 上真机验证。非 arm64 或没有 KernelSU 的设备不适用。
- **客户端**：Ubuntu 侧 `aroot` 需要 Python 3；MCP 需要 Node.js 18+（零依赖）；WebUI 在 KernelSU 管理器中打开，普通浏览器不可用。
- **网络与路径**：`rootd` 只监听 `127.0.0.1`；令牌与客户端配置路径必须在 DSH Go 的 Ubuntu 可读的位置（默认 `/sdcard/Download/DSH-Go/`）。
- **权限边界**：通道以 UID 0 执行 Android 命令且不限制命令内容；拿到令牌或接入 MCP 即等价持有 root，请仅用于本机自用或已获授权的设备。
- **版本**：当前发布 `v1.1.1`，完整变更见 [CHANGELOG.md](CHANGELOG.md)。

---

## 功能特性

### rootd v2 守护进程（C，静态 arm64）
- 仅监听 `127.0.0.1:39271`（可配置），共享令牌鉴权（`/dev/urandom` 生成 32 位十六进制）。
- **并发连接**：每个连接 fork 独立 worker，长命令不会阻塞状态查询和其他 AI 调用。
- **防止 App Freezer 冻结**：启动时把自身移出调用方 App 的 cgroup（写入 `/sys/fs/cgroup/cgroup.procs`，进入根 cgroup），管理器切后台时 rootd 不会被系统冻结；`ctl` 启动后也会兜底迁移一次。
- **完整 root 权限**：命令经 `/system/bin/sh -c` 以 UID 0（KernelSU 域）执行，无命令过滤。
- 超时 `100 ms – 1 小时`，每流输出上限 2 MiB，超出会带截断标记。
- 内置 `ping` / `version` / `stop` 内部命令，pidfile、命令历史日志（时间、退出码、耗时、命令）。
- 信号屏蔽环境下也能可靠停止（控制管道）。

### KernelSU WebUI（原生模块页面）
- **概览**：运行状态、PID、端口、运行时间、令牌/数据路径、MCP 与 Ubuntu 客户端状态、启动/重启/停止/自检、一键导出 MCP、一键安装客户端。
- **终端**：经 rootd 通道真实执行 Android 命令，展示退出码、耗时、stdout/stderr，支持超时选择（10s–1h）、快捷命令、历史命令（↑/↓ 或点击回填）、本地历史记录。
- **日志**：运行日志与命令历史（可视化列表，显示退出码、耗时、时间），支持清空。
- **设置**：端口、令牌文件路径、开机自启动；保存并自动重启；轮换令牌；维护操作。
- 深色 / 浅色主题（跟随系统并可手动切换），玻璃拟态 + 渐变光斑设计，适配手机与小屏。

### MCP 服务（Node，零依赖，stdio）
任何支持 MCP 的 AI 客户端都可以通过一份 `mcpServers` 配置接入，**完整对等**地调用通道所有能力：

| 工具 | 作用 |
|---|---|
| `android_shell` | 以 root（UID 0）执行 Android shell 命令，返回退出码/耗时/stdout/stderr，超时 100 ms–1 h |
| `rootd_status` | 完整状态 JSON（运行、PID、端口、令牌、版本、路径、导出状态） |
| `rootd_start` / `rootd_stop` / `rootd_restart` | 启动 / 停止 / 重启守护进程 |
| `rootd_config_get` / `rootd_config_set` | 读取 / 修改端口、令牌路径、开机自启（运行中自动重启） |
| `rootd_rotate_token` | 轮换令牌（旧令牌立即失效） |
| `rootd_logs` / `rootd_clear_logs` | 读取 / 清空运行日志与命令历史 |
| `rootd_selftest` | 通道自检（ping） |
| `rootd_export_mcp` | 导出 MCP 服务端脚本与客户端配置到 sdcard |
| `rootd_install_client` | 导出并安装 Ubuntu `aroot` 客户端到 DSH Go rootfs |
| `rootd_export_skills` | 导出两份「使用本模块」AI 技能包（aroot 版 / MCP 版）到 `/sdcard/Download/DSH-Go/skills/` |
| `rootd_install_skills` | 安装技能包到 DSH 的 Ubuntu 技能目录（默认只装 aroot 版，`edition` 可传 mcp / all） |
| `rootd_ctl` | 通用入口：把任意参数传给 Android 侧 `ctl`（覆盖全部及未来子命令） |

### Ubuntu 客户端 `aroot`
- 纯 Python 标准库，零依赖；读取 `aroot.conf` / 令牌，自动匹配端口。
- 退出码镜像远端命令；`124` = 超时；`250+` = 本地通道错误；输出截断提示。
- 支持 stdin 命令、环境变量覆盖、`AROOT_TIMEOUT_MS`。

### 安装与部署
- KernelSU 模块标准结构，支持 `customize.sh`、`post-fs-data.sh`、`service.sh`（开机等待 `sys.boot_completed` 后自启）、`action.sh`、`uninstall.sh`。
- 运行数据在 `/data/adb/dsh-go-rootd/`（升级模块不丢配置、日志、令牌）。
- 同步导出到 `/sdcard/Download/DSH-Go/`：`rootd.token`、`aroot.conf`、`aroot`、`mcp/rootd-mcp.mjs`、`mcp/mcp-config.json`、`skills/`。
- 内置两份「使用本模块」的 AI 技能包：`dsh-go-rootd-aroot` 与 `dsh-go-rootd-mcp`，在 WebUI「AI 技能包」卡片中可下载到 sdcard；**DSH 全局默认只安装 aroot 版**，MCP 版按需安装。

---

## 安装

### 1. 刷入模块（KernelSU）
把发布包 `dsh-go-rootd-v1.1.1.zip`（Releases 附件，或本地 `sh build.sh` 生成的 `dist/`）复制到手机，在 **KernelSU 管理器 → 模块 → 安装** 选择该 zip，然后重启。

命令行安装（已 root）：

```sh
su -c 'ksud module install /sdcard/Download/DSH-Go/dsh-go-rootd-v1.1.1.zip'
su -c 'reboot'
```

> **注意**：KernelSU 的模块安装（管理器或 `ksud module install`）会先把模块写入 `/data/adb/modules_update/`，**重启一次**后才会合并到 `/data/adb/modules/` 并运行 `service.sh`。安装后请重启一次。旧的手动 rootd（`/data/local/tmp/rootd`、旧的 `rootd-start.sh`）会被模块版取代，无需手动处理。

安装后模块默认启用。重启后 `service.sh` 会自动启动 rootd（可在 WebUI 里关闭「开机自启动」）。
不想重启时也可以先手动启动：

```sh
su -c 'sh /data/adb/modules/dsh-go-rootd/bin/ctl start'
su -c 'sh /data/adb/modules/dsh-go-rootd/bin/ctl status'
```

### 2. 打开 WebUI
KernelSU 管理器 → 模块 → **DSH Go Root 通道** → 打开 WebUI。首次会看到「运行中」和端口信息。

### 3. 安装 Ubuntu 客户端（可选）
在 WebUI 概览/设置点 **「安装 / 更新 Ubuntu 客户端与 MCP」**，或：

```sh
su -c 'sh /data/adb/modules/dsh-go-rootd/bin/ctl install-client'
```

它会把 `aroot` 写入 DSH Go 的 Ubuntu rootfs（`/usr/local/bin/aroot`），同时把 MCP 文件导出到 `/sdcard/Download/DSH-Go/mcp/`。
在 Ubuntu 终端验证：

```sh
aroot 'id'
# uid=0(root) gid=0(root) ... context=u:r:ksu:s0
```

### 4. 配置 MCP（任何支持 MCP 的 AI 客户端）
导出的文件：

- `/sdcard/Download/DSH-Go/mcp/rootd-mcp.mjs`
- `/sdcard/Download/DSH-Go/mcp/mcp-config.json`

通用 stdio 配置（写入客户端对应的 `mcpServers` 配置）：

```json
{
  "mcpServers": {
    "dsh-go-rootd": {
      "command": "node",
      "args": ["/sdcard/Download/DSH-Go/mcp/rootd-mcp.mjs"]
    }
  }
}
```

要求：Node.js 18+（DSH Go 的 Ubuntu 环境已自带），rootd 已运行（开机自启）。
MCP 服务通过本地 `rootd` 执行，**权限 = root（UID 0），无确认卡**。支持的工具见上表，全部经同一个 MCP 入口调用。

---

## AI 技能包（Skill）

模块内置两份教 AI「如何使用本模块」的技能包（不是改模块源码的教程），可在 WebUI 概览页「AI 技能包」卡片中下载（导出到 sdcard）或一键安装到 DSH 技能目录：

| 技能 | 适用 | 导出位置 |
|---|---|---|
| `dsh-go-rootd-aroot` | 用 `aroot` 客户端执行 Android root 命令、管理 rootd 通道 | `/sdcard/Download/DSH-Go/skills/dsh-go-rootd-aroot/SKILL.md`，zip：`/sdcard/Download/DSH-Go/skills/dsh-go-rootd-aroot.zip` |
| `dsh-go-rootd-mcp` | 用 MCP 工具（16 个）执行 Android root 命令、管理通道 | `/sdcard/Download/DSH-Go/skills/dsh-go-rootd-mcp/SKILL.md`，zip：`/sdcard/Download/DSH-Go/skills/dsh-go-rootd-mcp.zip` |

- WebUI 点「下载」调用 `ctl export-skills` 重新导出并提示路径；「安装 aroot 版到 DSH 技能目录」调用 `ctl install-skills`（默认 aroot），写入 Ubuntu rootfs 的 `/root/.dsh/skills/dsh-go-rootd-aroot/`；需要 MCP 版时用 `ctl install-skills mcp`（或 `all` 装两版）。新开对话或刷新技能列表后生效。
- zip 内顶层目录即技能名（`dsh-go-rootd-aroot/SKILL.md` 等），解压到任意 agent 的 skills 目录即可使用。
- 也可用 MCP 工具 `rootd_export_skills`、`rootd_install_skills` 或 `ctl export-skills [aroot|mcp|all]`、`ctl install-skills [aroot|mcp|all]`（默认 `aroot`）。

## 配置

WebUI 设置页可改，也可以直接编辑 `/data/adb/dsh-go-rootd/config`：

```sh
PORT=39271
TOKEN_FILE=/sdcard/Download/DSH-Go/rootd.token
AUTO_START=1
```

| 项 | 默认 | 说明 |
|---|---|---|
| `PORT` | `39271` | 监听端口（仅 `127.0.0.1`，范围 1024–65535） |
| `TOKEN_FILE` | `/sdcard/Download/DSH-Go/rootd.token` | 令牌文件；需放在 Ubuntu 可读的挂载点，如 `/sdcard/...` |
| `AUTO_START` | `1` | 开机是否自动启动 rootd (`service.sh`) |

修改后由 `ctl apply <port> <token_file> <0|1>` 应用并重启 rootd；同时更新 `/sdcard/Download/DSH-Go/aroot.conf`（aroot / MCP 服务都每次读取该文件，**改端口无需重新配置客户端**）。
WebUI「设置」页无需手敲，填表保存即可。

---

## 使用 `aroot`（Ubuntu 侧）

```sh
aroot 'id'
aroot 'pm list packages | grep kernelsu'
aroot 'settings get global adb_wifi_enabled'
echo 'df -h /data' | aroot
AROOT_TIMEOUT_MS=120000 aroot 'dumpsys activity top | head -60'
```

| 环境变量 | 作用 |
|---|---|
| `AROOT_PORT` | 覆盖端口（优先于 `aroot.conf`） |
| `AROOT_TOKEN_FILE` | 覆盖令牌文件 |
| `AROOT_CONF` | 覆盖 `aroot.conf` 路径 |
| `AROOT_TIMEOUT_MS` | 默认超时毫秒（默认 30000，最大 3600000） |

退出码：远端命令原样返回；`124` = 超时；`250` = 本地连接/令牌错误；`251` = rootd 拒绝或响应错误；`252` = 参数/编码错误。

---

## 协议（rootd ↔ 客户端）

单行请求、单行响应，文本长度前缀明文（内容 base64）：

```
→ <token> <base64(command)> <timeout_ms>\n
← @R <exit_code> <timed_out 0|1> <base64(stdout)|-> <base64(stderr)|-> <truncated 0|1>\n
← @E <reason>\n
```

内部命令（不进入 shell）：

| 命令 | 返回 |
|---|---|
| `__rootd_ping__` | `rootd-ok` |
| `__rootd_version__` | `2.0.0` |
| `__rootd_stop__` | 应答后停止父进程 |

实现文件：
- 守护进程：[src/rootd.c](src/rootd.c)（静态编译 `bin/rootd`）
- Android 客户端：[src/rootdcli.c](src/rootdcli.c)（`bin/rootdcli`，WebUI 终端与 `ctl` 使用）
- Ubuntu 客户端：[client/aroot](client/aroot)（`bin/aroot`）

---

## 目录结构

```
dsh-go-rootd/
├── module.prop              # KernelSU 模块元数据
├── customize.sh             # 安装脚本（架构检查、权限）
├── post-fs-data.sh          # 启动前准备数据目录/权限
├── service.sh               # 开机自启 rootd
├── action.sh                # KernelSU 模块卡片“执行”按钮
├── uninstall.sh             # 卸载清理
├── build.sh                 # 一键构建（静态编译 + zip，/tmp 暂存保证可执行位）
├── bin/
│   ├── rootd                # rootd v2 静态 arm64 二进制
│   ├── rootdcli             # Android 侧静态客户端
│   ├── ctl                  # 管理脚本（status/start/...）
│   └── aroot                # Ubuntu 客户端（client/aroot 副本）
├── client/aroot             # Ubuntu 侧 Python 客户端源码
├── mcp/rootd-mcp.mjs        # MCP stdio 服务端（Node，零依赖，16 个工具）
├── skills/                  # 内置 AI 技能包（如何使用本模块）
│   ├── aroot/SKILL.md       # aroot 版
│   ├── mcp/SKILL.md         # MCP 版
│   └── dist/                # 构建时生成的技能 zip（build.sh 产出并打入模块 zip，仓库不跟踪）
├── webroot/                 # KernelSU WebUI
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── src/
│   ├── rootd.c
│   └── rootdcli.c
├── tests/verify.mjs         # 无设备校验脚本（本地与 CI 共用）
├── .github/                 # CI、Issue 表单、PR 模板、CODEOWNERS
│   ├── workflows/build.yml
│   ├── ISSUE_TEMPLATE/{config,bug_report,feature_request,question}.yml
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── CODEOWNERS
├── docs/ARCHITECTURE.md     # 组件、请求链路、信任边界与故障边界
├── AGENTS.md                # 仓库级开发与文档维护规范
├── CLAUDE.md                # Claude Code 使用的精简规则
├── CONTRIBUTING.md          # 贡献指南：本地检查、构建、真机验证、提交
├── CODE_OF_CONDUCT.md       # 行为准则
├── SECURITY.md              # 安全问题报告渠道与范围
├── LABELS.md                # 中文标签体系说明
├── VISION.md                # 项目愿景与方向
├── THIRD_PARTY_NOTICES.md   # 第三方内容声明
├── CHANGELOG.md             # 变更记录
├── dist/                    # 构建产物（gitignore；发布 zip）
├── LICENSE
└── README.md
```

### 数据与运行文件

| 路径 | 说明 |
|---|---|
| `/data/adb/modules/dsh-go-rootd/` | 模块本体（安装后由 KernelSU 管理） |
| `/data/adb/dsh-go-rootd/config` | 配置 |
| `/data/adb/dsh-go-rootd/rootd.pid` | 守护进程 PID |
| `/data/adb/dsh-go-rootd/rootd.log` | 运行日志 |
| `/data/adb/dsh-go-rootd/history.log` | 命令历史 |
| `/sdcard/Download/DSH-Go/rootd.token` | 令牌（默认位置；可配置） |
| `/sdcard/Download/DSH-Go/aroot.conf` | aroot / MCP 客户端配置（PORT、TOKEN_FILE） |
| `/sdcard/Download/DSH-Go/aroot` | Ubuntu 客户端副本 |
| `/sdcard/Download/DSH-Go/mcp/rootd-mcp.mjs` | MCP 服务端 |
| `/sdcard/Download/DSH-Go/mcp/mcp-config.json` | MCP 客户端配置示例 |
| `/sdcard/Download/DSH-Go/skills/dsh-go-rootd-aroot/SKILL.md`、`.../dsh-go-rootd-aroot.zip` | aroot 版技能包（导出） |
| `/sdcard/Download/DSH-Go/skills/dsh-go-rootd-mcp/SKILL.md`、`.../dsh-go-rootd-mcp.zip` | MCP 版技能包（导出） |
| `/root/.dsh/skills/dsh-go-rootd-aroot/`（默认安装）、`/root/.dsh/skills/dsh-go-rootd-mcp/`（`install-skills mcp/all` 时才安装）（Ubuntu rootfs） | 安装到 DSH 的技能目录 |
| `/usr/local/bin/aroot` | 安装到 DSH Go Ubuntu rootfs 的客户端（由 `ctl install-client` 复制） |

---

## 构建

需要：`gcc`（可静态编译 arm64）、`zip`、`sed` 等基础工具。在手机 Ubuntu（proot）或 Linux 上：

```sh
sh build.sh
# -> dist/dsh-go-rootd-v1.1.1.zip
```

`build.sh` 会在 `${TMPDIR:-/tmp}` 中暂存文件、设置好可执行位再打包（`/sdcard` 为 noexec，不能直接打包或执行）。
编译参数：`gcc -O2 -static -s -o bin/rootd src/rootd.c`，同样方式编译 `rootdcli`。

`bin/rootd`、`bin/rootdcli` 是 `src/` 的静态 arm64 构建产物，**有意随仓库提交**（方便不装编译器的使用者直接打包模块）；修改 C 源码后请用 `sh build.sh` 重建并提交两者。`dist/` 不进入 Git，发布 zip 通过 GitHub Release 附件分发。

---

## 测试

无需 Android 设备即可运行的仓库校验（Node.js 18+）：

```sh
node tests/verify.mjs
```

检查内容：必需文件、`module.prop`、Shell/JS 语法、技能 frontmatter、WebUI 元素 id、MCP 工具清单与 `initialize`/`tools/list` 握手、`ctl export-skills` 与 `install-skills` 的版本行为、README 相对链接。CI 每次推送/PR 运行该脚本与 arm64 交叉构建；推送 `v*` 标签时发布 zip 到 Release。详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

---

## 安全说明

- **仅本机回环**：`rootd` 只绑定 `127.0.0.1`，不对外网开放。
- **令牌鉴权**：32 位随机十六进制；令牌文件默认在 `/sdcard/Download/DSH-Go/rootd.token`（任何拥有完整存储访问权限的 App 都能读到它）。可在设置里改到更私密、但 Ubuntu 仍可读的路径；WebUI 可一键**轮换令牌**。
- **完整 root 权限**：`android_shell` / 终端 / `rootd_ctl` 执行无过滤的 root 命令；接入的 MCP 客户端和拿到令牌的本机进程都等价拥有 root。只连接可信的 AI 客户端，不在共享设备上暴露令牌。
- **日志含命令原文**：`history.log` 记录每条命令（截断 400 字符），敏感命令请及时清空历史（WebUI 日志页 / MCP `rootd_clear_logs`）。
- **MCP 为本地 stdio**：由宿主 AI 客户端拉起子进程并经 stdin/stdout 通信，不开放网络端口。
- WebUI 由 KernelSU 管理器以本地特权 WebView 打开；不建议在普通浏览器中访问（无 `ksu.exec` 接口，功能不可用）。

---

## 故障排查

| 现象 | 处理 |
|---|---|
| 终端/MCP 提示 `rootd 未连接` | 确认开机自启开启，或 WebUI 点「启动 rootd」，或 root 终端执行 `sh /data/adb/modules/dsh-go-rootd/bin/ctl start`；看 `ctl log 200` |
| WebUI 提示「未检测到 KernelSU WebUI 接口」 | 从 KernelSU 管理器 → 模块页打开，不要用普通浏览器 |
| 修改端口后 aroot 连不上 | 该版本会自动写 `aroot.conf`；确认 `/sdcard/Download/DSH-Go/aroot.conf` 可读，或手动 `AROOT_PORT=新端口`、重启 MCP 客户端（每次连接会重新读取配置） |
| 令牌文件读不到 | 令牌路径必须在 Ubuntu 可读挂载点（如 `/sdcard/...`）；确认文件存在且非空，必要时轮换令牌 |
| 启动失败 | `sh /data/adb/modules/dsh-go-rootd/bin/ctl log 200`，常见为端口占用或二进制缺少执行位（重启模块安装会由脚本 chmod 755） |
| 切到后台一段时间后 rootd 无响应 | 旧版问题：rootd 被 Android App Freezer 随启动它的 App 一起冻结。当前版本启动时会自行移入根 cgroup（日志可见 `rootd: cgroup ... -> 0::/`）；若仍遇到，查看 `/proc/$(cat /data/adb/dsh-go-rootd/rootd.pid)/cgroup`，确认不在 `/apps/...` 下 |
| MCP 无输出 | 手动运行 `node /sdcard/Download/DSH-Go/mcp/rootd-mcp.mjs`，检查 Node 版本 ≥ 18，且 stdout 不应被其他日志占用 |
| 卸载后残留 | `uninstall.sh` 会停止 rootd 并清理 `/data/adb/dsh-go-rootd` 与 sdcard 导出文件；Ubuntu 内 `/usr/local/bin/aroot` 可手动删除 |

---

## 贡献与支持

- 开发环境、检查命令、构建、真机验证与提交约定：[CONTRIBUTING.md](CONTRIBUTING.md)
- 漏洞私下报告渠道与范围：[SECURITY.md](SECURITY.md)
- 版本变更记录：[CHANGELOG.md](CHANGELOG.md)
- 仓库级开发与文档维护规范：[AGENTS.md](AGENTS.md)
- 项目架构与数据流：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- 中文标签体系与选择说明：[LABELS.md](LABELS.md)
- 项目愿景与方向：[VISION.md](VISION.md)
- 行为准则：[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- 第三方内容声明：[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
- Claude Code 指引：[CLAUDE.md](CLAUDE.md)
- 问题反馈请使用仓库的 Issue 表单（缺陷 / 新功能 / 问题咨询）；提交前请运行 `node tests/verify.mjs`，并同步更新相关文档。

---

## 许可

MIT License · Copyright (c) 2026 相安 <3199912548@qq.com>
