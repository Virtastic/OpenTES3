// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: CAN A PAGE MISS A KILL ITS CHARACTER WAS CREDITED WITH? GetDeadCount and the Dead lines ask the page's own number, which the
// server sets (WorldKillCount: the whole number, never "one more"). Whoever is dead for a character has to be in that number, on the page
// and in the record, whatever happened in that second: else nobody is left to kill and the quest stands still.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle } from './questmpworld';

const [ONE, TWO] = [71, 72] as const, FAR = '60,60';
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

for (const kind of ['a copy of their own', 'one that stands for all'] as const) {
  const play = async (t: test.TestContext, names: string[], ids: [string, string] = ['wolf_a', 'wolf_b']) => {
    const w = await questWorld(t, { [ONE]: ids[0], [TWO]: ids[1] }, { storyKills: Object.fromEntries(ids.map((id) => [id, [{ quest: 'tq', index: 10 }]])),
      tables: kind === 'a copy of their own' ? { 'phase-refs.json': { [CELL]: { [`c:${ONE}:0`]: { id: ids[0], ops: ['enable'], stages: ['tq:5'] }, [`c:${TWO}:0`]: { id: ids[1], ops: ['enable'], stages: ['tq:5'] } } } } : {} });
    const who: Who[] = [];
    for (const n of names) who.push(await w.join(n));
    for (const p of who) w.server.roster.get(p.id)!.lastInputAt = Date.now(); // at the keyboard (OT3-90)
    for (const p of who) p.c.sendEvent('JournalEntry', { questId: 'tq', index: 5 }); // a friend who has not begun keeps his own (finding 1180)
    await settle(300);
    if (kind === 'a copy of their own') { // as the wolves of the Skaal village: hidden for everybody until one's own quest shows them
      const cells = (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells;
      (await cells.get(CELL)).enabled = { [K(ONE)]: false, [K(TWO)]: false };
      for (const p of who) for (const i of [ONE, TWO]) p.c.sendEvent('ObjectEnabled', { ref: R(i), cellKey: CELL, enabled: true, script: '@dialogue:giver' });
      await settle(500);
      await w.reread(); // the simulator holds them for their worlds
      for (const p of who) assert.equal(w.fact(p, TWO)?.t, 'enabled', p.name);
      assert.equal(w.server.world.refInBase(CELL, K(ONE)), false, 'in nobody else\'s world');
    }
    const falls = (i: number, by?: Who) => w.peer.sendEvent('ActorDeath', { ref: R(i), cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: i === ONE ? ids[0] : ids[1],
      ...(by ? { killerPlayerId: by.id, hitters: [by.id] } : {}) });
    const page = (p: Who, id: string) => (evs(p.c, 'WorldKillCount').filter((v) => v['refId'] === id).at(-1)?.['count'] as number | undefined) ?? 0;
    const kept = (p: Who, id: string) => w.server.playerStore.getCached(p.charId)?.kills?.[id] ?? 0;
    const dead = (p: Who, i: number) => w.fact(p, i)?.t === 'dead';
    /** [dead for them, on record, on the page] */
    const of = (p: Who, i: number) => [dead(p, i), kept(p, i === ONE ? ids[0] : ids[1]), page(p, i === ONE ? ids[0] : ids[1])];
    /** Out and in again: what the new page is told. */
    const again = async (p: Who) => { p.c.close(); await settle(400); return w.join(p.name, true); };
    return { ...w, who, falls, of, again };
  };

  test(`${kind}: two fall at once, by a guard: both count, now and after a login`, async (t) => {
    const w = await play(t, ['Ana']), a = w.who[0]!;
    w.falls(ONE); w.falls(TWO);
    await settle(500);
    assert.deepEqual([w.of(a, ONE), w.of(a, TWO)], [[true, 1, 1], [true, 1, 1]]);
    const b = await w.again(a);
    assert.deepEqual([w.of(b, ONE), w.of(b, TWO)], [[true, 1, 1], [true, 1, 1]], 'the next page is told both');
  });

  test(`${kind}: two of one name at once: two`, async (t) => {
    const w = await play(t, ['Ana'], ['wolf', 'wolf']), a = w.who[0]!;
    w.falls(ONE); w.falls(TWO, a);
    await settle(500);
    assert.deepEqual([w.of(a, ONE), w.of(a, TWO)], [[true, 2, 2], [true, 2, 2]]);
  });

  test(`${kind}: the character lies dead there: it counts; back at the temple: it neither counts nor is it dead for them`, async (t) => {
    const w = await play(t, ['Ana']), a = w.who[0]!;
    a.c.sendEvent('PlayerDeath', { n: 1 });
    await settle(50);
    w.falls(ONE);
    await settle(400);
    assert.deepEqual(w.of(a, ONE), [true, 1, 1]);
    a.c.sendCellChange(FAR, 0, 0, 0);
    await a.c.waitUntil(() => w.server.roster.get(a.id)!.cellKey === FAR, 'away');
    w.falls(TWO);
    await settle(400);
    assert.deepEqual(w.of(a, TWO), [false, 0, 0]);
  });

  for (const first of ['the door', 'the death'] as const) test(`${kind}: on the way through a door as it falls (${first} first): dead for them only with the count`, async (t) => {
    const w = await play(t, ['Ana']), a = w.who[0]!;
    if (first === 'the door') { a.c.sendCellChange(FAR, 0, 0, 0); w.falls(ONE, a); } else { w.falls(ONE, a); a.c.sendCellChange(FAR, 0, 0, 0); }
    await settle(500);
    const [gone, kept, page] = w.of(a, ONE);
    assert.equal(kept, gone ? 1 : 0, 'the record');
    assert.equal(page, kept, 'the page');
  });

  test(`${kind}: a friend's kill counts for the party, a stranger's for the stranger`, async (t) => {
    const w = await play(t, ['Ana', 'Bo', 'Cy']), [a, b, c] = w.who as [Who, Who, Who];
    await w.party(a, b);
    w.falls(ONE, b);
    await settle(400);
    for (const p of [a, b]) assert.deepEqual(w.of(p, ONE), [true, 1, 1], p.name);
    assert.deepEqual(w.of(c, ONE), [false, 0, 0], 'who only looked on');
  });

  for (const first of ['the sign-out', 'the death'] as const) test(`${kind}: signed out in the same moment (${first} first): the next login has it right`, async (t) => {
    const w = await play(t, ['Ana']), a = w.who[0]!;
    if (first === 'the sign-out') { a.c.close(); w.falls(ONE, a); } else { w.falls(ONE, a); a.c.close(); }
    await settle(500);
    const b = await w.join('Ana', true);
    const [gone, kept, page] = w.of(b, ONE);
    assert.equal(kept, gone ? 1 : 0, 'the record');
    assert.equal(page, kept, 'the page');
  });
}
