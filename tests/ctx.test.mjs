import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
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
  assert.match(output.split('\n')[0], /omitted=[1-9].*clipped=[1-9]/);
  assert.match(check(['--bytes', String(n), 'find', '-', '校验'], log), /订单校验失败/);
}
assert(readFileSync(src,'utf8').includes('scripts/ctx.mjs'));
console.log(count, 'checks passed');
