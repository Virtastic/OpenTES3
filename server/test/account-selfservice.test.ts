// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-395 self-service export/delete and OT3-396 the erasure log + replay after a restore.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { cpSync, existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { AccountStore } from '../src/core/accounts';
import { PlayerStore } from '../src/persist/playerstore';
import { IdentityStore, LockerSessionStore, LoginTicketStore } from '../src/auth/identities';
import { deleteAccount, ERASURE_LOG, readErasureLog, replayErasures, hashAccountKey } from '../src/persist/erase';
import { accountRoutes, resetAccountRouteLimit } from '../src/gateway/frontdoor';
import { tmpDataDir } from './helpers';

async function fixture() {
  const dir = tmpDataDir();
  const accounts = new AccountStore(dir);
  const account = await accounts.register('Victim', 'hunter22');
  assert.ok(typeof account !== 'string');
  const char = accounts.createCharacter(account, 'Hero');
  assert.ok(typeof char !== 'string');
  await accounts.flush();
  const players = new PlayerStore(dir);
  players.update(char.id, (d) => { d.inventory = [{ id: 'gold_001', n: 9 }]; }, 'now');
  await players.flushAll();
  return { dir, accounts, players, charId: char.id };
}

test('a restore from before an erasure is re-erased by the log (OT3-396)', async () => {
  const f = await fixture();
  const restored = tmpDataDir();
  cpSync(f.dir, restored, { recursive: true }); // the "backup": taken before the erasure
  await deleteAccount(f.dir, 'victim');
  const entries = readErasureLog(join(f.dir, ERASURE_LOG));
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.h, hashAccountKey('victim'));
  assert.ok(!readFileSync(join(f.dir, ERASURE_LOG), 'utf8').includes('victim'), 'the log must not name the account');
  assert.deepEqual(entries[0]!.chars, [f.charId]);
  assert.ok(!existsSync(join(restored, ERASURE_LOG)));
  const r = await replayErasures(restored, entries);
  assert.equal(r.accounts, 1);
  const again = new AccountStore(restored);
  assert.equal(await again.get('victim'), undefined);
  assert.equal(await new PlayerStore(restored).get(f.charId), undefined);
  assert.equal((await replayErasures(restored, entries)).accounts, 0, 'idempotent');
});

test('export and delete routes (OT3-395)', async () => {
  resetAccountRouteLimit();
  const f = await fixture();
  const sessions = new LockerSessionStore(60_000, f.dir);
  const token = sessions.mint('victim');
  let erased = '';
  let played = true;
  const route = accountRoutes({
    accounts: f.accounts, lockerSessions: sessions, players: f.players,
    locker: { filesOf: async () => [], erase: async () => undefined },
    isPlayed: () => played,
    erase: async (k) => { erased = k; },
  });
  const srv = createServer((req, res) => {
    void Promise.resolve(route(req, res, new URL(req.url!, 'http://x'))).then((h: boolean) => { if (!h) { res.writeHead(404); res.end(); } });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const auth = { authorization: `Bearer ${token}` };
  try {
    assert.equal((await fetch(`${base}/auth/account/export`)).status, 401);
    const ex = await fetch(`${base}/auth/account/export`, { headers: auth });
    assert.equal(ex.status, 200);
    srcMatch(ex.headers.get('content-disposition') ?? '', /attachment/);
    const body = await ex.json() as { account: Record<string, unknown>; characters: { document: { inventory: unknown[] } }[] };
    assert.equal(body.characters[0]!.document.inventory.length, 1);
    assert.ok(!JSON.stringify(body).includes('pwHash') && !JSON.stringify(body).includes('totp'));
    const del = (confirm: string) => fetch(`${base}/auth/account/delete`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ confirm }) }).then((r) => r.json()) as Promise<{ ok: boolean }>;
    assert.equal((await del('nope')).ok, false);
    assert.equal((await del('DELETE')).ok, false, 'refused while a character is in play');
    assert.equal(erased, '');
    played = false;
    assert.equal((await del('DELETE')).ok, true);
    assert.equal(erased, 'victim');
  } finally { srv.close(); }
});

test('OT3-322: the export and delete routes have a per-account budget', async () => {
  resetAccountRouteLimit();
  const f = await fixture();
  const sessions = new LockerSessionStore(60_000, f.dir);
  const token = sessions.mint('victim');
  const route = accountRoutes({
    accounts: f.accounts, lockerSessions: sessions, players: f.players,
    locker: { filesOf: async () => [], erase: async () => undefined },
    isPlayed: () => false, erase: async () => undefined,
  });
  const srv = createServer((req, res) => {
    void Promise.resolve(route(req, res, new URL(req.url!, 'http://x'))).then((h: boolean) => { if (!h) { res.writeHead(404); res.end(); } });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  try {
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await fetch(`${base}/auth/account/export`, { headers: { authorization: `Bearer ${token}` } })).status);
    assert.deepEqual(codes.slice(0, 6), [200, 200, 200, 200, 200, 200]);
    assert.ok(codes.slice(6).every((c) => c === 429), `codes ${codes.join(',')}`);
  } finally { srv.close(); resetAccountRouteLimit(); }
});

test('OT3-554: after delete the bearer, the cached account, unspent tickets and the identity binding are gone in this process', async () => {
  resetAccountRouteLimit();
  const f = await fixture();
  const sessions = new LockerSessionStore(60_000, f.dir);
  const token = sessions.mint('victim');
  const tickets = new LoginTicketStore(60_000, f.dir);
  const ticket = tickets.mint('victim', 'Victim');
  const identities = new IdentityStore(f.dir);
  await identities.bind('https://accounts.google.com', 'sub-1', 'victim');
  const route = accountRoutes({
    accounts: f.accounts, lockerSessions: sessions, players: f.players,
    locker: { filesOf: async () => [], erase: async () => undefined },
    isPlayed: () => false,
    // the gateway's callback (frontdoor.ts): the databases, then this process's copies
    erase: async (k) => { await deleteAccount(f.dir, k); identities.forgetAccount(k); tickets.revokeAccount(k); },
  });
  const srv = createServer((req, res) => {
    void Promise.resolve(route(req, res, new URL(req.url!, 'http://x'))).then((h: boolean) => { if (!h) { res.writeHead(404); res.end(); } });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const auth = { authorization: `Bearer ${token}` };
  try {
    const del = await fetch(`${base}/auth/account/delete`, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) }).then((r) => r.json()) as { ok: boolean };
    assert.equal(del.ok, true);
    assert.equal(sessions.resolve(token), undefined, 'the bearer no longer resolves');
    assert.equal(await f.accounts.get('victim'), undefined, 'no cached ghost account');
    assert.equal((await fetch(`${base}/auth/account/export`, { headers: auth })).status, 401);
    assert.equal(tickets.peek(ticket), undefined, 'the unspent ticket is gone');
    assert.equal(identities.get('https://accounts.google.com', 'sub-1'), undefined, 'a re-sign-in starts a new account');
  } finally { srv.close(); resetAccountRouteLimit(); }
});
