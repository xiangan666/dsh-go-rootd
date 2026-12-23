# 变更记录

本项目使用手写变更记录，版本号遵循语义化版本。每条说明谁受影响、可见结果和需要执行的动作。

## [Unreleased]

- 仓库表面规范化（不影响模块运行）：中文化并扩展标签体系（26 个：类型、优先级、状态与处理结果、影响范围、模块、安全）、Issue 表单（新增问题咨询表单与 `config.yml`，表单自动带上类型标签）、`CODEOWNERS`、`CODE_OF_CONDUCT.md`、`LABELS.md`、`VISION.md`、`docs/ARCHITECTURE.md`、`CLAUDE.md`、`THIRD_PARTY_NOTICES.md`、README 徽章与文档入口；`SECURITY.md` 增加 GitHub 私密安全公告入口。

## [1.1.1] - 2026-12-23

### 变更

- **行为变化**：`ctl install-skills` 默认只安装 aroot 版（`edition=aroot`），MCP 版改为按需安装（`install-skills mcp` 或 `all`）；WebUI 的安装按钮改为「安装 aroot 版到 DSH 技能目录」，状态 JSON 的 `skills_installed` 只检查 aroot 版；MCP 工具 `rootd_install_skills` 新增 `edition` 参数。之前安装过 MCP 版技能且不需要的用户可删除 `/root/.dsh/skills/dsh-go-rootd-mcp/`。
- 更新 aroot / MCP 技能说明，补充在 DSH Go 中使用 `/dsh-go-rootd-aroot`、`/dsh-go-rootd-mcp` 调用的方法；同步模块内技能副本与 sdcard 导出包。
- 版本号 `v1.1.1`（versionCode 10101）。

### 仓库维护

- 不影响模块运行：新增 `tests/verify.mjs` 自动校验、CI 的 `checks` / `build` / `release` 作业、[CONTRIBUTING.md](CONTRIBUTING.md)、[SECURITY.md](SECURITY.md)、`.github/` 下的 Issue/PR 模板与仓库级 [AGENTS.md](AGENTS.md) 规范；README 补充适用范围、测试与贡献入口。
- CI 的 `release` 作业仅在 `v*` 标签触发时运行，并使用独立的 `contents: write` 权限。

## [1.1.0] - 2026-12-23

### 新增

- 内置两份「使用本模块」AI 技能包：`dsh-go-rootd-aroot`（aroot 客户端用法）与 `dsh-go-rootd-mcp`（MCP 工具用法）；WebUI 概览页「AI 技能包」卡片可下载到 `/sdcard/Download/DSH-Go/skills/`，并可将技能一键安装到 DSH 全局技能目录。
- 新增 `ctl export-skills [aroot|mcp|all]`、`ctl install-skills [aroot|mcp|all]`；状态 JSON 增加 `skills_dir`、`skills_exported`、`skills_installed`。
- MCP 新增 `rootd_export_skills`、`rootd_install_skills` 工具（共 16 个）；MCP 服务版本 1.1.0。
- 版本号 `v1.1.0`（versionCode 10100）。

### 修复

- 修复 `rootd` 被 Android App Freezer 随启动 App 的 cgroup 冻结后无响应的问题：启动时把自身移入根 cgroup（`/sys/fs/cgroup/cgroup.procs`），`ctl` 启动后兜底迁移一次。
- 修复命令退出码始终为 0 的回收问题（不再忽略 `SIGCHLD`，并在主循环回收 worker）。
- 修复 `ctl` 把 `rootdw` worker 误判为守护进程导致重启失败的问题。
- 修复技能安装后被 root 属主 700 目录挡住、DSH Go 无法读取的问题：`install-skills` 自动 `chown` 为 DSH Go 应用 UID。

## [1.0.0] - 2026-12-23

### 新增

- 首个公开版本：KernelSU 模块 `dsh-go-rootd`，包含根通道守护进程 `rootd` v2（仅本机回环、令牌鉴权、并发 worker、最长 1 小时超时、每流 2 MiB 输出上限与截断标记、命令历史）、KernelSU WebUI（概览 / 终端 / 日志 / 设置、明暗主题）、MCP stdio 服务（14 个工具）、Ubuntu `aroot` 2.0 客户端、安装 / 自启 / 卸载脚本与 GitHub Actions 构建。
