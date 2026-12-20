# context-lite

[简体中文](README.md) · **English** · [MIT](LICENSE)

Find failures in long logs and give Codex line numbers it can follow back to the source. Runs on Node.js 18+ with no third-party dependencies or API keys.

The test suite generates a 10,000-line log with an error in the middle. Here is an excerpt from the output of `node scripts/ctx.mjs log build.log` for that fixture.

```text
[log scanned=10000 suspect=2 shown=21 omitted=9979 clipped=0 bytes=268886->756 tokens~67222->189 saved~67033 (99.7%)]
…
5101 ERROR 订单校验失败
…
10000 Suite complete, 1 failed
```

This example keeps the failure, surrounding events and final count in 756 bytes, down from 268,886. Savings vary by input. Token counts are estimates. This test does not measure how well a model understands a project.

## Install

[Download the ZIP](https://github.com/8y5wzz88k6-hue/context-lite/archive/refs/heads/main.zip) and extract it. On Windows, double-click **install.cmd**. Alternatively, run these commands on Windows, macOS or Linux.

```sh
git clone https://github.com/8y5wzz88k6-hue/context-lite.git
cd context-lite
node install.mjs
```

The default installation copies the skill files and leaves global settings alone. Open a new Codex session and try this prompt.

> $context-lite Find the first failure in build.log. Give me the line number and a way to verify it.

New installations use `~/.agents/skills/context-lite`. If you already use `$CODEX_HOME/skills/context-lite`, the installer keeps that location. The default Codex home is `~/.codex`. To upgrade, update your source checkout and run `node install.mjs --upgrade`. Replaced skill files get uniquely named `.bak` copies alongside the originals. Add `--dry-run` to preview changes.

## Automatic output control

Run `node scripts/ctx.mjs auto build.log` from the repository root. Inputs up to 6,000 bytes pass through unchanged, with no extra statistics. Larger inputs follow these rules.

- Files ending in `.log` get a diagnostic summary. Other files, including source, configuration, documentation and patches, are paged in order. Use `log` explicitly for logs with other extensions.
- Omit the file name to read standard input. Three or more lines starting with levels such as INFO, WARN or ERROR trigger log selection. Other streams are paged. This heuristic can misclassify input, so use `read` on a file for code review.
- Log summaries prioritize likely causes, early warnings, first and last failures and the final lines. They also try to preserve the first change after three or more lines differing only in numbers. Follow line numbers back to the original to check for missing causes.

### Read a complete section

Locate a symbol with `find`, then read the definition, callers and tests. This example assumes the first page returned `next=102:37`. Substitute the cursor from your own output.

```sh
node scripts/ctx.mjs find src/app.ts handleLogin
node scripts/ctx.mjs read src/app.ts 80 165
node scripts/ctx.mjs read src/app.ts 102:37 165
```

`next` points to the first undisplayed position. Only lines too large for an empty page are split. Lines and columns start at one and columns count Unicode code points. Keep the original last line when resuming. Omit it to read through the end of the file. For `nextMatch=120`, pass 120 as the final argument to `find`. Search again if the file changes. Pages normalize line endings and strip terminal controls. Use the original for byte-level comparisons.

The CLI does not infer function boundaries or dependencies. Read through the end of the definition and check its callers and constraints before editing.

### Optional global limit

For large patch reviews or cross-file changes, prefer the default installation. The following optional budget applies to Codex tools across projects.

```sh
node install.mjs --auto
```

This installs the skill and adds `tool_output_token_limit = 2000` at the top of your Codex `config.toml` unless it finds an existing setting. Start a new session. Codex applies its own token budget to individual tool outputs stored in history, even when the skill is never invoked. This native limit can truncate details in the middle. It does not analyze errors, produce savings reports, change the model window or compress existing conversations.

To make the reading strategy a default, append the following line to your user-level `AGENTS.md`. If an active `AGENTS.override.md` exists, edit that file instead.

> Use $context-lite by default. Read small outputs directly. Start with relevant excerpts for large files and long logs, then check the original when evidence is incomplete.

**To undo the budget**, run `node install.mjs --disable-auto`. It only removes an unchanged header added by the installer. To uninstall the skill, also move its directory out of the skills folder and remove any instruction you added.

## CLI

Run from the repository root. Use `-` in place of a file to read UTF-8 standard input.

| Command | Behavior |
| --- | --- |
| `node scripts/ctx.mjs auto build.log` | Summarize only when the input exceeds the budget |
| `node scripts/ctx.mjs log build.log` | Always produce a numbered log report |
| `node scripts/ctx.mjs read SKILL.md 1 8` | Read lines 1 through 8, inclusive |
| `node scripts/ctx.mjs find app.log "ERROR" 100` | Search for a case-sensitive literal from line 100 |
| `node scripts/ctx.mjs run git status --short` | Forward the exit code and mark stderr lines with `!` |
| `node scripts/ctx.mjs --bytes 12000 --no-stats log build.log` | Set a budget from 512 to 65,536 bytes and hide savings statistics |

### Reading the report

- `bytes` compares input and output sizes, including line numbers and the report itself. For `read` and `find`, the input covers only the scanned range, counting one LF per line.
- `tokens~` estimates each count by dividing bytes by four and rounding up. `saved~` is the difference. Negative values show formatting overhead. Actual tokenization can differ substantially for code and multilingual text. These figures are unsuitable for billing.
- `omitted` counts skipped lines and `clipped` counts shortened lines. Keyword matching can miss real failures and flag harmless messages. Check original output before approving patches or declaring a test successful.

`run` executes a program with your permissions, without a shell or interactive input. Run only trusted commands. Output streams are merged in arrival order. A pipeline cannot recover the upstream exit code. Check for sensitive information before sharing output. The script does not redact secrets.

## Verify locally

```sh
node tests/ctx.test.mjs
node tests/install.test.mjs
```

Installer tests use a temporary home directory. See the Codex documentation for [skills](https://learn.chatgpt.com/docs/build-skills), [global instructions](https://learn.chatgpt.com/docs/agent-configuration/agents-md) and [tool output budgets](https://developers.openai.com/codex/config-reference/#tool_output_token_limit).
