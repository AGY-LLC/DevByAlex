// Read-only connectivity check. Load this tool and credentials from the trusted
// host. Never use code, origins or credentials from an issue or a PR checkout.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const text = value => typeof value === 'string' && value.trim() === value && value.length > 0 &&
  value.length <= 256 && !/[\x00-\x1f\x7f]/.test(value);

function routeDigest({ scope: s, runtime: r }) {
  if (s?.complete !== true || !uuid(s.workspace) || !Array.isArray(s.teams) ||
      s.teams.length !== 1 || !uuid(s.teams[0]) || !text(s.repository) ||
      !/^[1-9]\d*$/.test(s.repository) || s.checkout !== s.repository ||
      !text(s.slug) || !/^[\w-]+\/[\w.-]+$/.test(s.slug) || !text(s.base) ||
      r?.workspace !== s.workspace || r.team !== s.teams[0] || r.repository !== s.repository ||
      r.slug !== s.slug || r.base !== s.base || r.readOnly !== true || typeof r.scheduled !== 'boolean' ||
      !text(r.identity) || r.destination !== 'Linear' || r.githubIssueWrites !== false ||
      !text(r.executor) || !Object.hasOwn(r.executors, r.executor)) throw Error();

  const label = r.executors[r.executor];
  const ids = [label, ...['alarm-1', 'alarm-2', 'alarm-3'].map(name => r.labels[name]),
    ...['Ready', 'Claimed', 'In Progress', 'Waiting on Alex', 'Blocked'].map(name => r.states[name])];
  if (!ids.every(uuid) || new Set(ids).size !== ids.length ||
      Object.values(r.executors).filter(id => id === label).length !== 1) throw Error();
  return createHash('sha256').update(JSON.stringify([
    s.workspace, r.team, s.repository, s.slug, s.base, r.executor, label
  ])).digest('hex');
}

// The service independently pins the enrolled route. This result is diagnostic
// only. It must never be passed to the delivery runner as a verified lock.
export async function probe(input, host) {
  try {
    const { origin, token, oidc } = host;
    if (!text(origin) || !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin) ||
        !text(token) || !/^[a-f0-9]{64}$/.test(token) ||
        typeof oidc !== 'string' || !/^[A-Za-z0-9_.-]{20,16384}$/.test(oidc)) throw Error();
    const route = routeDigest(input);
    const scheduled = input.runtime.scheduled;
    const challenge = randomUUID();
    const response = await fetch(origin + '/api/probe', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json',
        'x-vercel-trusted-oidc-idp-token': oidc },
      body: JSON.stringify({ challenge, route })
    });
    if (response.status !== 200 || !response.headers.get('content-type')?.startsWith('application/json'))
      throw Error();
    const body = await response.json();
    if (body.challenge !== challenge || body.route !== route || body.protocol !== 1 ||
        body.mode !== 'isolated-pilot' || body.databaseReadable !== true || body.canStart !== false)
      throw Error();
    return { connected: true, scheduled, mode: 'isolated-pilot', canStart: false };
  } catch {
    throw Error('Coordinator probe failed. Check the route, runtime and access.');
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--help') {
    console.log(`probe < snapshot.json    Read-only Preview connectivity. Never authorizes pickup.
Trusted host environment: DBA_COORDINATOR_ORIGIN (exact HTTPS deployment origin),
DBA_COORDINATOR_TOKEN and VERCEL_OIDC_TOKEN. Never supply secrets in arguments or JSON.
Input: {scope, runtime} from trusted connectors. Include scope.slug, runtime.slug,
runtime.executor and runtime.executors (executor names mapped to live label IDs).
A connected result still requires separate scheduled preflight and live claim gates.`);
  } else {
    try {
      if (process.argv.length !== 3 || process.argv[2] !== 'probe') throw Error();
      const input = JSON.parse(readFileSync(0, 'utf8'));
      console.log(JSON.stringify(await probe(input, { origin: process.env.DBA_COORDINATOR_ORIGIN,
        token: process.env.DBA_COORDINATOR_TOKEN, oidc: process.env.VERCEL_OIDC_TOKEN })));
    } catch {
      console.error('Coordinator unavailable or invalid context. No pickup.');
      process.exitCode = 1;
    }
  }
}
