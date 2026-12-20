#!/usr/bin/env node
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';

const usage = [
  'node ctx.mjs [--bytes 6000] [--no-stats] auto [FILE|-]',
  'node ctx.mjs [--bytes 6000] read FILE FIRST LAST',
  'node ctx.mjs [--bytes 6000] find FILE LITERAL [FIRST]',
  'node ctx.mjs [--bytes 6000] log FILE',
  'node ctx.mjs [--bytes 6000] run EXE [ARG ...]',
  'FILE may be - for UTF-8 stdin. Ranges are 1-based and inclusive.',
  'Use --no-stats before any mode to omit estimates. Approximate tokens = ceil(UTF-8 bytes / 4).'
].join('\n');
const size = Buffer.byteLength;
const problem = /\b(?:errors?|fatal|fail(?:ed|ures?)?|panic|traceback|assertionerror|exception|[a-z]+error|[a-z]+exception|not ok)\b|错误|异常|失败|崩溃/i;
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
  if (!file || !(mode === 'run' || (log && args.length === 2) ||
    (mode === 'find' && a && args.length <= 4) || (mode === 'read' && args.length === 4)))
    throw Error(usage);
  const first = mode === 'read' ? number(a) : mode === 'find' && b !== undefined ? number(b) : 1;
  const last = mode === 'read' ? number(b) : Infinity;
  if (last < first) throw Error(usage);

  let n = 0, hits = 0, through = 0, clipped = 0, inputBytes = 0;
  const original = [];
  const groups = [[], [], []], stored = [0, 0, 0], tail = [], prior = [];
  const seen = new Set();
  function keep(row, priority) {
    if (stored[priority] >= limit) return;
    groups[priority].push(row);
    stored[priority] += size(row.text);
  }
  function accept(raw, channel) {
    n++;
    if (n < first) return;
    if (!log) inputBytes += size(raw) + 1; // Selected range, normalized to LF.
    const line = stripVTControlCharacters(raw).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
    const at = log ? line.search(problem) : mode === 'find' ? line.indexOf(a) : -1;
    const short = preview(line, Math.max(0, at));
    const row = { n, text: n + channel + ' ' + short + '\n', cut: line !== short };
    if (mode === 'read') return keep(row, 0);
    if (log) {
      keep(row, 1); // Preserve small logs in full if they fit.
      tail.push(row);
      if (tail.length > 8) tail.shift();
      if (n <= 2) keep(row, 2);
    }
    if (n <= through) keep(row, 2);
    if (at >= 0) {
      hits++;
      if (!log || !seen.has(short)) {
        if (log && seen.size < 512) seen.add(short);
        keep(row, 0);
        for (const prev of prior) keep(prev, 2);
        through = n + 2;
      }
    }
    prior.push(row);
    if (prior.length > 2) prior.shift();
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

  // Prioritize the first error and final summary. Restore original order for display.
  const output = new Map();
  let room = limit - (stats ? 228 : 160);
  function include(row) {
    if (!row || output.has(row.n)) return true;
    if (size(row.text) > room) return false;
    room -= size(row.text);
    output.set(row.n, row.text);
    if (row.cut) clipped++;
    return true;
  }
  if (log && stored[1] <= room) {
    for (const row of groups[1]) include(row);
  } else if (log) {
    include(groups[0][0]);
    for (const row of tail.reverse().slice(0, 3)) include(row);
  }
  for (const row of groups[0]) if (!include(row)) break;
  for (const row of tail) include(row);
  for (const row of groups[2]) include(row);
  const shown = [...output.keys()].sort((x, y) => x - y);
  const count = Math.max(0, n - first + 1);
  const info = mode === 'read' ? '' : (log ? ' suspect=' : ' matches=') + hits;
  const header = '[' + mode + status + ' scanned=' + count + info +
    ' shown=' + shown.length + ' omitted=' + (count - shown.length) + ' clipped=' + clipped;
  process.stdout.write(report(header, shown.map(i => output.get(i)).join(''), inputBytes));
}

main().catch(error => {
  process.exitCode = 2;
  process.stderr.write('ctx: ' + preview(error.message, 0) + '\n');
});
