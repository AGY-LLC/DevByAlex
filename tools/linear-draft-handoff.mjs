// Manual handoff on the designated dispatcher. Never feed drafts into queue().
// authorize() authenticates the release and the named successor outside Linear.
// Pin one immutable grant to the prior checkpoint and current revision. Changing
// or revoking it rotates its ID. The writer must compare the full snapshot and
// grant at commit, or refuse. An unconditional issue update is not sufficient.
import { isDeepStrictEqual as same } from 'node:util';
import { check, sessionReference } from '../knowledge/workflow/linear.mjs';

const text = s => typeof s === 'string' && s.trim().length > 0;
const sha = s => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s);
function session(ref) {
  const [provider, id] = ref.split(':');
  const env = provider === 'codex' ? { CODEX_THREAD_ID: id } :
    id.startsWith('session_') ? { CLAUDE_CODE_REMOTE_SESSION_ID: id } : { CLAUDE_CODE_SESSION_ID: id };
  return sessionReference(provider, env).session === ref;
}
const live = run => typeof run.expiresAt === 'string' && Date.parse(run.expiresAt) > Date.now();

function valid({ scope, issueId, run }, { issue, remote, saved, pr }, grant) {
  // A timer, a missing label or a resume URL never proves a release.
  const prior = grant?.release;
  if (!text(prior?.token) || prior.token === run.token || prior.session !== saved.session ||
      prior.issueId !== issueId || prior.checkpoint !== saved.key || prior.pr !== saved.pr ||
      !session(prior.session) || prior.verified !== true ||
      !((prior.ownerReleased === true && prior.revoked === false) ||
        (prior.revoked === true && prior.alexReleasedRun === prior.token))) return false;
  if (!text(grant.id) || grant.automated !== false || grant.scheduled !== false ||
      grant.active !== true || grant.checkoutClean !== true || grant.localHead !== remote.head ||
      grant.issueId !== issueId || grant.version !== issue.version || grant.checkpoint !== saved.key ||
      grant.pr !== remote.pr || grant.base !== pr.base || !same(grant.scope, scope) ||
      !same(grant.run, run) || !session(run.session) || !text(run.executor) || !text(run.token) ||
      !live(run)) return false;
  if (issue.id !== issueId || !text(issue.version) || issue.state !== 'Open' ||
      scope.teams.length !== 1 || issue.claim !== null || issue.executorLabel !== null ||
      issue.assignee !== null || issue.openPR !== true || issue.duplicate !== false ||
      issue.verifiedScope !== true || issue.newScope !== false || issue.independentlyTestable !== true ||
      !(issue.defect === false || (issue.defect === true && issue.reproduced === true))) return false;
  if (!text(scope.base) || pr.target !== scope.base || !sha(pr.base) || pr.liveBase !== pr.base ||
      pr.hold !== false || pr.state !== 'OPEN' || pr.draft !== true || pr.sameRepository !== true ||
      pr.matchCount !== 1 || pr.repository !== scope.repository || pr.branch !== remote.branch ||
      ['main', 'staging', scope.base].includes(pr.branch) || !Number.isSafeInteger(pr.number) ||
      pr.number !== remote.pr || pr.head !== remote.head || pr.liveHead !== pr.head) return false;
  // resume verifies the complete checkpoint, issue, live head, labels and holds.
  return check({ action: 'resume', scope, issues: [issue], remote, saved }) &&
    !issue.labels.some(label => /^executor\s*›/i.test(label.trim()));
}

// Snapshot fields are normalized by the trusted host. Keep the old checkpoint
// until the successor records its own progress. No reset from Blocked or a hold.
export async function claimReleasedDraft(input, { dispatcher, read, authorize, writeIfCurrent }) {
  const request = structuredClone(input);
  const { scope, issueId, run } = request;
  const snapshot = async () => structuredClone(await read(issueId));
  const authorization = async () => structuredClone(await authorize(structuredClone(request)));
  return dispatcher.withIssue(scope, issueId, async () => {
    let before, grant;
    try {
      before = await snapshot();
      grant = await authorization();
      if (!valid(request, before, grant) || typeof writeIfCurrent !== 'function') return false;
    } catch { return false; }

    // Once a write may have happened, ambiguity must retain the dispatcher's
    // barrier. Never repeat a write on a lost response or assume the owner left.
    async function transition(patch) {
      if (!same(await snapshot(), before) || !same(await authorization(), grant) || !live(run))
        throw Error('Draft changed before handoff');
      if (await writeIfCurrent(structuredClone(before), structuredClone(patch), grant.id) !== true)
        throw Error('Draft handoff requires reconciliation');
      const after = await snapshot();
      const version = after.issue.version;
      const expected = { ...before.issue, ...patch, version };
      if (patch.claim) expected.labels = [...before.issue.labels, 'Executor › ' + run.executor];
      if (!text(version) || version === before.issue.version || version === grant.version ||
          !same(after, { ...before, issue: expected }) || !same(await authorization(), grant) ||
          !live(run)) throw Error('Draft changed during handoff');
      before = after;
    }

    await transition({ state: 'Ready' });
    const { executor, token, expiresAt, session } = run;
    const claim = { executor, token, expiresAt, session, previous: before.issue.version };
    await transition({ state: 'Claimed', claim, executorLabel: executor });
    return { ...claim, version: before.issue.version, pr: before.pr.number, head: before.pr.head };
  });
}
