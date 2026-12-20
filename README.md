# context-lite

A dependency-free Codex skill and Node.js CLI for reading large files and noisy logs in small, numbered excerpts.

让 Codex 先看相关片段，再根据行号回查原文。适合排查测试失败、阅读大文件和控制命令输出。脚本默认每次最多返回 6,000 个 UTF-8 字节，可按需调整。它不会改变模型的上下文窗口，也不会自动拦截所有命令。

## 快速体验

需要 Git 和 Node.js 18 或更高版本，推荐使用仍受支持的 LTS 版本。无需 npm 安装或 API 密钥。

```sh
git clone https://github.com/8y5wzz88k6-hue/context-lite.git
cd context-lite
node scripts/ctx.mjs find SKILL.md "name: context-lite"
```

输出包含命中行和相邻两行。首行会报告扫描、命中、显示、省略和截短的行数。

```text
[find scanned=21 matches=1 shown=4 omitted=17 clipped=0]
1 ---
2 name: context-lite
3 description: 为长任务、大仓库排查、长日志和大量搜索结果节省上下文。用户提到省 token、精简上下文或上下文快满时使用。
4 ---
```

## 安装到 Codex

在仓库根目录执行与你的系统对应的一组命令。仅复制技能所需的三个文件。如果已在其他目录安装同名技能，请保留一份，避免重复显示。

**Windows PowerShell**

```powershell
$dest = Join-Path $HOME '.agents/skills/context-lite'
if (Test-Path -LiteralPath $dest) { throw '目标已存在，请先检查已有版本。' }
New-Item -ItemType Directory -Path $dest -ErrorAction Stop | Out-Null
Copy-Item -LiteralPath 'SKILL.md','agents','scripts' -Destination $dest -Recurse
```

**macOS / Linux**

```sh
dest="$HOME/.agents/skills/context-lite"
mkdir -p "$HOME/.agents/skills" && mkdir "$dest" && cp -R SKILL.md agents scripts "$dest/"
```

新开一个 Codex 会话，试试这句话。

> $context-lite 帮我定位这次测试失败的原因，保留报错行和退出码。

想在所有项目中默认使用，可以把下面这句话追加到 Codex 用户目录的 `AGENTS.md`，保留已有内容。默认路径为 `~/.codex/AGENTS.md`。如果已有生效的 `AGENTS.override.md`，请编辑该文件。

> 默认使用 $context-lite。小任务直接处理，大文件和长日志先看相关片段，证据不足时回查原文。

卸载时移除自己添加的这条指令，并移走安装目录中的 `context-lite` 文件夹。详见 [Codex 技能文档](https://learn.chatgpt.com/docs/build-skills) 和 [全局指令说明](https://learn.chatgpt.com/docs/agent-configuration/agents-md)。

## 独立使用命令行

在仓库根目录运行。文件参数支持 `-`，表示从标准输入读取 UTF-8 文本。

| 命令 | 用途 |
| --- | --- |
| `node scripts/ctx.mjs read SKILL.md 1 8` | 读取第 1 至 8 行，含首尾 |
| `node scripts/ctx.mjs find app.log "ERROR" 100` | 从第 100 行开始按字面量查找，区分大小写 |
| `node scripts/ctx.mjs log build.log` | 优先保留疑似错误和末尾摘要 |
| `node scripts/ctx.mjs run git status --short` | 执行本机程序并传递退出码，行号后的 `!` 表示标准错误 |
| `node scripts/ctx.mjs --bytes 12000 log build.log` | 调整输出预算，可选 512 至 65,536 字节 |

### 使用边界

- `omitted` 表示省略的行数，`clipped` 表示显示时被截短的行数。单行也有长度限制。字节数与模型 token 数并不等价。
- 日志用关键词筛选，可能误报或漏报。审查补丁、确认测试结果或查看超长行时，请核对原文。管道模式无法获知上游进程退出码。
- `run` 直接执行指定程序，使用当前用户的权限，不启动 shell，也不提供交互式输入。只运行你信任的命令。标准输出和标准错误按接收顺序合并，跨流顺序可能与原程序不同。
- 脚本不会自动脱敏。把输出发给模型或分享给他人前，请检查是否含有密钥或个人信息。

## 验证

```sh
node tests/ctx.test.mjs
```

测试会生成 10,000 行模拟日志，检查中间的中文错误、末尾失败统计、字节上限、长行截断和子进程退出码等。该样例的原始输入为 268,886 字节，摘要为 514 字节。不同日志的结果会有差异。

## License

[MIT](LICENSE)
