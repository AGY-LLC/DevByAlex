import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as id, createHash } from 'node:crypto';
import { sealClaim, confirmClaim, noteReservation } from '../tools/linear-claim-writer.mjs';

function fixture(provider = 'codex') {
  const route = { workspace: id(), team: id(), slug: 'sample/project', repository: '123', base: 'main' };
  const scope = { workspace: route.workspace, teams: [route.team], slug: route.slug, complete: true,
    repository: route.repository, checkout: route.repository, base: route.base };
  const actor = { principal: 'shared', session: provider + ':' + id(), run: id(),
    executor: provider === 'claude' ? 'Claude Code' : 'Codex' };
  const ready = { ...route, id: id(), state: 'Ready', complete: true, version: id(), githubVersion: id(),
    assignee: null, delegate: null, claim: null, executorLabel: null, labels: ['alarm-1'], hold: false,
    prHold: false, blocked: false, pendingDecision: false, openPR: false, duplicate: false, verifiedScope: true,
    newScope: false, independentlyTestable: true, defect: true, reproduced: true,
    createdAt: new Date().toISOString(), migrated: false, originalCreatedAt: null };
  const req = { issue: ready.id, revision: id(), grantRevision: id(), epoch: id(), secret: id() };
  const record = { ...route, ...actor, state: 'held', issue: ready.id, epoch: req.epoch, rev: req.revision,
    grantRevision: req.grantRevision, expiresAt: Date.now() + 300_000, readyVersion: ready.version,
    version: ready.version, githubVersion: ready.githubVersion,
    credential: createHash('sha256').update(req.secret).digest('hex') };
  const db = { record, ready, participants: [actor], writes: 0, commits: 0 };
  // Transaction boundary double. PostgreSQL lock timing is tested separately.
  let pending;
  const result = value => value ? { rows: [structuredClone(value)], rowCount: 1 } : { rows: [], rowCount: 0 };
  const client = Object.assign(new EventEmitter(), {
    getTransactionStatus: () => 'I', release(discard) { db.discard = discard; pending = undefined; },
    async query(sql, args) {
      if (/^(BEGIN|SET)/.test(sql)) return {};
      if (sql.startsWith('SELECT ready')) return result({ ready: db.ready, participants: db.participants });
      if (sql.startsWith('SELECT record')) return result({ record: db.record });
      if (sql.startsWith('UPDATE')) {
        assert.deepEqual(args.slice(0, 3), [route.workspace + '/' + req.issue, record.grantRevision, db.record.rev]);
        assert.deepEqual(args[5], db.record);
        db.writes++;
        pending = structuredClone(args[4]);
        return result(!db.denyUpdate);
      }
      if (sql.startsWith('SELECT 1')) {
        const row = pending || db.record;
        return result(args[2] === row.rev && !db.expired);
      }
      assert.equal(sql, 'COMMIT');
      db.record = pending;
      db.commits++;
      pending = undefined;
      if (db.lost) throw Error('response lost');
      return { command: 'COMMIT' };
    }
  });
  const pool = { connect: async () => client, query: async (_, args) => {
    if (db.record.rev === args[1]) db.record = args[3];
  } };
  const host = { scope, pool, authenticate: () => actor, readLive: () => ready };
  return { req, host, actor, ready, db, client };
}

async function sealed(f) {
  const receipt = await sealClaim(f.req, f.host);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.canStart, false);
  assert.equal(f.db.record.pending, 'claim');
  assert.equal(f.db.record.state, 'sealed');
  assert.deepEqual(receipt.projection, f.db.record.projection);
  assert.equal(JSON.stringify(receipt).includes(f.req.secret), false);
  assert.equal(JSON.stringify(receipt).includes(f.db.record.credential), false);
  const issue = { ...f.ready, ...receipt.projection, version: id() };
  f.host.acknowledgedVersion = issue.version;
  f.host.readLive = () => issue;
  f.req.revision = receipt.revision;
  return issue;
}

test('only an exact, separately acknowledged projection finalizes either provider', async () => {
  for (const provider of ['codex', 'claude']) {
    const f = fixture(provider);
    const issue = await sealed(f);
    assert.deepEqual(issue.labels, ['alarm-1', 'Executor › ' + f.actor.executor]);
    assert.equal(issue.claim.session, f.actor.session);
    assert.equal((await sealClaim(f.req, f.host)).ok, false);
    const out = await confirmClaim(f.req, f.host);
    assert.deepEqual(out, { ok: true, confirmed: true, revision: f.db.record.rev, canStart: false, version: issue.version });
    assert.equal(f.db.record.state, 'held');
    assert.equal(f.db.record.version, issue.version);
    assert.equal(f.db.record.pending, undefined);
    assert.equal((await confirmClaim(f.req, f.host)).ok, false);
    assert.equal(f.db.commits, 2);
  }
});

test('wrong session, stale authority, changed evidence and competing ownership fail before writing', async () => {
  for (const change of [
    f => { f.req.secret = id(); }, f => { f.req.epoch = id(); }, f => { f.req.revision = id(); },
    f => { f.req.grantRevision = id(); }, f => { f.req.actor = f.actor; },
    f => { f.host.authenticate = () => ({ ...f.actor, session: 'codex:' + id() }); },
    f => { f.host.scope.checkout = '999'; }, f => { f.db.record.state = 'released'; },
    f => { f.db.record.pending = 'recovery'; }, f => { f.db.record.expiresAt = Date.now() - 1; },
    f => { f.db.record.executor = f.actor.executor = 'Claude Code'; },
    f => { f.db.record.githubVersion = id(); }, f => { f.db.ready.delegate = id(); },
    f => { f.host.readLive = () => ({ ...f.ready, githubVersion: id() }); },
    f => { f.host.readLive = () => ({ ...f.ready, labels: ['Alex decision'] }); }
  ]) {
    const f = fixture();
    change(f);
    const out = await sealClaim(f.req, f.host);
    assert.equal(out.ok, false);
    assert.equal(out.canStart, false);
    assert.equal(f.db.writes, 0);
  }
});

test('a stale, partial or modified mirror never opens a sealed claim', async () => {
  for (const change of [
    i => { i.version = id(); }, i => { i.assignee = id(); }, i => { i.delegate = id(); },
    i => { i.claim.token = id(); }, i => { i.claim.epoch = id(); }, i => { i.claim.session = 'codex:' + id(); },
    i => { i.labels.push('Alex decision'); }, i => { i.labels.shift(); }, i => { i.prHold = true; },
    i => { i.state = 'Blocked'; }, i => { i.openPR = true; }, i => { i.githubVersion = id(); },
    i => { delete i.pendingDecision; }, (_, f) => { delete f.host.acknowledgedVersion; }
  ]) {
    const f = fixture();
    change(await sealed(f), f);
    assert.equal((await confirmClaim(f.req, f.host)).ok, false);
    assert.equal(f.db.commits, 1);
    assert.equal(f.db.record.state, 'sealed');
  }
});

test('a changed read rolls back, uncertain commits quarantine only the attempted revision', async () => {
  for (const confirm of [false, true]) {
    for (const hazard of ['changed', 'deadline', 'lost', 'late', 'successor']) {
      const f = fixture();
      const live = confirm ? await sealed(f) : f.ready;
      const successor = id();
      let reads = 0;
      f.host.readLive = () => {
        reads++;
        if (reads === 2 && hazard === 'changed') return { ...live, hold: true };
        if (reads === 3 && hazard === 'late') return { ...live, blocked: true };
        if (reads === 3 && hazard === 'successor') f.db.record.rev = successor;
        return live;
      };
      f.db.lost = hazard === 'lost';
      f.db.expired = hazard === 'deadline';
      const out = await (confirm ? confirmClaim : sealClaim)(f.req, f.host);
      assert.equal(out.ok, false);
      assert.equal(out.canStart, false);
      if (['lost', 'late'].includes(hazard)) assert.equal(f.db.record.state, 'reconcile', JSON.stringify({confirm,hazard,out,reads}));
      else if (hazard === 'successor') assert.equal(f.db.record.rev, successor);
      else assert.equal(f.db.commits, Number(confirm));
    }
  }
});

test('socket failure during a stalled read interrupts it and discards the checked-out client', async () => {
  for (const failAt of [1, 3]) {
    const f = fixture();
    let reads = 0;
    f.host.readLive = () => {
      if (++reads !== failAt) return f.ready;
      setImmediate(() => f.client.emit('error', Error('disconnected')));
      return new Promise(() => {});
    };
    const out = await sealClaim(f.req, f.host);
    assert.equal(out.ok, false);
    assert.equal(out.canStart, false);
    assert.equal(f.db.discard, true);
    assert.equal(f.client.listenerCount('error'), 0);
    assert.equal(f.db.record.state, failAt === 1 ? 'held' : 'reconcile');
  }
});

function notes(provider) {
  const f = fixture(provider);
  const live = structuredClone(f.ready);
  const comments = [];
  f.host.readLive = () => live;
  f.host.appendNote = input => {
    assert.deepEqual(Object.keys(input).sort(), ['body', 'issue']);
    assert.equal(f.db.record.pending, 'note');
    assert.equal(f.db.record.state, 'sealed');
    const row = { ...input, id: id(), coordinatorAuthored: true };
    comments.push(row);
    return row.id;
  };
  f.host.readNote = (issue, key) => comments.find(row => row.id === key && row.issue === issue);
  return { ...f, comments, live };
}

test('a verified note reserves once without making a Ready issue claimable by the worker', async () => {
  for (const provider of ['codex', 'claude']) {
    const f = notes(provider);
    const out = await noteReservation(f.req, f.host);
    const { record } = f.db;
    assert.deepEqual(out, { ok: true, canStart: false, reference: record.notice,
      noteId: f.comments[0].id, revision: record.rev });
    assert.equal(record.state, 'sealed');
    assert.equal(record.pending, 'noted');
    assert.equal(record.noteId, out.noteId);
    assert.equal(record.projection, undefined);
    assert.deepEqual(f.live, f.ready);
    const body = f.comments[0].body;
    for (const field of [record.executor, record.notice, new Date(record.expiresAt).toISOString()])
      assert(body.includes(field));
    for (const field of [f.req.secret, record.credential, record.session, record.run,
      record.epoch, record.grantRevision, record.rev]) assert(!body.includes(field));
    for (const revision of [f.req.revision, record.rev]) {
      for (const fn of [noteReservation, sealClaim, confirmClaim])
        assert.equal((await fn({ ...f.req, revision }, f.host)).ok, false);
    }
    assert.equal(f.comments.length, 1);
  }
});

test('a human edit during append survives and stops the receipt for either executor', async () => {
  for (const provider of ['codex', 'claude']) {
    for (const edit of [
      { state: 'Blocked' }, { state: 'Waiting on Alex' }, { labels: ['alarm-1', 'Alex decision'] },
      { assignee: id() }, { delegate: id() }, { pendingDecision: true }, { version: id() },
      { githubVersion: id() }, { openPR: true }, { hold: true }, { prHold: true }
    ]) {
      const f = notes(provider);
      const append = f.host.appendNote;
      f.host.appendNote = input => { Object.assign(f.live, edit); return append(input); };
      const out = await noteReservation(f.req, f.host);
      assert.deepEqual(out, { ok: false, canStart: false, reason: 'reconcile' });
      assert.deepEqual(f.live, { ...f.ready, ...edit });
      assert.equal(f.db.record.pending, 'note');
      assert.equal(f.comments.length, 1);
    }
  }
});

test('no notes before a durable seal, on another session, or after a changed pre-read', async () => {
  for (const change of [
    f => { f.req.secret = id(); }, f => { f.req.epoch = id(); },
    f => { f.host.readNote = undefined; }, f => { f.live.prHold = true; },
    f => { f.host.authenticate = () => ({ ...f.actor, session: 'codex:' + id() }); },
    f => { f.db.record.expiresAt = Date.now() - 1; }, f => { f.db.lost = true; },
    f => { f.host.readLive = () => f.db.commits ? { ...f.live, hold: true } : f.live; },
    f => { f.host.readLive = () => f.db.commits ? { ...f.live, state: 'Blocked' } : f.live; }
  ]) {
    const f = notes();
    change(f);
    const out = await noteReservation(f.req, f.host);
    assert(!out.ok && !out.canStart);
    assert.equal(f.comments.length, 0);
  }
  const f = notes();
  const claim = await sealClaim(f.req, f.host);
  assert.equal((await noteReservation({ ...f.req, revision: claim.revision }, f.host)).ok, false);
  assert.equal(f.comments.length, 0);
});

test('a missing, mismatched or uncertain note stays reserved without a duplicate retry', async () => {
  for (const edit of [
    f => { f.host.readNote = () => null; },
    f => { f.host.readNote = () => ({ ...f.comments[0], coordinatorAuthored: false }); },
    f => { f.host.readNote = () => ({ ...f.comments[0], issue: id() }); },
    f => { f.host.readNote = () => ({ ...f.comments[0], id: id() }); },
    f => { f.host.readNote = () => ({ ...f.comments[0], body: 'another comment' }); },
    f => { const add = f.host.appendNote; f.host.appendNote = v => { add(v); throw Error('lost'); }; },
    f => { f.host.readNote = () => f.db.commits === 2 ? null : f.comments[0]; },
    f => { f.host.readNote = () => { f.db.lost = true; return f.comments[0]; }; }
  ]) {
    const f = notes();
    edit(f);
    const out = await noteReservation(f.req, f.host);
    assert.deepEqual(out, { ok: false, canStart: false, reason: 'reconcile' });
    assert(['sealed', 'reconcile'].includes(f.db.record.state));
    assert.equal((await noteReservation({ ...f.req, revision: f.db.record.rev }, f.host)).ok, false);
    assert.equal(f.comments.length, 1);
  }
});
