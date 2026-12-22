import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { gitEnv } from './git-fixture.mjs';

const root = dirname(import.meta.dirname);
const script = 'knowledge/workflow/linear.mjs';
const output = 'scripts/devbyalex-linear.mjs';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
function put(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
}

function fixture(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dba-workflow-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, 'source');
  const app = join(dir, 'example app');
  mkdirSync(app);
  for (const name of ['install.sh', 'installer.mjs', script]) {
    mkdirSync(dirname(join(source, name)), { recursive: true });
    copyFileSync(join(root, name), join(source, name));
  }
  function run(...args) {
    return spawnSync('bash', [join(source, 'install.sh'), ...args], { env: gitEnv, encoding: 'utf8' });
  }
  function install(...args) {
    const result = run(app, '--workflow-only', ...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  function fail(...args) {
    const result = run(app, '--workflow-only', ...args);
    assert.equal(result.status, 1, result.stdout);
    return result.stderr;
  }
  return { dir, source, app, run, install, fail, src: join(source, script), dest: join(app, output) };
}

test('workflow-only previews and installs exactly one portable script without registering the app', t => {
  const { app, source, src, dest, install } = fixture(t);
  const bytes = readFileSync(src);
  assert.match(install('--dry-run'), /preview.*add scripts\/devbyalex-linear\.mjs/);
  assert.deepEqual(readdirSync(app), []);
  assert.ok(install().includes(sha256(bytes)));
  assert.deepEqual(readdirSync(app), ['scripts']);
  assert.deepEqual(readdirSync(dirname(dest)), ['devbyalex-linear.mjs']);
  assert.deepEqual(readFileSync(dest), bytes);
  assert.equal(lstatSync(dest).mode & 0o111, lstatSync(src).mode & 0o111);
  const before = lstatSync(dest);
  assert.match(install(), /unchanged/);
  assert.deepEqual(lstatSync(dest), before);
  assert.equal(existsSync(join(source, '.onboarded-apps')), false);
});

test('standalone installs leave existing full installations and project-owned files untouched', t => {
  const { app, source, dest, install } = fixture(t);
  const files = ['.claude/.devbyalex.json', '.claude/knowledge/workflow/linear.mjs',
    '.gitignore', 'AGENTS.md', 'scripts/other.mjs'].map(name => join(app, name));
  files.push(join(source, '.onboarded-apps'));
  for (const file of files) put(file, 'preserve ' + file);
  const before = files.map(file => lstatSync(file));
  install();
  assert.ok(lstatSync(dest).isFile());
  assert.deepEqual(files.map(file => lstatSync(file)), before);
  for (const file of files) assert.equal(readFileSync(file, 'utf8'), 'preserve ' + file);
});

test('only the trusted previous release digest permits an update, never an edited copy', t => {
  const { src, dest, install, fail } = fixture(t);
  const old = readFileSync(src);
  const hash = sha256(old);
  assert.match(fail('--previous-sha256', hash), /existing workflow/);
  install();
  put(src, 'export const version = 2;\n');
  assert.match(fail(), /locally edited or unowned/);
  assert.match(fail('--previous-sha256', '0'.repeat(64)), /locally edited or unowned/);
  assert.match(install('--previous-sha256', hash, '--dry-run'), /preview.*update/);
  assert.deepEqual(readFileSync(dest), old);
  put(dest, 'local changes');
  assert.match(fail('--previous-sha256', hash), /locally edited or unowned/);
  assert.equal(readFileSync(dest, 'utf8'), 'local changes');
  put(dest, old);
  chmodSync(dest, lstatSync(src).mode & 0o111 ? 0o644 : 0o755);
  assert.match(fail('--previous-sha256', hash), /locally edited or unowned/);
  chmodSync(dest, lstatSync(src).mode & 0o777);
  assert.match(install('--previous-sha256=' + hash), /update/);
  assert.deepEqual(readFileSync(dest), readFileSync(src));
  assert.match(install('--previous-sha256', hash), /unchanged/);
});

test('workflow-only refuses linked roots, linked parents, linked leaves and non-file collisions', t => {
  const { dir, app, src, dest, run, fail } = fixture(t);
  const external = join(dir, 'external');
  const alias = join(dir, 'alias');
  mkdirSync(external);
  symlinkSync(app, alias);
  assert.equal(run(alias, '--workflow-only').status, 1);
  symlinkSync(external, dirname(dest));
  assert.match(fail(), /regular directory/);
  assert.deepEqual(readdirSync(external), []);
  unlinkSync(dirname(dest));
  mkdirSync(dirname(dest));
  const elsewhere = join(external, 'other');
  put(elsewhere, 'untouched');
  symlinkSync(elsewhere, dest);
  assert.match(fail('--previous-sha256', sha256('untouched')), /locally edited or unowned/);
  assert.equal(readFileSync(elsewhere, 'utf8'), 'untouched');
  assert.ok(lstatSync(dest).isSymbolicLink());
  unlinkSync(dest);
  mkdirSync(dest);
  assert.match(fail(), /Expected a file/);
  unlinkSync(src);
  symlinkSync(elsewhere, src);
  assert.match(fail(), /regular, nonempty Linear source/);
});

test('workflow-only rejects other install modes, optional bundles and invalid upgrades', t => {
  const { app, source, run, fail } = fixture(t);
  for (const option of ['--update-all', '--copy', '--symlink', '--update', '--uninstall',
    '--with-media', '--with-typescript-checks', '--workflow-only', '--previous-sha256=abc']) {
    fail(option);
  }
  assert.match(fail('--previous-sha256'), /digest/);
  assert.match(run(app, '--previous-sha256', '0'.repeat(64)).stderr, /requires --workflow-only/);
  assert.match(run(source, '--workflow-only').stderr, /outside the source/);
  assert.deepEqual(readdirSync(app), []);
});
