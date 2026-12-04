// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The player app served by the server itself (issue #203): what Caddy's file block used to do.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, get, type Server } from 'node:http';

import { clientRoutes, defaultClientDir } from '../src/net/client-routes';

function fixture(): string {
  const parent = tmpDir('client-');
  writeFileSync(join(parent, 'outside.txt'), 'secret');
  const dir = join(parent, 'play');
  mkdirSync(dir);
  writeFileSync(join(dir, 'index.html'), '<!doctype html>game');
  writeFileSync(join(dir, 'launcher.html'), '<!doctype html>launcher');
  mkdirSync(join(dir, 'e', 'abc123'), { recursive: true });
  writeFileSync(join(dir, 'e', 'abc123', 'openmw.wasm'), 'WASMBYTES0');
  writeFileSync(join(dir, 'e', 'abc123', 'openmw.wasm.br'), 'BR');
  mkdirSync(join(dir, 'demo', 'def456'), { recursive: true });
  writeFileSync(join(dir, 'demo', 'def456', 'openmw-demo.js'), '// demo loader');
  writeFileSync(join(dir, 'demo', 'def456', 'openmw-demo.data'), 'DEMOBYTES');
  writeFileSync(join(dir, 'openmw-demo.js'), '// an unstamped dev layout');
  for (const f of ['server.py', '.env', '.release-tag', 'START-HERE.txt', 'Play.bat', 'Play.command']) writeFileSync(join(dir, f), 'secret');
  mkdirSync(join(dir, 'mwdata')); writeFileSync(join(dir, 'mwdata', 'Morrowind.esm'), 'secret');
  return dir;
}

async function serve(dir: string, singlePlayer?: boolean): Promise<{ base: string; port: number; stop(): Promise<void> }> {
  const route = clientRoutes({ clientDir: dir, ...(singlePlayer === undefined ? {} : { singlePlayer: () => singlePlayer }) });
  const srv: Server = createServer((req, res) => {
    void (async () => {
      if (!(await route(req, res, new URL(req.url ?? '/', 'http://x')))) { res.writeHead(404); res.end(); }
    })();
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const port = (srv.address() as { port: number }).port;
  return { base: `http://127.0.0.1:${port}`, port, stop: () => new Promise<void>((r) => srv.close(() => r())) };
}

/** A raw path, which fetch would normalise ('..', '%2e%2e') before sending. */
function rawStatus(port: number, path: string): Promise<number> {
  return new Promise((resolve, reject) => {
    get({ host: '127.0.0.1', port, path }, (res) => { res.resume(); resolve(res.statusCode ?? 0); }).on('error', reject);
  });
}

test('the game page is served cross-origin isolated, and revalidates', async () => {
  const s = await serve(fixture());
  try {
    const r = await fetch(`${s.base}/index.html`);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), '<!doctype html>game');
    assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(r.headers.get('cross-origin-embedder-policy'), 'require-corp');
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
    assert.equal(r.headers.get('cache-control'), 'no-cache');
    // The sign-in page's "is the player app here?" check.
    assert.equal((await fetch(`${s.base}/index.html`, { method: 'HEAD' })).status, 200);
  } finally { await s.stop(); }
});

test('/join is the launcher under its own path; /launcher.html redirects to the chooser, or to /join without single player', async () => {
  // OT3-293: with single player on (the default) and the player app here, "/" is the chooser,
  // so old /launcher.html links land there; with [setup] singlePlayer = false, on /join as before.
  const on = await serve(fixture());
  try {
    const l = await fetch(`${on.base}/launcher.html`, { redirect: 'manual' });
    assert.equal(l.status, 302);
    assert.equal(l.headers.get('location'), '/');
  } finally { await on.stop(); }
  const s = await serve(fixture(), false);
  try {
    const j = await fetch(`${s.base}/join`);
    assert.equal(j.status, 200);
    assert.equal(await j.text(), '<!doctype html>launcher');
    const l = await fetch(`${s.base}/launcher.html`, { redirect: 'manual' });
    assert.equal(l.status, 302);
    assert.equal(l.headers.get('location'), '/join');
  } finally { await s.stop(); }
});

test('operator files, dotfiles, mwdata and traversal are not part of the site', async () => {
  const s = await serve(fixture());
  try {
    for (const p of ['/server.py', '/.env', '/.release-tag', '/START-HERE.txt', '/Play.bat', '/Play.command',
      '/mwdata/Morrowind.esm', '/e/', '/nope.js']) {
      assert.equal((await fetch(`${s.base}${p}`)).status, 404, p);
    }
    for (const p of ['/../outside.txt', '/%2e%2e/outside.txt', '/e/..%2f..%2fetc%2fpasswd', '/e%5c..%5cserver.py']) {
      assert.equal(await rawStatus(s.port, p), 404, p);
    }
  } finally { await s.stop(); }
});

test('the brotli sibling is used when accepted and not older than the file', async () => {
  const dir = fixture();
  const s = await serve(dir);
  try {
    const br = await fetch(`${s.base}/e/abc123/openmw.wasm`, { headers: { 'accept-encoding': 'br' } });
    assert.equal(br.headers.get('content-encoding'), 'br');
    assert.equal(br.headers.get('content-type'), 'application/wasm');
    srcMatch(br.headers.get('cache-control') ?? '', /immutable/);
    await br.body?.cancel();
    const plain = await fetch(`${s.base}/e/abc123/openmw.wasm`, { headers: { 'accept-encoding': 'identity' } });
    assert.equal(plain.headers.get('content-encoding'), null);
    assert.equal(await plain.text(), 'WASMBYTES0');
    // A stale .br is a previous engine: the plain file wins.
    const old = new Date(Date.now() - 3600_000);
    utimesSync(join(dir, 'e', 'abc123', 'openmw.wasm.br'), old, old);
    const stale = await fetch(`${s.base}/e/abc123/openmw.wasm`, { headers: { 'accept-encoding': 'br' } });
    assert.equal(stale.headers.get('content-encoding'), null);
    await stale.body?.cancel();
  } finally { await s.stop(); }
});

test('ranges and revalidation work on the plain bytes', async () => {
  const s = await serve(fixture());
  try {
    const r = await fetch(`${s.base}/e/abc123/openmw.wasm`, { headers: { range: 'bytes=0-3', 'accept-encoding': 'br' } });
    assert.equal(r.status, 206);
    assert.equal(await r.text(), 'WASM');
    assert.equal(r.headers.get('content-range'), 'bytes 0-3/10');
    const etag = (await fetch(`${s.base}/index.html`)).headers.get('etag')!;
    assert.equal((await fetch(`${s.base}/index.html`, { headers: { 'if-none-match': etag } })).status, 304);
  } finally { await s.stop(); }
});

test('defaultClientDir is /client unless OMW_CLIENT moves it', () => {
  const was = process.env.OMW_CLIENT;
  try {
    delete process.env.OMW_CLIENT;
    assert.equal(defaultClientDir(), '/client');
    process.env.OMW_CLIENT = '/home/container/play';
    assert.equal(defaultClientDir(), '/home/container/play');
  } finally {
    if (was === undefined) delete process.env.OMW_CLIENT; else process.env.OMW_CLIENT = was;
  }
});

test('OT3-322 M4: the pages carry a connect-src CSP naming only this origin (and its WebSocket); engine files do not need one', async () => {
  const { pageCsp } = await import('../src/net/client-routes');
  const s = await serve(fixture());
  try {
    const page = await fetch(`${s.base}/index.html`);
    const csp = page.headers.get('content-security-policy') ?? '';
    assert.equal(csp, `connect-src 'self' ws://127.0.0.1:${s.port} wss://127.0.0.1:${s.port} blob: data:`);
    assert.equal(page.headers.get('cross-origin-embedder-policy'), 'require-corp', 'isolation untouched');
    const wasm = await fetch(`${s.base}/e/abc123/openmw.wasm`);
    assert.equal(wasm.headers.get('content-security-policy'), null);
  } finally { await s.stop(); }
  assert.equal(pageCsp('evil.example"; script-src *'), "connect-src 'self' blob: data:", 'a hostile Host is not echoed');
  assert.equal(pageCsp('[::1]:8080'), "connect-src 'self' ws://[::1]:8080 wss://[::1]:8080 blob: data:");
});

test('OT3-1072: the demo package under demo/<hash>/ is immutable like e/<hash>/; an unstamped root copy is not', async () => {
  const s = await serve(fixture());
  try {
    for (const p of ['/demo/def456/openmw-demo.js', '/demo/def456/openmw-demo.data']) {
      const r = await fetch(`${s.base}${p}`);
      assert.equal(r.status, 200, p);
      srcMatch(r.headers.get('cache-control') ?? '', /immutable/, p);
      await r.body?.cancel();
    }
    const ranged = await fetch(`${s.base}/demo/def456/openmw-demo.data`, { headers: { range: 'bytes=0-3' } });
    assert.equal(ranged.status, 206);
    assert.equal(await ranged.text(), 'DEMO');
    const root = await fetch(`${s.base}/openmw-demo.js`);
    assert.equal(root.headers.get('cache-control'), 'no-cache');
    await root.body?.cancel();
  } finally { await s.stop(); }
});
