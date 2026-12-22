import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { gitEnv } from './git-fixture.mjs';

const root = dirname(import.meta.dirname);
const record = '.claude/.devbyalex.json';
const read = file => readFileSync(file, 'utf8');
function put(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
}

function fixture(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dba-install-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, 'source');
  const app = join(dir, 'example app');
  mkdirSync(app);
  for (const path of ['install.sh', 'installer.mjs', '.claude-plugin', 'skills', 'agents', 'templates', 'knowledge', 'tools/media']) {
    cpSync(join(root, path), join(source, path), {
      recursive: true, filter: file => basename(file) !== 'node_modules'
    });
  }
  const path = name => join(app, name);
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { env: gitEnv, encoding: 'utf8' }).trim();
  const run = (...args) => spawnSync('bash', [join(source, 'install.sh'), ...args], { env: gitEnv, encoding: 'utf8' });
  const install = (...args) => {
    const result = run(app, ...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const fail = (...args) => {
    const result = run(app, ...args);
    assert.equal(result.status, 1, result.stdout);
    return result.stderr;
  };
  return { source, app, path, git, run, install, fail, registry: join(source, '.onboarded-apps') };
}

test('preview, both runtime entry points and a repeat install are portable', t => {
  const { source, app, path, registry, install } = fixture(t);
  assert.match(install('--dry-run'), /add .claude\/skills\/init-ai\/SKILL.md/);
  assert.deepEqual(readdirSync(app), []);
  assert.ok(!existsSync(registry));
  put(path('docs/STATUS.md'), 'existing state');
  put(path('.claude/skills/verify/SKILL.md'), 'app-owned');
  install();
  const stamp = read(path(record));
  assert.equal(JSON.parse(stamp).source_path, 'AGY-LLC/DevByAlex');
  assert.ok(!stamp.includes(source));
  const workflow = path('docs/AI_WORKFLOW.md');
  put(workflow, read(path('.claude/templates/AI_WORKFLOW.md')));
  for (const [, link] of read(workflow).matchAll(/\]\((\.\.\/[^)]+)\)/g))
    assert.ok(existsSync(join(dirname(workflow), link)), 'Missing installed guidance ' + link);
  const skills = readdirSync(join(source, 'skills')).filter(name =>
    existsSync(join(source, 'skills', name, 'SKILL.md'))).sort();
  assert.deepEqual(readdirSync(path('.agents/skills')).sort(), skills);
  for (const name of skills) {
    const link = path('.agents/skills/' + name);
    assert.equal(readlinkSync(link), '../../.claude/skills/' + name);
    assert.equal(read(join(link, 'SKILL.md')), read(join(source, 'skills', name, 'SKILL.md')));
  }
  for (const dir of ['.claude', '.agents']) {
    const skill = path(dir + '/skills/init-ai');
    assert.equal(read(join(skill, '../../templates/STATUS.md')), read(join(source, 'templates/STATUS.md')));
    assert.ok(existsSync(join(skill, '../../knowledge/workflow/delivery.md')));
    assert.ok(!existsSync(join(skill, '../../install.sh')));
  }
  for (const role of readdirSync(join(source, 'agents')).filter(name => name.endsWith('.md'))) {
    const name = 'dba-' + basename(role, '.md');
    const toml = read(path('.codex/agents/' + name + '.toml'));
    assert.ok(toml.includes('name = "' + name + '"'));
    assert.ok(toml.includes('.claude/agents/' + role));
    assert.ok(existsSync(path('.claude/agents/' + role)));
  }
  assert.doesNotMatch(install('--update'), /^(add|update|stamp|remove) /m);
  assert.equal(read(path(record)), stamp);
  assert.equal(read(path('docs/STATUS.md')), 'existing state');
  assert.equal(read(path('.claude/skills/verify/SKILL.md')), 'app-owned');
  assert.equal(read(registry), app + '\n');
});

test('missing stamp has a diagnostic, uninstall and bulk update leave project files alone', t => {
  const { app, path, registry, run, install, fail } = fixture(t);
  put(path('.claude/skills/own/SKILL.md'), 'local');
  assert.match(fail('--update'), /Missing .claude\/.devbyalex.json/);
  install('--with-typescript-checks');
  put(path('config/devbyalex/tsconfig.strict.json'), 'custom');
  put(path('.claude/skills/init-ai/extra.md'), 'unmanaged');
  install('--update', '--with-typescript-checks');
  install('--uninstall');
  assert.equal(read(path('config/devbyalex/tsconfig.strict.json')), 'custom');
  assert.equal(read(path('.claude/skills/own/SKILL.md')), 'local');
  assert.equal(read(path('.claude/skills/init-ai/extra.md')), 'unmanaged');
  assert.ok(!existsSync(path(record)));
  assert.ok(!lstatSync(path('.agents/skills/init-ai'), { throwIfNoEntry: false }));
  assert.equal(read(registry), '');
  assert.match(run('--update-all').stdout, /No registered projects/);
  put(registry, app + '\n');
  const bulk = run('--update-all');
  assert.equal(bulk.status, 0, bulk.stderr);
  assert.match(bulk.stdout, /skip unregistered/);
  assert.ok(!existsSync(path(record)));
});

test('preview, update and uninstall detect conflicts before changing any files', t => {
  const { path, source, install, fail } = fixture(t);
  install();
  const stamp = read(path(record));
  const untouched = path('.claude/skills/dev-goal/SKILL.md');
  const before = read(untouched);
  put(join(source, 'skills/dev-goal/SKILL.md'), 'updated upstream');
  const edited = path('.claude/skills/plan-spec/SKILL.md');
  put(edited, 'local edits');
  for (const args of [['--update', '--dry-run'], ['--update'], ['--uninstall']]) {
    assert.match(fail(...args), /conflict: .*plan-spec/);
    assert.equal(read(untouched), before);
    assert.equal(read(edited), 'local edits');
    assert.equal(read(path(record)), stamp);
  }
  put(edited, read(join(source, 'skills/plan-spec/SKILL.md')));
  put(path('.claude/templates/new.md'), 'identical');
  put(join(source, 'templates/new.md'), 'identical');
  assert.match(fail('--update'), /conflict: .*new.md/);
  assert.equal(read(untouched), before);
});

test('preserves unowned Codex skills and rejects linked parent directories', t => {
  const { path, source, fail } = fixture(t);
  put(path('.agents/skills/dev-goal/SKILL.md'), 'custom');
  assert.match(fail(), /Expected a file or managed link/);
  assert.ok(!existsSync(path('.claude')));
  assert.equal(read(path('.agents/skills/dev-goal/SKILL.md')), 'custom');
  symlinkSync(source, path('.claude'));
  assert.match(fail(), /Expected a regular directory/);
  assert.ok(!existsSync(join(source, '.devbyalex.json')));
});

test('opt-in media protects local state, seeds once and keeps project configuration', t => {
  const { app, git, path, install, run } = fixture(t);
  git(app, 'init', '-q');
  const preview = run(app, '--dry-run', '--with-media');
  assert.equal(preview.status, 0);
  assert.match(preview.stderr, /Media setup incomplete/);
  assert.ok(!existsSync(path('media.config.json')));
  install('--with-media');
  for (const file of ['.media/index.json', 'verification-artifacts/run.json'])
    assert.equal(git(app, 'check-ignore', file), file);
  assert.ok(existsSync(path('tools/media/package.json')));
  assert.ok(existsSync(path('MEDIA_HANDLING.md')));
  assert.ok(existsSync(path('media.config.json')));
  put(path('media.config.json'), 'configured');
  put(path('MEDIA_HANDLING.md'), 'existing guide');
  install('--update', '--with-media');
  install('--update');
  assert.ok(existsSync(path('tools/media/package.json')));
  install('--uninstall');
  assert.ok(!existsSync(path('tools/media/package.json')));
  assert.equal(read(path('media.config.json')), 'configured');
  assert.equal(read(path('MEDIA_HANDLING.md')), 'existing guide');
});

test('local development links survive updates and uninstall leaves the source intact', t => {
  const { path, install, source } = fixture(t);
  install('--symlink');
  const skill = 'skills/dev-goal/SKILL.md';
  install('--update');
  assert.equal(realpathSync(path('.agents/' + skill)), join(source, skill));
  install('--uninstall');
  assert.ok(existsSync(join(source, skill)));
});

test('legacy commit comparison protects edits and prunes only verified retired files', t => {
  const { source, path, git, install, fail } = fixture(t);
  git(source, 'init', '-q');
  const old = 'skills/dev-autopilot/SKILL.md';
  const current = 'skills/init-ai/SKILL.md';
  put(join(source, old), 'retired');
  git(source, 'add', '-f', '--', old, current);
  git(source, 'commit', '-qm', 'old install');
  const source_ref = git(source, 'rev-parse', '--short', 'HEAD');
  rmSync(join(source, 'skills/dev-autopilot'), { recursive: true });
  put(path(record), JSON.stringify({ name: 'devbyalex', source_ref, source_path: source,
    managed_skills: 'init-ai dev-autopilot', managed_tools: 'media' }));
  put(path('video/MEDIA_HANDLING.md'), 'project-specific guide');
  put(path('.claude/' + current), read(join(source, current)));
  put(path('.claude/' + old), 'custom');
  put(path('.claude/skills/dev-autopilot/notes.md'), 'keep');
  assert.match(fail('--update'), /conflict: .*dev-autopilot/);
  put(path('.claude/' + old), 'retired');
  install('--update');
  assert.ok(!existsSync(path('.claude/' + old)));
  assert.equal(read(path('.claude/skills/dev-autopilot/notes.md')), 'keep');
  assert.ok(existsSync(path('.agents/' + current)));
  assert.ok(existsSync(path('media.config.json')));
  assert.equal(read(path('video/MEDIA_HANDLING.md')), 'project-specific guide');
  assert.ok(!existsSync(path('MEDIA_HANDLING.md')));
  assert.equal(JSON.parse(read(path(record))).source_path, 'AGY-LLC/DevByAlex');
});

test('legacy linked installs migrate without following or taking over a changed link', t => {
  const { source, path, git, install, fail } = fixture(t);
  git(source, 'init', '-q');
  const inputs = ['skills/init-ai', 'agents/explorer.md', 'templates', 'knowledge', 'tools/media'];
  git(source, 'add', '-f', '--', ...inputs);
  git(source, 'commit', '-qm', 'old links');
  const old = {
    name: 'devbyalex', source_ref: git(source, 'rev-parse', '--short', 'HEAD'),
    source_path: source, managed_skills: 'init-ai', managed_agents: 'explorer.md', managed_tools: 'media'
  };
  put(path(record), JSON.stringify(old));
  for (const src of inputs) {
    const target = path(src === 'tools/media' ? src : '.claude/' + src);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(join(source, src), target);
  }
  const skill = path('.claude/skills/init-ai');
  rmSync(skill);
  symlinkSync(join(source, 'skills/dev-goal'), skill);
  assert.match(fail('--update'), /conflict: .*skills\/init-ai/);
  assert.match(fail('--uninstall'), /conflict: .*skills\/init-ai/);
  assert.equal(readlinkSync(skill), join(source, 'skills/dev-goal'));
  assert.equal(read(path(record)), JSON.stringify(old));
  rmSync(skill);
  symlinkSync(join(source, 'skills/init-ai'), skill);
  assert.match(install('--update', '--dry-run'), /add .agents\/skills\/init-ai/);
  assert.equal(read(path(record)), JSON.stringify(old));
  install('--update');
  assert.equal(JSON.parse(read(path(record))).linked, true);
  assert.equal(realpathSync(path('.agents/skills/init-ai')), join(source, 'skills/init-ai'));
  assert.equal(readlinkSync(path('tools/media')), join(source, 'tools/media'));
  install('--uninstall');
  assert.ok(existsSync(join(source, 'skills/init-ai/SKILL.md')));
  assert.ok(existsSync(join(source, 'tools/media/package.json')));
});

test('bulk preview is read-only and a conflict is isolated to its project', t => {
  const { source, app, path, registry, run, install } = fixture(t);
  const other = join(dirname(app), 'second app');
  mkdirSync(other);
  install();
  const second = run(other);
  assert.equal(second.status, 0, second.stderr);
  const file = '.claude/templates/STATUS.md';
  const original = read(join(other, file));
  const registrations = read(registry);
  const stamps = () => [read(path(record)), read(join(other, record))];
  const before = stamps();
  put(path(file), 'project edit');
  put(join(source, 'templates/STATUS.md'), 'upstream edit');
  const preview = run('--update-all', '--dry-run');
  assert.equal(preview.status, 1);
  assert.match(preview.stderr, /conflict: .*templates\/STATUS.md/);
  assert.match(preview.stdout, /update .claude\/templates\/STATUS.md/);
  assert.equal(read(join(other, file)), original);
  assert.deepEqual(stamps(), before);
  const result = run('--update-all');
  assert.equal(result.status, 1);
  assert.equal(read(path(file)), 'project edit');
  assert.equal(stamps()[0], before[0]);
  assert.equal(read(join(other, file)), 'upstream edit');
  assert.notEqual(stamps()[1], before[1]);
  assert.equal(read(registry), registrations);
});

test('a fresh Git clone can run the same evidence check through either runtime', t => {
  const { source, app, path, git, install } = fixture(t);
  git(app, 'init', '-q');
  install();
  git(app, 'add', '--', '.agents', '.claude', '.codex', '.gitignore');
  git(app, 'commit', '-qm', 'installed');
  const clone = join(dirname(app), 'review checkout');
  git(app, 'clone', '-q', '--no-local', app, clone);
  rmSync(source, { recursive: true });
  const stamp = JSON.parse(read(path(record)));
  for (const file of Object.keys(stamp.managed_files))
    assert.ok(existsSync(join(clone, file)), 'Missing or broken in clone: ' + file);
  const revision = git(clone, 'rev-parse', 'HEAD');
  const result = { revision, environment: 'staging', status: 'passed', url: 'https://example.org/check' };
  const evidence = { revision, environment: 'staging', ci: result, deployment: result,
    surfaces: { web: result }, manual: {}, open: { bugs: 0, tweaks: 0, todos: 0 } };
  const plan = 'verification-artifacts/scope.json';
  const run = 'verification-artifacts/evidence.json';
  put(join(clone, plan), JSON.stringify({ surfaces: ['web'], manual: [] }));
  put(join(clone, run), JSON.stringify(evidence));
  for (const runtime of ['.agents', '.claude']) {
    const script = runtime + '/skills/launch-verify/check-evidence.mjs';
    const check = sha => spawnSync(process.execPath, [script, sha, plan, run], { cwd: clone, encoding: 'utf8' });
    const ok = check(revision);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /Staging evidence complete/);
    const stale = check('0'.repeat(40));
    assert.equal(stale.status, 1);
    assert.match(stale.stderr, /staging revision/);
  }
  assert.equal(git(clone, 'status', '--porcelain'), '');
});

test('a later negative ignore pattern cannot expose media or verification output', t => {
  const { app, path, git, install } = fixture(t);
  git(app, 'init', '-q');
  const prior = '/.media/\n/verification-artifacts/\n!/.media/\n!/verification-artifacts/\n';
  put(path('.gitignore'), prior);
  install('--with-media');
  const resolved = read(path('.gitignore'));
  assert.ok(resolved.startsWith(prior));
  for (const file of ['.media/runs/local.json', 'verification-artifacts/run.json'])
    assert.equal(git(app, 'check-ignore', '--no-index', '--', file), file);
  install('--update');
  assert.equal(read(path('.gitignore')), resolved);
});
