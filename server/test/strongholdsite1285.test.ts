// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1285: my manor, a friend leads the party there. Indoors the owner sees their own (OT3-198), on the
// building site in front of it they saw the leader's: a bare hill, no wall and no door. Each builder sees what they built.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, contentRef, settle, eventsOf, type Friend, type GroupWorld } from './partygroup';

const DOOR = 20, KEY = 'c:20:1';
const SITES = [['hh_stronghold', '-5,-5'], ['hr_stronghold', '-5,9'], ['ht_stronghold', '10,1']] as const;
const refs = (cell: string) => ({ [cell]: { [`c:${DOOR}:0`]: { id: 'manor_door', ops: ['enable', 'disable'], stages: [] } } });

/** `f`'s own stronghold script takes the manor's door away: their manor is not built. */
const unbuilt = async (f: Friend, cell: string): Promise<void> => {
  f.c.sendEvent('ObjectEnabled', { ref: contentRef(DOOR), cellKey: cell, enabled: false, script: 'Strong1_Complete' });
  await settle(250);
};
/** Does the door stand on `f`'s screen after they come (back) to the site? */
const doorOnReturn = async (w: GroupWorld, f: Friend, cell: string): Promise<boolean> => {
  await w.walk(f, '60,60');
  f.c.inbox.events.length = 0;
  await w.walk(f, cell);
  await settle(600);
  const st = eventsOf(f.c, 'WorldCellState').filter((v) => v['cellKey'] === cell).at(-1);
  assert.ok(st, `${f.name} was sent the site`);
  return !(st['disabled'] as string[] ?? []).includes(KEY);
};
const lost = (f: Friend, cell: string): boolean => eventsOf(f.c, 'ObjectEnabled').some((v) => v['cellKey'] === cell && v['enabled'] === false);

for (const [quest, cell] of SITES) {
  test(`finding 1285: the owner keeps their own walls and door while a friend without them leads (${quest})`, async (t) => {
    const w = await groupWorld(t, {}, refs(cell));
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    a.c.sendEvent('JournalEntry', { questId: quest, index: 100 });
    for (const f of [a, b]) await w.walk(f, cell);
    await unbuilt(b, cell);
    a.c.inbox.events.length = 0;
    w.party(b, a); // Brannoc leads
    await settle(2600); // the party's sweep
    assert.equal(lost(a, cell), false, 'the door Avis built is still there');
    assert.equal(await doorOnReturn(w, a, cell), true, 'and when they come home again');
  });
}

for (const [quest, room] of [['hh_stronghold', 'Rethan Manor'], ['hr_stronghold', "Indarys Manor, Raram's House"], ['ht_stronghold', 'Tel Uvirith, Tower Lower']] as const) {
  for (const other of [0, 10]) {
    test(`finding 1285: indoors the owner keeps their own people too, behind a leader at stage ${other} (${room})`, async (t) => {
      const w = await groupWorld(t, {}, refs(room.toLowerCase()));
      const a = await w.join('Avis'), b = await w.join('Brannoc');
      a.c.sendEvent('JournalEntry', { questId: quest, index: 100 });
      if (other) b.c.sendEvent('JournalEntry', { questId: quest, index: other });
      for (const f of [a, b]) await w.walk(f, room);
      await unbuilt(b, room);
      a.c.inbox.events.length = 0;
      w.party(b, a); // Brannoc leads
      await settle(2600);
      assert.equal(lost(a, room), false, 'the innkeeper Avis has hired is still there');
      assert.equal(await doorOnReturn(w, a, room), true, 'and when they come home again');
    });
  }
}

test('finding 1285: a guest who follows the owner sees the owner\'s manor, and away from it the party shares one world as ever', async (t) => {
  const [quest, cell] = SITES[0], FIELD = '30,30';
  const w = await groupWorld(t, {}, { ...refs(cell), ...refs(FIELD) });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  a.c.sendEvent('JournalEntry', { questId: quest, index: 100 });
  await w.walk(b, cell); await unbuilt(b, cell);
  await w.walk(b, FIELD); await unbuilt(b, FIELD);
  await w.walk(a, FIELD);
  a.c.inbox.events.length = 0;
  w.party(b, a); // Brannoc leads
  await settle(2600);
  assert.equal(lost(a, FIELD), true, 'in the field Avis sees the leader\'s world');
  w.server.social.partyLeave(a.me.accountKey);
  await settle(500);
  w.party(a, b); // now Avis leads
  await w.walk(a, cell);
  assert.equal(await doorOnReturn(w, b, cell), true, 'Brannoc is shown the house');
});
