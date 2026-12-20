#!/usr/bin/env node
import { readFileSync, writeFileSync, lstatSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const source = dirname(fileURLToPath(import.meta.url));
const codex = resolve(process.env.CODEX_HOME || join(homedir(), '.codex'));
const config = join(codex, 'config.toml');
const files = ['SKILL.md', 'agents/openai.yaml', 'scripts/ctx.mjs'];
const marker = '# context-lite: managed tool output budget';
const setting = 'tool_output_token_limit = 2000';
const flags = new Set(process.argv.slice(2));
const stat = path => lstatSync(path, { throwIfNoEntry: false });
const usage = 'node install.mjs [--auto] [--upgrade] [--dry-run] | --disable-auto [--dry-run]';

function regularFile(path) {
  const existing = stat(path);
  if (!existing) return null;
  if (!existing.isFile()) throw Error('Expected a regular file: ' + path);
  return readFileSync(path);
}

function planConfig() {
  const prior = regularFile(config);
  const text = prior?.toString('utf8') ?? '';
  if (prior && !prior.equals(Buffer.from(text))) throw Error('Expected UTF-8 config.toml.');
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const content = text.slice(bom.length);
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const block = marker + eol + setting + eol;
  if (flags.has('--disable-auto')) {
    if (content.startsWith(block)) return [config, prior, Buffer.from(bom + content.slice(block.length))];
    console.log('No unchanged managed budget at the top of config.toml. Left intact.');
  } else if (content.startsWith(block)) {
    console.log('Automatic budget already configured.');
  } else if (content.split(/\r?\n/).some(line => !line.trimStart().startsWith('#') && line.includes('tool_output_token_limit'))) {
    console.log('Existing tool_output_token_limit reference found. Left config.toml intact.');
  } else {
    return [config, prior, Buffer.from(bom + block + content)];
  }
}

function install() {
  if (flags.has('--help')) return console.log(usage);
  if ([...flags].some(f => !['--auto', '--upgrade', '--dry-run', '--disable-auto'].includes(f)) ||
      (flags.has('--disable-auto') && (flags.has('--auto') || flags.has('--upgrade')))) throw Error(usage);
  const plan = [];
  if (!flags.has('--disable-auto')) {
    const standard = join(homedir(), '.agents', 'skills', 'context-lite');
    const legacy = join(codex, 'skills', 'context-lite');
    if (stat(standard) && stat(legacy)) throw Error('Two installations found. Keep one before upgrading.');
    const dest = stat(legacy) ? legacy : standard;
    for (const dir of [dest, join(dest, 'agents'), join(dest, 'scripts')]) {
      if (stat(dir) && !stat(dir).isDirectory()) throw Error('Refusing a linked or non-directory target: ' + dir);
    }
    for (const file of files) {
      const path = join(dest, file);
      const prior = regularFile(path);
      const data = readFileSync(join(source, file));
      if (prior?.equals(data)) continue;
      if (prior && !flags.has('--upgrade')) throw Error('File differs: ' + path + '. Review before using --upgrade.');
      plan.push([path, prior, data]);
    }
    console.log('Skill: ' + dest);
  }
  if (flags.has('--auto') || flags.has('--disable-auto')) {
    const update = planConfig();
    if (update) plan.push(update);
  }
  for (const [path, prior, data] of plan) {
    console.log((flags.has('--dry-run') ? 'Would write ' : 'Writing ') + path);
    if (flags.has('--dry-run')) continue;
    mkdirSync(dirname(path), { recursive: true });
    if (!prior) {
      writeFileSync(path, data, { flag: 'wx', mode: 0o600 });
      continue;
    }
    const tmp = path + '.' + randomUUID();
    writeFileSync(tmp, data, { flag: 'wx', mode: 0o600 });
    try {
      if (!regularFile(path)?.equals(prior)) throw Error('Changed during installation: ' + path);
      if (path !== config) {
        writeFileSync(tmp + '.bak', prior, { flag: 'wx', mode: 0o600 });
        console.log('Backup: ' + tmp + '.bak');
      }
      renameSync(tmp, path);
    } finally {
      if (stat(tmp)) unlinkSync(tmp);
    }
  }
  if (!plan.length) console.log('No changes needed.');
  else if (!flags.has('--dry-run')) console.log('Done. Start a new Codex session.');
}

try { install(); } catch (e) { console.error(e.message); process.exitCode = 1; }
