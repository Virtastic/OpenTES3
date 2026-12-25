// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1500: WHATEVER THE LINE DOES, THERE IS AS MUCH OF EVERYTHING AS BEFORE (everyplace.ts).
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { contentRef, settle } from './partygroup';
import { GOLD, LOOSE, RING, SHIELD, everywhere, play, start, sum } from './everyplace';
import { GROUP_CELL } from './partygroup';

const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }, { id: SHIELD, n: 1 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
const RULES = { warmMoves: process.env.OMW_OLD?.includes('warm') !== true, opFirst: process.env.OMW_OLD?.includes('order') !== true };

/** [what happens, the thing counted, how many there are of it with all of it done, the acts]. */
const CASES: [string, string, number, string][] = [
  ['1501: taken on a dead line, and out of the door', SHIELD, 1, 'put ebony_shield 1; declare; left 0; take ebony_shield 1; go house; lose; back token; declare'],
  ['1501: the same, signed in anew', GOLD, 200, 'left 0; take gold_001 2; go house; lose; back login; declare'],
  ['1501: put away on a dead line, and out of the door', SHIELD, 1, 'left 0; put ebony_shield 1; go house; lose; back token; declare'],
  ['1501: taken, then put away on a dead line, and out of the door', RING, 8, 'take ring_test_a 1; left 0; put ring_test_a 1; go house; lose; back token; declare'],
  ['1501: taken, then put away on a dead line, and a new page', RING, 8, 'take ring_test_a 1; left 0; put ring_test_a 1; go house; lose; back new; declare'],
  ['1501: finding 405: a reward put away, the tab killed with both in its tail', RING, 9, 'left 0; quest; put ring_test_a 1; lose; back new; declare'],
  ['1501: finding 405: one put away before the reward, the tab killed', GOLD, 220, 'left 0; put gold_001 5; quest; lose; back new; declare'],
  ['1501: finding 405: the put was heard, its answer not, the tab killed', RING, 9, 'left 1; put ring_test_a 1; quest; lose; back new; declare; lose; back login; declare'],
  ['1501: finding 405: a reward dropped, the tab killed', GOLD, 220, 'left 0; quest; drop gold_001 4; lose; back new; declare; kill; back token; declare'],
  ['1501: dropped on a dead line, and out of the door', SHIELD, 1, 'left 0; drop ebony_shield 1; go house; lose; back token; declare'],
  ['1501: in a house between two doors', GOLD, 200, 'left 0; go house; take gold_001 2 302; put gold_001 1 302; go out; lose; back token; declare'],
  ['1501: in a house between two doors, taken and put away again, no other in the pack', SHIELD, 1, 'go house; put ebony_shield 1 302; declare; go out; declare; left 0; go house; take ebony_shield 1 302; put ebony_shield 1 302; go out; lose; back token; declare'],
  ['1501: in a house between two doors, taken and dropped', SHIELD, 1, 'go house; put ebony_shield 1 302; declare; go out; declare; left 0; go house; take ebony_shield 1 302; drop ebony_shield 1; go out; lose; back token; declare'],
];
for (const [what, id, n, acts] of CASES) test(`1500: ${what}`, async (t) => {
  const m = await start(t, 'Mover', RULES, BEFORE);
  await play(t, m, acts);
  const at = (await everywhere(m, [id]))[id]!;
  if (id === RING) at['where the game put it'] = LOOSE.length - (await m.taken()).length;
  m.c.close();
  assert.equal(sum(at), n, `${JSON.stringify(at)}, the page has ${m.have(id)}; ${m.log.join('; ')}`);
  assert.equal(m.have(id), at['pack'], 'the page and the record');
});

/** A merchant with 100 gold and rings at 50 (the chest 301), and somebody who bought or sold one while the line was dead. */
async function shop(t: TestContext, name: string) {
  const m = await start(t, name, RULES, BEFORE), notes: string[] = [];
  const world = m.w.server.world as unknown as { setModerationNote(f: (a: string, kind: string) => void): void; itemValue: (id: string) => number;
    cells: { get(k: string): Promise<{ containers: Record<string, { gold?: number }> }> } };
  world.setModerationNote((_a, kind) => { notes.push(kind); });
  world.itemValue = (id) => id === GOLD ? 1 : 50;
  const row = (await world.cells.get(GROUP_CELL)).containers['c:301:1']!, at = { ref: contentRef(301), cellKey: GROUP_CELL };
  row.gold = 100;
  await play(t, m, 'take ring_test_a 1');
  const purse = async (goldDelta: number): Promise<boolean> => {
    m.one('ContainerOpRequest', { ...at, opId: 99, op: 'gold', goldDelta });
    return ((await m.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 99, 3000)).value as { ok: boolean }).ok;
  };
  /** The window closes: what changed hands and the price. */
  const deal = (gold: number): void => {
    const it = [{ id: RING, n: 1 }];
    m.add(GOLD, gold);
    m.one('BarterDone', { ...at, got: gold < 0 ? it : [], gave: gold < 0 ? [] : it, gold });
  };
  return { m, notes, row, purse, deal };
}
for (const door of ['', 'go house; ']) for (const gold of [-30, 30]) {
  test(`1501: ${gold < 0 ? 'bought' : 'sold'} on a dead line${door && ', and out of the door'}: the purse has it, and no mark against the player`, async (t) => {
    const { m, notes, row, purse, deal } = await shop(t, 'Trader');
    m.left = 0;
    deal(gold);
    if (gold < 0) await m.take(301, RING, 1); else await m.put(301, RING, 1);
    await play(t, m, `${door}lose; back token`);
    // The page keeps its takes and puts: their answers settle the trade, and the purse is told.
    assert.equal(await purse(-gold), true);
    assert.equal(row.gold, 100 - gold);
    assert.deepEqual(notes, []);
    await play(t, m, 'declare');
    const all = await everywhere(m, [RING, GOLD]);
    assert.deepEqual([all[RING]!['pack'], all[RING]!['chest 301'], all[GOLD]!['pack'], m.have(GOLD)], [gold < 0 ? 4 : 2, gold < 0 ? 0 : 2, 100 + gold, 100 + gold]);
    m.c.close();
  });
}
// The page's purse op waits for the answers, so a session cut here never sends it: finding 040 settles the purse.
for (const buy of [true]) for (const heard of [2, 3, 4]) for (const end of ['lose; back new', 'lose; back login']) {
  if (!buy && heard === 4) continue; // a sale is three messages, not four
  test(`1899: ${buy ? 'bought' : 'sold'}, ${heard} of its messages heard, ${end}: the goods and the gold change hands together`, async (t) => {
    const { m, row, deal } = await shop(t, 'Cutter');
    await play(t, m, 'declare');
    m.left = heard;
    deal(buy ? -30 : 30);
    if (buy) await m.take(301, RING, 1); else await m.put(301, RING, 1);
    await play(t, m, `${end}; declare`);
    const all = await everywhere(m, [RING, GOLD]);
    m.c.close();
    const got = [all[RING]!['pack'], all[RING]!['chest 301'], all[GOLD]!['pack'], row.gold, m.have(RING), m.have(GOLD)];
    assert.deepEqual(got, buy ? [4, 0, 70, 130, 4, 70] : [2, 2, 130, 70, 2, 130]);
  });
}
// On a quick line the purse op is there before the page's next look at its pack.
for (const buy of [true]) for (const end of ['lose; back new', 'lose; back login', 'lose; back token']) test(`1899: ${buy ? 'bought' : 'sold'}, the purse told, the pack not yet, ${end}`, async (t) => {
  const { m, row, purse, deal } = await shop(t, 'Quick'), n = buy ? -30 : 30, declare = m.declare;
  (m.w.server.world as unknown as { talkingTo: () => boolean }).talkingTo = () => true; // the conversation the window belongs to
  await play(t, m, 'declare');
  m.declare = () => {};
  deal(n);
  if (buy) await m.take(301, RING, 1); else await m.put(301, RING, 1);
  assert.equal(await purse(-n), true);
  m.declare = declare;
  await play(t, m, `${end}; declare`);
  const all = await everywhere(m, [RING, GOLD]);
  m.c.close();
  assert.deepEqual([all[RING]!['pack'], all[GOLD]!['pack'], row.gold, m.have(RING), m.have(GOLD)], buy ? [4, 70, 130, 4, 70] : [2, 130, 70, 2, 130]);
});
// Opened in a second window: the sitting session is dropped by the new one, whose record is read in the same turn.
for (const buy of [true]) for (const told of [false, true]) test(`1899: ${buy ? 'bought' : 'sold'}, and taken over by another window, the purse ${told ? 'told' : 'not told'}`, async (t) => {
  const { m, row, purse, deal } = await shop(t, 'Taker'), n = buy ? -30 : 30, declare = m.declare;
  (m.w.server.world as unknown as { talkingTo: () => boolean }).talkingTo = () => true;
  await play(t, m, 'declare');
  m.declare = () => {};
  deal(n);
  if (buy) await m.take(301, RING, 1); else await m.put(301, RING, 1);
  if (told) assert.equal(await purse(-n), true);
  m.declare = declare;
  await play(t, m, 'back new; declare');
  const all = await everywhere(m, [RING, GOLD]);
  m.c.close();
  assert.deepEqual([all[RING]!['pack'], all[GOLD]!['pack'], row.gold, m.have(RING), m.have(GOLD)], buy ? [4, 70, 130, 4, 70] : [2, 130, 70, 2, 130]);
});
// Of the trade only its first message came through: a page that is gone has bought nothing and paid nothing; one that comes back
// says the rest again, and its purse op is that trade's.
for (const buy of [true, false]) for (const end of ['lose; back new', 'lose; back login', 'lose; back token']) test(`1899: ${buy ? 'bought' : 'sold'}, the goods unheard, ${end}`, async (t) => {
  const { m, notes, row, purse, deal } = await shop(t, 'Early'), n = buy ? -30 : 30;
  await play(t, m, 'declare');
  m.left = 1;
  deal(n);
  if (buy) await m.take(301, RING, 1); else await m.put(301, RING, 1);
  await play(t, m, end);
  if (!end.endsWith('new')) assert.equal(await purse(-n), true);
  await play(t, m, 'declare');
  const all = await everywhere(m, [RING, GOLD]);
  m.c.close();
  const got = [all[RING]!['pack'], all[RING]!['chest 301'], all[GOLD]!['pack'], row.gold, m.have(RING), m.have(GOLD)];
  assert.deepEqual(got, end.endsWith('new') ? [3, 1, 100, 100, 3, 100] : buy ? [4, 0, 70, 130, 4, 70] : [2, 2, 130, 70, 2, 130]);
  assert.deepEqual(notes, []);
});
// The other way round: what the page has told already is not booked a second time.
for (const buy of [true]) test(`1899: ${buy ? 'bought' : 'sold'}, the pack told just before the trade itself: the gold moves once`, async (t) => {
  const { m, row, deal } = await shop(t, 'Early'), n = buy ? -30 : 30;
  await play(t, m, 'declare');
  m.add(GOLD, n); m.declare(); m.add(GOLD, -n); // the poll of the pack ran in the frame of the offer, before the window's own word
  m.left = 2;
  deal(n);
  if (buy) await m.take(301, RING, 1); else await m.put(301, RING, 1);
  await play(t, m, 'lose; back new; declare');
  const all = await everywhere(m, [RING, GOLD]);
  m.c.close();
  assert.deepEqual([all[RING]!['pack'], all[GOLD]!['pack'], row.gold, m.have(GOLD)], buy ? [4, 70, 130, 70] : [2, 130, 70, 130]);
});
test('1899: bought and told, then coins out of a chest: those stay', async (t) => {
  const { m, row, deal } = await shop(t, 'Later');
  await play(t, m, 'declare');
  m.left = 6; // the trade's four, then the take of the coins and its report; no pack after them
  deal(-30);
  await m.take(301, RING, 1);
  await m.take(301, GOLD, 20);
  await play(t, m, 'lose; back new; declare');
  const all = await everywhere(m, [RING, GOLD]);
  m.c.close();
  assert.deepEqual([all[RING]!['pack'], all[GOLD]!['pack'], row.gold, m.have(GOLD)], [4, 90, 130, 90]);
});
test('1501: finding 040 settles a trade whose goods were not heard, and the purse op said late pays nothing twice', async (t) => {
  const { m, notes, row, purse, deal } = await shop(t, 'Both');
  deal(-30);
  m.left = 0;
  await m.take(301, RING, 1);
  await play(t, m, 'lose; back token');
  assert.equal(await purse(30), true);
  assert.equal(row.gold, 130);
  assert.deepEqual(notes, []);
  m.c.close();
});
test('1501: a sale of nothing after a dead line is refused', async (t) => {
  const { m, row, purse } = await shop(t, 'Thief');
  await play(t, m, 'lose; back token');
  m.one('BarterDone', { ref: contentRef(301), cellKey: GROUP_CELL, got: [], gave: [{ id: RING, n: 1 }], gold: 90 });
  assert.equal(await purse(-90), false);
  assert.equal(row.gold, 100);
  m.c.close();
});
