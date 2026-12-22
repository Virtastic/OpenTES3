// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-774: the harness checks its play server before every scenario and client boot, fails a
// boot at once on Chrome's error page, and play/server.py takes its port from PORT.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MOD = join(ROOT, 'wasm-build', 'harness-health.mjs');
const PLAY = join(ROOT, 'play', 'server.py');
const opts = existsSync(MOD) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const havePy = existsSync(PLAY) && spawnSync('python3', ['--version']).status === 0;
const pyOpts = havePy ? {} : { skip: 'play/server.py or python3 is not here' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

function listen(handler: (code: number) => number): Promise<{ srv: Server; port: number }> {
  return new Promise((resolve) => {
    const srv = createServer((_req, res) => { res.statusCode = handler(0); res.end('x'); });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: (srv.address() as AddressInfo).port }));
  });
}
const freePort = async (): Promise<number> => { const { srv, port } = await listen(() => 200); await new Promise((r) => srv.close(r)); return port; };

test('httpProblem: null for a 2xx, the status otherwise, the error for a dead port', opts, async () => {
  const m: Any = await import(MOD);
  const ok = await listen(() => 200);
  const bad = await listen(() => 500);
  try {
    assert.equal(await m.httpProblem(`http://127.0.0.1:${ok.port}/index.html`, 2_000), null);
    assert.equal(await m.httpProblem(`http://127.0.0.1:${bad.port}/index.html`, 2_000), 'HTTP 500');
  } finally {
    await new Promise((r) => ok.srv.close(r));
    await new Promise((r) => bad.srv.close(r));
  }
  const dead = await m.httpProblem(`http://127.0.0.1:${await freePort()}/index.html`, 2_000);
  assert.ok(typeof dead === 'string' && dead.length > 0, `a closed port is a problem (${dead})`);
});

test('errorPageOf: Chrome\'s error page fails a wait at once, a real page does not', opts, async () => {
  const m: Any = await import(MOD);
  assert.equal(m.errorPageOf('chrome-error://chromewebdata/'), 'chrome-error://chromewebdata/');
  assert.equal(m.errorPageOf('about:neterror?e=connectionFailure'), 'about:neterror?e=connectionFailure');
  for (const h of ['http://127.0.0.1:8910/index.html', 'about:blank', '', undefined]) assert.equal(m.errorPageOf(h), null);
});

test('playPort: OMW_PLAY_PORT when valid, else 8910', opts, async () => {
  const m: Any = await import(MOD);
  assert.equal(m.playPort({}), 8910);
  assert.equal(m.playPort({ OMW_PLAY_PORT: '8911' }), 8911);
  for (const v of ['0', '70000', 'x', '']) assert.equal(m.playPort({ OMW_PLAY_PORT: v }), 8910);
});

test('play/server.py listens on PORT (a hand test never takes a lane\'s 8910)', pyOpts, async () => {
  const port = await freePort();
  const proc = spawn('python3', ['server.py'], { cwd: join(ROOT, 'play'), stdio: 'ignore',
    env: { ...process.env, PORT: String(port), OPENMW_OPEN: '0' } });
  try {
    let answered = false;
    for (let i = 0; i < 50 && !answered; i++) {
      try { answered = (await fetch(`http://127.0.0.1:${port}/index.html`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { /* not up yet */ }
      if (!answered) await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(answered, `play/server.py did not answer on PORT=${port}`);
  } finally {
    proc.kill('SIGTERM'); // our own process only (OT3-774: never a pattern)
  }
});
