// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-293 part 2: "/" is the chooser in every topology that can serve the player app, not only
// behind the engine container's Caddy. For each one: "/", "/play", "/join", "/launcher.html",
// with [setup] singlePlayer on and off.
//   world server with /client (self-host compose, no Caddy, or Caddy proxying everything)
//   gateway with /client     (the same, multiplayer mode)
//   gateway without /client  (production gateway image: the engine container's Caddy serves "/")
//   engine container Caddy   (deploy/Caddyfile, static) and play/server.py (local dev): text-level
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { startServer } from '../src/server';
import { WorldSupervisor } from '../src/gateway/worlds';
import { startDirectory } from '../src/gateway/directory';
import { gatewayAdminRoutes, platformMaintenance } from '../src/gateway/admin';
import { AccountStore } from '../src/core/accounts';
import { AdminSessionStore } from '../src/auth/identities';
import { loadConfig } from '../src/config';
import { chooserRoute, clientRoutes } from '../src/net/client-routes';
import { tmpDataDir } from './helpers';

const OWNER = { name: 'owner@example.com', password: 'a-long-enough-passphrase' };
const CHOOSER = '<!doctype html><main id="chooser"><button id="card-sp">Morrowind</button><button id="card-online">Morrowind Online</button></main>';

function playDir(): string {
  const dir = join(tmpDir('omw-play-'), 'play');
  mkdirSync(dir);
  writeFileSync(join(dir, 'index.html'), '<!doctype html>game');
  writeFileSync(join(dir, 'launcher.html'), CHOOSER);
  return dir;
}

async function finishSetup(base: string): Promise<void> {
  const call = (path: string, body: unknown, token?: string) => fetch(`${base}/admin/api${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const owner = await call('/setup/owner', OWNER);
  assert.equal(owner.status, 200);
  const { token } = await owner.json() as { token: string };
  const done = await call('/setup', { deploymentMode: 'multiplayer', loginMethods: ['password'], completed: true }, token);
  assert.equal(done.status, 200, await done.text());
}

type Expect = { root: 'chooser' | 'signin'; join: 'launcher' | 404; launcher: string | 404 };
async function check(base: string, want: Expect, label: string): Promise<void> {
  const root = await fetch(`${base}/`, { redirect: 'manual' });
  assert.equal(root.status, 200, `${label}: /`);
  const body = await root.text();
  if (want.root === 'chooser') {
    assert.equal(body, CHOOSER, `${label}: / is the chooser`);
    assert.equal(root.headers.get('cross-origin-opener-policy'), 'same-origin', `${label}: the chooser is isolated like the game`);
  } else {
    srcMatch(body, /id="options"/, `${label}: / is the sign-in page`);
  }
  const play = await fetch(`${base}/play`, { redirect: 'manual' });
  assert.equal(play.status, 200, `${label}: /play`);
  srcMatch(await play.text(), /id="options"/, `${label}: /play is always the sign-in page`);
  const join_ = await fetch(`${base}/join`, { redirect: 'manual' });
  if (want.join === 404) assert.equal(join_.status, 404, `${label}: /join`);
  else assert.equal(await join_.text(), CHOOSER, `${label}: /join is launcher.html (door mode reads the path)`);
  const l = await fetch(`${base}/launcher.html`, { redirect: 'manual' });
  if (want.launcher === 404) assert.equal(l.status, 404, `${label}: /launcher.html`);
  else {
    assert.equal(l.status, 302, `${label}: /launcher.html`);
    assert.equal(l.headers.get('location'), want.launcher, `${label}: /launcher.html target`);
  }
  // The sign-in round trip lands on "/" with the ticket in the FRAGMENT, which never reaches a
  // server: "/" answers the same page with or without it, and the page forwards it to /join.
  const back = await fetch(`${base}/?x=1`, { redirect: 'manual' });
  assert.equal(back.status, 200, `${label}: "/" with a query`);
}

for (const singlePlayer of [true, false]) {
  test(`world server with the player app, singlePlayer=${singlePlayer}`, async (t) => {
    const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      clientDir: playDir(), configOverride: { setup: { singlePlayer } } });
    t.after(() => server.close());
    const base = `http://127.0.0.1:${server.port}`;
    // Before setup is finished "/" still goes to the dashboard: the chooser does not jump that.
    const early = await fetch(`${base}/`, { redirect: 'manual' });
    assert.equal(early.status, 302);
    assert.equal(early.headers.get('location'), '/admin');
    await finishSetup(base);
    await check(base, singlePlayer
      ? { root: 'chooser', join: 'launcher', launcher: '/' }
      : { root: 'signin', join: 'launcher', launcher: '/join' }, `world sp=${singlePlayer}`);
  });
}

class FakeChild extends EventEmitter {
  pid = 4242;
  exitCode: number | null = null;
  signalCode: string | null = null;
  kill(sig: string): boolean { queueMicrotask(() => { this.exitCode = 0; this.emit('exit', 0, sig); }); return true; }
}

async function gateway(t: test.TestContext, opts: { client?: string; singlePlayer: boolean }) {
  const sharedDir = tmpDir('omw-gw-front-');
  const worldsDir = join(sharedDir, 'worlds');
  mkdirSync(worldsDir);
  const config = loadConfig(sharedDir, undefined, sharedDir);
  config.setup.singlePlayer = opts.singlePlayer;
  const worlds = new WorldSupervisor({
    settings: { worldsDir, gatewayPort: 8080, serverEntry: '/fake/s.mjs', nodeBin: '/fake/node', basePort: 45000,
      maxWorlds: 1, startTimeoutMs: 1000, restartBackoffMs: 1000, sharedDir },
    spawner: () => new FakeChild() as unknown as ChildProcess,
  });
  const accounts = new AccountStore(sharedDir);
  const maintenance = platformMaintenance({ worlds, sharedDir, worldsDir, token: () => config.gateway.serverToken });
  // The same wiring as gateway/main.ts: chooser + client routes only when /client exists.
  const admin = gatewayAdminRoutes({
    worlds, sharedDir, config: () => config, accounts, sessions: new AdminSessionStore(),
    version: 'test', publicBase: () => 'http://test', restart: () => {}, maintenance,
    ...(opts.client ? { chooser: chooserRoute({ clientDir: opts.client, singlePlayer: () => config.setup.singlePlayer }) } : {}),
  });
  const dir = await startDirectory({ worlds, host: '127.0.0.1', port: 0, admin, maintenance: () => maintenance.get(),
    singlePlayer: () => config.setup.singlePlayer,
    ...(opts.client ? { client: clientRoutes({ clientDir: opts.client, singlePlayer: () => config.setup.singlePlayer }) } : {}) });
  t.after(async () => { await dir.close(); worlds.stopAll(); await accounts.close(); });
  return `http://127.0.0.1:${dir.port}`;
}

for (const singlePlayer of [true, false]) {
  test(`gateway as the front door with the player app, singlePlayer=${singlePlayer}`, async (t) => {
    const base = await gateway(t, { client: playDir(), singlePlayer });
    await finishSetup(base);
    await check(base, singlePlayer
      ? { root: 'chooser', join: 'launcher', launcher: '/' }
      : { root: 'signin', join: 'launcher', launcher: '/join' }, `gateway sp=${singlePlayer}`);
    // The chooser's Online card status and the singlePlayer switch come from GET /worlds.
    const w = await (await fetch(`${base}/worlds`)).json() as { singlePlayer: boolean };
    assert.equal(w.singlePlayer, singlePlayer);
  });

  test(`gateway WITHOUT the player app keeps the sign-in page at "/", singlePlayer=${singlePlayer}`, async (t) => {
    const base = await gateway(t, { singlePlayer });
    await finishSetup(base);
    await check(base, { root: 'signin', join: 404, launcher: 404 }, `bare gateway sp=${singlePlayer}`);
  });
}

test('a player app without index.html is no chooser (the Morrowind card would have nothing to boot)', async (t) => {
  const dir = playDir();
  writeFileSync(join(dir, 'index.html'), '');
  const { rmSync } = await import('node:fs');
  rmSync(join(dir, 'index.html'));
  const base = await gateway(t, { client: dir, singlePlayer: true });
  await finishSetup(base);
  srcMatch(await (await fetch(`${base}/`)).text(), /id="options"/);
});

const repo = join(import.meta.dirname, '..', '..');
const caddyfile = join(repo, 'deploy', 'Caddyfile');
test('engine container Caddy: "/" is the chooser, served statically; the gateway paths are proxied', { skip: !existsSync(caddyfile) && 'deploy/ is not in this image' }, () => {
  const c = readFileSync(caddyfile, 'utf8');
  srcMatch(c, /@root path \/\n\s*rewrite @root \/launcher\.html/);
  srcMatch(c, /@door path \/join\n\s*rewrite @door \/launcher\.html/);
  const gw = /@gateway path ([^\n]+)/.exec(c)![1]!.split(/\s+/);
  for (const p of ['/play', '/auth/*', '/worlds', '/ws', '/w/*', '/locker/*', '/mwdata/*', '/mwdata-manifest.json', '/mwdata-mods.json']) {
    assert.ok(gw.includes(p), `${p} goes to the gateway`);
  }
  assert.ok(!gw.includes('/'), '"/" is NOT proxied: it must work with the gateway down');
  for (const p of ['/join', '/index.html', '/launcher.html']) assert.ok(!gw.includes(p), `${p} is static`);
  // Only the content-hashed engine dir, the demo package's dir (OT3-1072) and the data archives
  // are immutable; root scripts revalidate.
  srcMatch(c, /@immutable \{\n\s*path \/e\/\* \/demo\/\* \*\.bsa \*\.esm \*\.tar\n/);
  srcMatch(c, /@html \{\n\s*path \/ \/join \/import-save \*\.html \*\.js \*\.mjs \/ui\/\* \/gpu-pipelines\.txt \/gen-wgsl\.txt\n\s*not path \/e\/\* \/demo\/\* \/admin\/\* \/mwdata\/\*/, 'pages, stable-named scripts and the shared theme (/ui/*, OT3-689) revalidate');
});

const serverPy = join(repo, 'play', 'server.py');
test('local dev (play/server.py): "/" is the launcher in chooser mode', { skip: !existsSync(serverPy) && 'play/ is not in this image' }, () => {
  srcMatch(readFileSync(serverPy, 'utf8'), /if LAUNCHER and self\.path\.split\('\?', 1\)\[0\] == '\/':\n\s*self\.path = '\/launcher\.html'/);
});

test('OT3-636/637 local dev (play/server.py) matches Caddy: /join is the door, /play and the locker upload PUT reach the gateway', { skip: !existsSync(serverPy) && 'play/ is not in this image' }, () => {
  const t = readFileSync(serverPy, 'utf8');
  srcMatch(t, /if self\.path\.split\('\?', 1\)\[0\] == '\/join':\n\s*self\.path = '\/launcher\.html'/, '/join serves launcher.html (Caddy @door)');
  srcMatch(t, /or p in \([^)]*'\/play'[^)]*\)/, '/play is proxied to the gateway (Caddy @gateway)');
  srcMatch(t, /def do_PUT\(self\):\n\s*if _is_gateway_path\(self\.path\):\n\s*return self\._relay_to_gateway\(\)/, 'PUT /locker/blob/... (the ownership upload) is relayed');
});

test('OT3-322 M4: the engine page CSP (Caddy, dev server) lets it connect to its own origin only', { skip: !existsSync(caddyfile) && 'deploy/ is not in this image' }, () => {
  const c = readFileSync(caddyfile, 'utf8');
  const m = /Content-Security-Policy\s+"([^"]+)"/.exec(c);
  assert.ok(m, 'the Caddy header block sets a CSP');
  assert.equal(m![1], "connect-src 'self' wss://{http.request.hostport} blob: data:");
  srcNoMatch(m![1]!, /script-src|default-src|worker-src/, 'connect-src only: wasm, eval and blob workers keep working');
  const py = join(repo, 'play', 'server.py');
  if (existsSync(py)) {
    const t = readFileSync(py, 'utf8');
    srcMatch(t, /Content-Security-Policy', "connect-src 'self' ws:\/\/127\.0\.0\.1:\* ws:\/\/localhost:\* "/);
  }
});
