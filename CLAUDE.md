# CLAUDE.md

在本仓库工作的 AI 编码助手（Claude Code 等）的根规则；完整开发与文档规范见 [AGENTS.md](AGENTS.md)。

## 项目

- 仓库：<https://github.com/xiangan666/dsh-go-rootd>
- KernelSU 模块 `dsh-go-rootd`（arm64 Android）：`rootd` 守护进程 + KernelSU WebUI + MCP（16 个工具）+ Ubuntu `aroot` 客户端 + 使用技能包。
- 当前版本：`v1.1.1`；项目语言：简体中文。
- 先读 [README.md](README.md)、[CONTRIBUTING.md](CONTRIBUTING.md)、[LABELS.md](LABELS.md)，涉及架构时读 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 命令（仓库根目录）

```sh
node tests/verify.mjs                                   # 无设备校验（Node 18+）
sh build.sh                                             # 本机 arm64 静态编译并生成模块 zip
CC=aarch64-linux-gnu-gcc sh build.sh                    # 交叉编译（需 gcc-aarch64-linux-gnu、zip）
```

真机验证步骤见 [CONTRIBUTING.md](CONTRIBUTING.md)。回复中引用文件用仓库相对路径（如 `src/rootd.c:12`），不用绝对路径。

## 约定

- 提交信息：`type(scope): description`（`feat` / `fix` / `docs` / `test` / `ci` / `chore` 等）；一类改动聚焦一个目的。
- 标签体系与 Issue 表单：中文标签，见 [LABELS.md](LABELS.md)；Issue 用中文表单（缺陷 / 新功能 / 问题咨询）。
- 修改会改变读者操作、配置、接口或维护方式时，同次更新 README、CHANGELOG、技能说明与相关文档；运行 `node tests/verify.mjs` 并写明结果。
- `bin/rootd`、`bin/rootdcli` 是 `src/` 的静态 arm64 构建产物且**有意跟踪**；改 C 源码后重建并提交，不要手改二进制。
- 不安全内容不入库：令牌、密钥、私有日志、未脱敏截图。默认只向 DSH 全局安装 aroot 版技能，MCP 版按需（`ctl install-skills mcp`）。
- 项目文档默认简体中文；新增其它语言需用户确认。

## 注意

- `/sdcard` 为 noexec：构建需在 `/tmp` 暂存；不要直接执行或压缩仓库内文件来冒充测试。
- rootd 只监听 `127.0.0.1`，但命令具有完整 root 权限；不要把令牌或 MCP 配置暴露给不可信客户端。
- 已安装 GitHub CLI 并登录；可使用 `gh` 与 `git` 直接与仓库交互，不要打印令牌。
- 重大设置变更（分支保护规则集、仓库可见性、权限）需先获得用户确认。
