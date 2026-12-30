// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A DIAL TO A WORLD THAT IS STILL STARTING IS HELD, NOT REFUSED.
//
// 2026-10-26: the launcher starts a world and navigates at once; a cached engine dialled before
// the world listened, the gateway 502'd it instantly, the client went round its reconnect
// ladder over a game that was already rendering ("Waking the server"), and the second refusal
// ended as "sign-in was refused". The gateway now holds the socket until the world is up.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { EventEmitter } from 'node:events';
import { connect, createServer, type AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { WORLD_ID, WorldSupervisor } from '../src/gateway/worlds';
import { startDirectory } from '../src/gateway/directory';

class FakeChild extends EventEmitter {
  pid = 99;
  kill(sig: string): boolean { queueMicrotask(() => this.emit('exit', 0, sig)); return true; }
}

async function harness(bootHoldMs: number, basePort = 43100) {
  const wdir = tmpDir('omw-boothold-');
  let listening = false; // the fake world answers /status only once this flips
  const worlds = new WorldSupervisor({
    settings: {
      worldsDir: wdir, gatewayPort: 8080, serverEntry: '/fake/server.mjs', nodeBin: '/fake/node',
      basePort, maxWorlds: 8, startTimeoutMs: 1000, restartBackoffMs: 1000,
      sharedDir: tmpDir('omw-shared-'),
    },
    spawner: () => new FakeChild() as unknown as ChildProcess,
    fetchStatus: async () => (listening ? { playerCount: 0, connectedCount: 0, maxPlayers: 32, name: 'w' } : null),
  });
  const dir = await startDirectory({
    worlds, host: '127.0.0.1', port: 0, bootHoldMs,
    resolveAccount: (auth: string) => (auth.startsWith('Bearer ') ? auth.slice(7) : undefined),
  });
  const id = WORLD_ID;
  const r = await fetch(`http://127.0.0.1:${dir.port}/worlds`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer alice' },
    body: JSON.stringify({ id, mode: 'private' }),
  });
  assert.equal(r.status, 200, await r.text());
  assert.equal(worlds.get(id)?.up, false, 'the world must start out not up');
  return { worlds, dir, id, goUp: () => { listening = true; },
    cleanup: async () => { await dir.close(); worlds.stopAll(); } };
}

/** First bytes back from a raw upgrade to /w/<id>, with when they came. */
function dial(port: number, path: string): Promise<{ got: string; ms: number }> {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const sock = connect({ host: '127.0.0.1', port }, () => {
      sock.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n`
        + 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n');
    });
    let got = '';
    const done = (): void => { sock.destroy(); resolve({ got, ms: Date.now() - t0 }); };
    sock.on('data', (b) => { got += b.toString(); done(); });
    sock.on('error', done);
    sock.on('close', done);
    // OT3-259: a safety net, not the measurement. It equalled the 5 s hold, so a loaded machine
    // (status poll + splice late) cut the dial off before the world answered.
    setTimeout(done, 30_000).unref();
  });
}

test('a dial to a booting world is held, then spliced once the world is up', async () => {
  // The world's own listener: it answers the replayed handshake.
  const upstream = createServer((s) => s.once('data', (b) => {
    s.end(/^GET \/ws /.test(b.toString()) ? 'HTTP/1.1 101 Switching Protocols\r\n\r\n' : 'bad');
  }));
  // OT3-674: the listener takes a free port and the world is given THAT one. It listened on the
  // fixed 43100, which is inside the kernel's ephemeral range (32768-60999): any socket on the
  // machine could hold it (the image build runs with --network=host, beside every other test
  // run), the listen then failed with EADDRINUSE as an uncaught 'error', and the file never
  // ended (full-suite run under load, 2026-11-16: failed in 63 ms, then hung for 7 minutes).
  await new Promise<void>((r, reject) => { upstream.once('error', reject); upstream.listen(0, '127.0.0.1', r); });
  const worldPort = (upstream.address() as AddressInfo).port;
  const h = await harness(5000, worldPort).catch((e: unknown) => { upstream.close(); throw e; });
  try {
    assert.equal(h.worlds.get(h.id)!.port, worldPort, 'the world was given the port its listener holds');
    const pending = dial(h.dir.port, `/w/${h.id}`);
    setTimeout(h.goUp, 600);
    const { got, ms } = await pending;
    srcMatch(got, /101 Switching Protocols/, `the held dial must reach the world, got ${JSON.stringify(got)}`);
    assert.ok(ms >= 500, `answered after ${ms} ms, before the world was up`);
  } finally {
    upstream.close();
    await h.cleanup();
  }
});

test('a world that never comes up still fails the dial, after the hold', async () => {
  const h = await harness(400);
  try {
    const { got } = await dial(h.dir.port, `/w/${h.id}`);
    srcMatch(got, /502/, 'the client retry ladder can only run if the dial fails');
  } finally {
    await h.cleanup();
  }
});

test('an unknown world is still refused at once', async () => {
  const h = await harness(5000);
  try {
    const { got, ms } = await dial(h.dir.port, '/w/priv-nobody-00000000');
    srcMatch(got, /502/);
    // "At once" = well inside the 5 s hold, not a wall-clock budget a loaded machine can miss.
    assert.ok(ms < 2500, `took ${ms} ms: an unknown world was held`);
  } finally {
    await h.cleanup();
  }
});

// OT3-3844: a page hangs up a dial nobody answers and makes a new one. What it hung up must not be spliced to the
// world when that is up at last: every one of them would be a socket of this address there, with nobody behind it.
test('a held dial the page has hung up is forgotten; only the one still waiting reaches the world', async () => {
  let handshakes = 0;
  const upstream = createServer((s) => { s.on('error', () => {}); s.once('data', () => { handshakes++; s.end('HTTP/1.1 101 Switching Protocols\r\n\r\n'); }); });
  await new Promise<void>((r, reject) => { upstream.once('error', reject); upstream.listen(0, '127.0.0.1', r); });
  const h = await harness(20_000, (upstream.address() as AddressInfo).port).catch((e: unknown) => { upstream.close(); throw e; });
  try {
    for (let i = 0; i < 5; i++) {
      await new Promise<void>((resolve, reject) => {
        const s = connect({ host: '127.0.0.1', port: h.dir.port }, () => {
          s.write(`GET /w/${h.id} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n`
            + 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n');
          setTimeout(() => s.destroy(), 100);
        });
        s.on('error', reject); s.on('close', () => resolve());
      });
    }
    const last = dial(h.dir.port, `/w/${h.id}`);
    setTimeout(h.goUp, 300);
    srcMatch((await last).got, /101 Switching Protocols/);
    await new Promise((r) => setTimeout(r, 700)); // more than one round of the hold's poll
    assert.equal(handshakes, 1, 'the five that were hung up never reached the world');
  } finally {
    upstream.close();
    await h.cleanup();
  }
});

test('what a held dial sent early reaches the world behind the handshake', async () => {
  let seen = '';
  const upstream = createServer((s) => { s.on('error', () => {}); s.on('data', (b) => { seen += b.toString('latin1'); if (seen.includes('EARLY') && seen.includes('LATE')) s.end('HTTP/1.1 101 Switching Protocols\r\n\r\n'); }); });
  await new Promise<void>((r, reject) => { upstream.once('error', reject); upstream.listen(0, '127.0.0.1', r); });
  const h = await harness(20_000, (upstream.address() as AddressInfo).port).catch((e: unknown) => { upstream.close(); throw e; });
  try {
    const got = await new Promise<string>((resolve, reject) => {
      const s = connect({ host: '127.0.0.1', port: h.dir.port }, () => {
        s.write(`GET /w/${h.id} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n`
          + 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n');
        setTimeout(() => s.write('EARLY'), 100);
        setTimeout(h.goUp, 300);
        setTimeout(() => s.write('LATE'), 1500);
      });
      let answer = '';
      s.on('data', (b) => { answer += b.toString(); });
      s.on('error', reject); s.on('close', () => resolve(answer));
    });
    srcMatch(got, /101 Switching Protocols/);
    assert.ok(seen.indexOf('\r\n\r\nEARLY') > 0 && seen.endsWith('EARLYLATE'), JSON.stringify(seen.slice(-40)));
  } finally {
    upstream.close();
    await h.cleanup();
  }
});
