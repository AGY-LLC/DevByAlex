// Pure checks over a live, normalized snapshot. No credentials or network I/O.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const present = s => typeof s === 'string' && s.trim().length > 0;
const revision = s => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s);
const unique = xs => Array.isArray(xs) && xs.length > 0 && xs.every(present)
  && new Set(xs).size === xs.length;
const date = s => present(s) && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(s) && Number.isFinite(Date.parse(s));
const clear = i => i.hold === false && i.blocked === false && i.prHold === false;

function matches(scope, i) {
  return present(i.id) && scope.workspace === i.workspace && scope.teams.includes(i.team)
    && i.repository === scope.repository;
}

function queue(scope, issues) {
  const ready = issues.filter(i => matches(scope, i) && i.state === 'Ready' && clear(i)
    && i.claim === null && i.openPR === false && i.verifiedScope === true);
  const age = i => i.migrated ? i.originalCreatedAt : i.createdAt;
  const alarm = i => i.labels.some(l => /^alarm-[123]$/.test(l));
  if (ready.some(i => typeof i.migrated !== 'boolean' || !date(age(i)) ||
    !Array.isArray(i.labels) || !i.labels.every(present))) throw Error('Incomplete queue metadata');
  return ready.sort((a, b) => Number(alarm(b)) - Number(alarm(a)) ||
    Date.parse(age(a)) - Date.parse(age(b)) || a.id.localeCompare(b.id)).map(i => i.id);
}

function independent(review, head) {
  return review?.head === head && review.passed === true && review.independent === true
    && present(review.reviewer) && unique(review.contributors)
    && !review.contributors.includes(review.reviewer);
}

function promotion(scope, issues, batch) {
  if (batch.prHold !== false || batch.pendingDecision !== false ||
      !revision(batch.main) || !revision(batch.head) || batch.main === batch.head ||
      batch.liveMain !== batch.main || batch.liveHead !== batch.head ||
      batch.checkedHead !== batch.head || batch.checksPassed !== true ||
      batch.review?.base !== batch.main || !independent(batch.review, batch.head) ||
      batch.allChangesMapped !== true || !unique(batch.included) ||
      batch.included.length !== issues.length) return false;
  const members = new Set(batch.included);
  return issues.every(i => matches(scope, i) && members.has(i.id) && clear(i) &&
    i.state === 'Awaiting Promotion' && i.stagingHead === batch.head &&
    i.stagingVerified === true && revision(i.changeHead) && independent(i.review, i.changeHead));
}

function delivered(scope, issue, evidence) {
  return matches(scope, issue) && clear(issue) && issue.state === 'Verifying' &&
    revision(evidence.main) && evidence.included === true && evidence.changeHead === issue.changeHead &&
    revision(issue.changeHead) && independent(issue.review, issue.changeHead) &&
    evidence.issueId === issue.id && present(issue.version) && evidence.version === issue.version &&
    unique(issue.surfaces) && Array.isArray(evidence.results) &&
    evidence.results.length === issue.surfaces.length && unique(evidence.results.map(r => r.surface)) &&
    evidence.results.every(r => issue.surfaces.includes(r.surface) && r.main === evidence.main &&
      r.live === true && r.accepted === true && present(r.proof));
}

export function check({ action, scope, issues, batch, evidence }) {
  if (!present(scope?.workspace) || !unique(scope.teams) || !present(scope.repository) ||
      scope.repository !== scope.checkout || scope.complete !== true || !Array.isArray(issues) ||
      (issues.length && !unique(issues.map(i => i.id)))) throw Error('Invalid context or incomplete data');
  switch (action) {
    case 'queue': return queue(scope, issues);
    case 'promote': return promotion(scope, issues, batch);
    case 'done': return issues.length === 1 && delivered(scope, issues[0], evidence);
    default: throw Error('Expected queue, promote or done');
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = check(JSON.parse(readFileSync(0, 'utf8')));
  console.log(JSON.stringify(result));
  if (result === false) process.exitCode = 1;
}

// The runner supplies a distributed, exclusive lease and authenticated
// tracker operations. Keep the run token on the issue after the lock exits.
export async function claim(scope, id, run, { exclusive, read, write }) {
  if (!present(run?.executor) || !present(run.token) || !date(run.expiresAt) ||
      Date.parse(run.expiresAt) <= Date.now() || !present(id)) throw Error('Invalid claim');
  return exclusive(JSON.stringify([scope.workspace, id]), async () => {
    const current = await read(id);
    if (Date.parse(run.expiresAt) <= Date.now() || current.id !== id || !present(current.version) ||
        !check({ action: 'queue', scope, issues: [current] }).includes(id)) return false;
    await write(id, { state: 'Claimed', claim: { ...run, previous: current.version } });
    const saved = await read(id);
    return matches(scope, saved) && saved.id === id && clear(saved) && saved.verifiedScope === true && saved.openPR === false &&
      saved.state === 'Claimed' && present(saved.version) && saved.version !== current.version &&
      saved.claim?.token === run.token && saved.claim.previous === current.version &&
      saved.claim.executor === run.executor && saved.claim.expiresAt === run.expiresAt &&
      Date.parse(run.expiresAt) > Date.now();
  });
}
