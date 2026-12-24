// Optional adapter for ONE trusted dispatcher host. All competing operations
// must run here. It never connects to a tracker or starts a worker on its own.
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, claim } from '../knowledge/workflow/linear.mjs';

const uuid = s => typeof s === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(s);
const text = s => typeof s === 'string' && s.trim().length > 0 && !/[\x00-\x1f\x7f]/.test(s);
const config = 'dispatcher.json';
function requireValid(ok) {
  if (!ok) throw Error('Invalid dispatcher identity, directory or route');
}

function routesFor({ workspace, routes }) {
  requireValid(uuid(workspace) && Array.isArray(routes) && routes.length);
  const seen = new Set();
  return routes.map(({ team, repository, slug, base }) => {
    const key = JSON.stringify([team, repository]);
    requireValid(uuid(team) && text(repository) && /^[1-9]\d*$/.test(repository) &&
      text(slug) && /^[\w-]+\/[\w.-]+$/.test(slug) && text(base) && !seen.has(key));
    seen.add(key);
    return { team, repository, slug, base };
  });
}

function verifyPath(path, directory) {
  const info = lstatSync(path, { bigint: true });
  requireValid((directory ? info.isDirectory() : info.isFile() && info.nlink === 1n) &&
    info.uid === BigInt(process.getuid()) && (info.mode & 0o077n) === 0n && realpathSync(path) === path);
  return [info.dev, info.ino].join('/');
}

// Explicit, one-time enrollment outside the source checkout. Never silently
// create a second lock namespace if the configured directory is unavailable.
export function initialize(directory, input) {
  const routes = routesFor(input);
  requireValid(isAbsolute(directory) && realpathSync(dirname(directory)) === dirname(directory));
  for (let parent = dirname(directory); ; parent = dirname(parent)) {
    requireValid(!lstatSync(join(parent, '.git'), { throwIfNoEntry: false }));
    if (parent === dirname(parent)) break;
  }
  mkdirSync(directory, { mode: 0o700 });
  const id = randomUUID();
  const location = verifyPath(directory, true);
  const record = { id, directory, location, workspace: input.workspace, routes };
  writeFileSync(join(directory, config), JSON.stringify(record), { flag: 'wx', mode: 0o600 });
  return id;
}

export function dispatcher(directory, id) {
  function load() {
    const location = verifyPath(directory, true);
    const path = join(directory, config);
    verifyPath(path, false);
    const record = JSON.parse(readFileSync(path, 'utf8'));
    requireValid(uuid(id) && record.id === id && record.directory === directory && record.location === location);
    return { workspace: record.workspace, routes: routesFor(record) };
  }
  load();

  function route(scope) {
    const { workspace, routes } = load();
    requireValid(scope.workspace === workspace && scope.complete === true && scope.repository === scope.checkout &&
      Array.isArray(scope.teams) && scope.teams.length === 1 &&
      routes.some(r => r.team === scope.teams[0] && r.repository === scope.repository &&
        r.slug === scope.slug && r.base === scope.base));
  }

  function preflight(scope, runtime) {
    route(scope);
    return runtime?.slug === scope.slug && runtime.coordination?.mode === 'single-dispatcher' &&
      runtime.coordination.id === id && runtime.coordination.conditionalClaims === true &&
      check({ action: 'preflight', scope, issues: [], runtime });
  }

  // mkdir is exclusive across processes on this host. An interrupted or
  // ambiguous write must leave a barrier. Never steal it on a timer. Stop the
  // dispatcher, reconcile the remote operation and remove only that empty
  // directory before restarting. No issue bodies or tokens are stored here.
  async function guard(scope, key, operation) {
    route(scope);
    const path = join(directory, key);
    try {
      mkdirSync(path, { mode: 0o700 });
    } catch (error) {
      if (error.code === 'EEXIST') throw Error('Dispatcher busy or reconciliation required');
      throw error;
    }
    const lock = verifyPath(path, true);
    const result = await operation();
    route(scope);
    requireValid(verifyPath(path, true) === lock);
    rmdirSync(path);
    return result;
  }

  function withIssue(scope, issueId, operation) {
    requireValid(uuid(issueId));
    return guard(scope, 'issue-' + issueId, operation);
  }

  // A promotion is shared by all teams targeting this repository.
  function withPromotion(scope, operation) {
    route(scope);
    return guard(scope, 'promotion-' + scope.repository, operation);
  }

  // A local lock alone cannot protect a human edit made in Linear. The trusted
  // writer must enforce the condition at commit time, including holds. Never
  // bridge this to a blind issueUpdate or a separate read followed by a write.
  async function take(scope, issueId, run, { read, writeIfReady }, runtime) {
    if (!preflight(scope, runtime) || !text(run?.version) ||
        typeof read !== 'function' || typeof writeIfReady !== 'function') return false;
    const { executor, token, expiresAt, version } = run;
    const expected = Object.freeze({ id: issueId, workspace: scope.workspace, team: scope.teams[0],
      repository: scope.repository, version, state: 'Ready', claim: null, hold: false, blocked: false,
      pendingDecision: false, prHold: false, openPR: false });
    return withIssue(scope, issueId, async () => {
      let attempted = false, refused = false, saved, labels;
      const lease = { executor, token, expiresAt };
      if (run.session !== undefined) lease.session = run.session;
      let accepted;
      try {
        accepted = await claim(scope, issueId, lease, {
          exclusive: (_, operation) => operation(), // already inside the per-issue guard
          read: async key => {
            if (refused) return { id: null };
            const current = await read(key);
            if (attempted) saved = current;
            else if (current.version !== version || !Array.isArray(current.labels)) return { id: null };
            else labels = Object.freeze([...current.labels]);
            if (current.pendingDecision !== false || current.independentlyTestable !== true ||
                current.duplicate !== false || current.newScope !== false ||
                !(current.defect === false || (current.defect === true && current.reproduced === true)))
              return { id: null };
            return current;
          },
          write: async (key, patch) => {
            if (!preflight(scope, runtime) || key !== expected.id) throw Error('Context changed');
            attempted = true;
            try {
              // false means a definitive no-write. All other outcomes must
              // match the fresh lease on Linear, including lost responses.
              refused = await writeIfReady(Object.freeze({ ...expected, labels }), patch) === false;
            }
            catch { /* A lost response may follow a successful write. Read back exactly once. */ }
          },
        });
      } catch {
        if (!attempted) return false;
        throw Error('Reconcile the attempted Linear claim before retrying');
      }
      if (!attempted || refused) return false;
      if (!accepted || !check({ action: 'start', scope, issues: [saved], run: { ...lease, version: saved.version } }))
        throw Error('Reconcile the attempted Linear claim before retrying');
      return { ...lease, version: saved.version };
    });
  }

  return { preflight, claim: take, withIssue, withPromotion };
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action, directory, id, ...rest] = process.argv.slice(2);
  if (action === '--help') {
    console.log(`One designated host, one private directory outside Git. Never copy it to another runner.
init /absolute/new/directory < routes.json   Print the new coordinator ID.
  {workspace, routes: [{team, repository, slug, base}]} with canonical UUIDs and numeric repository ID strings
preflight /absolute/directory ID < snapshot.json   Verify live {scope, runtime} read-only.
Include matching scope.slug and runtime.slug. Set coordination.conditionalClaims only
after verifying the writer can condition the change on the same unheld Ready version.
Import dispatcher(directory, id). Use claim(scope, issueId, run, {read, writeIfReady}, runtime).
Pass the selected version in run.version. writeIfReady(expected, patch) must enforce
the conditions including exact live labels at commit or refuse with false. Never use unconditional issueUpdate.
A denial returns false. Start only on
confirmed readback with the returned lease version. Use withIssue(scope, issueId, fn)
for checkpoints and withPromotion(scope, fn) around the complete promotion gate.
After errors or interruption, stop the host and reconcile before clearing a stale lock.`);
  } else {
    try {
      const input = JSON.parse(readFileSync(0, 'utf8'));
      if (action === 'init' && directory && id === undefined) console.log(initialize(directory, input));
      else if (action === 'preflight' && id && !rest.length) {
        const ok = dispatcher(directory, id).preflight(input.scope, input.runtime);
        console.log(ok);
        if (!ok) process.exitCode = 1;
      } else throw Error();
    } catch {
      console.error('Invalid dispatcher request. Check the host and route. See --help.');
      process.exitCode = 2;
    }
  }
}
