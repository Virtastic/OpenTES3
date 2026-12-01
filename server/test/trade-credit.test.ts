// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s426 (bake-9 sweep): "the dagger was doubled across the crash (A 1, B 1)". Not the crash: the
// DEPLOY before it. A real client reports every count increase 0.25 s after it happens
// (PlayerItemAcquired, identity.lua), the trade's own TradeApply adds included. The trade had
// already written those items into the receiver's doc, so the report was a second credit of the
// same item: it sat in the session's credit ledger (pendingAcquired), the declaration that would
// have cleared it was dropped by the trade's own hold, and the ledger is folded into the doc when
// the session ends. A session that ended inside the hold (a deploy, a closed tab, a pulled cable)
// therefore stored one more of everything it had just received, and the next login granted it.
// These drive the wire exactly as the client does and read what the server stored.

import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';
import { departures } from '../src/core/departures';
import { metrics } from '../src/metrics';

type Item = { id: string; n: number };
const DAGGER = 'iron dagger', SWORD = 'iron longsword';

async function boot(dataDir: string, economy: Record<string, unknown> = {}): Promise<RunningServer> {
  return startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, economy, limits: { maxConnsPerIp: 16, probationHours: 0 } } });
}

async function enter(server: RunningServer, name: string, fresh: boolean, inv?: Item[]): Promise<{ c: TestClient; charId: string }> {
  const c = await TestClient.connect(server.port);
  const w = fresh ? (await c.joinAsNew(name)).welcome : await c.joinExisting(name);
  c.sendEvent('ChargenComplete', {}); // until it arrives the doc is not saved
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  if (inv) c.sendEvent('PlayerInventory', { items: inv });
  return { c, charId: String(w['characterId']) };
}

/** A full trade, and each side's client doing what the engine does with its TradeApply: the adds
 *  land, the 0.25 s pass reports each as acquired, the apply is acknowledged, and the 2 s beat
 *  declares the new pack (inside the trade's hold, where the server does not take it). */
async function tradeAsClientsDo(a: TestClient, b: TestClient, aGives: Item[], bGives: Item[], packs: Map<TestClient, Map<string, number>>): Promise<void> {
  const st = (v: unknown) => v as { myStage: number; theirStage: number };
  a.sendEvent('TradeRequest', { name: 'Ben' });
  await b.waitEvent('TradeAsk');
  b.sendEvent('TradeAccept', { name: 'Ana' });
  await a.waitEvent('TradeState');
  a.sendEvent('TradeOffer', { payload: JSON.stringify(aGives) });
  b.sendEvent('TradeOffer', { payload: JSON.stringify(bGives) });
  const both = (v: unknown) => arr((v as { mine?: unknown }).mine).length > 0 && arr((v as { theirs?: unknown }).theirs).length > 0;
  await a.waitEvent('TradeState', both);
  await b.waitEvent('TradeState', both);
  a.sendEvent('TradeConfirm', {});
  await a.waitEvent('TradeState', (v) => st(v).myStage === 1);
  b.sendEvent('TradeConfirm', {});
  await a.waitEvent('TradeState', (v) => st(v).theirStage === 1);
  a.sendEvent('TradeConfirm', {});
  await b.waitEvent('TradeState', (v) => st(v).theirStage === 2);
  b.sendEvent('TradeConfirm', {});
  for (const c of [a, b]) {
    const apply = (await c.waitEvent('TradeApply')).value as { id: number; remove?: unknown; add?: unknown };
    const pack = packs.get(c)!;
    for (const r of arr<Item>(apply.remove)) pack.set(r.id, (pack.get(r.id) ?? 0) - r.n);
    for (const x of arr<Item>(apply.add)) {
      pack.set(x.id, (pack.get(x.id) ?? 0) + x.n);
      c.sendEvent('PlayerItemAcquired', { id: x.id, n: x.n }); // identity.lua: every count increase
    }
    c.sendEvent('TradeApplied', { id: apply.id, short: [] });
    c.sendEvent('PlayerInventory', { items: [...pack].filter(([, n]) => n > 0).map(([id, n]) => ({ id, n })) });
  }
  await a.waitEvent('TradeEnd');
  await b.waitEvent('TradeEnd');
}
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : v && typeof v === 'object' ? Object.values(v) as T[] : []);

const stored = (dataDir: string, charId: string, id: string): number => {
  const inv = (readPlayerDoc(dataDir, charId) as { inventory?: Item[] } | undefined)?.inventory ?? [];
  return inv.filter((i) => i.id === id).reduce((n, i) => n + i.n, 0);
};
const settle = () => new Promise((r) => setTimeout(r, 120));

for (const how of ['deploy', 'closed tab'] as const) {
  test(`a session that ends right after a trade (${how}) stores each traded item exactly once`, async (t) => {
    const dataDir = tmpDataDir();
    const server = await boot(dataDir);
    t.after(() => server.close());
    const A = await enter(server, 'Ana', true, [{ id: DAGGER, n: 1 }, { id: 'gold_001', n: 50 }]);
    const B = await enter(server, 'Ben', true, [{ id: SWORD, n: 1 }, { id: 'gold_001', n: 50 }]);
    t.after(() => { A.c.close(); B.c.close(); });
    await settle();
    const packs = new Map([[A.c, new Map([[DAGGER, 1], ['gold_001', 50]])], [B.c, new Map([[SWORD, 1], ['gold_001', 50]])]]);
    await tradeAsClientsDo(A.c, B.c, [{ id: DAGGER, n: 1 }], [{ id: SWORD, n: 1 }], packs);
    await settle(); // the credits and the (held) declarations are in
    if (how === 'deploy') await server.close(); // SIGTERM: every session is disconnected, then the stores flush
    else { A.c.close(); B.c.close(); await settle(); await server.flush(); }
    const got = { aDagger: stored(dataDir, A.charId, DAGGER), aSword: stored(dataDir, A.charId, SWORD),
      bDagger: stored(dataDir, B.charId, DAGGER), bSword: stored(dataDir, B.charId, SWORD) };
    assert.equal(got.aSword, 1, `A received one longsword and the server stored ${got.aSword}`);
    assert.equal(got.bDagger, 1, `B received one dagger and the server stored ${got.bDagger}`);
    assert.equal(got.aDagger + got.bDagger, 1, 'one dagger in the world');
    assert.equal(got.aSword + got.bSword, 1, 'one longsword in the world');
  });
}

// The credit ledger exists for what the server did NOT put in the doc itself: a pickup made in the
// 2 s before a logout must still be stored (connection.ts cleanup). The trade's absorption must
// take only the trade's own items.
test('an honest pickup right after a trade is still stored at logout; the traded item once', async (t) => {
  const dataDir = tmpDataDir();
  const server = await boot(dataDir);
  t.after(() => server.close());
  const A = await enter(server, 'Ana', true, [{ id: DAGGER, n: 1 }]);
  const B = await enter(server, 'Ben', true, [{ id: SWORD, n: 1 }]);
  t.after(() => { A.c.close(); B.c.close(); });
  await settle();
  const packs = new Map([[A.c, new Map([[DAGGER, 1]])], [B.c, new Map([[SWORD, 1]])]]);
  await tradeAsClientsDo(A.c, B.c, [{ id: DAGGER, n: 1 }], [{ id: SWORD, n: 1 }], packs);
  A.c.sendEvent('PlayerItemAcquired', { id: 'ingred_moon_sugar_01', n: 2 }); // picked up off the floor
  A.c.sendEvent('PlayerItemAcquired', { id: SWORD, n: 1 }); // ...and a second longsword, really found
  await settle();
  A.c.close(); B.c.close();
  await settle();
  await server.flush();
  assert.equal(stored(dataDir, A.charId, 'ingred_moon_sugar_01'), 2, 'the pickup is stored');
  assert.equal(stored(dataDir, A.charId, SWORD), 2, 'the traded longsword once, the found one once');
  assert.equal(stored(dataDir, B.charId, DAGGER), 1);
});

// OT3-879 (s461 at 8f7a1778: 9 iron daggers stored, 8 in the packs): trades that give the SAME
// record both ways (trade 964: A gave 2 daggers, B gave 1) net per id on the server -- the swap
// takes the offer off the giver's doc and adds the other side's, and the receiver's report of
// what landed is absorbed by the trade's own credit. Back to back, with the credits and the held
// declarations as a client sends them, and a logout at the end (which folds what is left in the
// credit ledger into the doc), the stored total is the stock. The phantom was the client's: its
// acquisition pass reported 3 for B's +2 (identity.lua, Lua runner OT3-879).
test('trades giving the same record both ways keep the stored total, through a logout', async (t) => {
  const dataDir = tmpDataDir();
  const server = await boot(dataDir);
  t.after(() => server.close());
  const A = await enter(server, 'Ana', true, [{ id: DAGGER, n: 4 }, { id: SWORD, n: 4 }]);
  const B = await enter(server, 'Ben', true, [{ id: DAGGER, n: 4 }, { id: SWORD, n: 4 }]);
  t.after(() => { A.c.close(); B.c.close(); });
  await settle();
  const packs = new Map([[A.c, new Map([[DAGGER, 4], [SWORD, 4]])], [B.c, new Map([[DAGGER, 4], [SWORD, 4]])]]);
  await tradeAsClientsDo(A.c, B.c, [{ id: DAGGER, n: 2 }, { id: SWORD, n: 2 }], [{ id: DAGGER, n: 1 }, { id: SWORD, n: 2 }], packs);
  await settle();
  await tradeAsClientsDo(A.c, B.c, [{ id: DAGGER, n: 1 }], [{ id: DAGGER, n: 2 }, { id: SWORD, n: 1 }], packs);
  await settle();
  A.c.close(); B.c.close();
  await settle();
  await server.flush();
  const pack = (c: TestClient, id: string) => packs.get(c)!.get(id) ?? 0;
  for (const id of [DAGGER, SWORD]) {
    assert.equal(stored(dataDir, A.charId, id), pack(A.c, id), `A's ${id}: stored ${stored(dataDir, A.charId, id)}, held ${pack(A.c, id)}`);
    assert.equal(stored(dataDir, B.charId, id), pack(B.c, id), `B's ${id}: stored ${stored(dataDir, B.charId, id)}, held ${pack(B.c, id)}`);
    assert.equal(stored(dataDir, A.charId, id) + stored(dataDir, B.charId, id), 8, `${id}: 8 in the world`);
  }
});

// --- THE CRASH. A kill -9 leaves the data dir as it is at that instant: it is copied while the
// first server still runs (no flush, no close), and a second server boots on the copy. The
// process-wide departures ledger is reset in between, as a new process starts with none.
async function tradedThenCrashed(t: test.TestContext, economy: Record<string, unknown> = {}) {
  const dataDir = tmpDataDir();
  const server = await boot(dataDir, economy);
  t.after(() => server.close());
  const A = await enter(server, 'Ana', true, [{ id: DAGGER, n: 1 }, { id: 'gold_001', n: 50 }]);
  const B = await enter(server, 'Ben', true, [{ id: SWORD, n: 1 }, { id: 'gold_001', n: 50 }]);
  t.after(() => { A.c.close(); B.c.close(); });
  await settle();
  const packs = new Map([[A.c, new Map([[DAGGER, 1], ['gold_001', 50]])], [B.c, new Map([[SWORD, 1], ['gold_001', 50]])]]);
  await tradeAsClientsDo(A.c, B.c, [{ id: DAGGER, n: 1 }], [{ id: SWORD, n: 1 }], packs);
  const crashed = join(tmpDataDir(), 'copy');
  cpSync(dataDir, crashed, { recursive: true }); // at TradeEnd: the kill
  return { crashed, A, B };
}

test('a trade is on disk for both sides when it is acknowledged: a crash right after keeps exactly one of each', async (t) => {
  const { crashed, A, B } = await tradedThenCrashed(t);
  assert.deepEqual([stored(crashed, A.charId, DAGGER), stored(crashed, B.charId, DAGGER)], [0, 1], 'the dagger: B\'s alone');
  assert.deepEqual([stored(crashed, A.charId, SWORD), stored(crashed, B.charId, SWORD)], [1, 0], 'the longsword: A\'s alone');
  const srv = (id: string) => ((readPlayerDoc(crashed, id) as { invSrv?: string[] } | undefined)?.invSrv ?? []).sort();
  assert.deepEqual(srv(A.charId), [DAGGER, SWORD], 'both ids are the server\'s on A\'s resume');
  assert.deepEqual(srv(B.charId), [DAGGER, SWORD]);
});

test('after a crash, a report replayed from the outbox for a traded item is not a second credit', async (t) => {
  const { crashed, B } = await tradedThenCrashed(t);
  departures.reset();
  const next = await boot(crashed);
  t.after(() => next.close());
  // B's client redials; its outbox replays the un-acknowledged PlayerItemAcquired of the dagger
  // it received, and the connection drops again before any declaration.
  const b2 = await enter(next, 'Ben', false);
  b2.c.sendEvent('PlayerItemAcquired', { id: DAGGER, n: 1 });
  b2.c.sendEvent('PlayerItemAcquired', { id: 'ingred_moon_sugar_01', n: 1 }); // not the server's id: an ordinary credit
  await settle();
  b2.c.close();
  await settle();
  await next.flush();
  assert.equal(stored(crashed, B.charId, DAGGER), 1, 'one dagger, as traded');
  assert.equal(stored(crashed, B.charId, 'ingred_moon_sugar_01'), 1, 'a credit for any other id still lands');
});

for (const mode of ['enforce', 'observe'] as const) {
  test(`after a crash the giver declaring the traded item back is ${mode === 'enforce' ? 'refused' : 'counted'} (redeclareCheck = ${mode})`, async (t) => {
    const { crashed, A } = await tradedThenCrashed(t, { redeclareCheck: mode });
    departures.reset(); // a new process holds no departures: they are rebuilt from trades.db
    const next = await boot(crashed, { redeclareCheck: mode });
    t.after(() => { departures.reset(); return next.close(); });
    const c0 = metrics.itemRedeclared.get({ mode, basis: 'none' }) ?? 0;
    // A's client ignores the resume and declares the pack it held before the trade.
    const a2 = await enter(next, 'Ana', false, [{ id: DAGGER, n: 1 }, { id: SWORD, n: 1 }, { id: 'gold_001', n: 50 }]);
    t.after(() => a2.c.close());
    await settle();
    await next.flush();
    assert.equal((metrics.itemRedeclared.get({ mode, basis: 'none' }) ?? 0) - c0, 1, 'the redeclare is seen by the new process');
    assert.equal(stored(crashed, A.charId, DAGGER), mode === 'enforce' ? 0 : 1, mode === 'enforce' ? 'the dagger A gave away is not stored again' : 'observe: it lands, counted');
    assert.equal(stored(crashed, A.charId, SWORD), 1);
  });
}
