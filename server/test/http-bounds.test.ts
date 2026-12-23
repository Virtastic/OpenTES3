// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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

// OT3-586 leftover: the reservations bound the box, not the caller. One account's three slots
// could each hold a finished 128 MB upload nobody confirmed, for good, and its open PUTs could
// take the whole in-flight budget.
test('one account\'s uploads are a quota over what it has stored and has in flight', async () => {
  const MB = 1024 * 1024;
  const storage = fsStorageFrom(tmpDataDir(), 'http://127.0.0.1:0');
  storage.minFreeBytes = 0;
  storage.limitPrefix('gamedata/', { maxBytes: 3 * MB, staleAfterMs: 2 * 3_600_000 });
  const blobs = blobRoutes(storage);
  let base = '';
  const server: Server = createServer((req, res) => { void (async () => { if (!(await blobs(req, res, new URL(req.url ?? '/', base)))) { res.writeHead(404); res.end(); } })(); });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const put = async (key: string, bytes: number): Promise<number> => {
    const url = (await storage.presignPut(key, bytes)).replace('http://127.0.0.1:0', base);
    return (await fetch(url, { method: 'PUT', body: Buffer.alloc(bytes, 1) })).status;
  };
  try {
    assert.equal(await put('gamedata/alice/Morrowind.esm', 2 * MB), 200);
    assert.equal(await put('gamedata/alice/Tribunal.esm', 2 * MB), 507, 'a second slot would hold 4 MB of a 3 MB quota');
    assert.equal(storage.storedBytes('gamedata/alice/'), 2 * MB, 'the refused upload left nothing behind');
    assert.equal(await put('gamedata/alice/Morrowind.esm', 2 * MB), 200, 'replacing a slot is not charged twice');
    assert.equal(await put('gamedata/alice/Bloodmoon.esm', 1 * MB), 200, 'what fits is taken');
    assert.equal(await put('gamedata/bob/Morrowind.esm', 2 * MB), 200, 'the quota is per account');
    // Open PUTs count: two stalled writers of 2 MB each do not fit one account's 3 MB.
    const a = storage.reservePut('gamedata/carol/Morrowind.esm', 2 * MB);
    assert.equal(typeof a, 'function');
    assert.equal(storage.reservePut('gamedata/carol/Tribunal.esm', 2 * MB), 507);
    assert.equal(typeof storage.reservePut('gamedata/dave/Tribunal.esm', 2 * MB), 'function', 'another account is not held up');
    (a as () => void)();
    assert.equal(typeof storage.reservePut('gamedata/carol/Tribunal.esm', 2 * MB), 'function', 'released with the writer');
    // A key outside the limited prefix (savegames have their own budget) is not weighed here.
    assert.equal(typeof storage.reservePut('saves/alice/big.omwsave', 8 * MB), 'function');
  } finally {
    await new Promise<void>((ok) => server.close(() => ok()));
  }
});

test('an upload nobody confirmed is removed once its URL is long dead', async () => {
  const { utimes } = await import('node:fs/promises');
  const storage = fsStorageFrom(tmpDataDir(), 'http://127.0.0.1:0');
  storage.limitPrefix('gamedata/', { maxBytes: 1024 * 1024, staleAfterMs: 2 * 3_600_000 });
  await storage.write('gamedata/mallory/Morrowind.esm', Buffer.alloc(4096, 1));
  await storage.write('gamedata/mallory/Tribunal.esm.123.0.tmp', Buffer.alloc(4096, 1)); // a dead PUT's temp file
  await storage.write('gamedata/alice/Morrowind.esm', Buffer.alloc(4096, 1));
  await storage.write('saves/mallory/old.omwsave', Buffer.alloc(4096, 1));
  const old = new Date(Date.now() - 3 * 3_600_000);
  for (const k of ['gamedata/mallory/Morrowind.esm', 'gamedata/mallory/Tribunal.esm.123.0.tmp', 'saves/mallory/old.omwsave']) {
    await utimes(storage.pathFor(k), old, old);
  }
  assert.equal(await storage.sweepStale(), 2);
  assert.equal(await storage.objectSize('gamedata/mallory/Morrowind.esm'), undefined, 'the abandoned upload is gone');
  assert.equal(await storage.objectSize('gamedata/mallory/Tribunal.esm.123.0.tmp'), undefined);
  assert.equal(await storage.objectSize('gamedata/alice/Morrowind.esm'), 4096, 'an upload still in its window stays');
  assert.equal(await storage.objectSize('saves/mallory/old.omwsave'), 4096, 'savegames are not uploads awaiting a hash');
  // The PUT route sweeps ahead of weighing an upload, at most once per sweepEveryMs.
  await storage.write('gamedata/mallory/Bloodmoon.esm', Buffer.alloc(4096, 1));
  await utimes(storage.pathFor('gamedata/mallory/Bloodmoon.esm'), old, old);
  await storage.maybeSweep(Date.now() + 1000);
  assert.equal(await storage.objectSize('gamedata/mallory/Bloodmoon.esm'), 4096, 'not again within the interval');
  await storage.maybeSweep(Date.now() + storage.sweepEveryMs + 1000);
  assert.equal(await storage.objectSize('gamedata/mallory/Bloodmoon.esm'), undefined, 'and again once the interval has passed');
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
  const { OidcService, MAX_PENDING_PER_ADDR, pendingAddrKey } = await import('../src/auth/oidc');
  const provider = { enabled: true, clientId: 'c', clientSecret: 's', redirectUri: 'https://play.example/auth/discord/callback', issuer: '', scope: '' };
  const oidc = new OidcService({ requireSso: true, allowPasswordLogin: false, returnUrl: '', discord: provider, google: { ...provider, enabled: false } });
  try {
    const before = await oidc.start('discord', undefined, '', '203.0.113.7');
    const mine: string[] = [];
    for (let i = 0; i < MAX_PENDING_PER_ADDR; i++) mine.push((await oidc.start('discord', undefined, '', `2001:db8:1:2::${i + 1}`)).state);
    // Finding 1633: one more, from the same /64 under another address, is let in and its own oldest goes.
    const next = await oidc.start('discord', undefined, '', '2001:db8:1:2:ffff::9');
    assert.ok(oidc.peek(next.state), 'the next sign-in behind a busy address starts');
    assert.equal([...mine, next.state].filter((s) => oidc.peek(s)).length, MAX_PENDING_PER_ADDR, 'no more than the bound');
    assert.equal(oidc.peek(mine[0]!), undefined, 'the oldest of that address went');
    assert.ok(oidc.peek(before.state), 'an older one from elsewhere stays');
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
