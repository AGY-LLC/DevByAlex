import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, claim } from '../knowledge/workflow/linear.mjs';

const scope = { workspace: 'work', teams: ['A', 'B'], repository: '7', checkout: '7', complete: true };
const head = 'b'.repeat(40), main = 'a'.repeat(40), changeHead = 'c'.repeat(40);
const old = '2025-01-01T00:00:00Z', recent = '2026-02-01T00:00:00Z';
const ready = { id: 'A-1', workspace: 'work', team: 'A', repository: '7', state: 'Ready',
  claim: null, openPR: false, hold: false, prHold: false, blocked: false, verifiedScope: true,
  version: '1', migrated: false, createdAt: recent, labels: [] };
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
    write: async (_, patch) => { writes++; current = { ...current, ...patch, version: '2' }; }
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
    write: async (_, patch) => { writes++; current = { ...current, ...patch, version: '2', verifiedScope: false }; }
  };
  const take = expiry => claim(scope, ready.id,
    { executor: 'worker', token: 'one', expiresAt: new Date(expiry).toISOString() }, runner);
  assert.equal(await take(500), false);
  assert.equal(writes, 0);
  assert.equal(await take(5000), false);
  assert.equal(writes, 1);
});
