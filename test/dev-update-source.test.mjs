import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const upstream = fileURLToPath(new URL('../', import.meta.url));
const installerInputs = ['install.sh', 'skills', 'agents', 'templates', 'knowledge', '.claude-plugin'];

test('the vendored resolver handles old and portable DBA stamps before the official update', (t) => {
  const sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'dba-source-')));
  t.after(() => rmSync(sandbox, { recursive: true, force: true }));
  const checkout = join(sandbox, 'official checkout');
  const app = join(sandbox, 'sample app');
  mkdirSync(checkout);
  mkdirSync(app);
  for (const input of installerInputs) cpSync(join(upstream, input), join(checkout, input), { recursive: true });
  const localGit = (...args) => execFileSync('git', ['-C', checkout, ...args], { stdio: 'ignore' });
  const origin = 'https://github.com/AGY-LLC/DevByAlex.git';
  localGit('init');
  localGit('remote', 'add', 'origin', origin);
  localGit('add', '-f', '--', ...installerInputs);
  localGit('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-m', 'Add installer');
  const install = (...options) => execFileSync('bash', [join(checkout, 'install.sh'), app, ...options]);
  install();
  const claude = join(app, '.claude');
  const stamp = join(claude, '.devbyalex.json');
  const helper = join(claude, 'skills', 'dev-update', 'resolve-source.mjs');
  const initial = JSON.parse(readFileSync(stamp, 'utf8'));
  const setPath = (source_path) => writeFileSync(stamp, JSON.stringify({ ...initial, source_path }));
  const check = (...args) => spawnSync(process.execPath, [helper, app, ...args], { encoding: 'utf8' });
  const success = (...args) => {
    const result = check(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), checkout);
  };
  const failure = (...args) => {
    const result = check(...args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /local checkout/);
  };

  success();
  failure(join(sandbox, 'missing checkout'));
  failure('');
  failure('relative-checkout');
  for (const value of ['https://github.com/AGY-LLC/DevByAlex', 'AGY-LLC/DevByAlex', join(sandbox, 'old checkout')]) {
    setPath(value);
    failure();
    success(checkout);
  }
  rmSync(stamp);
  success(checkout);
  failure();
  setPath('AGY-LLC/DevByAlex');
  const unrelated = join(claude, 'unmanaged.json');
  writeFileSync(unrelated, '{}\n');
  localGit('remote', 'set-url', 'origin', 'git@github.com:AGY-LLC/DevByAlex.git');
  success(checkout);
  localGit('remote', 'set-url', 'origin', 'https://github.com/example/unrelated.git');
  failure(checkout);
  localGit('remote', 'set-url', 'origin', origin);
  failure(join(checkout, 'skills'));
  rmSync(join(checkout, 'install.sh'));
  failure(checkout);
  cpSync(join(upstream, 'install.sh'), join(checkout, 'install.sh'));
  writeFileSync(join(checkout, 'install.sh'), '# local edit\n');
  failure(checkout);
  setPath(checkout);
  success();
  cpSync(join(upstream, 'install.sh'), join(checkout, 'install.sh'));
  success(checkout);
  const addition = join(checkout, 'skills', 'dev-update', 'untracked-fixture.txt');
  writeFileSync(addition, 'not reviewed\n');
  failure(checkout);
  writeFileSync(join(checkout, '.git', 'info', 'exclude'), 'untracked-fixture.txt\n');
  failure(checkout);
  rmSync(addition);
  success(checkout);
  install('--update');
  success();
  assert.equal(readFileSync(unrelated, 'utf8'), '{}\n');
  assert.equal(JSON.parse(readFileSync(stamp, 'utf8')).source_ref, initial.source_ref);
});
