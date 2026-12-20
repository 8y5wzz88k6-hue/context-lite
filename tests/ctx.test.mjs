import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
const skill = process.argv[2] || fileURLToPath(new URL('../', import.meta.url));
const ctx = join(skill, 'scripts', 'ctx.mjs');
let count = 0;
function check(args, input = '', code = 0) {
  const r = spawnSync(process.execPath, [ctx, ...args], { input, encoding: 'utf8', timeout: 15000 });
  assert.equal(r.status, code, r.error?.message || r.stderr);
  const result = r.stdout + r.stderr;
  assert(Buffer.byteLength(result) <= (args[0] === '--bytes' ? +args[1] : 6000));
  count++;
  return result;
}
const log = Array.from({length: 10000}, (_, i) => i === 5100 ? 'ERROR 订单校验失败' :
  i === 9999 ? 'Suite complete, 1 failed' : 'INFO processing item ' + i).join('\r\n');
const summary = check(['log', '-'], log);
assert.match(summary, /5101 ERROR 订单校验失败/);
assert.match(summary, /10000 Suite complete/);
assert.match(summary, /5100 INFO processing item 5099/);
assert.match(summary, /scanned=10000/);
function verifyCost(result, bytes) {
  const report = result.match(/bytes=(\d+)->(\d+) tokens~(\d+)->(\d+) saved~(-?\d+)/);
  assert(report, result.slice(0, 200));
  const after = Buffer.byteLength(result);
  assert.deepEqual(report.slice(1).map(Number), [
    bytes, after, Math.ceil(bytes/4), Math.ceil(after/4), Math.ceil(bytes/4) - Math.ceil(after/4)
  ]);
}
verifyCost(summary, Buffer.byteLength(log));
console.log(summary.split('\n')[0]);
for (const small of ['', 'a\r\nb\n末行😀', 'x'.repeat(512), '中'.repeat(170)]) {
  assert.equal(check(['--bytes','512','auto'], small), small);
}
const over = check(['--bytes','512','auto','-'], '中'.repeat(171));
verifyCost(over, 513);
const automatic = check(['auto','-'], log);
verifyCost(automatic, Buffer.byteLength(log));
assert.match(automatic, /5101 ERROR 订单校验失败/);
assert.match(automatic, /10000 Suite complete/);
const tiny = check(['log','-'], 'x');
verifyCost(tiny, 1);
assert.match(tiny, /saved~-/);
verifyCost(check(['read','-', '2','2'], 'skip\r\n中文\r\nskip'), 7);
verifyCost(check(['find','-', 'ok','2'], 'skip\nok'), 3);
verifyCost(check(['run',process.execPath,'-e','process.stdout.write("好");process.stderr.write("x")']), 4);
assert.doesNotMatch(check(['--bytes','512','--no-stats','log','-'], log), /tokens~|saved~/);
assert.doesNotMatch(check(['--no-stats','--bytes','512','auto'], log), /tokens~|saved~/);
console.log('Synthetic log, bytes in/out:', Buffer.byteLength(log), Buffer.byteLength(summary));
const src = join(skill,'SKILL.md');
assert.match(check(['read', src, '2', '2']), /^\[read scanned=1 .*\]\n2 name: context-lite\n$/);
assert.match(check(['read','-', '10001','10002'],log), /shown=0/);
assert.match(check(['find','-','a.b','3'], 'a.b\naXb\na.b\naXb'), /matches=1/);
assert.match(check(['find','-','needle'], '😀'.repeat(400000)+'needle'), /clipped=1.*\n1 ….*needle/u);
assert.match(check(['find','-','needle'], 'nothing'), /matches=0 shown=0/);
assert.match(check(['run',process.execPath,'-e','console.error("ERROR test");process.exitCode=17'], '', 17), /exit=17.*\n1! ERROR test/);
assert.match(check(['run',process.execPath,'-e','console.log(process.argv[1])','hello & echo two']), /1 hello & echo two/);
assert.match(check(['log','-'], '\x1b[31mred\x1b[0m\n'.repeat(20)), /shown=20 omitted=0.*\n1 red\n/);
assert.match(check(['read','-', '2','1'], '', 2), /usage|ctx.mjs/);
assert.match(check(['log','does-not-exist-example.txt'], '', 2), /ENOENT/);
assert.match(check(['run','absent-xyz-123-test'], '', 2), /ENOENT/);
for (const n of [512, 1024, 6000, 12000, 65536]) {
  const raw = ('😀'.repeat(800)+'\n').repeat(120);
  const output = check(['--bytes', String(n), 'read', '-', '1', '120'], raw);
  assert(!output.includes('�'));
  assert.match(output.split('\n')[0], /omitted=[1-9].*next=\d+/);
  if (n >= 6000) assert(output.includes('1 ' + '😀'.repeat(800) + '\n'));
  assert.match(check(['--bytes', String(n), 'find', '-', '校验'], log), /订单校验失败/);
}

// Page through source without skipped characters, dangling surrogates or duplicate lines.
const original = ['function example() {', '  const msg = "' + 'A😀中文'.repeat(111) + '";',
  '', '\treturn msg;', '}'];
const rebuilt = [];
let cursor = '1';
for (let i = 0; cursor && i < 20; i++) {
  const page = check(['--bytes','512','read','-',cursor,'5'],original.join('\r\n'));
  const [header,...rows] = page.trimEnd().split('\n');
  for (const row of rows) {
    const [,num,col,part] = row.match(/^(\d+)(?::(\d+))? (.*)$/);
    const index = Number(num)-1;
    if (!col) assert.equal(index, rebuilt.length);
    else assert.equal(Number(col), Array.from(rebuilt[index]).length + 1);
    rebuilt[index] = (rebuilt[index] || '') + part;
  }
  cursor = header.match(/ next=(\d+(?::\d+)?)/)?.[1];
}
assert.deepEqual(rebuilt, original);
assert(!cursor);
assert.match(check(['read','-','1:8'], 'abc', 2), /Column/);
assert.match(check(['read','-','1:0'], 'abc', 2), /ctx.mjs/);
assert.match(check(['read','-','2'], 'abc\ndef'), /2 def/);
const longCode = 'const config = "' + 'a'.repeat(1200) + '";';
assert(check(['read','-','1','1'],longCode).includes(longCode));

const noisy = Array.from({length:5000}, (_,i) =>
  i === 199 ? 'Using fallback profile: offline' : i === 349 ? 'WARN: cache invalid' :
  i === 455 ? 'Caused by: certificate expired' : i === 4900 ? 'ERROR unable to start' :
  'INFO polling ' + i).join('\n');
const evidence = check(['auto','-'], noisy);
for (const clue of ['200 Using fallback', '350 WARN', '456 Caused by', '4901 ERROR', '4906 INFO']) {
  assert(evidence.includes(clue), clue);
}
const errors = Array.from({length:1000},(_,i) => 'ERROR test ' + i);
errors[740] = '根因：存储空间不足';
const flooded = check(['--bytes','1024','log','-'], errors.join('\n'));
assert.match(flooded,/1 ERROR test 0\n/);
assert.match(flooded,/741 根因/);
assert.match(flooded,/1000 ERROR test 999/);
const stderr = check(['run',process.execPath,'-e',
  'console.log("output\\n".repeat(2000));console.error("disk quota exceeded");process.exitCode=9'], '', 9);
assert.match(stderr, /! disk quota exceeded/);
const many = 'find me\n'.repeat(80);
const firstPage = check(['--bytes','512','find','-','find me'], many);
const nextMatch = firstPage.match(/nextMatch=(\d+)/)[1];
assert.equal(+nextMatch, firstPage.match(/find me/g).length + 1);
assert(check(['find','-','find me',nextMatch], many).includes('\n' + nextMatch + ' find me\n'));
const temp = mkdtempSync(join(tmpdir(),'context-lite-input-'));
try {
  for (const ext of ['ts','json','md','diff','txt','log']) {
    const file = join(temp,'sample.' + ext);
    writeFileSync(file,noisy);
    const result = check(['auto',file]);
    if (ext === 'log') assert.equal(result,evidence);
    else {
      assert.match(result, /next=\d+/);
      assert(!result.includes('4901 ERROR'));
      assert(result.includes('1 INFO polling 0\n2 INFO polling 1'));
    }
  }
} finally {
  rmSync(temp, { recursive:true, force:true });
}
assert(readFileSync(src,'utf8').includes('scripts/ctx.mjs'));
console.log(count, 'checks passed');
