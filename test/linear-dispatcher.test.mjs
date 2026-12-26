import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dispatcher, initialize } from '../tools/linear-dispatcher.mjs';

const cli = new URL('../tools/linear-dispatcher.mjs', import.meta.url);
const workspace = randomUUID(), team = randomUUID(), shared = randomUUID(), issue = randomUUID();
const route = { team, repository: '123', slug: 'example/project', base: 'staging' };
const input = { workspace, routes: [route, { ...route, team: shared }] };
const scope = { workspace, ...route, teams: [team], checkout: '123', complete: true };
const run = { executor: 'Worker A', token: 'unique-run-id', version: 'one', expiresAt: '2099-01-01T00:00:00Z' };
const ready = { id: issue, workspace, team, repository: '123', state: 'Ready', version: 'one',
  claim: null, assignee: null, delegate: null, executorLabel: null, openPR: false, hold: false, prHold: false, blocked: false, verifiedScope: true,
  migrated: false, createdAt: '2026-01-01T00:00:00Z', labels: [], pendingDecision: false,
  duplicate: false, independentlyTestable: true, newScope: false, defect: true, reproduced: true };

const savedClaim = (issue, patch) => ({ ...issue, ...patch, version: 'two',
  labels: [...issue.labels, 'Executor › ' + patch.executorLabel] });

function fixture(t) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'dispatcher-')));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const dir = join(temp, 'private');
  const id = initialize(dir, input);
  const host = dispatcher(dir, id);
  const states = ('Draft|Triage|Open|Ready|Claimed|In Progress|Needs Review|In Review|Ready to Merge|' +
    'Verifying|Awaiting Promotion|Ready for Release|Done|Blocked|Waiting on Alex|Deferred|Canceled|Duplicate').split('|');
  const runtime = { workspace, ...route, identity: 'shared', scheduled: true, readOnly: true,
    states: Object.fromEntries(states.map(name => [name, randomUUID()])),
    labels: { 'alarm-1': 'a', 'alarm-2': 'b', 'alarm-3': 'c', 'Alex decision': 'd' }, holdsReadable: true, privateAlerts: true,
    destination: 'Linear', githubIssueWrites: false,
    coordination: { id, verified: true, conditionalClaims: true, mode: 'single-dispatcher' } };
  return { dir, id, host, runtime, temp };
}

function child(code, data) {
  return spawnSync(process.execPath, ['--input-type=module', '-e',
    'import { dispatcher } from ' + JSON.stringify(cli.href) + ';' +
    'import { readFileSync } from "node:fs";' +
    'const { dir, id, scope, issue, other, run, runtime } = JSON.parse(readFileSync(0, "utf8"));' +
    'const host = dispatcher(dir, id);' + code], { input: JSON.stringify(data), encoding: 'utf8', timeout: 8000 });
}

test('the same issue cannot be claimed by another process, even under another team', async t => {
  const { dir, id, host, runtime } = fixture(t);
  let current = ready, writes = 0;
  const io = {
    read: async () => current,
    writeIfReady: async (expected, patch) => {
      assert.equal(expected.version, current.version);
      assert.equal(expected.id, issue);
      assert.deepEqual(expected, ready);
      assert.equal(patch.executorLabel, run.executor);
      writes++;
      const second = child(`
        try {
          await host.claim(scope, issue, run, {
            read: () => process.exit(11), writeIfReady: () => process.exit(12)
          }, runtime);
          process.exit(13);
        } catch (error) {
          if (!error.message.includes('busy')) throw error;
        }
        await host.withIssue(scope, other, async () => process.stdout.write('independent'));
      `, { dir, id, scope: { ...scope, teams: [shared] }, issue, other: randomUUID(),
        run: { ...run, executor: 'Worker B', token: 'other' }, runtime: { ...runtime, team: shared } });
      assert.equal(second.status, 0, second.stderr);
      assert.equal(second.stdout, 'independent');
      current = savedClaim(current, patch);
    },
  };
  assert.deepEqual(await host.claim(scope, issue, { ...run, extra: 'private' }, io, runtime), { ...run, version: 'two' });
  assert.equal(current.claim.previous, 'one');
  assert.equal(current.claim.extra, undefined);
  assert.equal(await host.claim(scope, issue, { ...run, version: 'two' }, io, runtime), false);
  assert.equal(writes, 1);
  assert.deepEqual(readdirSync(dir), ['dispatcher.json']);
  assert(!readFileSync(join(dir, 'dispatcher.json'), 'utf8').includes(run.token));
});

test('dispatcher preserves a verified session without copying unrelated run fields', async t => {
  const { host, runtime } = fixture(t);
  const session = 'codex:' + randomUUID();
  let current = ready;
  const result = await host.claim(scope, issue, { ...run, session, extra: 'private' }, {
    read: () => current,
    writeIfReady: (_, patch) => { current = savedClaim(current, patch); }
  }, runtime);
  assert.deepEqual(result, { ...run, session, version: 'two' });
  assert.equal(current.claim.session, session);
  assert.equal(current.claim.extra, undefined);
});

test('an interrupted process leaves a barrier, even on fresh dispatcher startup', async t => {
  const { dir, id } = fixture(t);
  const crashed = child('await host.withIssue(scope, issue, () => process.exit(21));', { dir, id, scope, issue });
  assert.equal(crashed.status, 21, crashed.stderr);
  const host = dispatcher(dir, id);
  await assert.rejects(host.withIssue(scope, issue, () => assert.fail()), /reconciliation/);
  assert.equal(await host.withIssue(scope, randomUUID(), () => 'ok'), 'ok');
});

test('uncertain writes require exact readback, never a blind retry', async t => {
  const { host, runtime } = fixture(t);
  for (const mode of ['lost-response', 'unknown', 'stale', 'held', 'labeled', 'ownership-changed', 'missing-owner', 'second-owner', 'delegated', 'assigned']) {
    const id = randomUUID();
    let current = { ...ready, id }, writes = 0;
    const io = {
      read: async () => current,
      writeIfReady: async (_, patch) => {
        writes++;
        if (mode !== 'unknown') current = savedClaim(current, patch);
        if (mode === 'stale') current.version = 'one';
        if (mode === 'held') current.hold = true;
        if (mode === 'missing-owner') current.labels = [];
        if (mode === 'second-owner') current.labels.push('Executor › another');
        if (mode === 'delegated') current.delegate = 'another';
        if (mode === 'assigned') current.assignee = 'another';
        if (mode === 'labeled') current.labels = ['Alex decision'];
        if (mode === 'ownership-changed') current.claim.token = 'another';
        throw Error('response lost');
      },
    };
    const attempt = host.claim(scope, id, run, io, runtime);
    if (mode === 'lost-response') assert.equal((await attempt).version, 'two');
    else {
      await assert.rejects(attempt, /Reconcile/);
      await assert.rejects(host.claim(scope, id, run, io, runtime), /busy/);
    }
    assert.equal(writes, 1);
  }
});

test('decline stale, unsafe or incomplete work without making a write', async t => {
  const { host, runtime } = fixture(t);
  let writes = 0;
  const take = (read, ctx = runtime, attempt = run) => host.claim(scope, issue, attempt, {
    read, writeIfReady: () => { writes++; },
  }, ctx);
  for (const patch of [{ version: 'different' }, { hold: true }, { independentlyTestable: undefined },
    { openPR: true }, { state: 'Waiting on Alex' }, { claim: run }, { prHold: true },
    { duplicate: undefined }, { team: shared }, { repository: '77' }, { workspace: randomUUID() },
    { labels: ['Alex decision'] }, { pendingDecision: undefined }, { defect: undefined }, { reproduced: false }, { newScope: true }])
    assert.equal(await take(() => ({ ...ready, ...patch })), false);
  assert.equal(await take(() => { throw Error('read failed'); }), false);
  assert.equal(await take(() => ready, runtime, { ...run, expiresAt: ready.createdAt }), false);
  assert.equal(await take(() => ready, runtime, { ...run, version: undefined }), false);
  for (const patch of [{ scheduled: false }, { coordination: { ...runtime.coordination, verified: false } },
    { coordination: { ...runtime.coordination, id: randomUUID() } }, { team: shared }, { githubIssueWrites: true },
    { slug: 'wrong/project' }, { slug: undefined }, { coordination: { ...runtime.coordination, conditionalClaims: false } }])
    assert.equal(await take(() => ready, { ...runtime, ...patch }), false);
  assert.equal(writes, 0);
  assert.equal(await host.withIssue(scope, issue, () => 7), 7);
});

test('a human hold or version change at commit defeats a claim, even after a clean read', async t => {
  const { host, runtime } = fixture(t);
  let writes = 0;
  assert.equal(await host.claim(scope, issue, run, {
    read: () => ready, write: () => { writes++; },
  }, runtime), false);
  for (const change of [{ state: 'Waiting on Alex' }, { hold: true }, { version: 'other' },
    { claim: run }, { labels: ['Executor › Worker B'] }, { executorLabel: 'Worker A' },
    { assignee: 'human' }, { delegate: 'app' }, { labels: ['Alex decision'] }, { pendingDecision: true }, { prHold: true }, { openPR: true }]) {
    let current = ready, attempts = 0;
    const result = await host.claim(scope, issue, run, {
      read: () => current,
      writeIfReady: (expected, patch) => {
        attempts++;
        current = { ...ready, ...change };
        if (Object.entries(expected).some(([k, v]) => !isDeepStrictEqual(current[k], v))) return false;
        writes++;
        current = savedClaim(current, patch);
        return true;
      },
    }, runtime);
    assert.equal(result, false);
    assert.equal(attempts, 1);
    assert.deepEqual(current, { ...ready, ...change });
  }
  assert.equal(writes, 0);
  assert.equal(await host.withIssue(scope, issue, () => true), true);
});

test('identity, registered routes and private canonical location are required', async t => {
  const { host, runtime, id, dir, temp } = fixture(t);
  assert.throws(() => dispatcher(dir, randomUUID()));
  assert.throws(() => initialize(dir, input));
  for (const patch of [{ teams: [randomUUID()] }, { teams: [team, shared] }, { slug: 'other/app' },
    { base: 'main' }, { checkout: '4' }, { workspace: randomUUID() }, { complete: false }])
    assert.throws(() => host.preflight({ ...scope, ...patch }, runtime));
  assert.throws(() => host.withIssue(scope, '../unsafe', () => {}));
  assert.throws(() => initialize(join(temp, 'bad'), { workspace, routes: [route, route] }));
  const alias = join(temp, 'link'), copy = join(temp, 'copy');
  symlinkSync(dir, alias);
  assert.throws(() => dispatcher(alias, id));
  cpSync(dir, copy, { recursive: true });
  assert.throws(() => dispatcher(copy, id));
  mkdirSync(join(temp, '.git'));
  assert.throws(() => initialize(join(temp, 'in-source'), input));
  chmodSync(dir, 0o755);
  assert.throws(() => host.preflight(scope, runtime));
});

test('promotions serialize across owners with the same immutable repository ID', async t => {
  const { host } = fixture(t);
  await host.withPromotion(scope, async () => {
    await assert.rejects(host.withPromotion({ ...scope, teams: [shared] }, () => assert.fail()), /busy/);
    assert.equal(await host.withIssue(scope, issue, () => true), true);
  });
  assert.equal(await host.withPromotion(scope, () => true), true);
});

test('CLI preflight reads only, with separate denial and input errors', t => {
  const { id, dir, runtime, temp } = fixture(t);
  const runCli = (args, payload) => spawnSync(process.execPath, [fileURLToPath(cli), ...args],
    { encoding: 'utf8', input: JSON.stringify(payload) });
  const args = ['preflight', dir, id];
  const snapshot = { scope, runtime };
  const saved = readFileSync(join(dir, 'dispatcher.json'));
  assert.equal(runCli(args, snapshot).status, 0);
  assert.equal(runCli(args, { scope, runtime: { ...runtime, scheduled: false } }).status, 1);
  const invalid = runCli(args, { scope: { ...scope, slug: 'private-info' }, runtime });
  assert.equal(invalid.status, 2);
  assert.doesNotMatch(invalid.stderr + invalid.stdout, /private-info/);
  assert.deepEqual(readFileSync(join(dir, 'dispatcher.json')), saved);
  assert.deepEqual(readdirSync(dir), ['dispatcher.json']);
  const init = runCli(['init', join(temp, 'new')], input);
  assert.equal(init.status, 0, init.stderr);
  assert.equal(init.stdout.trim().length, 36);
});
