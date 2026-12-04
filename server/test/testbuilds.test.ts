// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-302: a client whose SessionHello says testHooks (a TEST_HOOKS=1 bake: give items, set
// stats and quest stages, run MWScript from the page) is refused by a world that is not a
// harness world, so hook-made state is never stored as normal play. An honesty flag only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { startServer } from '../src/server';
import { parseSessionMessage } from '../src/proto/session';
import { metrics } from '../src/metrics';
import { MANIFEST, TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret';

function helloWithHooks(c: TestClient, extra: Record<string, unknown> = {}): void {
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST,
    simulatesActors: true, testHooks: true, ...extra });
}

async function server(configOverride: Record<string, unknown> = {}) {
  return startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, ...configOverride } });
}

test('the hello parser keeps testHooks only when it is exactly true', () => {
  const base = { t: 'SessionHello', proto: 3, engineHash: '', lserVersion: 0, manifest: [] };
  assert.equal((parseSessionMessage(JSON.stringify({ ...base, testHooks: true })) as { testHooks?: boolean }).testHooks, true);
  assert.equal('testHooks' in (parseSessionMessage(JSON.stringify({ ...base, testHooks: 'yes' })) as object), false);
  assert.equal('testHooks' in (parseSessionMessage(JSON.stringify(base)) as object), false);
});

test('a production world refuses a test-hook client with TEST_BUILD, and counts it', async (t) => {
  const s = await server();
  t.after(() => s.close());
  const before = (metrics.testBuildsRefused.get() ?? 0);
  const c = await TestClient.connect(s.port);
  t.after(() => c.close());
  helloWithHooks(c);
  const msg = await c.waitDisconnect('TEST_BUILD');
  srcMatch(String(msg['detail']), /this client is a test build/);
  await c.closed;
  assert.equal((metrics.testBuildsRefused.get() ?? 0), before + 1);
});

test('an older client (no testHooks field) and a release client are admitted', async (t) => {
  const s = await server();
  t.after(() => s.close());
  const c = await TestClient.connect(s.port);
  t.after(() => c.close());
  c.hello();
  await c.waitJson('SessionHelloOk');
  const d = await TestClient.connect(s.port);
  t.after(() => d.close());
  helloWithHooks(d, { testHooks: false });
  await d.waitJson('SessionHelloOk');
});

test('a harness world ([login] allowHarnessAuth) admits a test-hook client', async (t) => {
  const s = await server({ login: { allowHarnessAuth: true } });
  t.after(() => s.close());
  const c = await TestClient.connect(s.port);
  t.after(() => c.close());
  helloWithHooks(c);
  await c.waitJson('SessionHelloOk');
});

test('a harness world ([limits] harness) admits a test-hook client', async (t) => {
  const s = await server({ limits: { harness: true } });
  t.after(() => s.close());
  const c = await TestClient.connect(s.port);
  t.after(() => c.close());
  helloWithHooks(c);
  await c.waitJson('SessionHelloOk');
});

test('[engine] refuseTestBuilds = false admits a test-hook client', async (t) => {
  const s = await server({ engine: { refuseTestBuilds: false } });
  t.after(() => s.close());
  const c = await TestClient.connect(s.port);
  t.after(() => c.close());
  helloWithHooks(c);
  await c.waitJson('SessionHelloOk');
});

test('the sim peer is exempt: a system hello with testHooks still authenticates by password', async (t) => {
  const s = await server();
  t.after(() => s.close());
  const c = await TestClient.connect(s.port);
  t.after(() => c.close());
  helloWithHooks(c, { system: true });
  await c.waitJson('SessionHelloOk');
  c.sendJson({ t: 'SessionRegister', account: 'simpeer-world', password: PEER_PASS, serverPassword: PEER_PASS });
  await c.waitJson('SessionWelcome');
});

test('OMW_ALLOW_TEST_BUILDS=1 (s170, env-only) admits a test-hook client', async (t) => {
  process.env.OMW_ALLOW_TEST_BUILDS = '1';
  const s = await server().finally(() => { delete process.env.OMW_ALLOW_TEST_BUILDS; });
  t.after(() => s.close());
  const c = await TestClient.connect(s.port);
  t.after(() => c.close());
  helloWithHooks(c);
  await c.waitJson('SessionHelloOk');
});
