import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const home = mkdtempSync(join(tmpdir(), 'context-lite 测试 '));
const codex = join(home, 'custom codex');
const config = join(codex, 'config.toml');
const dest = join(home, '.agents', 'skills', 'context-lite');
const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: codex };
const read = file => readFileSync(file, 'utf8');
let count = 0;
function run(args, status = 0) {
  const r = spawnSync(process.execPath, [join(root,'install.mjs'), ...args], {
    cwd: home, env, encoding: 'utf8', timeout: 10000
  });
  assert.equal(r.status, status, r.stderr || r.stdout);
  count++;
  return r.stdout;
}
try {
  const actual = spawnSync(process.execPath, ['-p', 'require("os").homedir()'], { env, encoding:'utf8' });
  assert.equal(actual.stdout.trim(), home);
  run(['--auto','--dry-run']);
  assert.deepEqual(readdirSync(home), []);
  run(['--unknown'], 1);
  run(['--auto','--disable-auto'], 1);
  run([]);
  assert(!existsSync(config));
  for (const f of ['SKILL.md','scripts/ctx.mjs','agents/openai.yaml']) {
    assert.equal(read(join(dest,f)), read(join(root,f)));
  }
  assert.match(run([]), /No changes/);
  const cli = spawnSync(process.execPath, [join(dest,'scripts/ctx.mjs'),'auto'], {
    input: '中文\n', encoding:'utf8', env, cwd: home
  });
  assert.equal(cli.stdout, '中文\n');
  const skill = join(dest, 'SKILL.md');
  writeFileSync(skill, 'local change');
  run(['--auto'], 1);
  assert.equal(read(skill), 'local change');
  assert(!existsSync(config));
  run(['--upgrade']);
  assert.equal(read(skill), read(join(root,'SKILL.md')));
  assert.equal(read(join(dest, readdirSync(dest).find(f => f.endsWith('.bak')))), 'local change');
  run(['--auto']);
  assert.match(read(config), /^# context-lite:.*\ntool_output_token_limit = 2000\n$/);
  run(['--disable-auto']);
  assert.equal(read(config), '');
  const original = '\uFEFF# test\r\n[features]\r\nhooks = true\r\n';
  writeFileSync(config, original);
  run(['--auto']);
  const enabled = read(config);
  assert(enabled.startsWith('\uFEFF# context-lite:'));
  assert(enabled.endsWith(original.slice(1)));
  run(['--auto']);
  assert.equal(read(config), enabled);
  run(['--disable-auto']);
  assert.equal(read(config), original);
  for (const custom of ['tool_output_token_limit = 4500\n', enabled.replace('2000','5000')]) {
    writeFileSync(config, custom);
    run(['--auto']);
    run(['--disable-auto']);
    assert.equal(read(config), custom);
  }
  const legacy = join(codex, 'skills', 'context-lite');
  mkdirSync(legacy, { recursive: true });
  run(['--upgrade'], 1);
  rmSync(dest, { recursive:true });
  run([]);
  assert(existsSync(join(legacy,'SKILL.md')));
  assert(!existsSync(dest));
  console.log(count, 'installer checks passed');
} finally {
  rmSync(home, { recursive:true, force:true });
}
