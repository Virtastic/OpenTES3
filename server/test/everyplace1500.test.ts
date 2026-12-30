// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1500: WHATEVER THE LINE DOES, THERE IS AS MUCH OF EVERYTHING AS BEFORE (everyplace.ts).
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { contentRef, settle } from './partygroup';
import { AMULET, CHESTS, GOLD, HOUSE, LOOSE, RING, SHIELD, everywhere, kill, play, start, sum, type Mover } from './everyplace';
import { GROUP_CELL } from './partygroup';

const IDS = [RING, GOLD, SHIELD];
const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }, { id: SHIELD, n: 1 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
const dice = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
/** OMW_FIRST=report: a page that reports a gain before the take it tells of, as they did about every second time (finding 1890). */
const FIRST = process.env.OMW_FIRST === 'report';
const RULES = { warmMoves: process.env.OMW_OLD?.includes('warm') !== true, opFirst: process.env.OMW_OLD?.includes('order') !== true };

/** One thing done at random, among those the page sees as possible. */
async function act(m: Mover, rnd: () => number, st: { quest: boolean; gifts?: boolean }): Promise<string> {
  const pick = <T>(a: T[]): T => a[Math.floor(rnd() * a.length)]!;
  const here = CHESTS.filter(([, c]) => c === m.cell).map(([i]) => i), some = (n: number): number => Math.min(n, 1 + Math.floor(rnd() * 3));
  const can: [string, () => Promise<void>][] = [];
  for (const id of IDS) {
    if (m.have(id) > 0) { const n = some(m.have(id)); can.push([`drop ${n} ${id}`, () => m.drop(id, n)]); for (const i of here) can.push([`put ${n} ${id} into ${i}`, () => m.put(i, id, n)]); }
    for (const i of here) { const b = m.chests.get(i)!.get(id) ?? 0; if (b > 0) { const n = some(b), o = Math.floor(rnd() * 3); can.push([`take ${n} ${id} from ${i} (${o})`, () => m.take(i, id, n, o)], [`take ${n} ${id} from ${i} (${o})`, () => m.take(i, id, n, o)]); } }
  }
  for (const [net, [id, n, cell]] of m.floor) if (cell === m.cell) can.push([`pick up ${n} ${id}`, () => m.pick({ net })], [`pick up ${n} ${id}`, () => m.pick({ net })]);
  for (const i of m.loose) if ((i === 4711) === (m.cell === GROUP_CELL)) can.push([`pick up the loose ${i}`, () => m.pick({ loose: i })]);
  can.push(['go through the door', () => m.go(m.cell === GROUP_CELL ? HOUSE : GROUP_CELL)]);
  if (st.gifts) for (const id of [RING, GOLD]) can.push([`a gift: ${id}`, () => m.gift(id, 1)]); // (would move every seed)
  if (!st.quest) can.push(['quest', async () => { st.quest = true; await m.quest(); }]);
  const [what, f] = pick(can);
  await f();
  if (process.env.OMW_ALL) { // to look at one run closely
    const id = process.env.OMW_ALL, p = m.w.server.roster.inWorld().find((x) => x.name === m.name), show = (x?: Map<string, unknown>): string => JSON.stringify(x?.get(id) ?? 0);
    console.log('STEP', what, 'left', m.left, 'page', m.have(id), JSON.stringify((await everywhere(m, [id]))[id]), 'moved', m.rec()?.invSrv?.join(), 'reported', show(p?.pendingAcquired), 'credited', show(p?.serverCredited), 'ahead', show(p?.declaredAhead), 'paid', show(p?.paidAhead), 'flying', show(p?.takesInFlight), 'held', show(p?.invHeld), 'taken', (await m.taken()).join(), 'open', JSON.stringify(m.rec()?.openTakes ?? null));
  }
  return what;
}

/** [what happens, the thing counted, how many there are of it with all of it done, the acts]. */
const CASES: [string, string, number, string][] = [
  ['a coin out of a chest and two laid down at once, the page closed', GOLD, 200, 'left 4; take gold_001 1; drop gold_001 2; lose; back new; declare'],
  ['the same, and the page comes back as it was', GOLD, 200, 'left 4; take gold_001 1; drop gold_001 2; lose; back token; declare'],
  ['taken and put back on a dead line, cut again at once', GOLD, 200, 'left 0; take gold_001 3; put gold_001 3; lose; back token; lose; back token; declare'],
  ['the same, and then a new page', GOLD, 200, 'left 0; take gold_001 3; put gold_001 3; lose; back token; lose; back new; declare'],
  ['a reward, and as much out of a chest', GOLD, 220, 'quest; declare; left 1; take gold_001 3; lose; back new; declare'],
  ['a ring off the ground, and one out of a chest', RING, 8, 'loose 4711; left 1; take ring_test_a 1; lose; back new; declare'],
  ['a ring off the ground nobody heard of, and one as a reward', RING, 9, 'left 3; loose 4711; quest; lose; back token; declare'],
  ['a ring off the ground nobody heard of, and three of their own from the floor', RING, 8, 'drop ring_test_a 2; left 2; loose 4711; pickup; lose; back login; declare'],
  ['a reward on a dead line, the server killed, the line gone once more', RING, 9, 'left 0; quest; kill; back token; lose; back token; declare'],
  ['the same, then a new page', RING, 9, 'left 0; quest; kill; back token; lose; back new; declare'],
  ['the same, two new pages', RING, 9, 'left 0; quest; kill; back new; lose; back token; declare'],
  ['a ring off the ground nobody heard of, a reward, the server killed', RING, 9, 'left 1; loose 4711; quest; kill; back token; declare'],
  ['the same, and the line gone once more', RING, 9, 'left 1; loose 4711; quest; kill; back token; lose; back token; declare'],
  ['the same, and then a new page', RING, 9, 'left 1; loose 4711; quest; kill; back new; lose; back new; declare'],
  ['a ring off the ground nobody heard of, the line gone, the server killed right after', RING, 8, 'left 1; loose 4711; lose; kill; back token; declare'],
  ['the same, killed twice', RING, 8, 'left 1; loose 4711; kill; back token; go house; put ring_test_a 1 302; kill; back token; declare'],
  ['a pile of their own picked up, the answer unheard, and one more coin dropped', GOLD, 200, 'drop gold_001 3; left 2; pickup; drop gold_001 1; lose; back token; declare'],
  ['a put that was refused, and then one taken', RING, 8, 'go house; left 0; go out; put ring_test_a 1; go house; lose; back token; declare; go out; left 4; take ring_test_a 1; lose; back new; declare'],
  ['a ring off the ground nobody heard of, then one out of a chest whose report comes after the line', RING, 8, 'left 2; loose 4711; take ring_test_a 1; lose; back login; declare'],
  ['a ring off the ground nobody heard of, then one out of a chest, the server killed', RING, 8, 'left 4; loose 4711; take ring_test_a 1; kill; back token; declare'],
  ['three coins picked up again, the answer unheard, and one out of a chest', GOLD, 200, 'drop gold_001 3; left 4; pickup; take gold_001 1; lose; back login; declare'],
  ['a coin out of a chest, told, and then a reward whose pack is not', GOLD, 220, 'take gold_001 1; left 3; quest; lose; back token; declare'],
  ['a pile picked up again, the answer unheard, the pack told, the server killed', GOLD, 200, 'drop gold_001 2; left 4; pickup; take ring_test_a 1; kill; back token; declare'],
  ['a pile picked up again, the answer unheard, one dropped, and a line gives another of which only the stage was heard', RING, 9, 'drop ring_test_a 1; left 4; pickup; drop ring_test_a 1; quest; lose; back token; declare'],
  ['the same, and a new page after it', RING, 9, 'drop ring_test_a 1; left 4; pickup; drop ring_test_a 1; quest; lose; back new; declare'],
  ['a ring picked up again and then its twin that lies in the world, both answers unheard, signed in anew', RING, 8, 'drop ring_test_a 1; left 4; pickup; drop gold_001 3; loose 4711; lose; back login; declare'],
  ['a ring picked up again and then its twin that lies in the world, both answers unheard, a new page', RING, 8, 'drop ring_test_a 1; left 4; pickup; drop gold_001 3; loose 4711; lose; back new; declare'],
  ['a ring picked up again and then its twin that lies in the world, both answers unheard, the server killed', RING, 8, 'drop ring_test_a 1; left 4; pickup; drop gold_001 3; loose 4711; kill; back token; declare'],
  ['a ring picked up again and then its twin that lies in the world, both answers unheard, the server killed, a new page', RING, 8, 'drop ring_test_a 1; left 4; pickup; drop gold_001 3; loose 4711; kill; back new; declare'],
  ['the same, and a new page', GOLD, 200, 'drop gold_001 2; left 4; pickup; take ring_test_a 1; kill; back new; declare'],
  ['a reward and three coins out of a chest on a dead line, and the line gone once more', GOLD, 220, 'take gold_001 2; left 1; quest; take gold_001 3; lose; back login; lose; back token; declare'],
  ['put away, a reward and one taken out again on a dead line, and the line gone once more', GOLD, 220, 'take gold_001 2; left 0; put gold_001 2; quest; take gold_001 1; lose; back token; lose; back token; declare'],
  ['two rings put away, then one and three taken on a dead line, the server killed, the line gone once more', RING, 8, 'left 2; put ring_test_a 2; take ring_test_a 1; take ring_test_a 3; kill; back token; lose; back token; declare'],
  ['taken in one place and put away in the next on a dead line, the server killed behind the first door: the take is refused, the put too', SHIELD, 1, 'put ebony_shield 1; declare; go house; lose; back token; go out; left 0; take ebony_shield 1; go house; put ebony_shield 1 302; kill; back token; declare'],
  ['a ring off the ground nobody heard of, out of the door, the line gone, the server killed later', RING, 8, 'go house; left 2; loose 4712; go out; lose; back token; declare; put gold_001 1; kill; back token; declare'],
  ['the same on the token', RING, 8, 'left 2; loose 4711; take ring_test_a 1; lose; back token; declare; lose; back token; declare'],
  ['taken, then laid in the chest unheard', RING, 8, 'take ring_test_a 2; left 0; put ring_test_a 1; lose; back token; declare'],
  ['taken, then dropped unheard', GOLD, 200, 'take gold_001 2; left 0; drop gold_001 3; lose; back token; declare'],
  ['a ring off the ground and another laid down in one moment, nothing of it heard', RING, 8, 'rush; loose 4711; drop ring_test_a 1; lose; back token; declare'],
  ['the same, signed in anew', RING, 8, 'rush; loose 4711; drop ring_test_a 1; lose; back login; declare'],
  ['the same, a new page', RING, 8, 'rush; loose 4711; drop ring_test_a 1; lose; back new; declare'],
  ['the same, another put away', RING, 8, 'rush; loose 4711; put ring_test_a 1; lose; back token; declare'],
  ['the same, both of the others laid down', RING, 8, 'rush; loose 4711; drop ring_test_a 2; lose; back token; declare'],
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
for (const buy of [true, false]) for (const heard of [2, 3, 4]) for (const end of ['lose; back new', 'lose; back login']) {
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
for (const buy of [true, false]) for (const end of ['lose; back new', 'lose; back login', 'lose; back token']) test(`1899: ${buy ? 'bought' : 'sold'}, the purse told, the pack not yet, ${end}`, async (t) => {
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
// OT3-2586: and the server killed there, which settles nothing. (Not told, the merchant's purse stands as it was: the price is the player's.)
for (const buy of [true, false]) for (const told of [false, true]) for (const end of ['kill; back new', 'kill; back token'])
  test(`1899: ${buy ? 'bought' : 'sold'}, the purse ${told ? 'told' : 'not told'}, the pack not, ${end}: the goods and the gold change hands together`, async (t) => {
    const { m, purse, deal } = await shop(t, 'Struck'), n = buy ? -30 : 30, declare = m.declare;
    (m.w.server.world as unknown as { talkingTo: () => boolean }).talkingTo = () => true;
    await play(t, m, 'declare');
    await m.w.server.flush();
    m.declare = () => {};
    deal(n);
    if (buy) await m.take(301, RING, 1); else await m.put(301, RING, 1);
    if (told) assert.equal(await purse(-n), true);
    m.declare = declare;
    await play(t, m, end);
    const at = (await everywhere(m, [RING, GOLD])), page = [m.have(RING), m.have(GOLD)];
    await play(t, m, 'declare; lose; back new');
    m.c.close();
    const want = buy ? [4, 70] : [2, 130];
    assert.deepEqual([at[RING]!['pack'], at[GOLD]!['pack'], ...page, m.have(RING), m.have(GOLD)], [...want, ...want, ...want]);
  });
// Every way a session ends between the trade and the next pack: whoever settles it, the coins are booked once.
for (const buy of [true, false]) for (const told of [false, true]) for (const check of ['enforce', 'off'] as const)
  for (const end of ['lose; back new', 'stop; back new', 'back new', 'kill; back new', 'lose; back login']) {
    if (end === 'kill; back new' && check === 'enforce') continue; // above
    test(`1899: ${buy ? 'bought' : 'sold'}, merchantGoldCheck ${check}, the purse ${told ? 'told' : 'not told'}, the pack not, ${end}: booked once`, async (t) => {
      const { m, purse, deal } = await shop(t, 'Ender'), n = buy ? -30 : 30, declare = m.declare;
      const world = m.w.server.world as unknown as { talkingTo: () => boolean; goldCheck: string };
      world.talkingTo = () => true; world.goldCheck = check;
      await play(t, m, 'declare');
      m.declare = () => {};
      deal(n);
      if (buy) await m.take(301, RING, 1); else await m.put(301, RING, 1);
      if (told) assert.equal(await purse(-n), true);
      m.declare = declare;
      await play(t, m, end);
      const at = await everywhere(m, [RING, GOLD]);
      await play(t, m, 'declare; lose; back new');
      m.c.close();
      const want = buy ? [4, 70] : [2, 130];
      assert.deepEqual([at[RING]!['pack'], at[GOLD]!['pack'], m.have(RING), m.have(GOLD)], [...want, ...want]);
    });
  }
// The page's own "30 gained" did not get through, and it says it again to the server that has them from the row.
test('1899: sold, the server killed, the same page back with its report unheard, gone before its next pack: the price is booked once', async (t) => {
  const { m, deal } = await shop(t, 'Unheard'), declare = m.declare;
  await play(t, m, 'declare');
  await m.w.server.flush();
  m.declare = () => {};
  m.left = 2; // the window's word and the thing sold
  deal(30);
  await m.put(301, RING, 1);
  m.one('PlayerItemAcquired', { id: GOLD, n: 30 });
  await play(t, m, 'settle; kill; back token; lose; back new');
  m.declare = declare;
  const at = await everywhere(m, [GOLD]), page = m.have(GOLD);
  m.c.close();
  assert.deepEqual([at[GOLD]!['pack'], page], [130, 130]);
});
test('1899: sold for more than the thing can fetch, and the server killed: no more than it fetches', async (t) => {
  const { m, deal } = await shop(t, 'Dear');
  await play(t, m, 'declare');
  await m.w.server.flush();
  const declare = m.declare; m.declare = () => {};
  deal(5000);
  await m.put(301, RING, 1);
  m.declare = declare;
  await play(t, m, 'kill; back new');
  const gold = m.have(GOLD);
  m.c.close();
  assert.ok(gold > 100 && gold <= 200, `${gold}`); // the purse holds 100, the ring is worth 50
});
// The page's look at its pack reports the price as a gain, before or after the window's word; the pack itself is not told any more.
for (const told of [false, true]) for (const first of [false, true]) test(`1899: sold, the price reported ${first ? 'before' : 'after'} the trade, the purse ${told ? 'told' : 'not told'}, the pack not: the price is booked once`, async (t) => {
  const { m, row, purse, deal } = await shop(t, 'Teller'), declare = m.declare, report = (): void => m.one('PlayerItemAcquired', { id: GOLD, n: 30 });
  (m.w.server.world as unknown as { talkingTo: () => boolean }).talkingTo = () => true;
  await play(t, m, 'declare');
  m.declare = () => {};
  if (first) report();
  deal(30);
  if (!first) report();
  await m.put(301, RING, 1);
  if (told) assert.equal(await purse(-30), true);
  m.declare = declare;
  await play(t, m, 'lose; back new; declare');
  const all = await everywhere(m, [RING, GOLD]);
  m.c.close();
  assert.deepEqual([all[RING]!['pack'], all[GOLD]!['pack'], row.gold, m.have(RING), m.have(GOLD)], [2, 130, 70, 2, 130]);
});
// Opened in a second window: the sitting session is dropped by the new one, whose record is read in the same turn.
for (const buy of [true, false]) for (const told of [false, true]) test(`1899: ${buy ? 'bought' : 'sold'}, and taken over by another window, the purse ${told ? 'told' : 'not told'}`, async (t) => {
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
// Finding 2517: what a trader always has (arrows, potions, jerky) no take tells of, nor is a thing off his shelf on the record by its own: the page says the
// trade and its price, and shows the goods with its next pack.
type Row = { items: { id: string; n: number }[]; restock?: { id: string; n: number }[]; gold?: number };
async function always(t: TestContext, name: string) {
  const s = await shop(t, name), row = s.row as Row, { m } = s;
  row.items.push({ id: SHIELD, n: 5 }); row.restock = [{ id: SHIELD, n: 5 }];
  (m.w.server.world as unknown as { talkingTo: () => boolean }).talkingTo = () => true;
  await play(t, m, 'declare');
  await m.w.server.flush();
  const at = { ref: contentRef(301), cellKey: GROUP_CELL }, declare = m.declare;
  m.declare = () => {};
  /** Three of them for `gold`, with `more` bought and `gave` given in the same window. */
  const buys = (gold: number, more: { id: string; n: number }[] = [], gave: { id: string; n: number }[] = [], n = 3): void => {
    m.add(GOLD, gold); m.add(SHIELD, n);
    m.one('BarterDone', { ...at, got: [{ id: SHIELD, n }, ...more], gave, gold });
  };
  return { ...s, buys, told: () => { m.declare = declare; }, now: async () => { const all = await everywhere(m, [RING, GOLD, SHIELD]); return [all[SHIELD]!['pack'], all[GOLD]!['pack'], all[RING]!['pack'], m.have(SHIELD), m.have(GOLD), m.have(RING)]; } };
}
for (const end of ['lose; back new', 'lose; back login', 'lose; back token', 'stop; back new', 'back new'])
  test(`2517: bought of what he always has, the price told, the pack not, ${end}: paid for and there, once`, async (t) => {
    const { m, purse, buys, told, now } = await always(t, 'Stocker');
    buys(-80);
    assert.equal(await purse(80), true);
    told();
    await play(t, m, end);
    const at = await now();
    await play(t, m, 'declare; lose; back new');
    const then = await now();
    m.c.close();
    assert.deepEqual([at, then], [[4, 20, 3, 4, 20, 3], [4, 20, 3, 4, 20, 3]]);
  });
test('2517: the server killed there: neither the price nor the goods', async (t) => {
  const { m, purse, buys, told, now } = await always(t, 'Killed');
  buys(-80);
  assert.equal(await purse(80), true);
  told();
  await play(t, m, 'kill; back new');
  const at = await now();
  m.c.close();
  assert.deepEqual(at, [1, 100, 3, 1, 100, 3]);
});
test('2517: the page had told of the goods, its pack not: there once', async (t) => {
  const { m, purse, buys, told, now } = await always(t, 'Teller');
  buys(-80);
  m.one('PlayerItemAcquired', { id: SHIELD, n: 3 });
  assert.equal(await purse(80), true);
  told();
  await play(t, m, 'lose; back new');
  const at = await now();
  m.c.close();
  assert.deepEqual(at, [4, 20, 3, 4, 20, 3]);
});
for (const purseTold of [true, false]) for (const end of ['lose; back new', 'lose; back token', 'kill; back new']) test(`2517: the page told of the goods before the trade, the purse ${purseTold ? 'told' : 'not told'}, ${end}: there once, and paid`, async (t) => {
  const { m, purse, buys, told, now } = await always(t, 'Sooner');
  m.one('PlayerItemAcquired', { id: SHIELD, n: 3 });
  buys(-80);
  if (purseTold) assert.equal(await purse(80), true);
  else { await m.answers(); await m.w.server.flush(); } // (the record is written every few seconds)
  told();
  await play(t, m, end);
  if (!purseTold && end.endsWith('token')) assert.equal(await purse(80), true); // (that page says the rest)
  const at = await now();
  m.c.close();
  assert.deepEqual(at, [4, 20, 3, 4, 20, 3]);
});
test('2517: one kind told of before the trade, the other not at all, the server killed: never goods without their price', async (t) => {
  const { m, purse, buys, told, now, row } = await always(t, 'Halves');
  (row as Row).restock!.push({ id: AMULET, n: 5 }); (row as Row).items.push({ id: AMULET, n: 5 });
  m.one('PlayerItemAcquired', { id: SHIELD, n: 3 });
  buys(-80, [{ id: AMULET, n: 1 }]);
  assert.equal(await purse(80), true);
  told();
  await play(t, m, 'kill; back new');
  const at = await now();
  m.c.close();
  assert.deepEqual(at.slice(0, 2), [4, 20]);
});
for (const purseTold of [true, false]) test(`2517: goods given in exchange that never arrived, the purse ${purseTold ? 'told' : 'not told'}: nothing is booked for them`, async (t) => {
  const { m, purse, buys, told, now } = await always(t, 'Giver');
  buys(-1, [], [{ id: RING, n: 2 }]);
  if (purseTold) assert.equal(await purse(1), true);
  else await m.answers();
  told();
  await play(t, m, 'lose; back new');
  const at = await now();
  m.c.close();
  assert.deepEqual(at.slice(0, 3), [1, 100, 3]);
});
test('2517: goods given in exchange that did arrive: what they paid for is there, once', async (t) => {
  const { m, purse, buys, told, now } = await always(t, 'Swapper');
  buys(-1, [], [{ id: RING, n: 2 }]);
  await m.put(301, RING, 2);
  assert.equal(await purse(1), true);
  told();
  await play(t, m, 'lose; back new');
  const at = await now();
  m.c.close();
  assert.deepEqual(at, [4, 99, 1, 4, 99, 1]);
});
test('2517: the purse gets less than the trade said: no goods for that', async (t) => {
  const { m, purse, buys, told, now } = await always(t, 'Haggler');
  buys(-80);
  assert.equal(await purse(1), true);
  told();
  await play(t, m, 'lose; back new');
  const at = await now();
  m.c.close();
  assert.equal(at[0], 1);
});
for (const said of [true, false]) test(`2517: with a one-off in the same window, the purse ${said ? 'told' : 'not told'}: both are there, once`, async (t) => {
  const { m, purse, buys, told, now } = await always(t, 'Mixer');
  buys(-100, [{ id: RING, n: 1 }]);
  await m.take(301, RING, 1);
  if (said) assert.equal(await purse(100), true);
  told();
  await play(t, m, 'lose; back new');
  const at = await now();
  m.c.close();
  assert.deepEqual(at, [4, 0, 4, 4, 0, 4]);
});
test('2517: some of them came by a take of their own, heard before the trade: not a second time', async (t) => {
  const { m, purse, buys, told, now } = await always(t, 'Early');
  await m.take(301, SHIELD, 3);
  m.add(SHIELD, -3); // (buys puts them in)
  buys(-80);
  assert.equal(await purse(80), true);
  told();
  await play(t, m, 'lose; back new');
  const at = await now();
  m.c.close();
  assert.deepEqual(at, [4, 20, 3, 4, 20, 3]);
});
test('2517: more than he always has, or for next to nothing: neither goods nor price', async (t) => {
  for (const [n, gold] of [[6, -90], [3, -1]] as const) {
    const { m, purse, buys, told, now } = await always(t, `Claimer${n}`);
    buys(gold, [], [], n);
    assert.equal(await purse(-gold), true);
    told();
    await play(t, m, 'lose; back new');
    const at = await now();
    m.c.close();
    assert.deepEqual(at.slice(0, 2), [1, 100], `${n} for ${-gold}`);
  }
});
test('2517: bought off his shelf: paid for and there, once', async (t) => {
  const { m, purse, buys, told, now, row } = await always(t, 'Shelf');
  (row as Row).items.pop(); delete (row as Row).restock;
  buys(-40, [], [], 1);
  m.one('ObjectTakeRequest', { opId: 900, ref: contentRef(LOOSE[0]![0]), cellKey: GROUP_CELL, itemId: SHIELD, n: 1, native: true });
  assert.equal(await purse(40), true);
  told();
  await play(t, m, 'lose; back new');
  const at = await now();
  m.c.close();
  assert.deepEqual(at, [2, 60, 3, 2, 60, 3]);
});
// The other way round: what the page has told already is not booked a second time.
for (const buy of [true, false]) test(`1899: ${buy ? 'bought' : 'sold'}, the pack told just before the trade itself: the gold moves once`, async (t) => {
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
// Finding 1960: [economy] restockingStays. The page is gone, or the server, in the second of the purchase: who has the ring has paid
// for it, and the shelf has as many as before. (Killed before the take was heard, the word is lost and the shelf is short until the day's restock.)
for (const heard of [undefined, 1, 2]) for (const end of ['lose; back new', 'lose; back login', 'lose; back token', 'stop; back new', 'kill; back new', 'kill; back token']) {
  if (heard && /^stop/.test(end) || heard === 1 && /^kill/.test(end)) continue;
  test(`1960: bought from what he always has, ${heard ? `${heard} of its messages heard, ` : ''}${end}`, async (t) => {
    const { m, row, deal } = await shop(t, 'Keeper'), always = row as unknown as { restock: { id: string; n: number }[]; items: { id: string; n: number }[] };
    (m.w.server.world as unknown as { restockingStays: boolean }).restockingStays = true;
    always.restock = [{ id: RING, n: 1 }];
    const onShelf = async (): Promise<number> => (await everywhere(m, [RING]))[RING]!['chest 301']!;
    assert.equal(await onShelf(), 1);
    await play(t, m, 'declare');
    await m.w.server.flush();
    if (heard) m.left = heard;
    deal(-30);
    await m.take(301, RING, 1);
    if (heard && end.startsWith('kill')) { await settle(100); await m.w.server.flush(); } // killed once it is on disk: a moment earlier nothing was bought, nothing paid
    await play(t, m, `${end}; declare`);
    const all = await everywhere(m, [RING, GOLD]), got = heard !== 1 || !end.endsWith('new');
    m.c.close();
    assert.deepEqual([all[RING]!['pack'], all[GOLD]!['pack'], m.have(RING), m.have(GOLD), await onShelf()], got ? [4, 70, 4, 70, 1] : [3, 100, 3, 100, 1]);
  });
}
// Finding 2981 (OT3-3841): of the trade only its first message came through, the page that made it is back on its token and says the rest, and then it is gone
// for good, before or after its first pack there, with its purse op heard or not.
for (const buy of [true, false]) for (const op of [true, false]) for (const pack of ['no pack', 'the pack before the rest', 'the pack before the purse', 'the pack last'] as const) for (const end of ['lose; back new', 'lose; back login', 'kill; back new'])
  test(`2981: ${buy ? 'bought' : 'sold'}, cut off, back and said again, the purse ${op ? 'told' : 'not told'}, ${pack}, then ${end}: booked once`, async (t) => {
    const { m, notes, purse, deal } = await shop(t, 'Again'), n = buy ? -30 : 30, tell = m.declare;
    await play(t, m, 'declare');
    m.declare = () => {};
    m.left = 1;
    deal(n);
    if (buy) await m.take(301, RING, 1); else await m.put(301, RING, 1);
    const rest = pack === 'the pack before the rest' ? m.queue.splice(1) : []; // (the page's first look at its pack goes out before them)
    await play(t, m, 'lose; back token');
    if (rest.length) { tell.call(m); for (const e of rest) { m.queue.push(e); m.c.sendEvent(e.name, e.body as never); } }
    await m.answers();
    if (pack === 'the pack before the purse') tell.call(m);
    if (op) assert.equal(await purse(-n), true);
    if (pack === 'the pack last') tell.call(m);
    await m.answers();
    if (end.startsWith('kill')) await m.w.server.flush();
    m.declare = tell;
    await play(t, m, end);
    const at = await everywhere(m, [RING, GOLD]);
    await play(t, m, 'declare; lose; back new');
    m.c.close();
    const want = buy ? [4, 70] : [2, 130];
    assert.deepEqual([at[RING]!['pack'], at[GOLD]!['pack'], m.have(RING), m.have(GOLD)], [...want, ...want], m.log.join('; '));
    assert.deepEqual(notes, []);
  });
test('2981: cut off twice: the second page of the same game says the rest, and its goods and price are booked once', async (t) => {
  const { m, purse, deal } = await shop(t, 'Twice'), tell = m.declare;
  await play(t, m, 'declare');
  m.declare = () => {};
  m.left = 1;
  deal(-30);
  await m.take(301, RING, 1);
  const rest = m.queue.splice(1);
  await play(t, m, 'lose; back token; lose');
  m.queue.push(...rest);
  await play(t, m, 'back token');
  assert.equal(await purse(30), true);
  m.declare = tell;
  await play(t, m, 'lose; back new');
  const at = await everywhere(m, [RING, GOLD]);
  m.c.close();
  assert.deepEqual([at[RING]!['pack'], at[GOLD]!['pack'], m.have(RING), m.have(GOLD)], [4, 70, 4, 70]);
});
test('2981: cut off, and a new page trades on: the old trade is nobody\'s', async (t) => {
  const { m, deal } = await shop(t, 'Fresh'), tell = m.declare;
  await play(t, m, 'declare');
  m.left = 1;
  deal(-30);
  await m.take(301, RING, 1);
  await play(t, m, 'lose; back new; declare');
  m.declare = () => {};
  m.one('PlayerItemAcquired', { id: RING, n: 1 }); m.add(RING, 1);
  await m.put(301, RING, 1);
  await m.answers();
  m.declare = tell;
  await play(t, m, 'lose; back new');
  const gold = (await everywhere(m, [GOLD]))[GOLD]!['pack'];
  m.c.close();
  assert.equal(gold, 100);
});
for (const end of ['lose; back new', 'kill; back new', 'kill; back token']) for (const op of [true, false])
  test(`2981: bought of what he always has, the page has told of the goods and not of its pack, the purse ${op ? 'told' : 'not told'}, ${end}: there and paid for`, async (t) => {
    const { m, purse, buys, told, now } = await always(t, 'Reporter');
    buys(-80);
    m.one('PlayerItemAcquired', { id: SHIELD, n: 3 });
    if (op) assert.equal(await purse(80), true);
    await m.answers();
    await m.w.server.flush();
    told();
    await play(t, m, end);
    const at = await now();
    m.c.close();
    assert.deepEqual(at, [4, 20, 3, 4, 20, 3]);
  });
for (const op of [true, false]) test(`2981: bought of what he always has, cut off, back and the purse ${op ? 'told' : 'not told'}, then gone: ${op ? 'there and paid for' : 'neither'}`, async (t) => {
  const { m, purse, buys, told, now } = await always(t, 'Shelves');
  m.left = 1;
  buys(-80);
  await play(t, m, 'lose; back token');
  if (op) assert.equal(await purse(80), true);
  told();
  await play(t, m, 'lose; back new');
  const at = await now();
  m.c.close();
  assert.deepEqual(at, op ? [4, 20, 3, 4, 20, 3] : [1, 100, 3, 1, 100, 3]);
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

// The page looks at its pack a moment after the pickup: all of it dropped by then, it has no gain to report.
for (const overtaken of [true, false]) test(`1500: a dropped ring picked up and all three dropped at once, ${overtaken ? 'the pack told ahead of the drop' : 'the drop first'}, the session ends: as many as before`, async (t) => {
  const m = await start(t, 'Mover', RULES, BEFORE), tell = m.declare;
  await play(t, m, `take ${RING} 1; drop ${RING} 1; declare`);
  const n = sum((await everywhere(m, [RING]))[RING]!), net = [...m.floor.keys()][0]!;
  m.c.sendEvent('ObjectTakeRequest', { opId: 901, cellKey: GROUP_CELL, itemId: RING, n: 1, net } as never);
  await m.c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === 901, 3000);
  m.floor.clear(); m.add(RING, 1);
  if (overtaken) { const all = m.have(RING); m.add(RING, -all); m.declare(); m.add(RING, all); m.declare = () => {}; }
  await m.drop(RING, m.have(RING));
  m.declare = tell;
  await play(t, m, 'lose; back new; declare');
  const at = (await everywhere(m, [RING]))[RING]!;
  m.c.close();
  assert.deepEqual([at['pack'], sum(at), m.have(RING)], [0, n, 0], JSON.stringify(at));
});

test('1500: a pickup undone at a login after a crash, and said again at once, is taken, its cell not loaded yet', async (t) => {
  const m = await start(t, 'Early', RULES, BEFORE), cell = 'balmora, guild of mages';
  const world = m.w.server.world as unknown as { takeAt(c: string, cell: string, ref: string): { undo(): void; redo(): void };
    cells: { get(k: string): Promise<{ taken?: Record<string, string[]> }>; getCached(k: string): unknown } };
  assert.equal(world.cells.getCached(cell), undefined);
  const it = world.takeAt(m.charId, cell, 'c:4713:1');
  it.undo(); it.redo();
  await settle(20);
  assert.deepEqual((await world.cells.get(cell)).taken?.['c:4713:1'], [m.charId]);
  it.undo();
  await settle(20);
  assert.equal((await world.cells.get(cell)).taken?.['c:4713:1'], undefined);
  m.c.close();
});

// Seeds and length by hand: OMW_SEED, OMW_RUNS, OMW_STEPS; OMW_ALL=<id> tells of one id after every act.
const RUNS = Number(process.env.OMW_RUNS ?? 4), SEED = Number(process.env.OMW_SEED ?? 1), STEPS = Number(process.env.OMW_STEPS ?? 6);
// Finding 2164: with gifts of the server's among it; these four lost one.
const GIFTS = process.env.OMW_SEED || process.env.OMW_RUNS ? [] : [9108, 9112, 9119, 9127];
for (const [run, seed] of [...Array.from({ length: RUNS }, (_, i) => SEED + i), ...GIFTS].entries()) test(`1500: a line that dies anywhere, run ${seed}`, async (t) => {
  const rnd = dice(seed * 7919), st = { quest: false, gifts: run >= RUNS || Boolean(process.env.OMW_GIFTS) };
  const m = await start(t, `Mover${run}`, FIRST ? { ...RULES, opFirst: false } : RULES, BEFORE);
  const given = (id: string): number => m.gifts.get(id) ?? 0;
  const want = async (): Promise<Record<string, number>> => ({ [RING]: 6 + (await m.taken()).length + (st.quest ? 1 : 0) + given(RING), [GOLD]: 200 + (st.quest ? 20 : 0) + given(GOLD), [SHIELD]: 1 });
  const wrong: string[] = [], said: string[] = [];
  for (let i = 0; i < STEPS && !wrong.length; i++) {
    const from = said.length;
    for (let k = Math.floor(rnd() * 3); k > 0; k--) said.push(await act(m, rnd, st));
    m.left = Math.floor(rnd() * 5); // so many more messages get through
    for (let k = 1 + Math.floor(rnd() * 3); k > 0; k--) said.push(`~${m.left <= 0 ? 'unheard' : m.left}~ ${await act(m, rnd, st)}`);
    const how = process.env.OMW_HOW ? Number(process.env.OMW_HOW) : Math.floor(rnd() * 5);
    if (how === 3) { await kill(t, m); m.token = undefined; } else await m.lose();
    await m.back(how === 2 || (how === 3 && rnd() < 0.5), how !== 1);
    said.push(`== back: ${['on the token', 'signed in anew', 'a new page', 'the server was killed', 'on the token'][how]}`);
    if (rnd() < 0.3) { await m.lose(); await m.back(rnd() < 0.5); said.push('== and once more'); }
    if (process.env.OMW_ALL) console.log('STEP back, taken', (await m.taken()).join(), 'page', m.have(process.env.OMW_ALL), 'queue', m.queue.length);
    m.declare(); await m.answers(); await settle(20); await m.answers();
    const at = await everywhere(m, IDS);
    for (const [c] of CHESTS) { const b = m.chests.get(c)!; b.clear(); for (const id of IDS) if (at[id]![`chest ${c}`]) b.set(id, at[id]![`chest ${c}`]!); }
    for (const id of IDS) {
      const have = sum(at[id]!), should = (await want())[id]!;
      if (have !== should) wrong.push(`${id}: ${have} of ${should} (${JSON.stringify(at[id])}, the page ${m.have(id)}) after\n    ${said.slice(process.env.OMW_ALL ? 0 : from).join('\n    ')}\n    ${m.log.slice(-4).join('; ')}`);
      else if (m.have(id) !== at[id]!['pack']) wrong.push(`${id}: the page has ${m.have(id)}, the record ${at[id]!['pack']} after ${said.slice(from).join(' | ')}`);
    }
  }
  m.c.close();
  assert.deepEqual(wrong, []);
});
