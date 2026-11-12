// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-293 part 1: every deployment also serves single player. The server's share is small and
// deliberately so: one switch ([setup] singlePlayer, default on) published on the listing the
// front page already reads (GET /worlds), and NOTHING relaxed about who may download retail
// data. Single player's free routes (the demo, the player's own disk) never touch the server's
// copy; the hosted copy stays behind the same ESM ownership check multiplayer uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { ChildProcess } from 'node:child_process';
import { loadConfig } from '../src/config';
import { WorldSupervisor } from '../src/gateway/worlds';
import { startDirectory } from '../src/gateway/directory';
import { mwDataRoutes } from '../src/net/mwdata-routes';
import { esmOwnerGate, lockerRoutes, MWDATA_COOKIE } from '../src/data/locker-routes';
import type { Locker } from '../src/data/locker';
import { tmpDataDir } from './helpers';

test('[setup] singlePlayer defaults to on, and an operator can switch it off', () => {
  assert.equal(loadConfig(tmpDataDir()).setup.singlePlayer, true);
  const dir = tmpDataDir();
  writeFileSync(join(dir, 'config.toml'), '[setup]\nsinglePlayer = false\n');
  assert.equal(loadConfig(dir).setup.singlePlayer, false);
});

class FakeChild extends EventEmitter {
  pid = 99;
  kill(sig: string): boolean { queueMicrotask(() => this.emit('exit', 0, sig)); return true; }
}

async function directory(extra: { singlePlayer?: () => boolean; maintenance?: () => { on: boolean; message: string } }) {
  const worlds = new WorldSupervisor({
    settings: {
      worldsDir: mkdtempSync(join(tmpdir(), 'omw-sp-')), gatewayPort: 8080,
      serverEntry: '/fake/server.mjs', nodeBin: '/fake/node',
      basePort: 43000, maxWorlds: 1, startTimeoutMs: 1000, restartBackoffMs: 1000,
      sharedDir: mkdtempSync(join(tmpdir(), 'omw-sp-shared-')),
    },
    spawner: () => new FakeChild() as unknown as ChildProcess,
    fetchStatus: async () => ({ playerCount: 0, connectedCount: 0, maxPlayers: 32, name: 'w' }),
  });
  const dir = await startDirectory({ worlds, host: '127.0.0.1', port: 0, ...extra });
  return { base: `http://127.0.0.1:${dir.port}`, close: async () => { await dir.close(); worlds.stopAll(); } };
}

test('GET /worlds tells the chooser whether to offer single player (absent = on)', async () => {
  for (const [dep, want] of [[undefined, true], [() => true, true], [() => false, false]] as const) {
    const d = await directory(dep ? { singlePlayer: dep } : {});
    try {
      const r = await fetch(`${d.base}/worlds`);
      assert.equal(r.status, 200, 'public: no sign-in needed to render the front page');
      const body = await r.json() as { worlds: unknown[]; singlePlayer: boolean; maintenance: boolean };
      assert.ok(Array.isArray(body.worlds), 'the listing keeps its shape');
      assert.equal(body.singlePlayer, want);
      assert.equal(body.maintenance, false);
    } finally { await d.close(); }
  }
});

test('GET /worlds says maintenance, so the Online card can say it before sign-in', async () => {
  const d = await directory({ maintenance: () => ({ on: true, message: 'back soon' }) });
  try {
    const body = await (await fetch(`${d.base}/worlds`)).json() as { maintenance: boolean };
    assert.equal(body.maintenance, true);
  } finally { await d.close(); }
});

// --- retail data is never served to an anonymous or unverified visitor ----------------------
//
// The chooser's "Continue with my game" probes HEAD /mwdata-manifest.json and the hosted
// single-player boot then reads /mwdata/* with the sign-in cookie. Single player must not have
// opened a side door: the answer to anyone who has not proved ownership is the same 404
// multiplayer gets (docs/LEGAL.md: the host serving retail bytes is the act that matters).

async function mwdataServer() {
  const dir = mkdtempSync(join(tmpdir(), 'mwdata-sp-'));
  writeFileSync(join(dir, 'Morrowind.esm'), 'RETAIL-BYTES');
  // tok-owner proved ownership; tok-unverified is signed in and never did.
  const owners = new Set(['owner']);
  const locker = { enabled: true, ownsGame: async (k: string) => owners.has(k) } as unknown as Locker;
  const sessions = { resolve: (t: string) => ({ 'tok-owner': 'owner', 'tok-unverified': 'unverified' } as Record<string, string>)[t] };
  const mwdata = mwDataRoutes({ gameDataDir: dir, mayServe: esmOwnerGate(locker, sessions) });
  const lockerRoute = lockerRoutes({ locker, sessions });
  const srv: Server = createServer((req: IncomingMessage, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    void (async () => {
      if (await mwdata(req, res, url)) return;
      if (await lockerRoute(req, res, url)) return;
      res.writeHead(404); res.end();
    })();
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  return {
    base: `http://127.0.0.1:${(srv.address() as { port: number }).port}`,
    close: () => new Promise<void>((r) => { srv.closeAllConnections(); srv.close(() => r()); }),
  };
}

test('an anonymous visitor gets no retail data: not the manifest, not a file, not the locker', async () => {
  const s = await mwdataServer();
  try {
    for (const [path, method] of [['/mwdata-manifest.json', 'HEAD'], ['/mwdata-manifest.json', 'GET'],
      ['/mwdata/Morrowind.esm', 'GET'], ['/mwdata-mods.json', 'GET']] as const) {
      const r = await fetch(`${s.base}${path}`, { method });
      assert.equal(r.status, 404, `${method} ${path} must not exist for an anonymous visitor`);
      if (method === 'GET') assert.notEqual(await r.text(), 'RETAIL-BYTES');
    }
    assert.equal((await fetch(`${s.base}/locker/files`)).status, 401, 'the locker needs a sign-in');
  } finally { await s.close(); }
});

test('a signed-in account that has not verified ownership gets no retail data either', async () => {
  const s = await mwdataServer();
  try {
    const cookie = { cookie: `${MWDATA_COOKIE}=tok-unverified` };
    const bearer = { authorization: 'Bearer tok-unverified' };
    for (const headers of [cookie, bearer]) {
      assert.equal((await fetch(`${s.base}/mwdata-manifest.json`, { method: 'HEAD', headers })).status, 404,
        'the chooser must not offer "Continue with my game" to an unverified account');
      const f = await fetch(`${s.base}/mwdata/Morrowind.esm`, { headers });
      assert.equal(f.status, 404);
      assert.notEqual(await f.text(), 'RETAIL-BYTES');
    }
    // The control: the same routes do serve a verified owner, so the 404s above are the gate.
    const owner = await fetch(`${s.base}/mwdata/Morrowind.esm`, { headers: { cookie: `${MWDATA_COOKIE}=tok-owner` } });
    assert.equal(owner.status, 200);
    assert.equal(await owner.text(), 'RETAIL-BYTES');
  } finally { await s.close(); }
});

// --- a player's own mods never leave the browser --------------------------------------------
//
// The client side is pinned in spmods.test.ts (no fetch/XHR/beacon/socket in the mod flow).
// Here the server half: the routes single player talks to accept no write that could carry a
// mod, signed in or not, so even a modified page has nowhere to put one.
test('the single-player routes accept no upload: no PUT or POST on the game-data and mod paths', async () => {
  const s = await mwdataServer();
  try {
    const body = new Uint8Array([0x54, 0x45, 0x53, 0x33]); // 'TES3', a plugin's first bytes
    for (const headers of [{}, { cookie: `${MWDATA_COOKIE}=tok-owner` }, { cookie: `${MWDATA_COOKIE}=tok-unverified` }] as Record<string, string>[]) {
      for (const path of ['/mwdata/MyMod.esp', '/mwdata/Morrowind.esm', '/mwdata-mods.json', '/mwdata-manifest.json', '/mwdata/mods/player/MyMod.esp']) {
        for (const method of ['PUT', 'POST']) {
          const r = await fetch(`${s.base}${path}`, { method, headers, body });
          assert.ok(r.status >= 400, `${method} ${path} must be refused (got ${r.status})`);
        }
      }
    }
    // The owner's retail copy is untouched by those attempts.
    const f = await fetch(`${s.base}/mwdata/Morrowind.esm`, { headers: { cookie: `${MWDATA_COOKIE}=tok-owner` } });
    assert.equal(await f.text(), 'RETAIL-BYTES');
  } finally { await s.close(); }
});
