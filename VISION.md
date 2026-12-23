# dsh-go-rootd 愿景

dsh-go-rootd 为 Android 上的 DSH Go 用户与 AI 客户端提供**免确认、仅本机回环、令牌鉴权**的 root 命令与管理通道。

它起源于在手机 Ubuntu（proot）与 Android 系统之间传递 root 命令、同时避免逐条确认干扰的需求，目标是在不绕过 KernelSU 授权模型的前提下，给本机 AI 与自动化一个可靠的工具通道。

## 指导原则

- **安全默认**：只监听 `127.0.0.1`，令牌鉴权，允许随时轮换；令牌与配置可改到更合适的位置。
- **可观测**：运行状态、日志、命令历史、自检都可在 WebUI / MCP / 命令行查询。
- **统一能力**：WebUI、MCP 与 aroot 共用同一套 rootd 与 ctl 能力，不出现某一端少功能。
- **文档与行为同步**：改变操作、配置、接口的提交同时更新说明、测试与变更记录。
- **小步发布**：自动化校验、构建与发布，失败可回退。

## 当前状态

- 已发布 `v1.1.1`：rootd v2、KernelSU WebUI、16 个 MCP 工具、Ubuntu aroot 2.0、两份使用技能包（DSH 全局默认安装 aroot 版）。
- 仓库具备无设备校验、arm64 交叉构建与基于标签的自动发布。
- 已完成仓库规范化：中文标签体系、Issue 表单、CODEOWNERS、行为准则、架构与标签文档、Claude 指引。

## 方向

优先：

- 把安装、排障、配置和 MCP 接入写成可复验流程，并在新版本发布时保持可操作。
- 继续收紧默认安全边界（令牌存放、下载产物、权限属主）。

下一步：

- 按维护者确认后启用分支保护规则集与更完整的自动化检查。
- 丰富技能包与示例，减少使用者手动步骤。

## 贡献规则

- 一次 PR 对应一个 issue 或主题；提交信息使用 `type(scope): description`（见 [CONTRIBUTING.md](CONTRIBUTING.md)）。
- 行为准则见 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)；安全问题按 [SECURITY.md](SECURITY.md) 私下报告。
