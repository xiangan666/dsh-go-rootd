# 贡献指南

本仓库是 KernelSU 模块 `dsh-go-rootd` 的源码与文档。适用范围与限制见 [README](README.md)，开发规范见 [AGENTS.md](AGENTS.md)。

## 报告问题

- **缺陷**：使用 [缺陷表单](.github/ISSUE_TEMPLATE/bug_report.yml)，写明模块版本、Android / KernelSU / DSH Go 版本、复现步骤、预期与实际结果，以及脱敏后的日志（`sh /data/adb/modules/dsh-go-rootd/bin/ctl log 200`）。
- **功能请求**：使用 [功能表单](.github/ISSUE_TEMPLATE/feature_request.yml)，说明使用场景、期望行为和验收条件。
- **问题咨询**：使用 [问题表单](.github/ISSUE_TEMPLATE/question.yml)，说明问题与上下文。
- **安全问题**：不要开公开 issue，按 [SECURITY.md](SECURITY.md) 私下报告。
- 任何日志、截图和文本里都不要带令牌（`/sdcard/Download/DSH-Go/rootd.token`）、密钥和个人信息。

## 开发环境

- Ubuntu / Linux，`gcc`（可以直接静态编译 arm64，或使用 `CC=aarch64-linux-gnu-gcc` 交叉编译）、`zip`、`sh`、`node` 18+。
- WebUI 与 MCP 不需要 Android 设备即可做静态与协议检查；真机验证需要 arm64 Android + KernelSU。

## 本地检查与构建

在仓库根目录执行：

```sh
node tests/verify.mjs
sh build.sh
```

- `tests/verify.mjs`：检查必需文件、`module.prop`、Shell/JS 语法、技能 frontmatter、WebUI 元素 id、MCP 工具清单与握手、`ctl export-skills` / `install-skills` 的版本行为、README 相对链接。无需设备。
- `sh build.sh`：静态编译 `src/rootd.c`、`src/rootdcli.c`，暂存到 `/tmp`（仓库位于 noexec 的 `/sdcard` 时必需），生成 `dist/dsh-go-rootd-<version>.zip`。
- `bin/rootd`、`bin/rootdcli` 是 `src/` 的静态 arm64 构建产物，**有意随仓库提交**，方便直接构建模块 zip。修改 C 源码后请运行 `sh build.sh` 重新生成并一并提交；不要手改二进制。`dist/` 被忽略，不作为源码提交。

## 真机验证（可选）

1. 把 `dist/dsh-go-rootd-<version>.zip` 复制到手机，通过 KernelSU 管理器安装并**重启一次**（KernelSU 会先写入 `modules_update`）。
2. 验证通道：
   ```sh
   aroot 'id'
   # 期望 uid=0(root) ... context=u:r:ksu:s0
   aroot 'sh /data/adb/modules/dsh-go-rootd/bin/ctl selftest'
   # 期望 {"ok":true,"output":"rootd-ok",...}
   ```
3. 验证 MCP：用 `node /sdcard/Download/DSH-Go/mcp/rootd-mcp.mjs` 完成 `initialize` → `tools/list`（16 个工具）→ `tools/call`。
4. WebUI：KernelSU 管理器 → 模块 → DSH Go Root 通道 → 打开，检查概览、终端、日志、设置。

## 文档

凡是会改变读者操作、判断或维护方式的变更，都在同一次提交里更新受影响的文档：

- 安装、环境、配置、命令/参数/退出码、MCP 工具、WebUI 入口：更新 [README.md](README.md)，必要时同步 [skills/](skills/) 中的技能说明。
- 开发流程、测试命令、CI 或发布方式：更新本文件和 [README](README.md)。
- 用户可观察的变化：在 [CHANGELOG.md](CHANGELOG.md) 的 `Unreleased` 记录；发行时移到对应版本。

## 行为准则与标签

- 参与讨论与提交前请遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。
- 标签体系与选择规则见 [LABELS.md](LABELS.md)；Issue 表单会自动附带对应类型标签（`🐛 缺陷` / `✨ 新功能` / `❓ 问题`）。

## 提交与 PR

- 提交信息使用约定式前缀，例如 `feat(webui): ...`、`fix(rootd): ...`、`docs: ...`、`test: ...`、`ci: ...`、`chore: ...`。
- 每个 PR 聚焦一个可解释的目的，代码、测试与文档尽量一起交付；填写 [PR 模板](.github/PULL_REQUEST_TEMPLATE.md) 中的行为差异、验证、文档影响与兼容风险。
- 不要把令牌、密钥、`.env`、私有日志或构建输出提交进仓库。

## CI

`.github/workflows/build.yml` 包含三个作业：

- `checks`：Node 20 + `node tests/verify.mjs`。
- `build`：安装 `gcc-aarch64-linux-gnu` 与 `zip`，执行 `CC=aarch64-linux-gnu-gcc sh build.sh`，上传模块 zip 产物。
- `release`：仅 `v*` 标签触发，拥有 `contents: write` 权限，用 `gh release` 创建/上传 Release 附件；其他作业只读。
