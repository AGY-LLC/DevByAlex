import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check } from '../knowledge/workflow/linear.mjs';
import { initialize, dispatcher } from '../tools/linear-dispatcher.mjs';
import { claimReleasedDraft, startReleasedDraft } from '../tools/linear-draft-handoff.mjs';

const workspace = randomUUID(), team = randomUUID(), issueId = randomUUID();
const route = { team, repository: '123', slug: 'org/project', base: 'staging' };
const scope = { workspace, teams: [team], repository: '123', checkout: '123',
  slug: route.slug, base: route.base, complete: true };
const head = 'a'.repeat(40), base = 'b'.repeat(40);

function fixture(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'draft-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'dispatcher');
  const host = dispatcher(path, initialize(path, { workspace, routes: [route] }));
  const issue = { workspace, team, id: issueId, repository: '123', version: 'open-1', state: 'Open',
    claim: null, executorLabel: null, assignee: null, delegate: null, openPR: true, labels: ['alarm-1'],
    newScope: false, duplicate: false, verifiedScope: true, independentlyTestable: true,
    defect: true, reproduced: true, pendingDecision: false, blocked: false, hold: false, prHold: false };
  const remote = { repository: '123', slug: route.slug, head, liveHead: head, branch: 'fix/sync',
    pr: 23, executor: 'Codex', session: 'codex:' + randomUUID(), checks: 'CI passed', next: 'Continue draft' };
  const saved = check({ action: 'checkpoint', scope, issues: [issue], remote });
  const pr = { state: 'OPEN', draft: true, number: 23, repository: '123', sameRepository: true,
    matchCount: 1, branch: remote.branch, target: 'staging', base, liveBase: base, head, liveHead: head, hold: false };
  const run = { executor: 'Claude', session: 'claude:' + randomUUID(), token: randomUUID(),
    expiresAt: new Date(Date.now() + 60000).toISOString() };
  const grant = { id: randomUUID(), scope: structuredClone(scope), issueId, version: issue.version,
    run: structuredClone(run), pr: 23, base, checkpoint: saved.key, localHead: head, checkoutClean: true,
    automated: false, scheduled: false, active: true, release: { token: randomUUID(), session: remote.session,
      issueId, checkpoint: saved.key, pr: 23, ownerReleased: true, verified: true, revoked: false } };
  const state = { issue, remote, saved, pr };
  const log = [];
  const io = { dispatcher: host, read: async () => state, authorize: async () => grant,
    writeIfCurrent: async (expected, patch, grantId) => {
      assert.deepEqual(expected, state);
      assert.equal(grantId, grant.id);
      log.push(patch.issue.state);
      Object.assign(issue, patch.issue, { version: randomUUID() });
      if (patch.issue.claim) {
        issue.labels.push('Executor › ' + patch.issue.claim.executor);
        state.remote = patch.remote;
        state.saved = patch.saved;
      }
      return true;
    } };
  const take = () => claimReleasedDraft({ scope, issueId, run }, io);
  const start = version => startReleasedDraft({ scope, issueId, run, version }, io);
  return { issue, remote, saved, pr, run, grant, io, log, take, start, state };
}

test('only one session can continue the released draft on its own branch', async t => {
  const f = fixture(t);
  const other = { ...f.run, session: 'codex:' + randomUUID(), token: randomUUID() };
  const [winner, loser] = await Promise.allSettled([f.take(),
    claimReleasedDraft({ scope, issueId, run: other }, { ...f.io, authorize: async () => ({ ...f.grant, run: other }) })]);
  assert.equal(winner.status, 'fulfilled');
  assert.equal(winner.value.session, f.run.session);
  assert.equal(winner.value.version, f.issue.version);
  assert.equal(winner.value.head, head);
  assert.equal(winner.value.pr, 23);
  assert.match(loser.reason.message, /busy/);
  assert.equal(await f.take(), false);
  assert.deepEqual(f.log, ['Ready', 'Claimed']);
  assert.deepEqual(f.issue.labels, ['alarm-1', 'Executor › Claude']);
  assert.equal(winner.value.canStart, false);
  assert.deepEqual(check({ action: 'queue', scope, issues: [{ ...f.issue, state: 'Ready', claim: null }] }), []);
});

test('an exact revoked run can be released by Alex, never on expiry', async t => {
  const f = fixture(t), prior = f.grant.release;
  Object.assign(prior, { revoked: true, ownerReleased: false, alexReleasedRun: randomUUID() });
  assert.equal(await f.take(), false);
  prior.alexReleasedRun = prior.token;
  assert.ok(await f.take());
});

test('reject ambiguous releases, owners, incomplete checks, holds and mismatched draft evidence', async t => {
  const f = fixture(t);
  for (const [record, patches] of [
    [f.issue, [{ claim: { expired: true } }, { assignee: 'someone' }, { delegate: 'other' }, { delegate: undefined }, { executorLabel: 'Codex' },
      { state: 'Blocked' }, { state: 'Waiting on Alex' }, { state: 'Ready' }, { blocked: true },
      { hold: true }, { prHold: true }, { pendingDecision: undefined }, { pendingDecision: true },
      { labels: ['Alex decision'] }, { labels: ['Executor › Codex'] }, { labels: undefined },
      { duplicate: true }, { reproduced: false }, { independentlyTestable: false }, { verifiedScope: false },
      { newScope: true }, { team: randomUUID() }, { version: 'changed' }, { openPR: false }]],
    [f.grant, [{ active: false }, { scheduled: true }, { automated: true }, { localHead: base },
      { checkoutClean: false }, { issueId: randomUUID() }, { pr: 24 }, { checkpoint: 'other' },
      { base: head }, { id: '' }, { release: null }, { scope: {} }, { run: {} }]],
    [f.grant.release, [{ verified: false }, { ownerReleased: false }, { token: f.run.token },
      { revoked: true }, { session: f.run.session }, { issueId: randomUUID() }, { pr: 24 }, { checkpoint: 'other' }]],
    [f.pr, [{ state: 'CLOSED' }, { draft: false }, { hold: true }, { target: 'main' }, { repository: '124' },
      { number: 5 }, { head: base }, { liveBase: head }, { liveHead: base }, { sameRepository: false },
      { matchCount: 2 }, { branch: 'main' }]],
    [f.remote, [{ liveHead: base }, { pr: null }, { branch: 'other' }, { repository: '124' }]],
    [f.saved, [{ key: 'another issue' }, { next: 'stale' }, { links: [] }]]
  ]) for (const patch of patches) {
    const original = { ...record };
    Object.assign(record, patch);
    assert.equal(await f.take(), false, JSON.stringify(patch));
    Object.assign(record, original);
  }
  f.run.expiresAt = f.grant.run.expiresAt = '2020-01-01T00:00:00Z';
  assert.equal(await f.take(), false);
  assert.deepEqual(f.log, []);
});

test('a late hold, lost response or changed authorization preserves the reconciliation barrier', async t => {
  for (const change of [
    f => f.issue.labels.push('Alex decision'), f => { f.pr.liveHead = base; },
    f => { f.grant.active = false; }, f => { f.grant.id = randomUUID(); },
    f => { f.issue.executorLabel = 'other'; }, () => { throw Error('lost response'); },
  ]) for (const stage of ['Ready', 'Claimed']) {
    const f = fixture(t), write = f.io.writeIfCurrent;
    f.io.writeIfCurrent = async (...args) => {
      await write(...args);
      if (args[1].issue.state === stage) change(f);
      return true;
    };
    await assert.rejects(f.take());
    assert.equal(f.log.at(-1), stage);
    await assert.rejects(f.take(), /reconciliation/);
  }
});

test('the writer can refuse a stale version and a missing writer cannot begin', async t => {
  const f = fixture(t);
  f.io.writeIfCurrent = undefined;
  assert.equal(await f.take(), false);
  f.io.writeIfCurrent = async () => false;
  await assert.rejects(f.take(), /reconciliation/);
  assert.equal(f.issue.state, 'Open');
  assert.deepEqual(f.log, []);
});

test('a restarted successor can resume, start the exact draft once, publish and release', async t => {
  const f = fixture(t);
  assert.equal(await f.start(f.issue.version), false);
  await f.take();
  const { version } = f.issue;
  assert.equal(f.state.saved.session, f.run.session);
  assert.equal(f.state.saved.href, null);
  assert.equal(check({ action: 'resume', scope, issues: [f.issue], remote: f.state.remote, saved: f.state.saved }), true);
  assert.equal(check({ action: 'start', scope, issues: [f.issue], run: { ...f.run, version } }), false);
  const started = await startReleasedDraft(structuredClone({ scope, issueId, run: f.run, version }), f.io);
  assert.equal(started.canStart, true);
  assert.equal(await f.start(f.issue.version), false);
  assert.deepEqual(f.log, ['Ready', 'Claimed', 'In Progress']);
  const run = { ...f.run, version: started.version, head: 'c'.repeat(40), testsPassed: true };
  assert.equal(check({ action: 'publish', scope, issues: [{ ...f.issue, changeHead: run.head }], run }), true);
  assert.equal(check({ action: 'recover', scope, issues: [f.issue], run, runtime: {
    operation: 'release', issueId, exclusive: true, remoteReconciled: true, localPreserved: true,
    handoffSaved: true, ownerVerified: true, ownerReleased: true, session: run.session, revoked: false } }), true);
});

test('a date without an explicit time zone can never strand a draft owner', async t => {
  const f = fixture(t);
  for (const expiresAt of ['2099-01-01', '2099-01-01T12:30:00', 'tomorrow', null]) {
    f.run.expiresAt = f.grant.run.expiresAt = expiresAt;
    assert.equal(await f.take(), false);
  }
  assert.deepEqual(f.log, []);
});

test('handoff start rechecks the owner, checkpoint, version, grant, labels and PR', async t => {
  const f = fixture(t);
  const { version } = await f.take();
  assert.equal(await f.start('stale'), false);
  for (const [record, patch] of [
    [f.issue, { labels: ['Executor › Claude', 'Alex decision'] }],
    [f.issue, { labels: [] }], [f.issue, { executorLabel: 'other' }], [f.issue, { pendingDecision: true }],
    [f.issue.claim, { handoff: undefined }], [f.issue.claim, { token: randomUUID() }],
    [f.issue.claim, { previous: version }], [f.issue.claim, { session: f.remote.session }],
    [f.grant, { id: randomUUID() }], [f.grant, { active: false }], [f.grant, { scheduled: true }],
    [f.pr, { hold: true }], [f.pr, { liveHead: base }], [f.pr, { draft: false }],
    [f.state.saved, { session: f.remote.session }], [f.state.remote, { branch: 'new' }]
  ]) {
    const original = { ...record };
    Object.assign(record, patch);
    assert.equal(await f.start(version), false);
    Object.assign(record, original);
  }
  assert.deepEqual(f.log, ['Ready', 'Claimed']);
  const write = f.io.writeIfCurrent;
  f.io.writeIfCurrent = async (...args) => {
    await write(...args);
    f.issue.hold = true;
    return true;
  };
  await assert.rejects(f.start(version), /changed/);
  await assert.rejects(f.start(version), /reconciliation/);
});
