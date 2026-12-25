// Check completeness of a staging run against a separately reviewed scope.
// This does not fetch CI, inspect the tracker or grant release authorization.
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function validNames(names) {
  return Array.isArray(names) && new Set(names).size === names.length &&
    names.every(name => typeof name === 'string' && name.trim() === name && name.length > 0);
}

function sharedLink(value) {
  if (typeof value !== 'string' || !/^https:\/\/[^/\\?#]/.test(value) ||
      /[\s\\]/.test(value) || !URL.canParse(value)) return false;
  const { hostname, username, password } = new URL(value);
  // URL canonicalizes numeric IPv4 and IPv4-mapped IPv6 before this check.
  const local = /(^|\.)localhost\.?$|^127\.|^0\.0\.0\.0$|^\[::(?:1|ffff:7f[0-9a-f]{2}:[0-9a-f]+)?\]$/;
  return !username && !password && !local.test(hostname);
}

export function gaps(revision, scope, run) {
  if (typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision)) throw Error('Expected the full staging commit SHA.');
  if (!validNames(scope?.surfaces) || !scope.surfaces.length || !validNames(scope.manual))
    throw Error('Supply approved surfaces and a list of required manual steps.');
  const missing = [];
  if (run?.revision !== revision || run?.environment !== 'staging') missing.push('staging revision');
  function requirePass(label, result) {
    if (result?.status !== 'passed' || result.revision !== revision ||
        result.environment !== 'staging' || !sharedLink(result.url)) missing.push(label);
  }
  for (const key of ['ci', 'deployment']) requirePass(key, run?.[key]);
  for (const kind of ['surfaces', 'manual']) {
    for (const name of scope[kind]) requirePass(kind + '/' + name, run?.[kind]?.[name]);
  }
  for (const kind of ['bugs', 'tweaks', 'todos']) {
    if (run?.open?.[kind] !== 0) missing.push('open or unknown ' + kind);
  }
  return missing;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const [revision, plan, results] = process.argv.slice(2);
    if (!results) throw Error('Usage: node check-evidence.mjs STAGING_SHA scope.json evidence.json');
    const json = file => JSON.parse(readFileSync(file, 'utf8'));
    const missing = gaps(revision, json(plan), json(results));
    if (missing.length) throw Error('Missing or invalid evidence: ' + missing.join(', '));
    console.log('Staging evidence complete. Review the sources and obtain release approval separately.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
