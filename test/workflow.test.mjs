import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { gaps } from '../skills/launch-verify/check-evidence.mjs';

const root = dirname(import.meta.dirname);
const read = path => readFileSync(join(root, path), 'utf8');
const revision = 'a'.repeat(40);
const scope = { surfaces: ['web', 'ios'], manual: ['inbox'] };
function passed() {
  const proof = id => ({ status: 'passed', revision, environment: 'staging', url: 'https://example.org/run/' + id });
  return {
    revision, environment: 'staging', ci: proof('ci'), deployment: proof('deploy'),
    surfaces: { web: proof('web'), ios: proof('ios') }, manual: { inbox: proof('inbox') },
    open: { bugs: 0, tweaks: 0, todos: 0 }
  };
}

test('only required surfaces and manual steps determine coverage', () => {
  const run = passed();
  assert.deepEqual(gaps(revision, scope, run), []);
  delete run.surfaces.ios;
  run.manual.inbox.status = 'skipped';
  assert.deepEqual(gaps(revision, scope, run), ['surfaces/ios', 'manual/inbox']);
  assert.deepEqual(gaps(revision, { surfaces: ['web'], manual: [] }, run), []);
  for (const surfaces of [[], null, [''], ['web', 'web']])
    assert.throws(() => gaps(revision, { surfaces, manual: [] }, run), /approved surfaces/);
  assert.throws(() => gaps(revision, { surfaces: ['web'] }, run), /manual steps/);
  assert.throws(() => gaps('main', scope, run), /commit SHA/);
});

test('CI, deployment, surfaces and manual evidence must each match the candidate', () => {
  const run = passed();
  delete run.deployment;
  assert.deepEqual(gaps(revision, scope, run), ['deployment']);
  delete run.ci;
  assert.deepEqual(gaps(revision, scope, run), ['ci', 'deployment']);
  run.revision = 'b'.repeat(40);
  assert.ok(gaps(revision, scope, run).includes('staging revision'));
  for (const path of ['ci', 'deployment', 'surfaces/web', 'manual/inbox']) {
    for (const invalid of [
      { revision: 'b'.repeat(40) }, { environment: 'production' }, { status: 'pending' },
      { url: 'verification-artifacts/test.png' }, { url: 'https://localhost/test' },
      { url: 'https://user:password@example.org/result' }, { url: '' },
      { url: 'https://app.localhost/run' }, { url: 'https://[::ffff:127.0.0.1]/run' },
      { url: 'https:///verification-artifacts/run' }, { url: 'https://example.org/ pending' }
    ]) {
      const result = passed();
      const item = path.split('/').reduce((obj, key) => obj[key], result);
      Object.assign(item, invalid);
      assert.deepEqual(gaps(revision, scope, result), [path]);
    }
  }
});

test('one remaining or unknown release item blocks a fully passing run', () => {
  for (const kind of ['bugs', 'tweaks', 'todos']) {
    for (const count of [1, undefined, null, '0']) {
      const run = passed();
      run.open[kind] = count;
      assert.deepEqual(gaps(revision, scope, run), ['open or unknown ' + kind]);
    }
  }
});

test('CLI runs through a linked runtime directory and checks its exit status', t => {
  const dir = mkdtempSync(join(tmpdir(), 'dba-evidence-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  symlinkSync(join(root, 'skills/launch-verify'), join(dir, 'verify'));
  const check = () => spawnSync(process.execPath, ['verify/check-evidence.mjs', revision, 'scope.json', 'run.json'],
    { cwd: dir, encoding: 'utf8' });
  writeFileSync(join(dir, 'scope.json'), JSON.stringify(scope));
  const run = passed();
  writeFileSync(join(dir, 'run.json'), JSON.stringify(run));
  const success = check();
  assert.equal(success.status, 0, success.stderr);
  assert.match(success.stdout, /Staging evidence complete/);
  run.open.todos = 1;
  writeFileSync(join(dir, 'run.json'), JSON.stringify(run));
  const blocked = check();
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /todos/);
});

test('workflow index, practice mappings and local references resolve to shipped assets', () => {
  const workflow = read('docs/WORKFLOW.md');
  const skills = readdirSync(join(root, 'skills')).filter(name => existsSync(join(root, 'skills', name, 'SKILL.md')));
  for (const name of skills) assert.ok(workflow.includes('../skills/' + name + '/SKILL.md'), name);
  for (const role of readdirSync(join(root, 'agents')).filter(name => name.endsWith('.md')))
    assert.ok(workflow.includes('../agents/' + role), role);
  for (const file of readdirSync(join(root, 'knowledge/practices')).filter(name => name.endsWith('.yaml'))) {
    const source = read('knowledge/practices/' + file);
    const mapping = source.match(/^  matched_skills:\n((?:    - .+\n)+)/m);
    for (const [, name] of (mapping?.[1] || '').matchAll(/- \/([\w-]+)/g))
      assert.ok(skills.includes(name), file + ' refers to missing ' + name);
    assert.doesNotMatch(source, /brain\.read/);
  }
  const files = ['README.md'];
  for (const dir of ['skills', 'agents', 'knowledge', 'docs']) {
    for (const file of readdirSync(join(root, dir), { recursive: true }))
      if (file.endsWith('.md')) files.push(join(dir, file));
  }
  for (const file of files) {
    for (const [, link] of read(file).matchAll(/\]\(([^ )#]+)(?:#[^ )]*)?\)/g)) {
      if (/[:{}<>]|^\//.test(link)) continue;
      assert.ok(existsSync(join(root, dirname(file), link)), file + ' links to missing ' + link);
    }
  }
});

test('onboarding and handoff guidance preserve the independent launch checks', () => {
  const handoff = read('skills/uiux-redesign/SKILL.md');
  assert.match(handoff, /reviewed topic PR/);
  assert.match(handoff, /Checkpoint each push in Linear/);
  assert.doesNotMatch(handoff, /you're on \/ staging/);
  for (const path of ['README.md', 'templates/AI_WORKFLOW.md', 'skills/init-ai/SKILL.md']) {
    const text = read(path);
    assert.match(text, /\/launch-acceptance[\s\S]{1,45}\/launch-verify/, path);
    assert.doesNotMatch(text, /\.\.\/\.\.\/install\.sh|push straight to|no PRs/i, path);
  }
  assert.match(read('skills/launch-submit/SKILL.md'), /bugs, tweaks or TODOs/);
  assert.match(read('skills/launch-submit/SKILL.md'), /check-evidence\.mjs/);
  assert.match(read('knowledge/workflow/doc-maintenance.md'), /secrets\.manifest\.json/);
  for (const path of ['skills/dev-goal/SKILL.md', 'agents/feature-builder.md']) {
    const text = read(path);
    assert.match(text, /tested revision/i);
    assert.match(text, /evidence/i);
    assert.match(text, /pending/i);
  }
});
