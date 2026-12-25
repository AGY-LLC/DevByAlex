import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { probe } from '../tools/linear-coordinator.mjs';

const host = { origin: 'https://example-preview.vercel.app', token: 'e'.repeat(64), oidc: 'z'.repeat(32) };
function input() {
  const workspace = randomUUID(), team = randomUUID();
  const route = { workspace, repository: '111', slug: 'example/project', base: 'main' };
  return {
    scope: { ...route, checkout: '111', teams: [team], complete: true },
    runtime: { ...route, team, scheduled: false, readOnly: true, identity: 'interactive', executor: 'Worker',
      executors: { Worker: randomUUID() }, destination: 'Linear', githubIssueWrites: false,
      states: Object.fromEntries(['Ready', 'Claimed', 'In Progress', 'Waiting on Alex', 'Blocked'].map(k => [k, randomUUID()])),
      labels: Object.fromEntries(['alarm-1', 'alarm-2', 'alarm-3'].map(k => [k, randomUUID()])) }
  };
}

test('route proof is fresh, read-only and separate from permission to start', async t => {
  const sample = input();
  const { workspace, team, executors } = sample.runtime;
  const route = createHash('sha256').update(JSON.stringify([workspace, team, '111', 'example/project',
    'main', 'Worker', executors.Worker])).digest('hex');
  const seen = new Set();
  const send = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, host.origin + '/api/probe');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.authorization, 'Bearer ' + host.token);
    assert.equal(options.headers['x-vercel-trusted-oidc-idp-token'], host.oidc);
    const data = JSON.parse(options.body);
    assert.deepEqual(Object.keys(data).sort(), ['challenge', 'route']);
    assert.equal(data.route, route);
    assert.ok(!seen.has(data.challenge));
    seen.add(data.challenge);
    return Response.json({ ...data, protocol: 1, databaseReadable: true, mode: 'isolated-pilot', canStart: false });
  });
  for (const scheduled of [false, true]) {
    sample.runtime.scheduled = scheduled;
    sample.origin = 'https://unrelated.invalid';
    sample.issues = [{ description: 'private note' }];
    assert.deepEqual(await probe(sample, host), { connected: true, scheduled, mode: 'isolated-pilot', canStart: false });
  }
  assert.equal(send.mock.callCount(), 2);
});

test('rejects incomplete or contradictory routes before sending credentials', async t => {
  const send = t.mock.method(globalThis, 'fetch', () => { throw Error(); });
  const sample = input();
  for (const patch of [{ checkout: '112' }, { teams: [sample.runtime.team, randomUUID()] },
    { workspace: randomUUID() }, { complete: false }, { slug: 'example/other' }, { base: 'staging' }]) {
    await assert.rejects(probe({ ...sample, scope: { ...sample.scope, ...patch } }, host));
  }
  for (const patch of [{ readOnly: false }, { scheduled: null }, { identity: '' }, { executors: {} },
    { labels: {} }, { states: {} }, { githubIssueWrites: true }, { destination: 'GitHub' },
    { executors: { ...sample.runtime.executors, duplicate: sample.runtime.executors.Worker } }]) {
    await assert.rejects(probe({ ...sample, runtime: { ...sample.runtime, ...patch } }, host));
  }
  for (const origin of ['http://example.vercel.app', host.origin + '/extra', host.origin + '@elsewhere.example',
    'https://example.vercel.app.evil.test', 'file:///tmp/test', '']) {
    await assert.rejects(probe(sample, { ...host, origin }));
  }
  for (const patch of [{ token: '' }, { oidc: '' }]) await assert.rejects(probe(sample, { ...host, ...patch }));
  assert.equal(send.mock.callCount(), 0);
});

test('untrusted replies, stale echoes and transport errors provide no access or diagnostic secrets', async t => {
  let reply;
  const send = t.mock.method(globalThis, 'fetch', async (_, options) => reply(JSON.parse(options.body)));
  const sample = input();
  const attempts = [
    ...[{ challenge: randomUUID() }, { route: 'other' }, { canStart: true }, { canStart: null },
      { protocol: 2 }, { databaseReadable: false }, { mode: 'live' }].map(patch => data =>
      Response.json({ ...data, protocol: 1, databaseReadable: true, mode: 'isolated-pilot', canStart: false, ...patch })),
    () => Response.redirect('https://example.org'), () => new Response('login'),
    () => Response.json({}, { status: 401 }), () => { throw Error(host.token); }
  ];
  for (reply of attempts) {
    await assert.rejects(probe(sample, host), e => e.message.startsWith('Coordinator probe failed') &&
      !e.message.includes(host.token) && !e.cause);
  }
  assert.equal(send.mock.callCount(), attempts.length);
});

test('CLI refuses missing host configuration and never echoes user input', () => {
  const cli = fileURLToPath(new URL('../tools/linear-coordinator.mjs', import.meta.url));
  const c = spawnSync(process.execPath, [cli, 'probe'], { input: JSON.stringify({ ...input(), host }), env: {}, encoding: 'utf8' });
  assert.equal(c.status, 1);
  assert.equal(c.stdout, '');
  assert.equal(c.stderr.trim(), 'Coordinator unavailable or invalid context. No pickup.');
});
