import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { test } from 'node:test';
import { recoverReservation } from '../tools/linear-reservation-recovery.mjs';

function fixture(operation = 'renew') {
  const now = Date.now(), expiresAt = now - 86_400_000;
  const workspace = randomUUID(), team = randomUUID(), issueId = randomUUID();
  const route = { workspace, team, slug: 'example/app', repository: '301', base: 'staging' };
  const scope = { ...route, teams: [team], checkout: route.repository, complete: true };
  const session = 'codex:' + randomUUID(), epoch = randomUUID(), revision = randomUUID();
  const claim = { session, token: randomUUID(), executor: 'Codex', expiresAt: new Date(expiresAt).toISOString() };
  const run = { ...claim, version: 'v5' };
  const row = { ...route, session, run: claim.token, rev: revision, epoch, executor: claim.executor,
    expiresAt, state: 'held', principal: 'worker', readyVersion: 'v1', version: 'v3' };
  const issue = { ...route, id: issueId, complete: true, state: 'In Review', version: 'v5',
    assignee: null, delegate: null, executorLabel: claim.executor, claim: { ...claim, epoch },
    hold: false, prHold: false, blocked: false,
    pendingDecision: false, labels: ['alarm-1', 'Executor › Codex'], duplicate: false, defect: true, reproduced: true, newScope: false,
    independentlyTestable: true, verifiedScope: true, openPR: true, pr: 13 };
  const auth = { grantRevision: randomUUID(), principal: row.principal, operation, issueId, token: run.token, session, epoch, revision,
    version: run.version, handoffSaved: true, ownerVerified: true, ownerReleased: true,
    remoteReconciled: true, localPreserved: true, revoked: false };
  const input = { scope, operation, issueId, run, epoch, revision };
  const state = { row, issue, writes: 0, now };
  const key = workspace + '/' + issueId;
  const store = {
    async get(k) { return k === key ? structuredClone(state.row) : undefined; },
    async cas(k, rev, next) {
      if (k !== key || state.row.rev !== rev) return false;
      state.row = structuredClone(next);
      return true;
    }
  };
  const host = {
    store, clock: () => state.now, authorize: async () => structuredClone(auth),
    read: async id => id === issueId ? structuredClone(state.issue) : null,
    async writeIfCurrent(expected, patch, recoveryId, recoveryGrant) {
      if (recoveryGrant !== auth.grantRevision || recoveryGrant !== state.row.grantRevision ||
          !same(expected, state.issue) || state.row.state !== 'sealed' || state.row.rev !== recoveryId) return false;
      assert.deepEqual(Object.keys(patch).sort(), ['claim', 'executorLabel']);
      state.writes++;
      state.issue = { ...expected, ...patch, recoveryId, recoveryGrant, version: 'v6' };
      if (patch.executorLabel === null)
        state.issue.labels = expected.labels.filter(label => label !== 'Executor › Codex');
      return true;
    }
  };
  return { input, host, state, auth, run: () => recoverReservation(input, host) };
}

test('sleep preserves ownership and renewal fences the old epoch without starting work', async () => {
  const f = fixture();
  const r = await f.run();
  assert.equal(r.ok, true);
  assert.equal(r.canStart, false);
  assert.equal(r.state, 'held');
  assert.notEqual(r.epoch, f.input.epoch);
  assert.equal(r.epoch, f.state.row.epoch);
  assert.equal(r.epoch, f.state.issue.claim.epoch);
  assert.equal(f.state.row.expiresAt, f.state.now + 900_000);
  assert.equal(f.state.issue.claim.session, f.input.run.session);
  assert.equal(f.state.issue.claim.token, f.input.run.token);
  assert.equal(f.state.issue.pr, 13);
  assert.equal((await f.run()).ok, false);
  assert.equal(f.state.writes, 1);
});

test('only one of 32 recovery requests can change an expired reservation', async () => {
  const f = fixture();
  const results = await Promise.all(Array.from({ length: 32 }, f.run));
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal(f.state.writes, 1);
});

test('reject changed owner, routing, session, epoch, decision, missing proof and stale snapshots before sealing', async () => {
  for (const mutate of [
    f => { f.input.issueId = randomUUID(); }, f => { f.input.scope.base = 'main'; },
    f => { f.input.scope.checkout = '2'; }, f => { f.input.scope.teams.push(randomUUID()); },
    f => { f.input.scope.slug = 'example/other'; }, f => { f.auth.principal = 'other'; }, f => { delete f.auth.grantRevision; },
    f => { f.auth.session = 'codex:' + randomUUID(); }, f => { f.auth.ownerVerified = false; },
    f => { f.auth.localPreserved = false; }, f => { f.auth.remoteReconciled = false; },
    f => { f.auth.revoked = true; }, f => { f.auth.token = randomUUID(); },
    f => { f.auth.epoch = randomUUID(); }, f => { f.input.revision = randomUUID(); },
    f => { f.state.row.issue = randomUUID(); }, f => { f.state.row.state = 'released'; },
    f => { f.state.row.run = randomUUID(); }, f => { f.state.row.expiresAt++; },
    f => { f.state.row.session = undefined; }, f => { f.state.issue.executorLabel = null; },
    f => { f.state.issue.claim.epoch = randomUUID(); }, f => { f.state.issue.version = 'v8'; },
    f => { f.state.issue.claim.expiresAt = new Date().toISOString(); },
    f => { f.state.issue.hold = true; }, f => { f.state.issue.blocked = true; },
    f => { f.state.issue.labels.push('Alex decision'); }, f => { delete f.state.issue.labels; },
    f => { f.state.issue.prHold = true; }, f => { f.state.issue.pendingDecision = true; },
    f => { delete f.state.issue.pendingDecision; }, f => { delete f.state.issue.independentlyTestable; },
    f => { f.state.issue.reproduced = false; }, f => { f.state.issue.complete = false; },
    f => { f.state.issue.state = 'Claimed'; }, f => { f.state.issue.state = 'Done'; },
    f => { f.state.now = f.state.row.expiresAt - 1; }, f => { delete f.host.writeIfCurrent; }
  ]) {
    const f = fixture();
    mutate(f);
    const initial = structuredClone(f.state);
    assert.equal((await f.run()).ok, false, String(mutate));
    assert.deepEqual(f.state, initial);
  }
});

test('handoff preserves stages, holds, decisions and PRs, including manual release of an exact revoked run', async () => {
  for (const state of ['In Review', 'Waiting on Alex', 'Blocked', 'Deferred']) {
    for (const manual of [false, true]) {
      const f = fixture('release');
      Object.assign(f.state.issue, { state, hold: true, blocked: true, prHold: true, pendingDecision: true,
        labels: ['alarm-1', 'Executor › Codex', 'Alex decision', 'Bug'] });
      if (manual) Object.assign(f.auth, { ownerVerified: false, ownerReleased: false, principal: 'operator',
        revoked: true, alexReleasedRun: f.input.run.token });
      const before = structuredClone(f.state.issue);
      const r = await f.run();
      assert.equal(r.ok, true);
      assert.equal(r.canStart, false);
      assert.equal(f.state.row.state, 'released');
      assert.deepEqual(f.state.issue, { ...before, version: 'v6', claim: null, executorLabel: null,
        labels: ['alarm-1', 'Alex decision', 'Bug'],
        recoveryId: f.state.issue.recoveryId, recoveryGrant: f.auth.grantRevision });
      assert.equal((await f.run()).ok, false);
    }
  }
  for (const bad of [{ handoffSaved: false }, { ownerReleased: false }, { revoked: true },
    { ownerVerified: false, revoked: true, alexReleasedRun: randomUUID() }]) {
    const f = fixture('release');
    Object.assign(f.auth, bad);
    assert.equal((await f.run()).ok, false);
    assert.equal(f.state.writes, 0);
  }
});

test('missing, ambiguous and conflicting ownership stop renewal and release before a write', async () => {
  for (const operation of ['release', 'renew']) {
    for (const patch of [{ assignee: 'another' }, { delegate: 'other' }, { executorLabel: null },
      { labels: [] }, { labels: ['Executor › Other'] },
      { labels: ['Executor › Codex', 'Executor › Another'] }]) {
      const f = fixture(operation);
      Object.assign(f.state.issue, patch);
      assert.equal((await f.run()).ok, false);
      assert.equal(f.state.writes, 0);
      assert.equal(f.state.row.state, 'held');
    }
  }
});

test('a stale Executor label or a lost alarm prevents a release receipt', async () => {
  for (const labels of [['alarm-1', 'Executor › Codex'], [], ['alarm-1', 'Executor › Another']]) {
    const f = fixture('release');
    const save = f.host.writeIfCurrent;
    f.host.writeIfCurrent = async (...args) => {
      assert.equal(await save(...args), true);
      f.state.issue.labels = labels;
    };
    assert.equal((await f.run()).ok, false);
    assert.equal(f.state.writes, 1);
    assert.equal(f.state.row.state, 'sealed');
  }
});

test('lost acknowledgements require matching stored facts and never cause a second write', async () => {
  const f = fixture();
  const { cas } = f.host.store, { writeIfCurrent } = f.host;
  f.host.store.cas = async (...args) => { await cas(...args); throw Error('lost'); };
  f.host.writeIfCurrent = async (...args) => { await writeIfCurrent(...args); throw Error('lost'); };
  assert.equal((await f.run()).ok, true);
  assert.equal(f.state.writes, 1);
});

test('a changed hold, withdrawn authorization, timeout or incomplete receipt leaves no usable lease', async () => {
  for (const kind of ['hold', 'permission', 'lost', 'receipt', 'slow', 'drift', 'race']) {
    const f = fixture();
    const { writeIfCurrent } = f.host;
    f.host.writeIfCurrent = async (...args) => {
      if (kind === 'lost') throw Error('not committed');
      if (kind === 'hold') f.state.issue.hold = true;
      const saved = await writeIfCurrent(...args);
      if (kind === 'receipt') delete f.state.issue.recoveryId;
      if (kind === 'slow') f.state.now += 30_000;
      return saved;
    };
    const { cas } = f.host.store;
    const successor = randomUUID();
    f.host.store.cas = async (...args) => {
      const saved = await cas(...args);
      if (kind === 'permission') f.auth.revoked = true;
      if (saved && f.state.row.state === 'held') {
        if (kind === 'drift') f.state.issue.prHold = true;
        if (kind === 'race') f.state.row = { ...f.state.row, rev: successor };
      }
      return saved;
    };
    const result = await f.run();
    assert.equal(result.ok, false, kind);
    assert.equal(result.canStart, false);
    if (kind === 'race') assert.equal(f.state.row.rev, successor);
    else assert(['sealed', 'reconcile'].includes(f.state.row.state), kind);
    assert.equal((await f.run()).ok, false);
  }
});

test('withdrawal during the last store read or inside the conditional update refuses renewal and release', async () => {
  for (const action of ['renew', 'release']) {
    for (const point of ['read', 'write', 'after']) {
      const f = fixture(action);
      const withdraw = () => {
        f.auth.grantRevision = randomUUID();
        if (action === 'release') f.auth.ownerReleased = false;
        else f.auth.revoked = true;
      };
      const { get } = f.host.store, { writeIfCurrent } = f.host;
      let reads = 0;
      f.host.store.get = async key => {
        if (++reads === 3 && point === 'read') withdraw();
        return get(key);
      };
      f.host.writeIfCurrent = async (...args) => {
        if (point === 'write') withdraw();
        const ok = await writeIfCurrent(...args);
        if (point === 'after') withdraw();
        return ok;
      };
      assert.deepEqual(await f.run(), { ok: false, reason: 'reconcile', canStart: false });
      assert.equal(f.state.row.state, 'sealed');
      assert.equal(f.state.writes, point === 'after' ? 1 : 0);
    }
  }
});
