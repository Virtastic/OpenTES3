// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-586: what one anonymous or signed-in caller can make the public HTTP routes hold: the disk
// (parallel PUTs of one presigned URL, each its own temp file of up to the signed cap) and the
// log (/clientlog lines).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { fsStorageFrom, blobRoutes } from '../src/data/fsstorage';
import { clientLogBytesAllowed } from '../src/net/http';
import { tmpDataDir } from './helpers';

test('parallel PUTs of one presigned URL reserve their cap: past the in-flight budget they are refused', async () => {
  const storage = fsStorageFrom(tmpDataDir(), 'http://127.0.0.1:0');
  storage.maxInflightBytes = 3 * 1024 * 1024;
  storage.minFreeBytes = 0;
  const blobs = blobRoutes(storage);
  let base = '';
  const server: Server = createServer((req, res) => { void (async () => { if (!(await blobs(req, res, new URL(req.url ?? '/', base)))) { res.writeHead(404); res.end(); } })(); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const url = (await storage.presignPut('gamedata/alice/Morrowind.esm', 1024 * 1024)).replace('http://127.0.0.1:0', base);
    // Ten writers that never finish: each holds a 1 MB reservation (a temp file of up to 1 MB).
    const { request } = await import('node:http');
    const held: import('node:http').ClientRequest[] = [];
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) {
      const r = request(url, { method: 'PUT', headers: { 'content-length': String(1024 * 1024) } });
      r.on('response', (res) => { statuses.push(res.statusCode ?? 0); res.resume(); });
      r.on('error', () => {});
      r.write(Buffer.alloc(1024, 1));
      held.push(r);
    }
    const end = Date.now() + 3000;
    while (statuses.length < 7 && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    assert.equal(statuses.length, 7, 'every writer past the budget is answered at once');
    assert.ok(statuses.every((s) => s === 503 || s === 409), `refused with ${statuses.join(',')}`);
    for (const r of held) r.destroy();
    // Released: once the stalled writers are gone a fresh upload goes through.
    await new Promise((r) => setTimeout(r, 200));
    const ok = await fetch(url, { method: 'PUT', body: Buffer.alloc(16, 2) });
    assert.equal(ok.status, 200);
  } finally {
    await new Promise<void>((ok) => server.close(() => ok()));
  }
});

test('a disk below the free-space floor takes no upload', async () => {
  const storage = fsStorageFrom(tmpDataDir(), 'http://127.0.0.1:0');
  storage.freeBytes = () => 512 * 1024 * 1024;
  assert.equal(storage.reservePut('gamedata/a/x.esm', 1024), 503, 'under 1 GiB free');
  storage.freeBytes = () => 10 * 1024 * 1024 * 1024;
  const release = storage.reservePut('gamedata/a/x.esm', 1024);
  assert.equal(typeof release, 'function');
});

test('/clientlog: one address gets a byte budget, and the endpoint a shared one', () => {
  const t0 = Date.now() + 60_000; // past any earlier use of the shared bucket
  let logged = 0;
  for (let i = 0; i < 1000; i++) if (clientLogBytesAllowed('203.0.113.9', 2000, t0)) logged += 2000;
  assert.ok(logged <= 64 * 1024, `${logged} bytes logged from one address in an instant`);
  assert.ok(logged >= 32 * 1024, 'a real burst of engine warnings still lands');
  assert.equal(clientLogBytesAllowed('203.0.113.9', 2000, t0 + 1000), true, 'it refills');
  let total = 0;
  for (let ip = 0; ip < 200; ip++) for (let i = 0; i < 40; i++) if (clientLogBytesAllowed(`198.51.100.${ip}`, 2000, t0 + 2000)) total += 2000;
  assert.ok(total <= 1024 * 1024 + 2000, `${total} bytes from 200 addresses in an instant`);
});

test('OIDC: one address (or IPv6 /64) holds only a few round trips; a full table drops its oldest, not everyone', async () => {
  const { OidcService, OidcError, MAX_PENDING_PER_ADDR, pendingAddrKey } = await import('../src/auth/oidc');
  const provider = { enabled: true, clientId: 'c', clientSecret: 's', redirectUri: 'https://play.example/auth/discord/callback', issuer: '', scope: '' };
  const oidc = new OidcService({ requireSso: true, allowPasswordLogin: false, returnUrl: '', discord: provider, google: { ...provider, enabled: false } });
  try {
    for (let i = 0; i < MAX_PENDING_PER_ADDR; i++) await oidc.start('discord', undefined, '', `2001:db8:1:2::${i + 1}`);
    await assert.rejects(oidc.start('discord', undefined, '', '2001:db8:1:2:ffff::9'), (e) => e instanceof OidcError && e.code === 'busy',
      'the same /64 under another address');
    const real = await oidc.start('discord', undefined, '', '203.0.113.7');
    assert.ok(oidc.peek(real.state), 'a real sign-in from elsewhere still starts');
    assert.equal(pendingAddrKey('2001:DB8:1:2:0:0:0:1'), pendingAddrKey('2001:db8:1:2::77'));
    assert.equal(pendingAddrKey('198.51.100.4'), '198.51.100.4');
  } finally {
    oidc.close();
  }
});

test('POST /auth/characters in a loop evicts only the looper\'s own provisional ids', async () => {
  const { AccountStore } = await import('../src/core/accounts');
  const store = new AccountStore(tmpDataDir());
  try {
    const victim = store.provisionalCharacterId('victim');
    for (let i = 0; i < 20_000; i++) store.provisionalCharacterId('looper');
    assert.equal(store.isProvisionalFor('victim', victim), true, 'another player\'s id mid-chargen was evicted');
    const mine = store.provisionalCharacterId('looper');
    assert.equal(store.isProvisionalFor('looper', mine), true);
  } finally {
    await store.close?.();
  }
});
