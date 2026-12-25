// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1566: a guest stands in a friend's stronghold as the party ends, or begins, around them. Their screen
// must be the world the server takes them to be in: the owner's while they are a guest, their own before and after.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, type Body, type Friend, type GroupWorld } from './partygroup';

const ROOM = 'Rethan Manor', key = (i: number) => `c:${i}:1`;
const REFS = { [ROOM.toLowerCase()]: Object.fromEntries([50, 51, 52].map((i) => [`c:${i}:0`, { id: `person${i}`, ops: ['disable', 'enable', 'lock'] }])) };

function hiddenOn(f: Friend): string[] {
  let s = new Set<string>();
  for (const e of f.c.inbox.events) {
    const v = e.value as Body;
    if (String(v?.['cellKey']).toLowerCase() !== ROOM.toLowerCase()) continue;
    if (e.name === 'WorldCellState' || e.name === 'CellSnapshotReplace') s = new Set([...(v['disabled'] as string[]), ...(v['deaths'] as string[])]);
    const i = (v['ref'] as { __refnum?: { index: number } } | undefined)?.__refnum?.index;
    if (e.name === 'ObjectEnabled' && i !== undefined) { if (v['enabled'] === true) s.delete(key(i)); else s.add(key(i)); }
  }
  return [...s].sort();
}

/** Avis has built the manor (50 is out in their story), Brannoc has not (51 and 52 are not there in theirs). */
const HOST = [key(50)], OWN = [key(51), key(52)];
async function manor(t: Parameters<typeof groupWorld>[0]): Promise<{ w: GroupWorld; a: Friend; b: Friend }> {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  a.c.sendEvent('JournalEntry', { questId: 'hh_stronghold', index: 100 });
  await settle(300);
  w.server.phaseFacts.set(a.charId, ROOM, key(50), { t: 'disabled' });
  for (const i of [51, 52]) w.server.phaseFacts.set(b.charId, ROOM, key(i), { t: 'disabled' });
  return { w, a, b };
}

for (const leads of ['the guest', 'the owner'] as const) {
  const party = (w: GroupWorld, a: Friend, b: Friend): void => { if (leads === 'the guest') w.party(b, a); else w.party(a, b); };
  for (const how of ['logs off', 'leaves the party'] as const) test(`${leads} leads, and the owner ${how}: the guest sees their own world`, async (t) => {
    const { w, a, b } = await manor(t);
    party(w, a, b);
    for (const f of [a, b]) await w.walk(f, ROOM);
    await settle(2600);
    assert.deepEqual(hiddenOn(b), HOST, 'a guest sees the owner\'s manor');
    if (how === 'logs off') { a.c.close(); await until(() => !w.server.roster.inWorld().some((p) => p.name === a.name), 'Avis is gone'); }
    else w.server.social.partyLeave(a.me.accountKey);
    await until(() => w.server.partyPhase.worldOf(b.me, b.me.cellKey!) === b.charId, 'Brannoc is in their own world');
    await settle(2600);
    assert.deepEqual(hiddenOn(b), OWN);
  });
  test(`${leads} leads, and the party begins inside the manor: the guest sees the owner's world`, async (t) => {
    const { w, a, b } = await manor(t);
    for (const f of [a, b]) await w.walk(f, ROOM);
    await settle(600);
    assert.deepEqual(hiddenOn(b), OWN);
    party(w, a, b);
    await until(() => w.server.partyPhase.worldOf(b.me, b.me.cellKey!) === a.charId, 'Brannoc is a guest');
    await settle(2600);
    assert.deepEqual(hiddenOn(b), HOST);
  });
}

test('the owner comes online elsewhere while a friend of the party stands in the manor: the friend sees the owner\'s world', async (t) => {
  const { w, a, b } = await manor(t);
  w.party(b, a);
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === a.name), 'Avis is gone');
  await w.walk(b, ROOM);
  await settle(600);
  assert.deepEqual(hiddenOn(b), OWN);
  const back = await w.join(a.name, true);
  await until(() => w.server.partyPhase.worldOf(b.me, b.me.cellKey!) === back.charId, 'Brannoc is a guest');
  await settle(2600);
  assert.deepEqual(hiddenOn(b), HOST);
  const frames = (): number => b.c.inbox.events.filter((e) => e.name === 'CellSnapshotReplace').length, n = frames();
  await settle(4500);
  assert.equal(frames(), n, 'told once, not at every pass');
});
