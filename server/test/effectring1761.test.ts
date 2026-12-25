// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1761 (OT3-1063): the ring a quest script places to cast its light is nobody's drop: no mark on the player who got
// there, nor on the friends beside them, whose pages place their own. A drop of something never owned still is one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, GROUP_CELL, type Friend } from './partygroup';

const RINGS = ['hroldar_ring', 'ulfgar_ring', 'ritual_ring', 'glenmoril_ring_bm']; // Bloodmoon: CLOT, no name, value 0
const place = (f: Friend, recordId: string, tempId: number, fromInventory = false): void =>
  f.c.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey: GROUP_CELL, x: 10, y: 10, z: 0, rotZ: 0, count: 1, fromInventory });

for (const friends of [1, 4]) test(`finding 1761: the light at the death of Hroldar and the three others is no forged drop (${friends} there)`, async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } });
  w.server.world.itemValue = (id) => (id === 'ebony_mail_x' ? 120_000 : 0);
  const marks: string[] = [];
  (w.server.world as unknown as { moderationNote: (a: string, k: string) => void }).moderationNote = (_a, k) => { marks.push(k); };
  const who: Friend[] = [];
  for (const name of ['Avis', 'Brannoc', 'Cerise', 'Dorn'].slice(0, friends)) who.push(await w.join(name));
  for (const f of who) f.c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }] }); // a pack the server does not know judges nobody
  await settle(300);
  for (const f of who) RINGS.forEach((r, i) => place(f, i === 0 ? 'Hroldar_ring' : r, 1 + i));
  await settle(500);
  assert.deepEqual(marks, []);
  place(who[0]!, 'ebony_mail_x', 20);
  place(who[0]!, 'key_bolayn', 21);
  place(who[0]!, 'bk_nemindasorders', 23); // worth nothing too, on no list of quest items, and handed in
  place(who[0]!, 'ritual_ring', 22, true); // said to come out of a pack that never held it
  await settle(400);
  assert.deepEqual(marks, Array(4).fill('unowned_drop'));
});
