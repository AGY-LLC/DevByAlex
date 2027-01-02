// Trusted host only. One primary pg.Pool and the same issue key, policy and
// reservation as the reservation service. No worker has direct DB access.
// readLive fetches a complete, uncached Linear + GitHub snapshot. authenticate
// binds the principal and session outside the request. Neither takes issue text.
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { check } from '../knowledge/workflow/linear.mjs';
import { completeNoteContext, noteTimestamp, onlyNewNote } from './linear-note-history.mjs';
import { reservationEligible } from './linear-reservation-policy.mjs';

const uuid = v => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const deny = reason => ({ ok: false, canStart: false, reason });
const fields = ['issue', 'revision', 'grantRevision', 'epoch', 'secret'];
const livePolicy = `a.enabled AND a.revision=$2 AND a.valid_until>clock_timestamp()`;
const liveLease = `c.row_version=$3 AND (c.record->>'expiresAt')::bigint >
  extract(epoch FROM clock_timestamp())*1000`;

function matches(scope, req, { ready, participants, record: r }, actor) {
  return reservationEligible(scope, req.issue, ready, participants) &&
    participants.some(p => same(p, actor)) && r.issue === req.issue &&
    ['workspace', 'team', 'repository', 'slug', 'base'].every(k => r[k] === ready[k]) &&
    ['principal', 'session', 'executor', 'run'].every(k => r[k] === actor[k]) &&
    r.executor === (r.session.startsWith('codex:') ? 'Codex' : 'Claude Code') &&
    r.rev === req.revision && r.grantRevision === req.grantRevision && r.epoch === req.epoch &&
    r.credential === createHash('sha256').update(req.secret).digest('hex') &&
    r.githubVersion === ready.githubVersion && r.readyVersion === ready.version &&
    r.version === ready.version && Number.isSafeInteger(r.expiresAt) &&
    r.expiresAt > Date.now() && r.expiresAt <= Date.now() + 15 * 60_000;
}

function projection(r, ready) {
  return { state: 'Claimed', executorLabel: r.executor, labels: [...ready.labels, 'Executor › ' + r.executor],
    claim: { token: r.run, session: r.session, executor: r.executor, epoch: r.epoch,
      expiresAt: new Date(r.expiresAt).toISOString() } };
}

// First seal the reservation and its complete ownership projection in one
// conditional write. A crash here blocks ordinary renew, release and pickup.
// Never submit this object to issueUpdate. It describes the required result,
// not a patch. Only a trusted mirror may record it. No tracker write here.
export function sealClaim(input, host) {
  return transition(input, host, false);
}

// The trusted host supplies the exact acknowledged Linear revision separately
// from the request. Require a fresh matching read before and after finalizing.
// Even a match is only evidence for a separate, fresh worker start gate.
export function confirmClaim(input, host) {
  return transition(input, host, true);
}

// Offline alternative. The trusted host provides only an append operation
// and a fresh lookup that verifies the comment belongs to the coordinator.
// Commit the one-use intent before any external write. A lost response leaves
// a sealed row for reconciliation. Neither mode can resume the other mode.
export async function noteReservation(input, host) {
  try {
    const request = structuredClone(input);
    const adapter = { ...host, scope: structuredClone(host.scope) };
    if (typeof adapter.appendNote !== 'function' || typeof adapter.readNote !== 'function')
      return deny('invalid');
    const seal = await transition(request, adapter, false, true);
    if (!seal.ok) return seal;
    const result = await transition({ ...request, revision: seal.revision }, adapter, true, true);
    return result.ok ? result : deny('reconcile');
  } catch {
    return deny('reconcile');
  }
}

export function noteBody(r) {
  return `Reservation only · ${r.executor} · reference ${r.notice} · check in by ${new Date(r.expiresAt).toISOString()}. ` +
    'Check current ownership with the coordinator. Expiry does not release the reservation.';
}

async function transition(input, { pool, scope: route, authenticate, readLive, acknowledgedVersion,
  appendNote, readNote, readNoteContext }, confirm, note = false) {
  // pg-pool removes its idle error listener on checkout. A connection can
  // drop between queries while we await tracker or identity evidence.
  const lost = new AbortController();
  const disconnect = () => lost.abort();
  const signal = AbortSignal.any([lost.signal, AbortSignal.timeout(10_000)]);
  async function external(read) {
    signal.throwIfAborted();
    let stop;
    const interrupted = new Promise((_, reject) => {
      stop = () => reject(Error('Read interrupted'));
      signal.addEventListener('abort', stop, { once: true });
    });
    try {
      const result = await Promise.race([interrupted, Promise.resolve().then(read)]);
      signal.throwIfAborted();
      return structuredClone(result);
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }
  let client, discard = true, attempted;
  function release() {
    if (!client) return;
    client.off('error', disconnect);
    client.release(discard || lost.signal.aborted);
    client = null;
  }
  try {
    const req = structuredClone(input), scope = structuredClone(route);
    if (!same(Object.keys(req).sort(), [...fields].sort()) || !fields.every(k => uuid(req[k])) ||
        !uuid(scope.workspace)) return deny('invalid');
    const key = scope.workspace + '/' + req.issue;
    const args = [key, req.grantRevision, req.revision];
    const start = performance.now();
    const actor = await external(authenticate);
    if (!actor) return deny('identity');
    client = await pool.connect();
    client.on('error', disconnect);
    signal.throwIfAborted();
    if (client.getTransactionStatus() !== 'I') return deny('connection');
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await client.query("SET LOCAL statement_timeout='9s'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout='11s'");
    // Follow the reservation publisher's lock order. Recheck both deadlines
    // after all lock waits, including an update queued behind a predecessor.
    const policy = (await client.query(`SELECT ready, participants FROM agy_claim_authority a
      WHERE a.issue_key=$1 AND ${livePolicy} FOR UPDATE`, args.slice(0, 2))).rows[0];
    if (!policy) return deny('policy');
    const r = (await client.query(`SELECT record FROM agy_claims
      WHERE issue_key=$1 AND row_version=$2 FOR UPDATE`, [key, req.revision])).rows[0]?.record;
    if (!r || !matches(scope, req, { ...policy, record: r }, actor)) return deny('reservation');
    const { ready } = policy;
    // UUID snapshots belong to the original opaque-revision adapter.
    // Timestamped issues always need the full context. Bind that decision
    // before posting so a lost response cannot downgrade a future handoff.
    const history = note && !uuid(ready.version);
    if (note && (history ? !noteTimestamp(ready.version) || typeof readNoteContext !== 'function'
      : readNoteContext !== undefined)) return deny('history');
    const mirror = note ? null : projection(r, ready);
    const next = { ...r, rev: randomUUID() };
    let expected = ready;
    let receipt, before;
    const context = () => external(() => readNoteContext(req.issue));
    if (note && confirm) {
      if ((history ? r.noteHistory !== true : Object.hasOwn(r, 'noteHistory')) ||
          Object.hasOwn(r, 'noteVersion') || r.state !== 'sealed' || r.pending !== 'note' || !uuid(r.notice) ||
          Object.hasOwn(r, 'noteId') || Object.hasOwn(r, 'projection')) return deny('receipt');
    } else if (confirm) {
      if (r.state !== 'sealed' || r.pending !== 'claim' || !same(r.projection, mirror) ||
          typeof acknowledgedVersion !== 'string' || !acknowledgedVersion.trim() ||
          acknowledgedVersion === ready.version) return deny('receipt');
      expected = { ...ready, ...mirror, version: acknowledgedVersion };
      next.state = 'held';
      next.version = acknowledgedVersion;
      delete next.projection;
      delete next.pending;
    } else {
      if (r.state !== 'held' || Object.hasOwn(r, 'pending') || Object.hasOwn(r, 'projection'))
        return deny('reservation');
      if (note) {
        if (['notice', 'noteId', 'noteVersion', 'noteHistory'].some(k => Object.hasOwn(r, k))) return deny('reservation');
        if (history) next.noteHistory = true;
        Object.assign(next, { state: 'sealed', pending: 'note', notice: randomUUID() });
      } else Object.assign(next, { state: 'sealed', pending: 'claim', projection: mirror });
    }
    const current = async () => {
      const live = await external(() => readLive(req.issue));
      if (!same(await external(authenticate), actor)) return false;
      if (before && receipt) {
        // Freeze the observed revision for all later reads. The approved
        // Ready revision stays untouched. Only a sealed note can use this.
        if (!onlyNewNote(before, await context(), receipt, live.version)) return false;
        next.noteVersion ??= live.version;
        return same(live, { ...ready, version: next.noteVersion }) &&
          same(receipt, await external(() => readNote(req.issue, receipt.id)));
      }
      if (!same(live, expected)) return false;
      if (note) return !receipt || same(receipt, await external(() => readNote(req.issue, receipt.id)));
      return !confirm || check({ action: 'start', scope, issues: [live],
        run: { ...mirror.claim, version: live.version } });
    };
    if (!await current()) return deny('changed');
    if (note && confirm) {
      if (history) {
        before = structuredClone(await context());
        if (!completeNoteContext(before, req.issue, ready.version) || !await current()) return deny('changed');
      }
      // Recheck the database clock after waiting on locks and live reads.
      const valid = await client.query(`SELECT 1 FROM agy_claim_authority a JOIN agy_claims c USING(issue_key)
        WHERE a.issue_key=$1 AND ${livePolicy} AND ${liveLease} AND c.record=$4::jsonb`, [...args, r]);
      if (valid.rowCount !== 1 || Date.now() >= r.expiresAt) return deny('changed');
      const body = noteBody(r);
      const id = await external(() => appendNote({ issue: req.issue, body }));
      if (!uuid(id)) return deny('receipt');
      receipt = { id, issue: req.issue, body, coordinatorAuthored: true };
      if (!await current()) return deny('changed');
      // This is evidence of a reservation only. Keep the row sealed, never
      // synthesize a Claimed issue or make the normal start gate eligible.
      next.pending = 'noted';
      next.noteId = id;
    }
    const updated = await client.query(`UPDATE agy_claims c SET row_version=$4, record=$5::jsonb
      FROM agy_claim_authority a WHERE c.issue_key=$1 AND a.issue_key=c.issue_key
      AND ${livePolicy} AND ${liveLease} AND c.record=$6::jsonb
      AND clock_timestamp()<transaction_timestamp()+interval '10 seconds'`,
      [...args, next.rev, next, r]);
    if (updated.rowCount !== 1 || !await current()) return deny('changed');
    const valid = `SELECT 1 FROM agy_claim_authority a JOIN agy_claims c USING(issue_key)
      WHERE a.issue_key=$1 AND ${livePolicy} AND ${liveLease} AND c.record=$4::jsonb`;
    const saved = [key, req.grantRevision, next.rev, next];
    if ((await client.query(valid + " AND clock_timestamp()<transaction_timestamp()+interval '10 seconds'",
      saved)).rowCount !== 1) return deny('changed');
    signal.throwIfAborted();
    attempted = { key, next };
    if ((await client.query('COMMIT')).command !== 'COMMIT') throw Error();
    discard = false;
    if (!await current() || (await client.query(valid, saved)).rowCount !== 1 ||
        signal.aborted || Date.now() >= r.expiresAt || performance.now() - start >= 10_000) throw Error();
    if (note) return { ok: true, canStart: false, revision: next.rev, reference: next.notice,
      ...(confirm ? { noteId: next.noteId } : {}) };
    return { ok: true, canStart: false, revision: next.rev, confirmed: confirm,
      ...(confirm ? { version: next.version } : { projection: mirror }) };
  } catch {
    if (!attempted) return deny('unavailable');
    // Release the checked-out client before using a one-connection pool.
    // A lost commit can leave a seal or a finalized row. Quarantine only
    // this attempt, never overwrite a successor or retry with a newer ID.
    discard = true;
    release();
    const { key, next } = attempted;
    try {
      const row = { ...next, state: 'reconcile', rev: randomUUID() };
      // This CAS can match only a committed receipt, never the earlier
      // attempt to seal a reservation or a later owner's row.
      if (note && confirm) row.unconfirmedNoteRevision = next.rev;
      await pool.query(`UPDATE agy_claims SET row_version=$3, record=$4::jsonb
        WHERE issue_key=$1 AND row_version=$2 AND record=$5::jsonb`, [key, next.rev, row.rev, row, next]);
    } catch { /* Retain the existing reservation for reconciliation. */ }
    return deny('reconcile');
  } finally {
    // Destroy uncommitted connections so no transaction returns to the pool.
    release();
  }
}
