import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkRepositoryFiles } from '../knowledge/workflow/repository.mjs';
import { gitEnv } from './git-fixture.mjs';

const script = fileURLToPath(new URL('../knowledge/workflow/repository.mjs', import.meta.url));

function fixture(t, files = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'repository files-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args],
    { cwd, env: gitEnv, encoding: 'utf8' }).trim();
  function put(file, text = 'product') {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), text);
  }
  function commit() {
    git('add', '-A');
    git('commit', '--no-gpg-sign', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  }
  function run(args, event = {}) {
    const env = { ...gitEnv, GITHUB_EVENT_PATH: '', GITHUB_EVENT_NAME: '', ...event };
    return spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8' });
  }
  git('init', '-q');
  put('AGENTS.md', 'Use the project release gates.\n');
  put('CLAUDE.md', '@AGENTS.md\n');
  for (const [file, text] of Object.entries(files)) put(file, text);
  return { cwd, git, put, commit, run, base: commit() };
}

test('preserves existing docs, product references, source, publishing and established catalogs', t => {
  const { cwd, put, base, commit } = fixture(t, {
    'docs/records/history.md': 'historical',
    'reports/2026-01-04-summary.md': 'published',
    'queue/draft/sample.md': 'product', 'sample/SKILL.md': 'instructions',
    'ideas/old.md': 'original',
    'verification-artifacts/old.json': '{}',
  });
  for (const file of [
    'docs/records/history.md', 'docs/SPEC.md', 'docs/specs/notifications.md', 'docs/features/17-care.md',
    'docs/specs/mobile/login.md', 'docs/product-spec.md', 'docs/architecture/search.md',
    'docs/adr/0023-sync.md', 'docs/BRAND.md', 'docs/design/color.md', 'docs/wireframes/login.md',
    'brand/app/voice.md', 'docs/references/mobile.md', 'knowledge/stack/node.md', 'skills/work/SKILL.md',
    '.claude/knowledge/workflow/project.md', 'docs/STACK.md', 'src/index.ts', 'app/assets/LICENSE.md',
    'packages/data/README.md', 'content/lessons/reading.mdx', 'src/app/(public)/help/intro/page.mdx',
    'queue/approved/item.md', 'sample/references/guide.md', 'src/blog/reading.md', 'lessons/日本語.md', 'reports/2026-01-05-summary.md', 'ideas/new.md',
  ]) put(file);
  rmSync(join(cwd, 'verification-artifacts/old.json'));
  assert.deepEqual(checkRepositoryFiles(cwd, base, commit()), []);
});

test('rejects scattered Markdown, renamed notes and raw output without interpreting path delimiters', t => {
  const { cwd, put, base, commit, run } = fixture(t, {
    'docs/records/history.md': 'historical',
    'app/test-results/output.png': 'old',
  });
  const bad = [
    'HANDOFF.md', 'docs/records/new.md', 'docs/features/17-login/report.md', 'notes\tand\nmore.MARKDOWN',
    'app/test-results/output.png', 'playwright-report/index.html', 'app/maestro-debug-ios/screen.png',
    'verification-artifacts/evidence.json', 'coverage/data.json', 'reports/2026-01-05-summary.md',
    'server/src/AGENTS.md', 'temp.log', 'status.mdx',
  ];
  for (const file of bad) put(file);
  renameSync(join(cwd, 'docs/records/history.md'), join(cwd, 'renamed.md'));
  const head = commit();
  const result = run([base, head]);
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr.trim().split('\n').length, bad.length + 1);
  for (const path of [...bad, 'renamed.md']) assert.ok(result.stderr.includes(JSON.stringify(path)), path);
});

test('a plugin can relocate only the root import and must retain it on later changes', t => {
  const manifest = { '.claude-plugin/plugin.json': '{"name":"example"}' };
  const project = '.claude/CLAUDE.md';
  const { cwd, put, base, commit } = fixture(t, manifest);
  rmSync(join(cwd, 'CLAUDE.md'));
  put(project, '@../AGENTS.md\n');
  const moved = commit();
  assert.deepEqual(checkRepositoryFiles(cwd, base, moved), []);
  put('AGENTS.md', 'Updated release policy.');
  const edited = commit();
  assert.ok(checkRepositoryFiles(cwd, base, edited).length);
  assert.deepEqual(checkRepositoryFiles(cwd, moved, edited), []);
  for (const text of ['@../../AGENTS.md', '@../AGENTS.md\nExtra instructions', '@README.md']) {
    put(project, text);
    const invalid = commit();
    for (const from of [base, moved]) assert.ok(checkRepositoryFiles(cwd, from, invalid).length);
  }
  rmSync(join(cwd, project));
  assert.ok(checkRepositoryFiles(cwd, moved, commit()).length);
  symlinkSync('../AGENTS.md', join(cwd, project));
  assert.ok(checkRepositoryFiles(cwd, moved, commit()).length);
  rmSync(join(cwd, project));
  put(project, '@../AGENTS.md\n');
  put('CLAUDE.md', '@AGENTS.md\n');
  assert.ok(checkRepositoryFiles(cwd, moved, commit()).length);
});

test('the plugin move cannot discard instructions or opt in through the candidate', t => {
  for (const files of [{}, { '.claude-plugin/plugin.json': '{}', 'CLAUDE.md': 'Keep these instructions.' }]) {
    const { cwd, put, base, commit } = fixture(t, files);
    rmSync(join(cwd, 'CLAUDE.md'));
    put('.claude-plugin/plugin.json', '{}');
    put('.claude/CLAUDE.md', '@../AGENTS.md\n');
    assert.ok(checkRepositoryFiles(cwd, base, commit()).length);
  }
});

test('checks committed instruction bytes, keeps oversized exceptions local and protects pointers', t => {
  const large = '語'.repeat(2200);
  const { cwd, put, base, commit } = fixture(t, {
    'server/AGENTS.md': large, 'server/CLAUDE.md': '@AGENTS.md\n',
  });
  put('server/AGENTS.md', large.slice(1));
  const smaller = commit();
  assert.deepEqual(checkRepositoryFiles(cwd, base, smaller), []);
  put('server/AGENTS.md', large);
  put('server/CLAUDE.md', '@README.md\n');
  put('AGENTS.md', '語'.repeat(1500));
  rmSync(join(cwd, 'CLAUDE.md'));
  const changed = commit();
  const violations = checkRepositoryFiles(cwd, smaller, changed);
  assert.equal(violations.filter(line => line.includes('byte budget')).length, 2);
  assert.ok(violations.some(line => line.includes('server/CLAUDE.md') && line.includes('canonical')));
  assert.ok(violations.some(line => line.startsWith('"CLAUDE.md"') && line.includes('regular file')));
});

test('a previous Claude policy must survive consolidation and cannot grow in place', t => {
  const prior = 'Preserve store approval.\n'.repeat(200);
  const { cwd, put, base, commit } = fixture(t, { 'CLAUDE.md': prior });
  put('CLAUDE.md', prior + 'More instructions.');
  assert.match(checkRepositoryFiles(cwd, base, commit()).join(), /expand legacy/);
  put('CLAUDE.md', '@AGENTS.md\n');
  assert.match(checkRepositoryFiles(cwd, base, commit()).join(), /preserve the previous/);
  put('AGENTS.md', prior);
  assert.match(checkRepositoryFiles(cwd, base, commit()).join(), /retain the existing/);
  put('AGENTS.md', 'Use the project release gates.\n\n' + prior);
  assert.deepEqual(checkRepositoryFiles(cwd, base, commit()), []);
  rmSync(join(cwd, 'AGENTS.md'));
  symlinkSync('../untrusted.md', join(cwd, 'AGENTS.md'));
  assert.match(checkRepositoryFiles(cwd, base, commit()).join(), /regular sibling/);
});

test('a generated Linear pointer can be retired, while adjacent project rules must survive', t => {
  const pointer = [
    '## Engineering work in Linear', '',
    'Follow [AGENTS.md](AGENTS.md) and run `node scripts/devbyalex-linear.mjs --help`',
    'from the repo root. Apply its gates, checkpoint every push in Linear and preserve',
    'project approvals. Never fall back to GitHub Issues or legacy queues.',
  ].join('\n');
  for (const prefix of ['# Product\n\n' + pointer, pointer + '\n\n@AGENTS.md']) {
    const { cwd, put, base, commit } = fixture(t, { 'CLAUDE.md': prefix + '\n' });
    put('CLAUDE.md', '@AGENTS.md\n');
    assert.deepEqual(checkRepositoryFiles(cwd, base, commit()), []);
  }
  const title = '# Marketing studio: approvals — AGY\n\n';
  const rules = 'Only Alex approves publication.\n'.repeat(150);
  const large = fixture(t, { 'CLAUDE.md': title + pointer + '\n\n' + rules });
  large.put('CLAUDE.md', '@AGENTS.md\n');
  for (const heading of [title, '']) {
    large.put('AGENTS.md', 'Use the project release gates.\n\n' + heading + rules);
    assert.deepEqual(checkRepositoryFiles(large.cwd, large.base, large.commit()), []);
  }
  large.put('AGENTS.md', 'Use the project release gates.\n\n' + title);
  assert.match(checkRepositoryFiles(large.cwd, large.base, large.commit()).join(), /preserve the previous/);
  const policy = 'Keep the publishing hold.';
  const { cwd, put, base, commit } = fixture(t, { 'CLAUDE.md': pointer + '\n\n' + policy });
  put('CLAUDE.md', '@AGENTS.md\n');
  assert.match(checkRepositoryFiles(cwd, base, commit()).join(), /preserve the previous/);
  put('AGENTS.md', 'Use the project release gates.\n\n' + policy);
  assert.deepEqual(checkRepositoryFiles(cwd, base, commit()), []);
});

test('explicit and event SHAs select the requested trees regardless of checkout, hooks or dirty files', t => {
  const { cwd, base, put, commit, run, git } = fixture(t);
  put('.gitattributes', '*.md diff=custom\n');
  git('config', 'diff.custom.textconv', 'touch executed');
  put('docs/SPEC.md');
  const approved = commit();
  put('scratch.md');
  const rejected = commit();
  rmSync(join(cwd, 'scratch.md'));
  put('CLAUDE.md', 'bad uncommitted change');
  assert.equal(run([base]).status, 1);
  assert.equal(run([base, approved], { GIT_DIR: '/missing', GIT_WORK_TREE: '/missing' }).status, 0);
  const event = join(cwd, 'event.json');
  const env = { GITHUB_EVENT_PATH: event, GITHUB_EVENT_NAME: 'pull_request', GITHUB_SHA: rejected };
  put('event.json', JSON.stringify({ pull_request: { base: { sha: base }, head: { sha: approved } } }));
  assert.equal(run([], env).status, 1);
  assert.equal(run([], { ...env, GITHUB_SHA: approved }).status, 0);
  assert.equal(run([], { ...env, GITHUB_SHA: '' }).status, 2);
  put('event.json', JSON.stringify({ merge_group: { base_sha: base, head_sha: rejected } }));
  assert.equal(run([], { ...env, GITHUB_EVENT_NAME: 'merge_group' }).status, 1);
  assert.equal(run([], { ...env, GITHUB_EVENT_NAME: 'merge_group', GITHUB_SHA: approved }).status, 2);
  put('event.json', JSON.stringify({ pull_request: { base: { sha: rejected } } }));
  assert.equal(run([], env).status, 2);
  assert.equal(existsSync(join(cwd, 'executed')), false);
});

test('a PR behind its base retains newer base instructions in the merge candidate', t => {
  const { cwd, base, put, commit, git, run } = fixture(t);
  put('server/AGENTS.md', 'Keep the approved service boundary.');
  const advanced = commit();
  git('switch', '-qc', 'feature', base);
  put('docs/SPEC.md');
  const topic = commit();
  git('switch', '-q', '--detach', advanced);
  git('merge', '-q', '--no-ff', '-m', 'candidate', topic);
  const candidate = git('rev-parse', 'HEAD');
  put('event.json', JSON.stringify({ pull_request: { base: { sha: advanced }, head: { sha: topic } } }));
  assert.equal(run([advanced, topic]).status, 1);
  const result = run([], { GITHUB_EVENT_PATH: join(cwd, 'event.json'),
    GITHUB_EVENT_NAME: 'pull_request', GITHUB_SHA: candidate });
  assert.equal(result.status, 0, result.stderr);
});

test('refuses mutable, incomplete, missing or ambiguous inputs', t => {
  const { run, base } = fixture(t);
  for (const args of [[], ['HEAD'], [base, 'main'], [base.slice(0, 7)], ['0'.repeat(40)],
    [base, '--help'], [base, base, base], ['f'.repeat(40)], [base, 'f'.repeat(40)]]) {
    const result = run(args);
    assert.equal(result.status, 2, JSON.stringify(args));
    assert.match(result.stderr, /SHA|[Ff]etch/);
  }
});
