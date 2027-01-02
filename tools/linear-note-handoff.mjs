// Trusted coordinator only. No issue mutation or start permission here.
// readRecord returns the primary's exact record, original Ready snapshot and
// participants. readEvidence verifies authors and all matching comments on
// the same issue, including delayed writes. A session link proves nothing.
// authorize authenticates an explicit release by the original session, or
// Alex's manual release of that exact revoked run, outside the issue.
// releaseIfCurrent locks policy, row and approval, calls current under lock,
// then atomically compares all three and the DB deadline before committing.
// A new Ready revision and a fresh policy are still required for a successor.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { laterNoteVersion } from './linear-note-history.mjs';
import { noteBody } from './linear-claim-writer.mjs';
import { reservationEligible } from './linear-reservation-policy.mjs';

const uuid = s => typeof s === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(s);
const text = v => typeof v === 'string' && !!v && v.trim() === v && !/[\x00-\x1f\x7f]/.test(v);
const deny = reason => ({ ok: false, canStart: false, reason });

function ownerOf(scope, req, { record: r, ready, participants }) {
  // Only the writer's post-commit quarantine can be reconciled here.
  // A generic quarantine, a failed initial seal or an unknown append stays put.
  if (Object.hasOwn(r, 'unconfirmedNoteRevision')) {
    if (r.state !== 'reconcile' || r.pending !== 'noted' ||
        !uuid(r.unconfirmedNoteRevision) || r.unconfirmedNoteRevision === r.rev) return;
  } else if (r.state !== 'sealed') return;
  if (!['note', 'noted'].includes(r.pending) ||
      r.issue !== req.issue || r.rev !== req.revision || r.epoch !== req.epoch ||
      r.grantRevision !== req.grantRevision || !uuid(r.notice) || Object.hasOwn(r, 'projection') ||
      (r.pending === 'note' ? Object.hasOwn(r, 'noteId') : !uuid(r.noteId)) ||
      !Number.isSafeInteger(r.expiresAt) || r.expiresAt <= 0 ||
      r.version !== ready.version || r.readyVersion !== ready.version || r.githubVersion !== ready.githubVersion ||
      !['workspace', 'team', 'repository', 'slug', 'base'].every(k => r[k] === ready[k]) ||
      !reservationEligible(scope, req.issue, ready, participants)) return;
  const owner = participants.find(p => ['principal', 'session', 'run', 'executor'].every(k => r[k] === p[k]));
  if (owner && owner.executor === (owner.session.startsWith('codex:') ? 'Codex' : 'Claude Code')) return owner;
}

function historyRequired(record) {
  return !uuid(record.readyVersion) || Object.hasOwn(record, 'noteHistory') || Object.hasOwn(record, 'noteVersion');
}

function ordered(record, handoffVersion) {
  return record.noteHistory === true && laterNoteVersion(record.readyVersion, record.noteVersion) &&
    laterNoteVersion(record.noteVersion, handoffVersion);
}

function verified(before, evidence) {
  const { record: r, ready } = before;
  const { issue, notes, handoff } = evidence;
  // The only accepted delta in the Ready snapshot is the handoff revision.
  // Require the actual note, even when its initial append timed out.
  return text(issue.version) && issue.version !== ready.version &&
    (!historyRequired(r) || (r.pending === 'noted' && ordered(r, issue.version))) &&
    same(issue, { ...ready, version: issue.version }) && evidence.complete === true &&
    uuid(notes?.[0]?.id) && (r.pending === 'note' || r.noteId === notes[0].id) &&
    same(notes, [{ id: notes[0].id, issue: r.issue, body: noteBody(r), coordinatorAuthored: true }]) &&
    uuid(handoff?.id) && handoff.id !== notes[0].id &&
    same(handoff, { id: handoff.id, issue: r.issue, reference: r.notice,
      version: issue.version, coordinatorAuthored: true, handoffSaved: true });
}

export async function releaseReservationNote(input, {
  scope: route, readRecord, readEvidence, authorize, releaseIfCurrent, clock = Date.now
}) {
  let attempted = false;
  try {
    const req = structuredClone(input), scope = structuredClone(route);
    if (!same(Object.keys(req).sort(), ['epoch', 'grantRevision', 'issue', 'revision']) ||
        !Object.values(req).every(uuid) || !uuid(scope.workspace)) return deny('invalid');
    const key = scope.workspace + '/' + req.issue;
    const start = clock();
    const before = structuredClone(await readRecord(key));
    const owner = ownerOf(scope, req, before);
    if (!owner) return deny('reservation');
    const r = before.record;
    const evidence = structuredClone(await readEvidence(req.issue, r.notice));
    if (!verified(before, evidence)) return deny('evidence');
    const target = { ...req, scope, owner, reference: r.notice, noteId: evidence.notes[0].id,
      handoffId: evidence.handoff.id, version: evidence.issue.version };
    // Require independent approval for both the committed receipt and
    // the exact quarantine revision. A normal handoff grant cannot match.
    if (r.state === 'reconcile') target.unconfirmedNoteRevision = r.unconfirmedNoteRevision;
    const grant = async () => structuredClone(await authorize(structuredClone(target)));
    const approval = await grant();
    const { approvalId, validUntil, ownerReleased, revoked, alexReleasedRun } = approval;
    if (!uuid(approvalId) || !Number.isSafeInteger(start) || start <= 0 ||
        !Number.isSafeInteger(validUntil) || validUntil <= start || validUntil - start > 900_000 ||
        !same(approval, { approvalId, validUntil, target, active: true, writersFenced: true,
          noWorkStarted: true, localPreserved: true, remoteReconciled: true, ownerReleased, revoked, alexReleasedRun }) ||
        !((ownerReleased === true && revoked === false && alexReleasedRun === null) ||
          (ownerReleased === false && revoked === true && alexReleasedRun === owner.run))) return deny('authority');
    let last = start;
    const current = async () => {
      if (!same(await readEvidence(req.issue, r.notice), evidence) || !same(await grant(), approval)) return false;
      const now = clock();
      if (!Number.isSafeInteger(now) || now < last || now >= validUntil || now - start >= 10_000) return false;
      last = now;
      return true;
    };
    if (!await current()) return deny('changed');
    const released = { ...r, rev: randomUUID(), state: 'released', version: target.version,
      noteId: target.noteId, noteRelease: { approvalId, handoffId: target.handoffId,
        ownerReleased, revoked, alexReleasedRun } };
    delete released.pending;
    delete released.unconfirmedNoteRevision;
    let checked = false;
    attempted = true;
    const written = await releaseIfCurrent(structuredClone({ key, before, released, approval }), async () => {
      checked = await current();
      return checked;
    });
    if (!checked || written !== true || !await current() ||
        !same(await readRecord(key), { ...before, record: released }) || !await current()) return deny('reconcile');
    return { ok: true, canStart: false, handoff: { run: r.run, revision: released.rev,
      epoch: r.epoch, grantRevision: r.grantRevision, version: target.version, handoffSaved: true,
      ownerReleased, revoked, alexReleasedRun } };
  } catch { return deny(attempted ? 'reconcile' : 'unavailable'); }
}

// At release time no successor has been approved yet. The primary uses
// this receipt only to persist the handoff under the original owner's lock.
export function matchesNoteRelease(old, receipt) {
  const decision = old?.noteRelease;
  if (Object.hasOwn(old ?? {}, 'unconfirmedNoteRevision') ||
      !uuid(decision?.approvalId) || !uuid(decision.handoffId) || !uuid(old.notice) || !uuid(old.noteId) ||
      old.noteId === decision.handoffId || old.state !== 'released' || Object.hasOwn(old, 'pending') ||
      ![old.rev, old.run, old.epoch, old.grantRevision].every(uuid) || !text(old.version) ||
      (historyRequired(old) && !ordered(old, old.version)) ||
      !text(old.readyVersion) || old.version === old.readyVersion) return false;
  const { ownerReleased, revoked, alexReleasedRun } = decision;
  return ((ownerReleased === true && revoked === false && alexReleasedRun === null) ||
    (ownerReleased === false && revoked === true && alexReleasedRun === old.run)) &&
    same(receipt, { run: old.run, revision: old.rev, epoch: old.epoch, grantRevision: old.grantRevision,
      version: old.version, handoffSaved: true, ownerReleased, revoked, alexReleasedRun });
}

// Both the publisher and reservation adapter must check the successor's
// independently approved revision before admitting another session.
export function matchesNoteHandoff(old, receipt, successorVersion) {
  return matchesNoteRelease(old, receipt) &&
    (!historyRequired(old) || laterNoteVersion(old.version, successorVersion));
}
