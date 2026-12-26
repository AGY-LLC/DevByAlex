// Host-only. The caller supplies an authenticated, independent approval source,
// a complete live read and a conditional primary writer. No worker may enroll
// itself. A reservation policy never authorizes the worker to start.
import { isDeepStrictEqual as same } from 'node:util';
import { check, sessionReference } from '../knowledge/workflow/linear.mjs';

const uuid = v => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const text = v => typeof v === 'string' && !!v && v.trim() === v && !/[\x00-\x1f\x7f]/.test(v);
const exact = (obj, keys) => !!obj && same(Object.keys(obj).sort(), [...keys].sort());
const fields = ['id', 'workspace', 'team', 'repository', 'slug', 'base', 'version', 'githubVersion',
  'complete', 'state', 'assignee', 'delegate', 'labels', 'claim', 'executorLabel', 'hold', 'prHold',
  'blocked', 'pendingDecision', 'openPR', 'duplicate', 'verifiedScope', 'newScope',
  'independentlyTestable', 'defect', 'reproduced', 'createdAt', 'migrated', 'originalCreatedAt'];
const timestamp = v => text(v) && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(v) && Number.isFinite(Date.parse(v));
const denied = reason => ({ ok: false, canStart: false, reason });

function participant(p) {
  if (!exact(p, ['principal', 'executor', 'session', 'run']) || !text(p.principal) ||
      !text(p.executor) || !uuid(p.run) || !text(p.session)) return false;
  const [provider, id] = p.session.split(':');
  const env = provider === 'codex' ? { CODEX_THREAD_ID: id } :
    id.startsWith('session_') ? { CLAUDE_CODE_REMOTE_SESSION_ID: id } : { CLAUDE_CODE_SESSION_ID: id };
  return sessionReference(provider, env).session === p.session;
}

// Use the same predicate both before publication and at reservation time.
// The runner checks holds, decisions, labels, ownership and queue eligibility.
export function reservationEligible(scope, issueId, ready, participants) {
  try {
    if (!exact(ready, fields) || !uuid(issueId) || ready.id !== issueId ||
        !uuid(ready.workspace) || !uuid(ready.team) || !same(scope.teams, [ready.team]) ||
        !text(ready.repository) || !/^[1-9]\d*$/.test(ready.repository) ||
        !text(ready.slug) || !/^[\w-]+\/[\w.-]+$/.test(ready.slug) || ready.slug !== scope.slug ||
        !text(ready.base) || ready.base !== scope.base || !text(ready.githubVersion) ||
        !text(ready.version) || ready.complete !== true || ready.duplicate !== false ||
        ready.newScope !== false || ready.independentlyTestable !== true ||
        typeof ready.defect !== 'boolean' || typeof ready.reproduced !== 'boolean' ||
        !timestamp(ready.createdAt) || (!ready.migrated && ready.originalCreatedAt !== null) ||
        !Array.isArray(ready.labels) || ![...ready.labels].every(text) ||
        !Array.isArray(participants) || !participants.length || ![...participants].every(participant) ||
        new Set(participants.map(p => p.run)).size !== participants.length ||
        new Set(participants.map(p => p.session)).size !== participants.length) return false;
    return same(check({ action: 'queue', scope, issues: [ready], target: issueId }), [issueId]);
  } catch { return false; }
}

// authorize() binds an immutable approval to this route and previous revision.
// writeIfCurrent() must lock that revision and check the released predecessor,
// call current() while locked, enforce the deadline on the database clock,
// rotate the revision and return the new revision. A lost response requires
// reconciliation. Never retry by replacing the expected revision.
export async function publishReservationPolicy(input, { authorize, readLive, writeIfCurrent, clock = Date.now }) {
  let attempted = false;
  try {
    const request = structuredClone(input);
    const { scope, issueId, expectedRevision } = request;
    if (!exact(request, ['scope', 'issueId', 'expectedRevision']) || !uuid(issueId) ||
        !(expectedRevision === null || uuid(expectedRevision))) return denied('invalid');
    const start = clock();
    const grant = async () => structuredClone(await authorize(structuredClone(request)));
    const approved = await grant();
    if (!exact(approved, ['request', 'approvalId', 'active', 'ready', 'participants', 'handoff', 'validUntil']) ||
        !same(approved.request, request) || !uuid(approved.approvalId) || approved.active !== true ||
        !reservationEligible(scope, issueId, approved.ready, approved.participants) ||
        !(approved.handoff === null || (expectedRevision !== null && approved.handoff?.handoffSaved === true)) ||
        !Number.isSafeInteger(start) || start <= 0 || !Number.isSafeInteger(approved.validUntil) ||
        approved.validUntil <= start || approved.validUntil - start > 15 * 60_000) return denied('policy');
    let last = start;
    const current = async () => {
      if (!same(approved.ready, await readLive(issueId)) || !same(approved, await grant())) return false;
      const now = clock();
      if (!Number.isSafeInteger(now) || now < last || now - start >= 10_000 || now >= approved.validUntil)
        return false;
      last = now;
      return true;
    };
    if (!await current()) return denied('changed');
    attempted = true;
    let confirmed = false;
    const revision = await writeIfCurrent(structuredClone(approved), async () => {
      confirmed = await current();
      return confirmed;
    });
    if (!confirmed || !uuid(revision) || revision === expectedRevision || !await current()) return denied('reconcile');
    return { ok: true, canStart: false, revision };
  } catch { return denied(attempted ? 'reconcile' : 'unavailable'); }
}
