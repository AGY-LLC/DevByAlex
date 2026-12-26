import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, claim, recordCheckpoint, sessionReference } from '../knowledge/workflow/linear.mjs';

const scope = { workspace: 'work', teams: ['A', 'B'], repository: '7', checkout: '7', complete: true };
const head = 'b'.repeat(40), main = 'a'.repeat(40), changeHead = 'c'.repeat(40);
const old = '2025-01-01T00:00:00Z', recent = '2026-02-01T00:00:00Z';
const ready = { id: 'A-1', workspace: 'work', team: 'A', repository: '7', state: 'Ready',
  claim: null, assignee: null, delegate: null, executorLabel: null, openPR: false, hold: false, prHold: false, blocked: false, verifiedScope: true,
  version: '1', migrated: false, createdAt: recent, labels: [], pendingDecision: false };
const assigned = (issue, patch) => ({ ...issue, ...patch, version: '2',
  labels: [...issue.labels, 'Executor › ' + patch.executorLabel] });
const queue = (...issues) => check({ action: 'queue', scope, issues });
const review = { head: changeHead, passed: true, independent: true, contributors: ['owner'], reviewer: 'peer' };
const staged = { ...ready, changeHead, state: 'Awaiting Promotion', stagingHead: head, stagingVerified: true, review };
const batch = { head, main, prHold: false, pendingDecision: false, liveMain: main, liveHead: head, checkedHead: head, checksPassed: true,
  review: { ...review, head, base: main }, included: ['A-1', 'B-1'], allChangesMapped: true };
const promote = (override = {}, other = {}) => check({ action: 'promote', scope, batch: { ...batch, ...override },
  issues: [staged, { ...staged, id: 'B-1', team: 'B', ...other }] });

test('alarms first, then original opening time, including migrated work', () => {
  assert.deepEqual(queue(ready, { ...ready, id: 'B-1', labels: ['alarm-3'] },
    { ...ready, id: 'A-2', migrated: true, originalCreatedAt: old }), ['B-1', 'A-2', 'A-1']);
  assert.throws(() => queue({ ...ready, migrated: true }));
  assert.throws(() => queue(ready, ready));
  for (const labels of [undefined, null, [null], [' '], [{ name: 'alarm-1' }]])
    assert.throws(() => queue(ready, { ...ready, id: 'A-2', labels }), /Incomplete queue metadata/);
});

test('no pickup on missing scope, foreign target, existing claims, holds or parked work', () => {
  for (const key of ['complete', 'checkout', 'workspace', 'teams'])
    assert.throws(() => check({ action: 'queue', issues: [ready], scope: { ...scope, [key]: undefined } }));
  for (const item of [{ workspace: 'other' }, { team: 'C' }, { repository: '8' }, { claim: 'worker' },
    { hold: true }, { prHold: true }, { openPR: true }, { verifiedScope: false }, { blocked: true },
    ...['Triage','Draft','Deferred','Open','Blocked','Waiting on Alex','Done'].map(state => ({ state }))])
    assert.deepEqual(queue({ ...ready, ...item }), []);
});

test('two sessions sharing the same lock acquire one story once', async () => {
  let current = ready, chain = Promise.resolve(), writes = 0;
  const runner = {
    exclusive: (key, operation) => {
      assert.equal(key, '["work","A-1"]');
      return chain = chain.then(operation);
    },
    read: async () => current,
    write: async (_, patch) => { writes++; current = assigned(current, patch); }
  };
  const take = token => claim(scope, ready.id,
    { executor: token, token, expiresAt: '2099-01-01T00:00:00Z' }, runner);
  assert.deepEqual(await Promise.all([take('a'), take('b')]), [true, false]);
  assert.equal(writes, 1);
  current = ready;
  runner.write = async () => { current = { ...current, state: 'Waiting on Alex', hold: true }; };
  assert.equal(await take('c'), false);
});

test('promotion covers all owners including self and requires fresh checks and independent reviews', () => {
  assert.equal(promote(), true);
  for (const patch of [{ prHold: true }, { prHold: undefined }, { pendingDecision: true },
    { pendingDecision: undefined }, { liveHead: main }, { liveMain: head }, { checkedHead: main }, { checksPassed: false },
    { included: ['A-1'] }, { included: ['A-1','A-1'] }, { allChangesMapped: false },
    { review: { ...batch.review, reviewer: 'owner' } }, { review: { ...batch.review, base: head } }])
    assert.equal(promote(patch), false);
  for (const patch of [{ state: 'Verifying' }, { stagingHead: main }, { prHold: true }, { hold: true },
    { stagingVerified: false }, { review: { ...review, head } }, { review: { ...review, independent: false } }])
    assert.equal(promote({}, patch), false);
  assert.equal(check({ action: 'promote', scope, batch: { ...batch, included: ['A-1'] }, issues: [staged] }), true);
});

test('main inclusion and current acceptance on each surface are required per issue', () => {
  const issue = { ...staged, state: 'Verifying', surfaces: ['web','ios'] };
  const evidence = { main, included: true, changeHead, issueId: issue.id, version: issue.version,
    results: issue.surfaces.map(surface => ({ surface, main, live: true, accepted: true, proof: 'run-1' })) };
  const done = (patch, context = {}) => check({ action: 'done', scope,
    issues: [{ ...issue, ...context }], evidence: { ...evidence, ...patch } });
  assert.equal(done({}), true);
  assert.equal(done({}, { labels: ['Alex decision'] }), false);
  const failed = { ...evidence.results[0], accepted: false };
  assert.equal(done({ results: [...evidence.results, failed] }), false);
  assert.equal(done({ results: [failed, evidence.results[0]] }), false);
  for (const patch of [{ included: false }, { version: '0' }, { results: evidence.results.slice(0, 1) },
    { main: head }, { issueId: 'B-1' }]) assert.equal(done(patch), false);
  for (const patch of [{ state: 'Open' }, { hold: true }, { surfaces: [] }]) assert.equal(done({}, patch), false);
});

test('an expired waiter cannot claim and revoked scope cannot start work', async t => {
  let now = 0, writes = 0, current = ready;
  t.mock.method(Date, 'now', () => now);
  const runner = {
    exclusive: (_, operation) => operation(),
    read: async () => { now += 1000; return current; },
    write: async (_, patch) => { writes++; current = { ...assigned(current, patch), verifiedScope: false }; }
  };
  const take = expiry => claim(scope, ready.id,
    { executor: 'worker', token: 'one', expiresAt: new Date(expiry).toISOString() }, runner);
  assert.equal(await take(500), false);
  assert.equal(writes, 0);
  assert.equal(await take(5000), false);
  assert.equal(writes, 1);
});

const repo = { ...scope, teams: ['A'], base: 'staging', slug: 'owner/project' };
const run = { token: 'run', executor: 'agent', version: '1', expiresAt: '2099-01-01T00:00:00Z', head: changeHead, testsPassed: true };
const remote = { repository: '7', slug: repo.slug, branch: 'codex/fix', head: changeHead, liveHead: changeHead,
  executor: 'agent', checks: 'tests passed', next: 'Review the PR', pr: 4 };
const task = { ...ready, claim: run, changeHead, pendingDecision: false, review, state: 'In Progress',
  executorLabel: run.executor, labels: ['Executor › ' + run.executor] };
const gate = (action, issue = task, extra = {}) => check({ action, scope: repo, issues: [issue], run, remote, ...extra });

const local = '00000000-0000-4000-8000-000000000001';
const session = 'codex:' + local;
const other = 'claude:' + local;

test('only verified host IDs produce private references, with no transcript or unrelated fields', () => {
  const web = 'session_000000000';
  const env = { CODEX_THREAD_ID: local, CLAUDE_CODE_SESSION_ID: local, extra: 'unrelated' };
  assert.deepEqual(sessionReference('codex', env),
    { session, href: 'codex://threads/' + local, command: 'codex resume ' + local });
  const cli = { session: other, href: null, command: 'claude --resume ' + local };
  const href = 'https://claude.ai/code/' + web;
  assert.deepEqual(sessionReference('claude', env), cli);
  const bridge = sessionReference('claude', { ...env, CLAUDE_CODE_BRIDGE_SESSION_ID: web });
  assert.deepEqual(bridge, { ...cli, bridge: web, href });
  const context = { remote: { ...remote, ...bridge } };
  const item = { ...task, claim: { ...run, session: other } };
  const saved = gate('checkpoint', item, context);
  assert.equal(saved.href, href);
  assert.equal(saved.command, cli.command);
  assert.equal(gate('resume', item, { ...context, saved }), true);
  assert.equal(gate('resume', item, { remote: { ...remote, session: other }, saved }), false);
  assert.throws(() => gate('checkpoint', item, { remote: { ...context.remote, bridge: web + '/' } }));
  assert.throws(() => gate('checkpoint', { ...task, claim: null }, { remote: { ...remote, session, bridge: web } }));
  assert.deepEqual(sessionReference('claude', { ...env, CLAUDE_CODE_REMOTE_SESSION_ID: web }),
    { session: 'claude:' + web, href, command: null });
  assert.throws(() => sessionReference('other', env));
  assert.throws(() => sessionReference('codex', { CODEX_THREAD_ID: local + '\nnext' }));
  for (const input of [{}, { CLAUDE_CODE_SESSION_ID: web }, { ...env, CLAUDE_CODE_REMOTE_SESSION_ID: web + '/' },
    { ...env, CLAUDE_CODE_REMOTE_SESSION_ID: web, CLAUDE_CODE_BRIDGE_SESSION_ID: web + 'a' }])
    assert.throws(() => sessionReference('claude', input));
});

test('a reservation requires a known decision state before writing, on readback and at start', async () => {
  const owner = { ...run, session };
  const { pendingDecision, ...legacy } = ready;
  const take = (read, write) => claim(repo, ready.id, owner, { exclusive: (_, fn) => fn(), read, write });
  for (const item of [legacy, ...[null, true, 'false', 0].map(value => ({ ...ready, pendingDecision: value }))]) {
    assert.deepEqual(queue(item), []);
    assert.equal(await take(() => item, () => assert.fail('unexpected claim write')), false);
  }

  let current = ready;
  assert.equal(await take(() => current, (_, patch) => {
    current = assigned(legacy, patch);
  }), false);
  const saved = { ...owner, version: '2' };
  assert.equal(gate('start', current, { run: saved }), false);
  const runtime = { operation: 'renew', issueId: current.id, exclusive: true, localPreserved: true,
    remoteReconciled: true, session, ownerVerified: true, revoked: false };
  assert.equal(gate('recover', current, { run: saved, runtime }), false);
  // A reconciled read of the same reservation can authorize its owner again.
  const confirmed = { ...current, pendingDecision: false };
  assert.equal(gate('start', confirmed, { run: saved }), true);
  assert.equal(gate('recover', confirmed, { run: saved, runtime }), true);
  assert.equal(gate('recover', confirmed, { run: saved,
    runtime: { ...runtime, operation: 'release', handoffSaved: true, ownerReleased: true } }), true);
});

test('session stays bound through claim, publication and checkpoint readback', async () => {
  const owner = { ...run, session };
  let current = ready;
  const io = { exclusive: (_, fn) => fn(), read: () => current,
    write: (_, patch) => { current = assigned(current, patch); } };
  await assert.rejects(claim(repo, ready.id, { ...owner, session: session + ':extra' }, io));
  assert.equal(current, ready);
  assert.equal(await claim(repo, ready.id, owner, io), true);
  assert.deepEqual(current.claim, { executor: run.executor, token: run.token, expiresAt: run.expiresAt,
    session, previous: ready.version });
  const item = { ...task, claim: current.claim };
  const context = { run: owner, remote: { ...remote, session } };
  assert.equal(gate('start', current, { run: { ...owner, version: '2', session: other } }), false);
  assert.equal(gate('publish', item, context), true);
  assert.equal(gate('publish', item), false);
  const saved = gate('checkpoint', item, context);
  assert.equal(saved.command, 'codex resume ' + local);
  assert.equal(gate('resume', item, { ...context, saved }), true);
  for (const patch of [{ session: other }, { command: 'different' }, { href: null }])
    assert.equal(gate('resume', item, { ...context, saved: { ...saved, ...patch } }), false);
  assert.throws(() => gate('checkpoint', item, { remote: { ...remote, session: other } }));
  current = ready;
  assert.equal(await claim(repo, ready.id, owner, { ...io, write: (_, patch) => {
    current = { ...assigned(ready, patch), claim: { ...patch.claim, session: other } };
  } }), false);
});

test('sleep keeps the reservation and requires fresh authorization before acting', () => {
  const expired = { ...run, session, expiresAt: old };
  const item = { ...task, claim: expired };
  const request = { operation: 'renew', issueId: item.id, exclusive: true, localPreserved: true,
    remoteReconciled: true, session, ownerVerified: true, revoked: false };
  const recover = (patch, issue = {}, expected = {}) => gate('recover', { ...item, ...issue },
    { run: { ...expired, ...expected }, runtime: { ...request, ...patch } });
  assert.deepEqual(queue({ ...ready, claim: expired }), []);
  assert.equal(gate('publish', item, { run: expired }), false);
  assert.equal(recover({}), true);
  for (const patch of [{ ownerVerified: false }, { issueId: 'other' }, { exclusive: false }, { session: other },
    { remoteReconciled: false }, { localPreserved: false }, { revoked: true }, { revoked: undefined }])
    assert.equal(recover(patch), false);
  for (const patch of [{ hold: true }, { prHold: true }, { blocked: true }, { pendingDecision: true },
    { state: 'Done' }, { state: 'Waiting on Alex' }, { version: 'next' }, { claim: null }])
    assert.equal(recover({}, patch), false);
  for (const patch of [{ token: 'changed' }, { expiresAt: recent }, { executor: 'another' }, { session: other }])
    assert.equal(recover({}, {}, patch), false);

  const handoff = { operation: 'release', handoffSaved: true };
  assert.equal(recover(handoff), false);
  assert.equal(recover({ ...handoff, ownerReleased: true }), true);
  assert.equal(recover({ ...handoff, ownerReleased: true, session: other }), false);
  const manual = { ...handoff, session: other, ownerVerified: false, alexReleasedRun: run.token, revoked: true };
  assert.equal(recover(manual), true);
  for (const patch of [{ revoked: false }, { handoffSaved: false }, { alexReleasedRun: 'different' }])
    assert.equal(recover({ ...manual, ...patch }), false);
  assert.equal(recover({}, { claim: run }, { session: undefined, expiresAt: run.expiresAt }), false);
  assert.equal(gate('publish', item, { run: expired }), false);
});

test('a handoff may release the exact claim while leaving decisions and holds intact', () => {
  const owner = { ...run, session };
  const runtime = { operation: 'release', issueId: task.id, exclusive: true, localPreserved: true,
    remoteReconciled: true, handoffSaved: true, session, ownerVerified: true, ownerReleased: true, revoked: false };
  const manual = { ...runtime, session: other, ownerVerified: false, ownerReleased: false,
    alexReleasedRun: owner.token, revoked: true };
  for (const patch of [{ pendingDecision: true }, { hold: true }, { prHold: true }, { blocked: true },
    { state: 'Waiting on Alex', pendingDecision: true, hold: true }, { state: 'Blocked', blocked: true },
    { state: 'Deferred' }]) {
    const issue = Object.freeze({ ...task, claim: owner, ...patch });
    const recover = runtime => gate('recover', issue, { run: owner, runtime });
    assert.equal(recover(runtime), true);
    assert.equal(recover(manual), true);
    for (const invalid of [{ ...manual, revoked: false }, { ...manual, alexReleasedRun: 'other' },
      { ...runtime, operation: 'renew' }, { ...runtime, ownerReleased: false }, { ...runtime, handoffSaved: false }])
      assert.equal(recover(invalid), false);
    assert.equal(gate('publish', issue, { run: owner }), false);
    assert.deepEqual(queue({ ...issue, claim: null }), []);
  }
  for (const patch of [{ state: 'Done' }, { team: 'other' }, { version: '2' }, { prHold: null },
    { pendingDecision: undefined }, { claim: null }])
    assert.equal(gate('recover', { ...task, claim: owner, ...patch }, { run: owner, runtime }), false);
});

test('scheduled preflight checks actual runtime, routing, labels and exclusion', () => {
  const names = ['Draft','Triage','Open','Ready','Claimed','In Progress','Needs Review','In Review','Ready to Merge',
    'Verifying','Awaiting Promotion','Ready for Release','Done','Blocked','Waiting on Alex','Deferred','Canceled','Duplicate'];
  const runtime = { scheduled: true, readOnly: true, workspace: repo.workspace, repository: '7', base: 'staging',
    team: 'A', identity: 'bot', states: Object.fromEntries(names.map((name, id) => [name, String(id)])),
    labels: { 'alarm-1': 'a', 'alarm-2': 'b', 'alarm-3': 'c', 'Alex decision': 'd' }, holdsReadable: true, privateAlerts: true,
    destination: 'Linear', githubIssueWrites: false, coordination: { verified: true, mode: 'single-dispatcher', id: 'one' } };
  const probe = patch => check({ action: 'preflight', scope: repo, issues: [], runtime: { ...runtime, ...patch } });
  assert.equal(probe({}), true);
  for (const value of [undefined, 'a', ' ', null]) {
    assert.equal(probe({ labels: { ...runtime.labels, 'Alex decision': value } }), false);
  }
  for (const patch of [{ team: 'B' }, { states: { ...runtime.states, Done: '1' } }, { labels: {} }, { scheduled: false },
    { coordination: {} }, { holdsReadable: false }, { githubIssueWrites: true }, { base: 'main' }]) assert.equal(probe(patch), false);
});

test('complete scan findings and written tasks open without becoming claims', () => {
  const report = { workspace: repo.workspace, team: 'A', repository: repo.repository,
    kind: 'scan', duplicate: false, openPR: false, pendingDecision: false, missing: [] };
  const intake = (patch = {}, issues = []) => check({ action: 'intake', scope: repo, issues, report: { ...report, ...patch } });
  for (const kind of ['scan', 'written']) {
    assert.deepEqual(intake({ kind }), { create: true, state: 'Open' });
    assert.deepEqual(intake({ kind, missing: ['affected screen'] }), { create: true, state: 'Triage' });
    assert.deepEqual(intake({ kind, pendingDecision: true }),
      { create: true, state: 'Open', askInSession: true, pendingDecision: true, addLabel: 'Alex decision' });
  }
  assert.deepEqual(intake({ kind: 'draft', missing: ['scope'] }), { create: true, state: 'Draft' });
  for (const patch of [{ kind: 'clean' }, { duplicate: true }, { openPR: true }])
    assert.deepEqual(intake(patch), { create: false });
  for (const match of [ready, task, { ...ready, hold: true, state: 'Waiting on Alex' }])
    assert.deepEqual(intake({}, [match]), { create: false });
  for (const patch of [{ kind: 'unknown' }, { workspace: 'elsewhere' }, { team: 'other' }, { repository: '8' },
    { duplicate: null }, { openPR: undefined }, { pendingDecision: null }, { missing: null }, { missing: [' '] }])
    assert.throws(() => intake(patch));
  assert.throws(() => intake({}, [{ ...ready, repository: '8' }]));
  assert.throws(() => check({ action: 'intake', scope: repo, issues: [] }));
});

test('only unattended automation parks new decisions, even when a scan becomes interactive', () => {
  const report = { workspace: repo.workspace, team: 'A', repository: '7', kind: 'scan',
    duplicate: false, openPR: false, pendingDecision: true, missing: [], automated: true, alexPresent: false };
  const intake = (runtime, patch) => check({ action: 'intake', scope: repo, issues: [], runtime,
    report: { ...report, ...patch } });
  for (const runtime of [{ scheduled: true, alexPresent: false }, { automated: true, alexPresent: false }]) {
    assert.deepEqual(intake(runtime),
      { create: true, state: 'Waiting on Alex', askInSession: false, pendingDecision: true });
    assert.deepEqual(intake(runtime, { kind: 'draft' }), { create: true, state: 'Draft' });
    assert.deepEqual(intake(runtime, { duplicate: true }), { create: false });
  }
  for (const runtime of [undefined, {}, { automated: true }, { scheduled: true, alexPresent: true },
    { automated: false, alexPresent: false }, { automated: true, alexPresent: 'false' }]) {
    assert.deepEqual(intake(runtime, { kind: 'written', missing: ['scope'] }),
      { create: true, state: 'Triage', askInSession: true, pendingDecision: true, addLabel: 'Alex decision' });
  }
});

test('asking in session preserves the stage and cannot bypass a hold or pending decision', () => {
  const pending = { ...task, pendingDecision: true };
  const route = (patch, alexPresent = true) => gate('decision', { ...pending, ...patch },
    { runtime: { automated: true, alexPresent } });
  for (const state of ['Ready', 'In Progress', 'In Review', 'Verifying', 'Awaiting Promotion']) {
    assert.deepEqual(route({ state }), { state, askInSession: true, pendingDecision: true, addLabel: 'Alex decision' });
    assert.deepEqual(route({ state }, false),
      { state: 'Waiting on Alex', askInSession: false, pendingDecision: true });
  }
  for (const labels of [undefined, null, [' '], [{ name: 'Alex decision' }]]) {
    assert.equal(route({ labels }, false), false);
    assert.equal(route({ labels }), false);
  }
  const parked = route({}, false);
  for (const holds of [{}, { hold: true }, { hold: true, prHold: true }, { prHold: true, blocked: true }]) {
    const item = Object.freeze({ ...pending, ...parked, ...holds });
    assert.deepEqual(route(item), { ...parked, askInSession: true });
    assert.equal(route(item, false), false);
    assert.equal(gate('decision', item), false);
    assert.equal(gate('publish', item), false);
  }
  for (const key of ['hold', 'prHold', 'blocked']) assert.equal(route({ ...parked, [key]: null }), false);
  for (const state of ['Draft', 'Deferred', 'Blocked', 'Done', 'Duplicate', 'Canceled', 'other'])
    assert.equal(route({ state }), false);
  for (const patch of [{ hold: true }, { prHold: true }, { blocked: true }, { pendingDecision: false },
    { version: null }, { repository: '8' }]) assert.equal(route(patch, false), false);
  assert.deepEqual(queue({ ...ready, ...route({ state: 'Ready' }) }), []);
  assert.equal(gate('publish', { ...pending, ...route({}) }), false);
  assert.equal(promote({}, route({ state: 'Awaiting Promotion' })), false);
});

test('readiness excludes new or unverifiable scope and queue never substitutes a named issue', () => {
  const issue = { ...ready, state: 'Open', duplicate: false, independentlyTestable: true, pendingDecision: false,
    newScope: false, defect: true, reproduced: true };
  assert.equal(gate('ready', issue), true);
  for (const patch of [{ defect: undefined }, { duplicate: true }, { newScope: true }, { independentlyTestable: false },
    { state: 'Draft' }, { state: 'Triage' }, { state: 'Deferred' }, { reproduced: false }, { pendingDecision: true }])
    assert.equal(gate('ready', { ...issue, ...patch }), false);
  assert.deepEqual(gate('queue', ready, { target: 'A-2' }), []);
  assert.deepEqual(gate('queue', ready, { target: 'A-1' }), ['A-1']);
});

test('only explicitly unowned work enters Ready, a targeted queue or a claim', async () => {
  const item = { ...ready, duplicate: false, newScope: false, independentlyTestable: true, defect: false };
  const alarm = { ...item, labels: ['alarm-1'] };
  for (const patch of [{ assignee: 'human' }, { assignee: undefined }, { delegate: 'app' },
    { delegate: undefined }, { executorLabel: 'agent' }, { executorLabel: undefined },
    { labels: ['Executor › agent'] }, { labels: ['alarm-1', ' executor›Other '] },
    { executorLabel: 'agent', labels: ['Executor › agent'] }]) {
    const occupied = { ...alarm, ...patch };
    assert.equal(gate('ready', { ...occupied, state: 'Open' }), false);
    assert.deepEqual(gate('queue', occupied, { target: ready.id }), []);
    assert.deepEqual(queue(occupied, { ...item, id: 'A-2' }), ['A-2']);
    assert.equal(await claim(repo, ready.id, run, { exclusive: (_, op) => op(),
      read: () => occupied, write: () => assert.fail('occupied') }), false);
  }
  assert.deepEqual(queue(alarm, { ...item, id: 'A-2' }), [alarm.id, 'A-2']);
});

test('claim checks the original version and labels even when a writer mutates its input', async () => {
  for (const mode of ['ok', 'lost-alarm', 'stale', 'refused', 'moved']) {
    const current = { ...ready, labels: ['alarm-1'] };
    const result = await claim(scope, current.id, run, { exclusive: (_, op) => op(),
      read: () => current,
      write(id, patch, expected) {
        assert.equal(id, ready.id);
        assert.deepEqual(expected, current);
        assert.equal(patch.executorLabel, run.executor);
        Object.assign(current, assigned(current, patch));
        if (mode === 'lost-alarm') current.labels.shift();
        if (mode === 'moved') current.team = 'B';
        if (mode === 'stale') current.version = ready.version;
        if (mode === 'refused') return false;
      }
    });
    assert.equal(result, mode === 'ok');
  }
});

test('lease and evidence are current at start, publication and merge', () => {
  const claimed = { ...task, state: 'Claimed' };
  assert.equal(gate('start', claimed), true);
  assert.equal(gate('publish'), true);
  for (const patch of [{ token: 'other' }, { version: '2' }, { executor: 'other' }, { expiresAt: old }]) {
    assert.equal(gate('start', claimed, { run: { ...run, ...patch } }), false);
    assert.equal(gate('publish', task, { run: { ...run, ...patch } }), false);
  }
  const pr = { number: 4, head: changeHead, liveHead: changeHead, checkedHead: changeHead, base: main,
    target: 'staging', liveBase: main, checksPassed: true, approvalsMet: true, hold: false };
  const merge = { ...task, state: 'Ready to Merge' };
  const saved = gate('checkpoint', merge);
  assert.equal(gate('merge', merge, { pr, saved }), true);
  for (const mismatch of [{ labels: [] }, { labels: ['Executor › other'] },
    { labels: ['Executor › agent', 'Executor › other'] }, { executorLabel: null },
    { executorLabel: 'other' }, { delegate: 'someone' }, { assignee: 'someone' }]) {
    assert.equal(gate('start', { ...claimed, ...mismatch }), false);
    assert.equal(gate('publish', { ...task, ...mismatch }), false);
    assert.equal(gate('merge', { ...merge, ...mismatch }, { pr, saved }), false);
  }
  assert.equal(gate('merge', { ...merge, labels: ['Alex decision'] }, { pr, saved }), false);
  for (const patch of [{ verifiedScope: false }, { duplicate: true }, { newScope: true },
    { independentlyTestable: false }, { defect: true, reproduced: false }]) {
    assert.deepEqual(gate('queue', { ...ready, ...patch }), []);
    assert.equal(gate('start', { ...claimed, ...patch }), false);
    assert.equal(gate('publish', { ...task, ...patch }), false);
    assert.equal(gate('merge', { ...merge, ...patch }, { pr, saved }), false);
  }
  assert.equal(gate('merge', merge, { pr }), false);
  for (const patch of [{ liveBase: head }, { number: 7 }, { hold: true }, { approvalsMet: false },
    { checkedHead: main }, { target: 'main' }, { checksPassed: false }])
    assert.equal(gate('merge', merge, { pr: { ...pr, ...patch }, saved }), false);
});

test('push checkpoint is idempotent, private, linked and checked against remote on resume', () => {
  const saved = gate('checkpoint');
  assert.deepEqual(saved, gate('checkpoint'));
  assert.ok(!JSON.stringify(saved).includes('"token"'));
  assert.deepEqual(saved.links.map(l => l.url), ['https://github.com/owner/project/commit/' + changeHead,
    'https://github.com/owner/project/pull/4']);
  assert.equal(gate('resume', task, { saved }), true);
  assert.equal(gate('resume', { ...task, hold: true }, { saved }), false);
  assert.equal(gate('resume', { ...task, id: 'other' }, { saved }), false);
  assert.equal(gate('resume', task, { saved: { ...saved, links: [] } }), false);
  for (const patch of [{ branch: 'codex/b' }, { head, liveHead: head }, { pr: 5 }, { pr: null }, { next: 'Rebase' }])
    assert.equal(gate('resume', task, { saved, remote: { ...remote, ...patch } }), false);
  for (const patch of [{ head }, { pr: undefined }, { slug: 'other/repo' }, { next: '' }, { repository: '8' }])
    assert.throws(() => gate('checkpoint', task, { remote: { ...remote, ...patch } }));
  assert.equal(gate('checkpoint', task, { remote: { ...remote, pr: null } }).links.length, 1);
});

test('staged acceptance requires the right issue, change, staging deployment and checks', () => {
  const issue = { ...staged, state: 'Verifying', pendingDecision: false };
  const evidence = { issueId: issue.id, version: issue.version, changeHead, liveHead: head, checkedHead: head,
    included: true, checksPassed: true, accepted: true, deployedHead: head, proof: 'staging-run' };
  assert.equal(gate('stage', issue, { evidence }), true);
  assert.equal(gate('stage', { ...issue, labels: ['Alex decision'] }, { evidence }), false);
  for (const patch of [{ deployedHead: main }, { changeHead: main }, { issueId: 'B-1' },
    { checksPassed: false }, { accepted: undefined }, { proof: '' }])
    assert.equal(gate('stage', issue, { evidence: { ...evidence, ...patch } }), false);
});

test('a pending label outranks a stale flag from intake through promotion', async () => {
  const labels = ['alarm-1', 'Alex decision'];
  const open = { ...ready, labels, state: 'Open', independentlyTestable: true, duplicate: false, newScope: false, defect: false };
  assert.equal(gate('ready', open), false);
  assert.deepEqual(queue({ ...ready, labels }), []);
  assert.equal(await claim(repo, ready.id, run, {
    exclusive: (_, fn) => fn(), read: () => ({ ...ready, labels }), write: () => assert.fail('held')
  }), false);
  const pending = { ...task, labels };
  const saved = gate('checkpoint', pending);
  assert.equal(gate('resume', pending, { saved }), false);
  assert.equal(gate('publish', pending), false);
  assert.equal(gate('start', { ...pending, state: 'Claimed' }), false);
  assert.equal(promote({}, { labels }), false);
  for (const patch of [{ labels: undefined }, { labels: [{ name: 'Alex decision' }] },
    { labels: [' alex DECISION '] }, { pendingDecision: undefined }, { labels: [], pendingDecision: true }]) {
    assert.equal(promote({}, patch), false);
    assert.equal(gate('resume', { ...task, ...patch }, { saved }), false);
  }
});

test('attended questions keep their stage and an existing decision label cannot be parked by another run', () => {
  const runtime = { alexPresent: true };
  const labeled = { ...task, labels: ['Alex decision'] };
  assert.deepEqual(gate('decision', labeled, { runtime }),
    { state: task.state, askInSession: true, pendingDecision: true });
  assert.equal(gate('decision', labeled, { runtime: { scheduled: true, alexPresent: false } }), false);
  assert.deepEqual(gate('decision', { ...task, state: 'Blocked', blocked: true, pendingDecision: true }, { runtime }),
    { state: 'Blocked', askInSession: true, pendingDecision: true, addLabel: 'Alex decision' });
  assert.equal(gate('decision', { ...labeled, state: 'Done' }, { runtime }), false);
});

test('CLI checks real stdin, distinguishes invalid data and does not echo secrets', async () => {
  const { spawnSync } = await import('node:child_process');
  const script = new URL('../knowledge/workflow/linear.mjs', import.meta.url);
  const { fileURLToPath } = await import('node:url');
  const cli = (args, input) => spawnSync(process.execPath, [fileURLToPath(script), ...args], { input, encoding: 'utf8' });
  const input = JSON.stringify({ scope: repo, issues: [task], run, remote });
  assert.equal(cli(['--help']).status, 0);
  assert.deepEqual(JSON.parse(cli(['checkpoint'], input).stdout), gate('checkpoint'));
  assert.equal(cli(['publish'], input).status, 0);
  assert.equal(cli(['start'], input).status, 1);
  assert.equal(cli(['start'], JSON.stringify({ action: 'publish' })).status, 2);
  const bad = cli(['publish'], 'private-invalid-data');
  assert.equal(bad.status, 2);
  assert.doesNotMatch(bad.stderr, /private-invalid-data/);
});

test('remote progress is confirmed after ambiguous writes and drift stops the runner', async () => {
  let saved, writes = 0, live = remote;
  const read = async () => ({ issue: task, remote: live, saved });
  const upsert = async (id, note) => {
    assert.equal(id, task.id);
    writes++;
    saved = note;
    throw Error('timeout');
  };
  const save = writer => recordCheckpoint(repo, task.id, { read, upsert: writer });
  await save(upsert);
  await save(upsert);
  assert.equal(writes, 1);
  live = { ...remote, next: 'Resolve findings' };
  await save(upsert);
  assert.equal(writes, 2);
  live = { ...live, pr: null };
  await save(upsert);
  assert.equal(saved.pr, null);
  assert.equal(writes, 3);
  saved = undefined;
  await assert.rejects(save(async () => {}), /Reconcile/);
  await assert.rejects(save(async (_, note) => { saved = note; live = { ...remote, head, liveHead: head }; }), /Reconcile/);
  await assert.rejects(recordCheckpoint(repo, 'B-2', { read, upsert }), /Issue changed/);
});
