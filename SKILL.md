---
name: context-lite
description: 为长任务、大仓库排查、长日志和大量搜索结果节省上下文。用户提到省 token、精简上下文或上下文快满时使用。
---

先定位，再读片段。优先复用已核实的路径、行号和结论。用 rg -l、git diff --stat 等缩小范围，跳过无关构建产物。小输出直接读。大输出在进入对话前截取，工具支持时先设 max_output_tokens 约 1500，按证据需要扩大。

用本技能目录下 scripts/ctx.mjs（Node 18+）。以下 PowerShell 示例按需使用。旧安装可能在 ~/.codex/skills，请使用实际技能路径。

~~~powershell
$ctx = "$HOME/.agents/skills/context-lite/scripts/ctx.mjs"
node $ctx find src/app.ts 'handleLogin'
node $ctx read src/app.ts 80 125
node $ctx auto build.log
node $ctx run git diff -- src/app.ts
~~~

- find 按字面量查找，附加起始行可翻页。read 行号从 1 开始，含末行。auto 原样返回预算内文本，超限时优先显示疑似错误和结尾。log 始终生成摘要。文件参数可用 - 读 UTF-8 管道，管道只反映过滤器状态。
- tokens~ 和 saved~ 按每 4 字节约 1 token 估算，包含摘要开销，非计费数据。用 --no-stats 隐藏。
- run 仅运行已获授权的原生可执行文件，无 shell，合并摘要并传递退出码。需 shell、交互或完整原始输出时用原工具。不要用包装器绕过审批。
- 每次摘要默认最多 6000 UTF-8 字节，可在模式前加 --bytes 12000。省略标记代表证据不完整，按行号继续读或用原工具核实。别用摘要判断无错误、替代完整补丁审查或截断必要交付物。
- 长任务只保留目标、约束、关键决定、改动位置、验证和下一步。需要交接时复用已有项目记忆，避免另建记录。不要回贴原始长日志或密钥。
