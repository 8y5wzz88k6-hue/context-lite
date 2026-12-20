# context-lite

**简体中文** · [English](README.en.md) · [MIT](LICENSE)

让 Codex 从长日志里找到报错，按行号回到原文。只需 Node.js 18+，没有第三方依赖，无需 API 密钥。

例如，测试脚本生成了一万行日志，在中间插入一条中文报错。运行 `node scripts/ctx.mjs log build.log` 时会看到这样的摘要（节选）。

```text
[log scanned=10000 suspect=2 shown=21 omitted=9979 clipped=0 bytes=268886->756 tokens~67222->189 saved~67033 (99.7%)]
…
5101 ERROR 订单校验失败
…
10000 Suite complete, 1 failed
```

该样例保留了错误、附近的执行记录和末尾统计，输出从 268,886 字节降到 756 字节。实际效果取决于输入，Token 数仅供估算。这个测试没有衡量模型对项目的理解能力。

## 安装

[下载 ZIP](https://github.com/8y5wzz88k6-hue/context-lite/archive/refs/heads/main.zip) 并解压。Windows 用户可以双击 **install.cmd**。也可以在 Windows、macOS 或 Linux 终端中运行以下命令。

```sh
git clone https://github.com/8y5wzz88k6-hue/context-lite.git
cd context-lite
node install.mjs
```

安装器只复制技能文件，默认不修改全局配置。新开一个 Codex 会话试试。

> $context-lite 从 build.log 找出最早的失败原因，给出行号和验证步骤。

默认安装在 `~/.agents/skills/context-lite`。旧版已装在 `$CODEX_HOME/skills/context-lite` 时会继续使用原位置。`CODEX_HOME` 默认为 `~/.codex`。升级时先更新源码，再执行 `node install.mjs --upgrade`。有变化的文件会在原目录保留带随机后缀的 `.bak` 备份。可加 `--dry-run` 预览。

## 自动控制输出

**先选对读取方式**。运行 `node scripts/ctx.mjs auto build.log`。不超过 6,000 字节时原样输出，不附加统计。超出预算时按输入类型处理。

- `.log` 文件按线索提取摘要。其他文件（包括源码、配置、文档和补丁）从头连续分页。对其他扩展名的日志可显式使用 `log`。
- 省略文件名时读取标准输入。至少三行以 INFO、WARN、ERROR 等级别开头时按日志处理，否则连续分页。管道可能误判，审查代码时请用 `read` 读取文件。
- 日志优先保留疑似原因、早期警告、首尾错误和结尾统计。连续三行以上只有数字变化时，也会尝试保留随后的第一条变化。摘要无法保证覆盖所有前因，需沿行号回查。

### 读完整段代码

先用 `find` 定位符号，再用 `read` 查看相关定义、调用方和测试。下面假设第一段输出含有 `next=102:37`，实际使用时复制自己的续读位置。

```sh
node scripts/ctx.mjs find src/app.ts handleLogin
node scripts/ctx.mjs read src/app.ts 80 165
node scripts/ctx.mjs read src/app.ts 102:37 165
```

`next` 指向第一处未显示的内容。优先保留整行，只有单行比整页还长时才拆行。行和列都从 1 开始，列按 Unicode 码点计数。续读时沿用原末行，省略末行则读到文件末尾。若是 `nextMatch=120`，把 120 作为 `find` 的最后一个参数。文件变化后应重新定位。分页会规范化换行并清理终端控制符。需要逐字节核对时直接读原文件。

工具不会自动推断函数边界或跨文件依赖。修改前应读到完整定义结束，再检查相关调用和约束。

### 可选的全局上限

经常审查大补丁或跨文件调用时，建议保留默认安装方式。以下选项会影响所有项目。

```sh
node install.mjs --auto
```

这条命令安装技能，并在用户的 `config.toml` 顶部加入 `tool_output_token_limit = 2000`。已有同名设置时保留原值。新会话中，Codex 会对写入历史的单次工具输出应用原生 Token 预算，无需主动调用技能。原生限制可能截断中间信息，不会分析错误或生成统计。它不改变模型窗口，也不压缩已有对话。

要默认采用按需读取的工作方式，可在用户级 `AGENTS.md` 中追加下面这句，保留已有内容。如果已有生效的 `AGENTS.override.md`，请编辑该文件。

> 默认使用 $context-lite。小任务直接处理，大文件和长日志先看相关片段，证据不足时回查原文。

**撤销限制**。运行 `node install.mjs --disable-auto`，只会移除安装器添加且未被修改的文件头。卸载技能时再移走安装目录，并移除自己添加的默认指令。

## 命令行

在仓库根目录运行。文件参数可以写成 `-` 来读取 UTF-8 标准输入。

| 命令 | 用途 |
| --- | --- |
| `node scripts/ctx.mjs auto build.log` | 仅在超出预算时生成摘要 |
| `node scripts/ctx.mjs log build.log` | 始终生成日志摘要和统计 |
| `node scripts/ctx.mjs read SKILL.md 1 8` | 读取第 1 至 8 行，含首尾 |
| `node scripts/ctx.mjs find app.log "ERROR" 100` | 从第 100 行按字面量查找，区分大小写 |
| `node scripts/ctx.mjs run git status --short` | 执行程序，传递退出码，行号后的 `!` 表示标准错误 |
| `node scripts/ctx.mjs --bytes 12000 --no-stats log build.log` | 调整预算并隐藏节省统计，范围为 512 至 65,536 字节 |

### 如何读统计

- `bytes` 显示处理前后的字节数，输出计入行号和统计本身。`read` 和 `find` 仅计算实际扫描范围，每行按一个 LF 换行符计算。
- `tokens~` 将两端字节数分别除以 4 并向上取整。`saved~` 是两者的差，负数说明格式化增加了开销。中文、代码等内容的实际分词可能有明显差异。这不是模型的计费数据。
- `omitted` 和 `clipped` 分别表示省略的行数和被截短的行数。关键词可能误报或漏报。审查补丁、确认测试结果时请核对原文。

`run` 使用当前用户权限直接执行程序，不启动 shell，不支持交互输入。只运行可信命令。两个输出流按接收顺序合并。管道模式无法恢复上游命令退出码。脚本不自动脱敏，分享前请检查敏感内容。

## 本地验证

```sh
node tests/ctx.test.mjs
node tests/install.test.mjs
```

安装测试使用独立临时目录。参考 [Codex 技能](https://learn.chatgpt.com/docs/build-skills)、[全局指令](https://learn.chatgpt.com/docs/agent-configuration/agents-md) 和 [工具输出预算](https://developers.openai.com/codex/config-reference/#tool_output_token_limit)。
