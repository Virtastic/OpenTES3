// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: HANDING IN AT AN AWKWARD MOMENT. A line takes the quest's item out of the pack, pays and writes the next stage,
// all in one frame of the player's own game; the server hears of each on its own message. Here the item is worn, or one
// of several with their own wear and charge, a trade is open, or the connection goes in between. What must hold each
// time: the stage and the reward are never lost, the item is not given back beside them, nothing else in the pack
// changes, and the other side of the trade is not robbed. (How the client's messages are timed: the Lua runner,
// "handing in" beside finding 090. A party at every hand-in of the games: scriptlocalcredit786.test.ts.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const CELL = '0,0', GOLD = 'gold_001', RING = 'ring_keley', PELT = 'ingred_guar_hide', BLADE = 'silver_dagger_q';
type Item = { id: string; n: number };
type Body = Record<string, unknown>;
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : v && typeof v === 'object' ? Object.values(v) as T[] : []);
const count = (items: unknown, id: string): number => list<Item>(items).filter((i) => i.id === id).reduce((n, i) => n + i.n, 0);

async function world(t: test.TestContext, names: string[], pack: Record<string, Item[]>, itemStates: Body = {}) {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 32, loginPerMinPerIp: 600 }, time: { scale: 0 } } });
  t.after(() => server.close());
  const enter = async (c: TestClient) => { c.sendCellChange(CELL, 0, 0, 0); await c.waitEvent('PlayerCellChange'); };
  const fence = async (c: TestClient, tag = `f${Math.random()}`) => { c.sendEvent('ChatSend', { text: tag }); await c.waitEvent('ChatMessage', (v) => (v as Body)['text'] === tag); };
  const who = [];
  for (const name of names) {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await enter(c);
    c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade', name });
    c.sendEvent('PlayerInventory', { items: pack[name] ?? [], itemStates } as never);
    await fence(c);
    who.push({ c, name, charId: server.roster.inWorld().find((p) => p.name === name)!.charId });
  }
  /** The tab goes, and the same character logs in again: the record their game is given. */
  const relog = async (w: { c: TestClient; name: string; charId: string }): Promise<Body> => {
    w.c.close(); await w.c.closed;
    const again = await TestClient.connect(server.port);
    t.after(() => again.close());
    again.hello();
    await again.waitJson('SessionHelloOk');
    again.login(w.name, 'hunter22');
    const rec = ((await again.waitJson('SessionWelcome'))['playerRecord'] ?? {}) as Body;
    return { ...rec, journal: (await doc(w.charId))['journal'] }; // finding 2672: the stages are not in it, JournalSync brings them from the record
  };
  const doc = async (charId: string): Promise<Body> => { await server.flush(); const d = readPlayerDoc(dataDir, charId); assert.ok(d, charId); return d; };
  return { who, fence, relog, doc };
}
const stage = (rec: Body, q: string): unknown => (rec['journal'] as Body | undefined)?.[q];

test('a worn item: it is out of the pack and off the hand after a login, also when only the pack was heard of before the tab went', async (t) => {
  for (const both of [true, false]) {
    const { who: [a], fence, relog } = await world(t, ['Avis'], { Avis: [{ id: RING, n: 1 }, { id: 'iron dagger', n: 1 }] });
    a!.c.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[16, 'iron dagger'], [9, RING]]) });
    await fence(a!.c);
    a!.c.sendEvent('JournalEntry', { questId: 'ms_ring', index: 100 });
    a!.c.sendEvent('PlayerItemAcquired', { id: GOLD, n: 50 });
    a!.c.sendEvent('PlayerInventory', { items: [{ id: 'iron dagger', n: 1 }, { id: GOLD, n: 50 }] });
    if (both) a!.c.sendEvent('PlayerEquipment', { slots: new Map<number, string>([[16, 'iron dagger']]) });
    await fence(a!.c);
    const rec = await relog(a!);
    assert.equal(count(rec['inventory'], RING), 0, 'the ring is back in the pack');
    assert.equal(count(rec['inventory'], GOLD), 50, 'the reward');
    assert.equal(stage(rec, 'ms_ring'), 100, 'the stage');
    assert.equal(JSON.stringify(rec['inventory']).includes('iron dagger'), true, 'the rest of the pack');
  }
});

test('one of three, each with its own wear and charge: the two that are left keep theirs', async (t) => {
  const st = (...xs: Body[]) => ({ [BLADE]: xs });
  const { who: [a], fence, relog } = await world(t, ['Avis'], { Avis: [{ id: BLADE, n: 3 }] },
    st({ n: 1, condition: 12, charge: 3 }, { n: 1, condition: 200, charge: 40 }, { n: 1, condition: 77 }));
  a!.c.sendEvent('JournalEntry', { questId: 'q_blade', index: 50 });
  a!.c.sendEvent('PlayerInventory', { items: [{ id: BLADE, n: 2 }], itemStates: st({ n: 1, condition: 200, charge: 40 }, { n: 1, condition: 77 }) } as never); // RemoveItem took the first
  await fence(a!.c);
  const rec = await relog(a!);
  assert.equal(count(rec['inventory'], BLADE), 2);
  assert.equal(stage(rec, 'q_blade'), 50);
  assert.deepEqual(list<Body>((rec['itemStates'] as Body)[BLADE]).map((s) => s['condition']).sort((x, y) => Number(x) - Number(y)), [77, 200]);
});

test('the tab goes in the same moment: before the pack was heard of, the stage and the reward are there, once', async (t) => {
  const { who: [a], fence, relog } = await world(t, ['Avis'], { Avis: [{ id: PELT, n: 5 }] });
  a!.c.sendEvent('JournalEntry', { questId: 'q_pelts', index: 100 });
  a!.c.sendEvent('ItemGain', { items: [{ id: GOLD, n: 30, why: 'script' }] });
  a!.c.sendEvent('PlayerItemAcquired', { id: GOLD, n: 30 });
  await fence(a!.c);
  const rec = await relog(a!);
  assert.equal(stage(rec, 'q_pelts'), 100, 'the hand-in counted');
  assert.equal(count(rec['inventory'], GOLD), 30, 'the reward is there once');
  assert.equal(count(rec['inventory'], PELT), 5, 'the server cannot know of the pelts: they are kept, never the reward lost');
});

/** Two people with a trade agreed: A's five pelts for B's 100 gold. */
async function agreed(t: test.TestContext, lastConfirm: boolean) {
  const w = await world(t, ['Avis', 'Brannoc'], { Avis: [{ id: PELT, n: 5 }], Brannoc: [{ id: GOLD, n: 100 }] });
  const [a, b] = w.who as [(typeof w.who)[number], (typeof w.who)[number]];
  a.c.sendEvent('TradeRequest', { name: b.name });
  await b.c.waitEvent('TradeAsk');
  b.c.sendEvent('TradeAccept', { name: a.name });
  await a.c.waitEvent('TradeState');
  a.c.sendEvent('TradeOffer', { payload: JSON.stringify([{ id: PELT, n: 5 }]) });
  await w.fence(a.c);
  b.c.sendEvent('TradeOffer', { payload: JSON.stringify([{ id: GOLD, n: 100 }]) });
  await w.fence(b.c);
  for (const [who, times] of [[a, 1], [b, 1], [a, 1], [b, lastConfirm ? 1 : 0]] as const) for (let i = 0; i < times; i++) { who.c.sendEvent('TradeConfirm', {}); await w.fence(who.c); }
  return { ...w, a, b };
}
const handIn = (c: TestClient, left: Item[]) => {
  c.sendEvent('JournalEntry', { questId: 'q_pelts', index: 100 });
  c.sendEvent('PlayerInventory', { items: left });
};

test('a trade is open and some of what was offered is handed in first: the trade falls through, both keep their own', async (t) => {
  const { a, b, fence, doc } = await agreed(t, false);
  handIn(a.c, [{ id: PELT, n: 2 }]); // an NPC took three
  await fence(a.c);
  b.c.sendEvent('TradeConfirm', {});
  await fence(b.c);
  const da = await doc(a.charId), db = await doc(b.charId);
  assert.deepEqual([count(da['inventory'], PELT), count(db['inventory'], PELT)], [2, 0], 'pelts');
  assert.deepEqual([count(da['inventory'], GOLD), count(db['inventory'], GOLD)], [0, 100], 'gold');
  assert.equal(stage(da, 'q_pelts'), 100);
});

test('the trade goes through in the moment of the hand-in: it is undone, the stage stays, nothing is made or lost', async (t) => {
  const { a, b, fence, doc } = await agreed(t, true);
  const apply = (await a.c.waitEvent('TradeApply')).value as Body;
  handIn(a.c, [{ id: PELT, n: 2 }]); // sent before their game heard of the swap
  a.c.sendEvent('TradeApplied', { id: apply['id'], short: [{ id: PELT, n: 3 }] } as never); // two were there to give
  b.c.sendEvent('TradeApplied', { id: apply['id'] } as never);
  await fence(a.c); await fence(b.c);
  const da = await doc(a.charId), db = await doc(b.charId);
  assert.equal(count(da['inventory'], PELT) + count(db['inventory'], PELT), 2, 'the three handed in are in no pack');
  assert.equal(count(da['inventory'], GOLD) + count(db['inventory'], GOLD), 100, 'the gold is there once');
  assert.equal(count(db['inventory'], GOLD), 100, 'its owner has it: they did not get what they paid for');
  assert.equal(stage(da, 'q_pelts'), 100, 'the hand-in stands');
});

test('and the connection goes as well: the stage stays, the gold is there once', async (t) => {
  const { a, b, fence, doc, relog } = await agreed(t, true);
  await a.c.waitEvent('TradeApply');
  a.c.sendEvent('JournalEntry', { questId: 'q_pelts', index: 100 });
  const rec = await relog(a);
  await fence(b.c);
  const db = await doc(b.charId);
  assert.equal(stage(rec, 'q_pelts'), 100);
  assert.equal(count(rec['inventory'], GOLD) + count(db['inventory'], GOLD), 100, 'the gold is there once');
  assert.equal(count(rec['inventory'], PELT) + count(db['inventory'], PELT), 5, 'never more pelts than there were');
});
