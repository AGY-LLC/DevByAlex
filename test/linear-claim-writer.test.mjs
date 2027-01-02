import { isDeepStrictEqual as same } from 'node:util';
import { releaseReservationNote, matchesNoteRelease, matchesNoteHandoff } from '../tools/linear-note-handoff.mjs';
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

async function handoffFixture(provider = 'codex', lost = false, postCommit = false, history = false) {
  const f = history ? timestamped(provider) : notes(provider);
  if (lost) {
    const add = f.host.appendNote;
    f.host.appendNote = input => { add(input); throw Error('late'); };
  }
  let committed;
  if (postCommit) {
    const read = f.host.readNote;
    f.host.readNote = (...args) => {
      if (f.db.commits !== 2) return read(...args);
      committed = f.db.record.rev;
      throw Error('tracker unavailable after database commit');
    };
  }
  const initial = await noteReservation(f.req, f.host);
  assert.equal(initial.ok, !lost && !postCommit);
  assert.equal(initial.canStart, false);
  const { secret, ...req } = f.req;
  req.revision = f.db.record.rev;
  const reference = f.db.record.notice;
  const issue = { ...f.ready, version: history ? stamp(2) : id() };
  const handoff = { id: id(), issue: req.issue, reference,
    version: issue.version, coordinatorAuthored: true, handoffSaved: true };
  const evidence = { issue, complete: true, notes: f.comments, handoff };
  const target = structuredClone({ ...req, scope: f.host.scope, owner: f.actor,
    reference, noteId: f.comments[0].id, handoffId: handoff.id, version: issue.version });
  if (postCommit) {
    assert.equal(f.db.record.state, 'reconcile');
    assert.equal(f.db.record.pending, 'noted');
    assert.equal(f.db.record.noteId, f.comments[0].id);
    assert.notEqual(f.db.record.rev, committed);
    target.unconfirmedNoteRevision = committed;
  }
  const approval = { target, approvalId: id(), validUntil: Date.now() + 60_000, active: true,
    writersFenced: true, localPreserved: true, noWorkStarted: true, remoteReconciled: true,
    ownerReleased: true, revoked: false, alexReleasedRun: null };
  const key = f.ready.workspace + '/' + req.issue;
  const readRecord = k => {
    assert.equal(k, key);
    return { record: f.db.record, ready: f.ready, participants: f.db.participants };
  };
  const host = { scope: f.host.scope, readRecord, readEvidence: () => evidence,
    authorize: () => approval,
    releaseIfCurrent: async (tx, current) => {
      if (!await current() || !same(tx.approval, approval) || !same(tx.before, readRecord(tx.key))) return false;
      f.db.record = structuredClone(tx.released);
      return true;
    } };
  return { ...f, req, host, approval, evidence, handoff, issue, secret };
}

test('a sleeping owner remains reserved until a verified handoff, including a late comment', async () => {
  for (const provider of ['codex', 'claude']) for (const lost of [true, false]) {
    const f = await handoffFixture(provider, lost);
    const { db, host, req, evidence, actor, approval } = f;
    const before = structuredClone(evidence);
    host.clock = () => db.record.expiresAt + 1000;
    approval.validUntil = host.clock() + 60_000;
    approval.ownerReleased = false;
    assert.equal((await releaseReservationNote(req, host)).ok, false);
    assert.equal(db.record.state, 'sealed');
    approval.ownerReleased = true;
    const results = await Promise.all(Array.from({ length: 8 }, () => releaseReservationNote(req, host)));
    assert(results.every(x => x.canStart === false));
    assert.equal(results.filter(x => x.ok).length, 1);
    const h = results.find(x => x.ok).handoff;
    assert.equal(h.run, actor.run);
    assert.equal(h.revision, db.record.rev);
    assert.notEqual(h.revision, req.revision);
    assert.equal(db.record.state, 'released');
    assert.equal(db.record.pending, undefined);
    assert.equal(db.record.noteRelease.handoffId, f.handoff.id);
    assert.equal(db.record.noteRelease.approvalId, approval.approvalId);
    assert.equal(db.record.noteId, f.comments[0].id);
    assert.deepEqual(evidence, before);
    assert.equal((await releaseReservationNote(req, host)).ok, false);
  }
});

test('manual release requires the independently revoked run and an explicit matching decision', async () => {
  const f = await handoffFixture();
  const { req, host, approval, actor, db } = f;
  Object.assign(approval, { ownerReleased: false, revoked: true, alexReleasedRun: id() });
  assert.equal((await releaseReservationNote(req, host)).ok, false);
  approval.alexReleasedRun = actor.run;
  approval.revoked = false;
  assert.equal((await releaseReservationNote(req, host)).ok, false);
  approval.revoked = true;
  const result = await releaseReservationNote(req, host);
  assert(result.ok && !result.canStart);
  assert.equal(result.handoff.alexReleasedRun, actor.run);
  assert.equal(db.record.noteRelease.ownerReleased, false);
});

test('reject missing evidence, spoofed approvals, wrong session, changed route and competing work', async () => {
  for (const change of [
    ...['ownerReleased', 'writersFenced', 'active', 'localPreserved', 'noWorkStarted',
      'remoteReconciled'].map(flag => f => { f.approval[flag] = false; }),
    ...['epoch', 'revision', 'issue', 'grantRevision'].map(k => f => { f.req[k] = id(); }),
    f => { f.req.ownerReleased = true; }, f => { f.approval.target.owner.session = 'codex:' + id(); },
    f => { f.approval.target.noteId = id(); }, f => { f.approval.target.version = id(); },
    f => { f.approval.validUntil = Date.now() - 1; }, f => { f.host.scope.checkout = '999'; },
    f => { f.handoff.coordinatorAuthored = false; }, f => { f.handoff.handoffSaved = false; },
    f => { f.handoff.reference = id(); }, f => { f.comments[0].coordinatorAuthored = false; },
    f => { f.evidence.complete = false; }, f => { f.comments[0].body += ' edited'; },
    f => { f.comments.push({ ...f.comments[0], id: id() }); }, f => { f.comments.length = 0; },
    f => { f.issue.state = 'Blocked'; }, f => { f.issue.labels = ['Alex decision']; },
    f => { f.issue.githubVersion = id(); }, f => { f.issue.assignee = id(); },
    f => { f.issue.version = f.ready.version; }, f => { f.issue.openPR = true; },
    f => { f.db.record.pending = 'claim'; }, f => { f.db.record.state = 'reconcile'; },
    f => { f.db.record.noteId = id(); }, f => { f.db.record.rev = id(); }
  ]) {
    const f = await handoffFixture();
    change(f);
    const before = structuredClone(f.db.record);
    const out = await releaseReservationNote(f.req, f.host);
    assert(!out.ok && !out.canStart, String(change));
    assert.deepEqual(f.db.record, before);
  }
});

test('late change or lost commit blocks acknowledgment and never repeats the handoff', async () => {
  for (const race of ['hold', 'grant', 'lost', 'successor']) {
    const f = await handoffFixture();
    const write = f.host.releaseIfCurrent;
    const successor = id();
    f.host.releaseIfCurrent = async (tx, current) => {
      if (race === 'hold') f.issue.prHold = true;
      if (race === 'grant') f.approval.approvalId = id();
      const ok = await write(tx, current);
      if (race === 'lost') throw Error('lost acknowledgment');
      if (race === 'successor') f.db.record.rev = successor;
      return ok;
    };
    assert.deepEqual(await releaseReservationNote(f.req, f.host), { ok: false, canStart: false, reason: 'reconcile' });
    if (race === 'successor') assert.equal(f.db.record.rev, successor);
    if (race === 'hold' || race === 'grant') assert.equal(f.db.record.state, 'sealed');
    if (race === 'lost') {
      assert.equal(f.db.record.state, 'released');
      assert.equal((await releaseReservationNote(f.req, f.host)).ok, false);
    }
  }
});

test('successor validation binds the receipt to the actual release decision and revision', async () => {
  const f = await handoffFixture();
  const { handoff } = await releaseReservationNote(f.req, f.host);
  assert(matchesNoteHandoff(f.db.record, handoff));
  for (const invalid of [
    { ...handoff, revision: id() }, { ...handoff, handoffSaved: false },
    { ...handoff, ownerReleased: false, revoked: true, alexReleasedRun: handoff.run }
  ]) assert(!matchesNoteHandoff(f.db.record, invalid));
  assert(!matchesNoteHandoff({ ...f.db.record, pending: 'note' }, handoff));
  assert(!matchesNoteHandoff({ ...f.db.record, noteRelease: null }, handoff));
});

test('a malformed handoff version cannot be recorded or accepted by the publisher', async () => {
  for (const version of [' leading', 'trailing ', 'embedded\nline', 'control\x00', '\t', '']) {
    const f = await handoffFixture();
    f.approval.target.version = f.handoff.version = f.issue.version = version;
    assert.equal((await releaseReservationNote(f.req, f.host)).ok, false);
    assert.equal(f.db.record.state, 'sealed');
    const good = await handoffFixture();
    const { handoff } = await releaseReservationNote(good.req, good.host);
    assert(!matchesNoteHandoff({ ...good.db.record, version }, { ...handoff, version }));
  }
});

test('recheck expiry, revocation and the live task after the final primary read', async () => {
  for (const mode of ['elapsed', 'expired', 'withdrawn', 'hold']) {
    const f = await handoffFixture();
    const start = Date.now();
    let time = start; f.host.clock = () => time;
    const read = f.host.readRecord;
    if (mode === 'expired') f.approval.validUntil = start + 100;
    f.host.readRecord = key => {
      const snapshot = read(key);
      if (snapshot.record.state === 'released') {
        if (mode === 'withdrawn') f.approval.active = false;
        if (mode === 'elapsed') time = start + 10_000;
        if (mode === 'expired') time = start + 100;
        if (mode === 'hold') f.issue.hold = true;
      }
      return snapshot;
    };
    assert.deepEqual(await releaseReservationNote(f.req, f.host),
      { ok: false, canStart: false, reason: 'reconcile' });
  }
});

test('a committed comment with a failed last read needs a fresh explicit handoff for that revision', async () => {
  for (const provider of ['codex', 'claude']) for (const manual of [false, true]) {
    const f = await handoffFixture(provider, false, true);
    const { approval, db, req, host } = f;
    assert.equal(db.record.unconfirmedNoteRevision, approval.target.unconfirmedNoteRevision);
    if (manual) Object.assign(approval, { ownerReleased: false, revoked: true, alexReleasedRun: f.actor.run });
    const results = await Promise.all(Array.from({ length: 8 }, () => releaseReservationNote(req, host)));
    assert(results.every(x => x.canStart === false));
    assert.equal(results.filter(x => x.ok).length, 1);
    assert.equal(db.record.state, 'released');
    assert(!Object.hasOwn(db.record, 'unconfirmedNoteRevision'));
    assert(matchesNoteHandoff(db.record, results.find(x => x.ok).handoff));
    assert.equal((await releaseReservationNote(req, host)).ok, false);
    assert.equal(f.comments.length, 1);
  }
});

test('quarantine never clears on missing or conflicting receipts, changed ownership, or stale approval', async () => {
  for (const change of [
    f => { delete f.db.record.unconfirmedNoteRevision; },
    f => { delete f.approval.target.unconfirmedNoteRevision; },
    f => { f.approval.target.unconfirmedNoteRevision = id(); },
    f => { f.approval.target.unconfirmedNoteRevision = f.db.record.unconfirmedNoteRevision = f.req.revision; },
    f => { f.db.record.state = 'sealed'; }, f => { f.db.record.pending = 'claim'; },
    f => { f.db.record.pending = 'note'; delete f.db.record.noteId; },
    f => { f.comments.length = 0; }, f => { f.comments[0].coordinatorAuthored = false; },
    f => { f.comments[0].body += ' edited'; }, f => { f.comments[0].id = f.approval.target.noteId = id(); },
    f => { f.evidence.complete = false; }, f => { f.approval.ownerReleased = false; },
    f => { f.approval.writersFenced = false; }, f => { f.approval.noWorkStarted = false; },
    f => { f.approval.remoteReconciled = false; }, f => { f.issue.state = 'Blocked'; },
    f => { f.issue.pendingDecision = true; }, f => { f.issue.labels = ['Alex decision']; },
    f => { f.approval.validUntil = Date.now() - 1; }, f => { f.approval.target.owner.run = id(); },
    f => { f.issue.assignee = id(); }, f => { f.issue.openPR = true; }
  ]) {
    const f = await handoffFixture('codex', false, true);
    change(f);
    const before = structuredClone(f.db.record);
    const result = await releaseReservationNote(f.req, f.host);
    assert(!result.ok && !result.canStart, String(change));
    assert.deepEqual(f.db.record, before);
  }
});

const stamp = offset => new Date(1700000000000 + offset).toISOString();

function timestamped(provider) {
  const f = notes(provider);
  f.live.version = f.ready.version = f.db.record.version = f.db.record.readyVersion = stamp(0);
  const old = { id: id(), issue: f.req.issue, body: 'Prior feedback', coordinatorAuthored: false };
  const append = f.host.appendNote;
  f.host.appendNote = input => { f.live.version = stamp(1); return append(input); };
  f.host.readNoteContext = issue => ({
    complete: true, issue: { id: issue, updatedAt: f.live.version, title: 'Example', description: null, relations: [] },
    history: [{ state: 'Ready' }], comments: [structuredClone(old), ...structuredClone(f.comments)]
  });
  return f;
}

test('an authenticated note alone may advance the observed timestamp without changing Ready or permitting work', async () => {
  for (const provider of ['codex', 'claude']) {
    const f = timestamped(provider);
    const result = await noteReservation(f.req, f.host);
    assert.equal(result.ok, true);
    assert.equal(result.canStart, false);
    assert.equal(f.db.record.version, stamp(0));
    assert.equal(f.db.record.readyVersion, stamp(0));
    assert.equal(f.db.record.noteVersion, stamp(1));
    assert.equal(f.db.record.pending, 'noted');
    assert.equal(f.db.record.state, 'sealed');
    assert.equal(f.db.record.noteId, f.comments[0].id);
    assert.deepEqual(f.live, { ...f.ready, version: stamp(1) });
    assert(!JSON.stringify(f.db.record).includes('Prior feedback'));
    assert.equal((await noteReservation({ ...f.req, revision: f.db.record.rev }, f.host)).ok, false);
    assert.equal(f.comments.length, 1);
  }
});

test('require complete history before posting and only the verified note in every subsequent read', async () => {
  for (const provider of ['codex', 'claude']) {
    for (const modify of [
      c => { c.complete = false; }, c => { c.issue.id = id(); }, c => { c.issue.updatedAt = stamp(-1); },
      c => { delete c.issue.relations; }, c => { delete c.issue.description; }, c => { delete c.history; },
      c => { c.comments.push(c.comments[0]); }
    ]) {
      const f = timestamped(provider);
      const read = f.host.readNoteContext;
      f.host.readNoteContext = key => { const c = read(key); modify(c); return c; };
      assert.equal((await noteReservation(f.req, f.host)).ok, false);
      assert.equal(f.comments.length, 0);
    }
    for (const modify of [
      c => { c.complete = false; }, c => { c.issue.description = 'Changed scope'; },
      c => { c.issue.relations.push(id()); }, c => { c.history.push({ state: 'Blocked' }); },
      c => { c.comments[0].body = 'Edited'; }, c => { c.comments.shift(); },
      c => { c.comments[1].id = id(); }, c => { c.comments[1].coordinatorAuthored = false; },
      c => { c.comments[1].body += 'edited'; }, c => { c.comments.push({ ...c.comments[1], id: id() }); },
      c => { c.comments.push({ ...c.comments[0], id: id(), body: 'Please wait' }); },
      (c, f) => { c.issue.updatedAt = f.live.version = stamp(-1); },
      (c, f) => { c.issue.updatedAt = f.live.version = stamp(0); },
      (c, f) => { f.live.hold = true; }, (c, f) => { f.live.githubVersion = id(); },
      (c, f) => { f.live.assignee = id(); }, (c, f) => { f.live.labels.push('Alex decision'); }
    ]) {
      const f = timestamped(provider);
      const read = f.host.readNoteContext;
      f.host.readNoteContext = key => { const c = read(key); if (f.comments.length) modify(c, f); return c; };
      assert.equal((await noteReservation(f.req, f.host)).ok, false);
      assert.equal(f.comments.length, 1);
      assert.equal(f.db.record.pending, 'note');
    }
  }
});

test('a second timestamp change or lost history after commit requires reconciliation', async () => {
  for (const late of [true, false]) {
    const f = timestamped('codex');
    const read = f.host.readNoteContext;
    let reads = 0;
    f.host.readNoteContext = key => {
      if (late && f.db.commits === 2) throw Error('missing last page');
      if (!late && ++reads === 2) f.live.version = stamp(2);
      return read(key);
    };
    assert.deepEqual(await noteReservation(f.req, f.host), { ok: false, canStart: false, reason: 'reconcile' });
    assert.equal(f.db.record.state, late ? 'reconcile' : 'sealed');
    assert.equal(f.comments.length, 1);
  }
});

test('a handoff needs its own newer revision, including after a lost final read', async () => {
  for (const lost of [false, true]) {
    for (const version of [stamp(1), stamp(2), id()]) {
      const f = await handoffFixture('claude', false, lost, true);
      f.issue.version = f.handoff.version = f.approval.target.version = version;
      const result = await releaseReservationNote(f.req, f.host);
      assert.equal(result.ok, version === stamp(2));
      assert.equal(result.canStart, false);
      if (result.ok) {
        assert(matchesNoteRelease(f.db.record, result.handoff));
        assert(!matchesNoteRelease(f.db.record, { ...result.handoff, version: stamp(1) }));
        assert(matchesNoteHandoff(f.db.record, result.handoff, stamp(3)));
        for (const stale of [undefined, id(), stamp(-1), stamp(0), stamp(1), stamp(2)])
          assert(!matchesNoteHandoff(f.db.record, result.handoff, stale));
        for (const edit of [{ noteHistory: false }, { noteVersion: version }, { noteVersion: undefined }])
          assert(!matchesNoteHandoff({ ...f.db.record, ...edit }, result.handoff, stamp(3)));
      }
    }
  }
});

test('a lost timestamped append cannot fall back to an opaque release or reuse the note timestamp', async () => {
  for (const version of [stamp(-1), stamp(0), stamp(1), stamp(2), id()]) {
    const f = await handoffFixture('codex', true, false, true);
    f.issue.version = f.handoff.version = f.approval.target.version = version;
    assert.equal(f.db.record.noteHistory, true);
    assert.equal(f.db.record.pending, 'note');
    for (const keepMarker of [true, false]) {
      if (!keepMarker) delete f.db.record.noteHistory;
      assert.equal((await releaseReservationNote(f.req, f.host)).ok, false);
      assert.equal(f.db.record.state, 'sealed');
    }
  }
});

test('timestamped or malformed issue revisions without history stop before the first write', async () => {
  for (const version of [stamp(0), 'opaque', '2026-12-31T13:00:00Z']) {
    const f = timestamped('claude');
    f.live.version = f.ready.version = f.db.record.version = f.db.record.readyVersion = version;
    delete f.host.readNoteContext;
    assert.equal((await noteReservation(f.req, f.host)).ok, false);
    assert.equal(f.db.writes, 0);
    assert.equal(f.comments.length, 0);
  }
});
