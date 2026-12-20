#!/usr/bin/env node
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';

const usage = [
  'node ctx.mjs [--bytes 6000] [--no-stats] auto [FILE|-]',
  'node ctx.mjs [--bytes 6000] read FILE FIRST[:COLUMN] [LAST]',
  'node ctx.mjs [--bytes 6000] find FILE LITERAL [FIRST]',
  'node ctx.mjs [--bytes 6000] log FILE',
  'node ctx.mjs [--bytes 6000] run EXE [ARG ...]',
  'FILE may be - for UTF-8 stdin. Ranges are 1-based and inclusive.',
  'Resume read at next=LINE[:COLUMN] with the same LAST. Columns count Unicode code points.',
  'Auto pages large files in order except .log files and recognizable log streams.',
  'Use --no-stats before any mode to omit estimates. Approximate tokens = ceil(UTF-8 bytes / 4).'
].join('\n');
const size = Buffer.byteLength;
const problem = /\b(?:errors?|fatal|fail(?:ed|ures?)?|panic|traceback|assertionerror|exception|[a-z]+error|[a-z]+exception|not ok)\b|错误|异常|失败|崩溃/i;
const cause = /\b(?:caused by|root cause|permission denied|access denied|not found|no such file|out of memory|refused|timed? out|ENOSPC|ENOENT|EACCES|ECONNREFUSED)\b|根因|原因|拒绝访问|找不到|超时|空间不足/i;
const warning = /\bwarn(?:ing)?\b|警告/i;
const logPrefix = /^\s*\[?(?:TRACE|DEBUG|INFO|WARN(?:ING)?|ERROR|FATAL)\b/i;
const args = process.argv.slice(2);
let limit = 6000;
let stats = true;

// Include the report itself in the output cost. Resolve changes in digit widths
// by iterating on the final byte count. Negative savings show formatting overhead.
function report(header, body, inputBytes) {
  const plain = header + ']\n' + body;
  if (!stats) return plain;
  const before = Math.ceil(inputBytes / 4);
  const base = size(plain);
  let bytes = base;
  for (;;) {
    const after = Math.ceil(bytes / 4);
    const delta = before - after;
    const percent = before ? ' (' + (100 * delta / before).toFixed(1) + '%)' : '';
    const info = ' bytes=' + inputBytes + '->' + bytes + ' tokens~' + before + '->' +
      after + ' saved~' + delta + percent;
    // A shorter delta may cost one digit less. Keep that space to stabilize the count.
    if (base + info.length <= bytes) return header + info.padEnd(bytes - base) + ']\n' + body;
    bytes = base + info.length;
  }
}
function number(s) {
  if (!/^[1-9]\d*$/.test(s) || !Number.isSafeInteger(+s)) throw Error(usage);
  return +s;
}

// Prefer complete consecutive lines. Split only a line larger than an empty page.
function pageBuilder(budget) {
  const page = { text: '', shown: 0, clipped: 0, next: '' };
  let left = budget;
  page.add = (line, lineNo, channel, column) => {
    if (page.next) return;
    const prefix = lineNo + (column > 1 ? ':' + column : '') + channel + ' ';
    const cost = size(prefix) + size(line) + 1;
    if (cost <= left) {
      page.text += prefix + line + '\n';
      left -= cost;
      page.shown++;
    } else if (page.shown) {
      page.next = String(lineNo);
    } else {
      let end = 0;
      left -= size(prefix) + 1;
      for (const ch of line) {
        left -= size(ch);
        if (left < 0) break;
        end += ch.length;
        column++;
      }
      page.text = prefix + line.slice(0, end) + '\n';
      page.shown = page.clipped = 1;
      page.next = lineNo + ':' + column;
    }
  };
  return page;
}

function fromColumn(line, column) {
  if (column === 1) return line;
  let offset = 0, current = 1;
  for (const ch of line) {
    if (current++ === column) return line.slice(offset);
    offset += ch.length;
  }
  throw Error('Column is outside the selected line.');
}

// Keep the match visible even on a minified line. Slice by code point.
function preview(line, offset) {
  const width = Math.min(480, Math.floor((limit - 200) / 4));
  if (line.length <= width) return line;
  let start = Math.max(0, offset - Math.floor(width / 4));
  if (/[\uDC00-\uDFFF]/.test(line[start])) start--;
  let end = Math.min(start + width, line.length);
  if (/[\uD800-\uDBFF]/.test(line[end - 1])) end--;
  return (start ? '…' : '') + line.slice(start, end) + (end < line.length ? '…' : '');
}

async function main() {
  if (args[0] === '--help') return console.log(usage);
  while (args[0] === '--bytes' || args[0] === '--no-stats') {
    if (args[0] === '--no-stats') {
      args.shift();
      stats = false;
      continue;
    }
    args.shift();
    const requested = number(args.shift());
    if (requested < 512 || requested > 65536) throw Error('Use 512 to 65536 bytes.');
    limit = requested;
  }
  if (args[0] === 'auto' && args.length === 1) args.push('-');
  const [mode, file, a, b] = args;
  const log = mode === 'log' || mode === 'run' || mode === 'auto';
  const read = mode === 'read';
  if (!file || !(mode === 'run' || (log && args.length === 2) ||
    (mode === 'find' && a && args.length <= 4) ||
    (read && a && /^\d+(?::\d+)?$/.test(a) && args.length <= 4)))
    throw Error(usage);
  const [start, column = 1] = read ? a.split(':').map(number) : [1];
  const first = mode === 'find' && b !== undefined ? number(b) : start;
  const last = read && b !== undefined ? number(b) : Infinity;
  if (last < first) throw Error(usage);

  let n = 0, hits = 0, through = 0, clipped = 0, inputBytes = 0;
  const original = [];
  const budget = limit - (stats ? 228 : 160);
  const page = pageBuilder(budget);
  const primary = [], context = [], tail = [], prior = [];
  let primarySize = 0, contextSize = 0, logLines = 0;
  const changes = [];
  let shape, repeats = 0, changeSize = 0;
  let firstCause, lastCause, firstWarning, lastWarning, firstProblem, lastProblem, nextMatch;
  let firstStderr, lastStderr;
  const namedDocument = mode === 'auto' && file !== '-' && !/\.log$/i.test(file);
  const seen = new Set();
  function keepContext(row) {
    if (contextSize >= limit) return;
    context.push(row);
    contextSize += size(row.text);
  }
  function accept(raw, channel) {
    n++;
    if (n < first) return;
    const col = n === first ? column : 1;
    const line = fromColumn(stripVTControlCharacters(raw).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ''), col);
    if (!log) inputBytes += size(col > 1 ? line : raw) + 1;
    if (mode !== 'find') page.add(line, n, channel, col);
    if (read || namedDocument) return;
    if (log && logPrefix.test(line)) logLines++;
    const why = log ? line.search(cause) : -1;
    const warn = log ? line.search(warning) : -1;
    const error = log ? line.search(problem) : -1;
    const at = log ? (why >= 0 ? why : error >= 0 ? error : warn) : line.indexOf(a);
    const short = preview(line, Math.max(0, at));
    const row = { n, text: n + channel + ' ' + short + '\n', cut: line !== short };
    if (log) {
      // Keep the first change after repetitive progress output. It may explain
      // a later failure without containing a severity label or error keyword.
      const pattern = channel + short.replace(/\d+/g, '#');
      if (pattern !== shape) {
        if (repeats >= 3 && changeSize < limit) {
          changes.push(row);
          changeSize += size(row.text);
        }
        shape = pattern;
        repeats = 0;
      }
      repeats++;
      if (why >= 0) { firstCause ??= row; lastCause = row; }
      if (warn >= 0) { firstWarning ??= row; lastWarning = row; }
      if (error >= 0) { firstProblem ??= row; lastProblem = row; }
      if (channel) { firstStderr ??= row; lastStderr = row; }
      tail.push(row);
      if (tail.length > 8) tail.shift();
      if (n <= 2) keepContext(row);
    }
    if (n <= through) keepContext(row);
    if (at >= 0) {
      hits++;
      if (!log || !seen.has(short)) {
        if (log && seen.size < 512) seen.add(short);
        if (primarySize < limit) {
          primary.push(row);
          primarySize += size(row.text);
        } else if (!log) nextMatch ??= n;
        for (const prev of prior) keepContext(prev);
        through = n + (log ? 5 : 2);
      }
    }
    prior.push(row);
    if (prior.length > (log ? 5 : 2)) prior.shift();
  }
  async function consume(input, channel) {
    if (log) input.on('data', chunk => {
      inputBytes += chunk.length;
      if (mode === 'auto' && inputBytes <= limit) original.push(Buffer.from(chunk));
    });
    const lines = createInterface({ input, crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        accept(line, channel);
        if (n >= last) break;
      }
    } finally {
      lines.close();
      if (input !== process.stdin) input.destroy();
    }
  }
  let status = '';
  if (mode === 'run') {
    const child = spawn(file, args.slice(2), { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    const done = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
    const [{ code, signal }] = await Promise.all([
      done, consume(child.stdout, ''), consume(child.stderr, '!')
    ]);
    process.exitCode = code ?? 1;
    status = ' exit=' + (signal ?? code) + ' (!stderr)';
  } else {
    await consume(file === '-' ? process.stdin : createReadStream(file), '');
  }
  if (mode === 'auto' && inputBytes <= limit) {
    process.stdout.write(Buffer.concat(original));
    return;
  }

  const count = Math.max(0, n - first + 1);
  const autoPage = namedDocument || (mode === 'auto' && file === '-' && logLines < 3);
  const header = '[' + mode + status + ' scanned=' + count;
  if (read || autoPage || (log && !page.next)) {
    const info = log && !autoPage ? ' suspect=' + hits : '';
    const cursor = page.next ? ' next=' + page.next : '';
    const details = ' shown=' + page.shown + ' omitted=' + (count - page.shown) + ' clipped=' + page.clipped;
    process.stdout.write(report(header + info + details + cursor, page.text, inputBytes));
    return;
  }

  // Reserve evidence from both ends of the failure chain before spending
  // remaining space on repeated diagnostics. Restore input order for display.
  const output = new Map();
  let room = budget;
  function include(row) {
    if (!row || output.has(row.n)) return true;
    if (size(row.text) > room) return false;
    room -= size(row.text);
    output.set(row.n, row.text);
    if (row.cut) clipped++;
    return true;
  }
  if (log) {
    for (const row of [firstCause, firstProblem, lastCause, lastProblem, firstStderr,
      lastStderr, tail.at(-1), firstWarning, lastWarning]) include(row);
    for (const row of tail.reverse().slice(0, 3)) include(row);
    for (const row of changes) {
      if (room < budget / 2) break;
      include(row);
    }
  }
  for (const row of primary) {
    if (!include(row) && !log) {
      nextMatch = row.n;
      break;
    }
  }
  for (const row of tail) include(row);
  for (const row of context) {
    if (!nextMatch || row.n < nextMatch) include(row);
  }
  const shown = [...output.keys()].sort((x, y) => x - y);
  const info = (log ? ' suspect=' : ' matches=') + hits;
  const details = info + (nextMatch ? ' nextMatch=' + nextMatch : '') +
    ' shown=' + shown.length + ' omitted=' + (count - shown.length) + ' clipped=' + clipped;
  process.stdout.write(report(header + details, shown.map(i => output.get(i)).join(''), inputBytes));
}

main().catch(error => {
  process.exitCode = 2;
  process.stderr.write('ctx: ' + preview(error.message, 0) + '\n');
});
