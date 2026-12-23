// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The operator's desk as it stands on the live server: the front door (gateway) serves the page and the platform's own
// routes, the world runs behind it, and each of the two has its own copy of the shared stores. `press` is the page's api():
// what a button sends is what a test sends, so a button that never works fails here.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { WorldSupervisor } from '../src/gateway/worlds';
import { startDirectory } from '../src/gateway/directory';
import { gatewayAdminRoutes, platformMaintenance } from '../src/gateway/admin';
import { AccountStore } from '../src/core/accounts';
import { AdminSessionStore } from '../src/auth/identities';
import { loadConfig } from '../src/config';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

export const OWNER = { name: 'owner@example.com', password: 'a-long-enough-passphrase' };
export interface Answer { status: number; body: Record<string, unknown> & { ok?: boolean; message?: string; error?: string } }

export async function desk(t: TestContext, over: Record<string, Record<string, unknown>> = {}) {
  const sharedDir = tmpDataDir(t);
  const worldsDir = join(sharedDir, 'worlds'), dataDir = join(worldsDir, 'vvardenfell');
  mkdirSync(dataDir, { recursive: true });
  const config = loadConfig(sharedDir, undefined, sharedDir);
  const start = () => startServer({ requireGameData: false, dataDir, sharedDir, port: 0, host: '127.0.0.1', configOverride: { ...over,
    server: { password: 'peer', maxPlayers: 300, ...over.server }, time: { scale: 0 }, gateway: { serverToken: config.gateway.serverToken, ...over.gateway },
    limits: { harness: true, maxConnsPerIp: 1000, loginPerMinPerIp: 100_000, ...over.limits } } as never });
  let world = await start();
  const worlds = new WorldSupervisor({ settings: { worldsDir, gatewayPort: 8080, serverEntry: '/fake/s.mjs', nodeBin: '/fake/node', basePort: 45000,
    maxWorlds: 4, startTimeoutMs: 1000, restartBackoffMs: 1000, sharedDir },
  spawner: () => ({ pid: 1, exitCode: null, signalCode: null, kill: () => true, on() { return this; }, once() { return this; }, stdout: null, stderr: null }) as never });
  worlds.ensure('vvardenfell');
  const point = async () => { (worlds as unknown as { worlds: Map<string, { port: number }> }).worlds.get('vvardenfell')!.port = world.port; await worlds.poll(); };
  await point();
  const accounts = new AccountStore(sharedDir);
  const maintenance = platformMaintenance({ worlds, sharedDir, worldsDir, token: () => config.gateway.serverToken });
  const door = await startDirectory({ worlds, host: '127.0.0.1', port: 0, maintenance: () => maintenance.get(), admin: gatewayAdminRoutes({ worlds, sharedDir,
    config: () => config, accounts, sessions: new AdminSessionStore(), version: 'test', publicBase: () => 'http://test', restart: () => {}, maintenance }) });
  t.after(async () => { await door.close(); worlds.stopAll(); await world.close(); await accounts.close(); });
  let bearer = '';
  /** One press on the page: GET without a body, POST with one. Paths as in web/app.js: /world/... goes to the world. */
  const press = async (path: string, body?: unknown): Promise<Answer> => {
    const r = await fetch(`http://127.0.0.1:${door.port}/admin/api${path}`, { method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: await r.json().catch(() => ({})) as Answer['body'] };
  };
  bearer = String((await press('/setup/owner', OWNER)).body.token);
  assert.ok(bearer.length > 10, 'signed in as the owner');
  return {
    press, sharedDir, dataDir, accounts, worlds, doorPort: door.port, token: bearer,
    get world() { return world; },
    cmd: (cmd: string, ...args: string[]) => press('/world/command', { cmd, args }),
    poll: () => worlds.poll(),
    /** A player who has made their character and stands in a place. */
    async join(name: string, cell = '-2,-9'): Promise<TestClient> {
      const c = await TestClient.connect(world.port);
      if (await world.accounts.get(name)) await c.joinExisting(name); else await c.joinAsNew(name);
      c.sendCellChange(cell, 100, 100, 0); c.sendEvent('ChargenComplete', {});
      await c.waitUntil(() => world.roster.inWorld().some((p) => p.accountKey === name.toLowerCase() && p.cellKey === cell), `${name} is in the world`);
      return c;
    },
    async restartWorld(): Promise<void> { await world.close(); world = await start(); await point(); },
  };
}
/** What the server says to somebody it sends away or refuses. */
export const lines = (c: TestClient): string[] => c.inbox.events.filter((e) => e.name === 'ChatMessage').map((e) => JSON.stringify(e.value));
