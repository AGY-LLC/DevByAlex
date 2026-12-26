import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as id } from 'node:crypto';
import { reservationEligible, publishReservationPolicy } from '../tools/linear-reservation-policy.mjs';

function fixture() {
  const route = { workspace: id(), team: id(), slug: 'sample/project', repository: '123', base: 'main' };
  const scope = { workspace: route.workspace, teams: [route.team], slug: route.slug, complete: true,
    repository: route.repository, checkout: route.repository, base: route.base };
  const request = { scope, issueId: id(), expectedRevision: null };
  const ready = { ...route, id: request.issueId, state: 'Ready', complete: true, version: id(), githubVersion: id(),
    assignee: null, delegate: null, claim: null, executorLabel: null, labels: ['alarm-1'], hold: false,
    prHold: false, blocked: false, pendingDecision: false, openPR: false, duplicate: false, verifiedScope: true,
    newScope: false, independentlyTestable: true, defect: true, reproduced: true,
    createdAt: new Date().toISOString(), migrated: false, originalCreatedAt: null };
  const participants = ['codex', 'claude'].map(provider => ({
    principal: 'shared', executor: provider, session: provider + ':' + id(), run: id()
  }));
  const time = Date.now();
  const approval = { request: structuredClone(request), approvalId: id(), active: true, ready,
    participants, handoff: null, validUntil: time + 60_000 };
  const host = { authorize: async () => approval, readLive: async () => ready, clock: () => time,
    writeIfCurrent: async (policy, current) => {
      assert.deepEqual(policy, approval);
      return await current() ? id() : null;
    } };
  return { request, approval, host, time, ready, participants, scope };
}

test('only complete, unowned Ready issues on the approved route are eligible', () => {
  const { ready, participants, scope } = fixture();
  const accepts = (i, people = participants, s = scope) => reservationEligible(s, ready.id, i, people);
  assert.equal(accepts(ready), true);
  for (const key of Object.keys(ready)) {
    const copy = { ...ready };
    delete copy[key];
    assert.equal(accepts(copy), false, key);
  }
  for (const patch of [{ delegate: id() }, { delegate: undefined }, { assignee: id() }, { executorLabel: 'Codex' },
    { labels: ['Executor › Codex'] }, { labels: [' Alex decision '] }, { labels: null }, { labels: Array(1) },
    { duplicate: true }, { pendingDecision: true }, { openPR: true }, { prHold: true }, { hold: true },
    { state: 'Open' }, { version: '' }, { githubVersion: null }, { verifiedScope: false }, { reproduced: false },
    { blocked: true }, { newScope: true }, { independentlyTestable: false }, { claim: {} }, { unexpected: true },
    { migrated: true }, { createdAt: 'today' }]) assert.equal(accepts({ ...ready, ...patch }), false);
  for (const patch of [{ checkout: '1' }, { teams: [ready.team, id()] }, { complete: false },
    { workspace: id() }, { slug: 'sample/other' }, { base: 'staging' }])
    assert.equal(accepts(ready, participants, { ...scope, ...patch }), false);
  const [first, other] = participants;
  for (const people of [[], Array(1), [first, { ...other, run: first.run }],
    [first, { ...other, session: first.session }], [{ ...first, session: 'bad' }],
    [{ ...first, principal: ' ' }], [{ ...other, secret: 'extra' }]]) assert.equal(accepts(ready, people), false);
});

test('a fresh conditional publication returns a revision without start permission', async () => {
  for (const revision of [null, id()]) {
    const { request, host, approval } = fixture();
    request.expectedRevision = approval.request.expectedRevision = revision;
    const result = await publishReservationPolicy(request, host);
    assert.deepEqual(result, { ok: true, canStart: false, revision: result.revision });
    assert.ok(result.revision && result.revision !== revision);
  }
});

test('unapproved, expired or changed inputs never reach the writer', async () => {
  for (const change of [
    f => { f.request.expectedRevision = id(); }, f => { f.request.participants = []; },
    f => { f.approval.active = false; }, f => { f.approval.approvalId = null; },
    f => { f.approval.validUntil = f.time; }, f => { f.approval.validUntil = f.time + 900_001; },
    f => { f.approval.ready.delegate = id(); }, f => { f.approval.participants = []; },
    f => { f.host.readLive = () => ({ ...f.ready, githubVersion: id() }); },
    f => { f.host.authorize = () => ({ ...f.approval, approvalId: id() }); },
    f => { f.host.authorize = () => { throw Error('offline'); }; }
  ]) {
    const f = fixture();
    let writes = 0;
    f.host.writeIfCurrent = () => { writes++; };
    change(f);
    const out = await publishReservationPolicy(f.request, f.host);
    assert.equal(out.ok, false);
    assert.equal(out.canStart, false);
    assert.equal(writes, 0);
  }
});

test('recheck after lock waits and reconcile any uncertain result', async () => {
  for (const change of [
    f => { f.approval.active = false; }, f => { f.participants.pop(); },
    f => { f.ready.version = id(); }, f => { f.ready.assignee = id(); },
    f => { f.host.clock = () => f.time - 1; }, f => { f.host.clock = () => f.time + 10_000; }
  ]) {
    const f = fixture();
    let locked;
    const result = await publishReservationPolicy(f.request, {
      ...f.host, clock: () => f.host.clock(),
      writeIfCurrent: async (_, current) => { change(f); locked = await current(); return id(); }
    });
    assert.equal(locked, false);
    assert.deepEqual(result, { ok: false, canStart: false, reason: 'reconcile' });
  }
  const { request, host, approval } = fixture();
  for (const writeIfCurrent of [() => id(), () => null, () => { throw Error('lost response'); },
    async (_, current) => { await current(); approval.active = false; return id(); }]) {
    assert.deepEqual(await publishReservationPolicy(request, { ...host, writeIfCurrent }),
      { ok: false, canStart: false, reason: 'reconcile' });
  }
});
