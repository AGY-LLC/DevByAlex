// Trusted coordinator only. A public session reference is never an authenticator.
// The host binds its route, run, revision and epoch before invoking this function.
// store.cas(key, expectedRevision, row) compares and writes on the primary.
// authorize must authenticate the exact operation independently of tracker text.
// Every authorization edit (including revocation) rotates grantRevision.
// writeIfCurrent(snapshot, patch, seal, grantRevision) must atomically check
// the snapshot, live grant revision and seal, and save both receipt IDs.
// On release, executorLabel: null also removes the exact matching group
// label from the tracker. Preserve every other label and decision.
// Never adapt an unconditional tracker update or rely on a separate pre-read.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { check } from '../knowledge/workflow/linear.mjs';

const uuid = v => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const text = v => typeof v === 'string' && v.trim().length > 0;
const deny = reason => ({ ok: false, canStart: false, reason });
const lifetime = 15 * 60_000;

function matches(row, { scope, issueId, run, revision, epoch }) {
  return row?.state === 'held' && row.pending === undefined &&
    uuid(revision) && row.rev === revision && uuid(epoch) && row.epoch === epoch &&
    uuid(issueId) && (row.issue === undefined || row.issue === issueId) && uuid(scope.workspace) && scope.complete === true &&
    Array.isArray(scope.teams) && scope.teams.length === 1 && uuid(scope.teams[0]) &&
    row.workspace === scope.workspace && row.team === scope.teams[0] &&
    text(scope.repository) && scope.checkout === scope.repository && row.repository === scope.repository &&
    text(scope.slug) && row.slug === scope.slug && text(scope.base) && row.base === scope.base &&
    text(row.principal) && uuid(run.token) && row.run === run.token &&
    row.executor === run.executor && row.session === run.session &&
    Number.isSafeInteger(row.expiresAt) && row.expiresAt === Date.parse(run.expiresAt);
}

function permitted(row, request, issue, auth) {
  const { scope, issueId, run, operation } = request;
  if (issue.id !== issueId || issue.complete !== true || issue.slug !== scope.slug ||
      issue.base !== scope.base || issue.executorLabel !== row.executor ||
      issue.claim?.epoch !== row.epoch || !text(run.version) || run.version === row.readyVersion ||
      typeof issue.openPR !== 'boolean' || !auth || auth.issueId !== issueId ||
      auth.operation !== operation || auth.epoch !== row.epoch || auth.revision !== row.rev ||
      auth.token !== row.run || auth.version !== run.version) return false;
  const manual = operation === 'release' && auth.revoked === true && auth.alexReleasedRun === row.run;
  if (!manual && (auth.principal !== row.principal || auth.ownerVerified !== true ||
      auth.revoked !== false || !text(row.session) || auth.session !== row.session)) return false;
  if (operation === 'renew' && (issue.duplicate !== false || issue.newScope !== false ||
      issue.independentlyTestable !== true || !(issue.defect === false ||
        (issue.defect === true && issue.reproduced === true)) ||
      (issue.state === 'Claimed' && issue.openPR))) return false;
  return check({ action: 'recover', scope, issues: [issue], run, runtime: { ...auth, exclusive: true } });
}

// A response can be lost after commit. Do not retry any write blindly.
async function replace(store, key, expected, row) {
  try {
    if (await store.cas(key, expected, structuredClone(row)) === false) return false;
  } catch { /* Only a read of this exact new revision can confirm a commit. */ }
  return same(await store.get(key), row);
}

// Recovery is a separate operation from ordinary renewal. Old epochs cannot
// be used again, even when the owner resumes with the same public run ID.
// Leave uncertain writes sealed for reconciliation. Never unlock on timeout.
export async function recoverReservation(input, { store, read, authorize, writeIfCurrent, clock = Date.now }) {
  try {
    const request = structuredClone(input);
    const { scope, issueId, run, operation, revision } = request;
    if (!['renew', 'release'].includes(operation) || !uuid(issueId) || !uuid(scope.workspace) ||
        typeof writeIfCurrent !== 'function') return deny('invalid');
    const key = scope.workspace + '/' + issueId;
    const start = clock();
    const fresh = t => Number.isSafeInteger(start) && start > 0 &&
      Number.isSafeInteger(t) && t >= start && t - start < 20_000;
    const prior = structuredClone(await store.get(key));
    if (!matches(prior, request)) return deny('stale');
    const snapshot = structuredClone(await read(issueId));
    const grant = structuredClone(await authorize(structuredClone(request)));
    if (!uuid(grant?.grantRevision) || !permitted(prior, request, snapshot, grant)) return deny('denied');
    const current = async () => same(await authorize(structuredClone(request)), grant);
    const now = clock();
    const release = operation === 'release';
    if (!fresh(now) || (!release && prior.expiresAt > now)) return deny('invalid');
    // This compare-and-set is the exclusive lock. The ordinary coordinator
    // cannot confirm, renew or release a row pending 'recovery'.
    const sealed = { ...prior, state: 'sealed', pending: 'recovery', rev: randomUUID(), grantRevision: grant.grantRevision };
    if (!await replace(store, key, revision, sealed)) return deny('contended');
    const nextEpoch = randomUUID();
    const expiresAt = now + lifetime;
    const patch = release ? { claim: null, executorLabel: null } : {
      claim: { ...snapshot.claim, epoch: nextEpoch, expiresAt: new Date(expiresAt).toISOString() },
      executorLabel: prior.executor
    };
    if (!same(await read(issueId), snapshot) || !same(await store.get(key), sealed) ||
        !await current() || !fresh(clock())) return deny('reconcile');
    try {
      // The adapter records the transition ID atomically alongside the patch.
      // Include that receipt in read() without copying issue text into the store.
      if (await writeIfCurrent(structuredClone(snapshot), structuredClone(patch), sealed.rev, grant.grantRevision) === false)
        return deny('reconcile');
    } catch { /* Inspect the receipt even after a lost response. */ }
    const after = structuredClone(await read(issueId));
    const labels = release
      ? snapshot.labels.filter(label => label !== 'Executor › ' + prior.executor)
      : snapshot.labels;
    if (!text(after.version) || after.version === run.version ||
        !same(after, { ...snapshot, ...patch, labels, version: after.version, recoveryId: sealed.rev,
          recoveryGrant: grant.grantRevision }) || !await current() || !fresh(clock())) return deny('reconcile');
    const result = { ...prior, state: release ? 'released' : 'held', epoch: nextEpoch,
      rev: randomUUID(), version: after.version, expiresAt: release ? prior.expiresAt : expiresAt };
    try {
      if (!await replace(store, key, sealed.rev, result) || !same(await read(issueId), after) ||
          !same(await store.get(key), result) || !await current() || !fresh(clock())) throw Error();
    } catch {
      // A late edit or lost read must never quarantine a newer reservation.
      await store.cas(key, result.rev, { ...result, state: 'reconcile', rev: randomUUID() });
      return deny('reconcile');
    }
    return { ok: true, canStart: false, state: result.state, version: after.version,
      revision: result.rev, epoch: result.epoch, expiresAt: release ? null : patch.claim.expiresAt };
  } catch { return deny('reconcile'); }
}
