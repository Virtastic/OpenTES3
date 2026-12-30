// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3234: the world's log is an owner's, by the server's word and not only the page's; the front door's log goes to a
// moderator without the players' addresses.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { AdminSessionStore } from '../src/auth/identities';
import { loadConfig } from '../src/config';
import { AccountStore } from '../src/core/accounts';
import { gatewayAdminRoutes, platformMaintenance } from '../src/gateway/admin';
import { startDirectory } from '../src/gateway/directory';
import { WorldSupervisor } from '../src/gateway/worlds';
import { log } from '../src/log';
import { GATEWAY_ACTOR_HEADERS as H } from '../src/net/admin/auth';
import { startServer } from '../src/server';
import { tmpDataDir } from './helpers';
import { tmpDir } from './tmpdirs';

const ADDRESS = '192.0.2.77', PASS = 'a-sufficiently-long-password';
type Entries = { entries: { event: string; ip?: string; account?: string }[] };

test('3234: a world gives its log to an owner only, however it is asked', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { gateway: { serverToken: 'platform-token' } } });
  t.after(() => server.close());
  const ask = async (role: string, query: string) => (await fetch(`http://127.0.0.1:${server.port}/admin/api/logs${query}`, {
    headers: { authorization: 'Bearer platform-token', [H.key]: 'op@example.com', [H.name]: 'Op', [H.role]: role } })).status;
  for (const query of ['', '?limit=5&filter=conn.', '?text=somebody', '?since=0']) {
    assert.equal(await ask('moderator', query), 403, `moderator, "${query}"`);
    assert.equal(await ask('owner', query), 200, `owner, "${query}"`);
  }
});

test('3234: the front door shows a moderator its log without addresses, and an owner all of it', async (t) => {
  const sharedDir = tmpDir('omw-3234-'), worldsDir = join(sharedDir, 'worlds');
  mkdirSync(worldsDir);
  const config = loadConfig(sharedDir, undefined, sharedDir);
  const worlds = new WorldSupervisor({ settings: { worldsDir, gatewayPort: 8080, serverEntry: '/fake/s.mjs', nodeBin: '/fake/node',
    basePort: 44100, maxWorlds: 1, startTimeoutMs: 1000, restartBackoffMs: 1000, sharedDir } });
  const accounts = new AccountStore(sharedDir);
  const admin = gatewayAdminRoutes({ worlds, sharedDir, config: () => config, accounts, sessions: new AdminSessionStore(),
    version: 'test', publicBase: () => 'http://test', restart: () => {},
    maintenance: platformMaintenance({ worlds, sharedDir, worldsDir, token: () => config.gateway.serverToken }) });
  const dir = await startDirectory({ worlds, host: '127.0.0.1', port: 0, admin });
  t.after(async () => { await dir.close(); worlds.stopAll(); await accounts.close(); });
  const base = `http://127.0.0.1:${dir.port}/admin/api`;
  const signIn = async (role: 'owner' | 'moderator'): Promise<(query: string) => Promise<Entries['entries']>> => {
    await accounts.register(`A${role}`, PASS);
    assert.ok(await accounts.setDashboardRole(`A${role}`, role));
    const r = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: `A${role}`, password: PASS }) });
    assert.equal(r.status, 200);
    const { token } = await r.json() as { token: string };
    return async (query) => (await (await fetch(`${base}/logs${query}`, { headers: { authorization: `Bearer ${token}` } })).json() as Entries).entries;
  };
  const owner = await signIn('owner'), moderator = await signIn('moderator');
  log('info', 'test3234.signed_in', { account: 'Drelas', ip: ADDRESS });

  assert.equal((await owner('?filter=test3234.'))[0]?.ip, ADDRESS);
  for (const query of ['?filter=test3234.', '?filter=test3234.&text=drelas']) {
    const rows = await moderator(query);
    assert.equal(rows.length, 1, query);
    assert.equal(rows[0]!.account, 'Drelas');
    assert.ok(!('ip' in rows[0]!), query);
  }
  assert.equal((await owner(`?filter=test3234.&text=${ADDRESS}`)).length, 1);
  assert.equal((await moderator(`?filter=test3234.&text=${ADDRESS}`)).length, 0, 'nor by looking for one');
});
