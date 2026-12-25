// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: THREE STRANGERS OF ONE HOUSE BUILD AT ONCE IN THE SAME PLACE, at three stages, with a visitor who has no House
// and a friend of one of them beside them. Everybody sees what they built, the friend sees the house they are a guest in,
// and nobody's building step takes a wall away from another. (Finding 1285 is the same place with builders in ONE party.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, contentRef, settle, eventsOf, type Friend, type GroupWorld } from './partygroup';

const WALL = 20, DOOR = 21, INNKEEPER = 22, ALL = [WALL, DOOR, INNKEEPER];
const NAME: Record<number, string> = { [WALL]: 'wall', [DOOR]: 'door', [INNKEEPER]: 'innkeeper' };
const SITES = [['hh_stronghold', '-5,-5'], ['hr_stronghold', '-5,9'], ['ht_stronghold', '10,1']] as const;
const KEY = (i: number) => `c:${i}:1`;
const row = (id: string) => ({ id, ops: ['enable', 'disable'], stages: [] });

/** `f`'s own stage scripts: what is not built yet is taken away on their page, the rest is put there. */
const build = (f: Friend, cell: string, has: number[]): void => {
  for (const i of ALL) f.c.sendEvent('ObjectEnabled', { ref: contentRef(i), cellKey: cell, enabled: has.includes(i), script: 'Strong1_Complete' });
};
const seen = async (w: GroupWorld, f: Friend, cell: string): Promise<string[]> => {
  await w.walk(f, '60,60');
  f.c.inbox.events.length = 0;
  await w.walk(f, cell);
  await settle(600);
  const st = eventsOf(f.c, 'WorldCellState').filter((v) => v['cellKey'] === cell).at(-1);
  assert.ok(st, `${f.name} was sent the site`);
  const off = st['disabled'] as string[] ?? [];
  return ALL.filter((i) => !off.includes(KEY(i))).map((i) => NAME[i]!);
};
const names = (has: number[]) => has.map((i) => NAME[i]!);

for (const scriptClasses of [true, false]) {
  for (const [quest, cell] of SITES) {
    test(`three strangers build at once (${quest}, script classes ${scriptClasses ? 'on' : 'off'}): each has their own house, the visitor a bare hill`, async (t) => {
      const w = await groupWorld(t, { sharing: { scriptClasses } }, { [cell]: { 'c:20:0': row('wall'), 'c:21:0': row('manor_door'), 'c:22:0': row('innkeeper') } });
      const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cedran'), visitor = await w.join('Doran'), friend = await w.join('Elvil');
      const builders: [Friend, number, number[]][] = [[a, 200, ALL], [b, 100, [WALL, DOOR]], [c, 30, []]];
      for (const [f, stage] of builders) f.c.sendEvent('JournalEntry', { questId: quest, index: stage });
      w.party(a, friend); // the friend follows Avis
      const all = [a, b, c, visitor, friend];
      await Promise.all(all.map((f) => w.walk(f, cell)));
      await settle(500);
      for (const f of all) f.c.inbox.events.length = 0;

      // The timers of all of them run out in the same second.
      for (const [f, , has] of builders) build(f, cell, has);
      build(visitor, cell, []);
      await settle(2600);
      const taken = (f: Friend) => eventsOf(f.c, 'ObjectEnabled').filter((v) => v['cellKey'] === cell && v['enabled'] === false).length;
      assert.equal(taken(a), 0, 'no wall of the finished house went when the others said theirs is not built');
      const expected: [Friend, number[]][] = [...builders.map(([f, , has]) => [f, has] as [Friend, number[]]), [visitor, []], [friend, ALL]];
      for (const [f, has] of expected) assert.deepEqual(await seen(w, f, cell), names(has), f.name);

      // The one who had begun gets on: nobody else's house changes, whoever comes back.
      build(c, cell, [WALL]);
      await settle(2600);
      for (const [f, has] of expected) assert.deepEqual(await seen(w, f, cell), f === c ? ['wall'] : names(has), `${f.name}, later`);
    });
  }
}
