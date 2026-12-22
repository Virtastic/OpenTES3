// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1982 (finding 749: a commanded creature comes through the door): one hostile rat the spell can hold, one door, and
// nobody hostile on either side. Skips without wasm-build/ or the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR } from './esmfacts';
import { doorAt, field, fightOf, off, readEsm, type P } from './esmrooms';

type Scen = { HOUSE: string; STORE: string; RAT: string; SPELL: string; SPELL_S: number; AT: Record<'house' | 'store', P> };
const FILE = join(SCEN_DIR, 's1982-commanded-creature-comes-through-the-door.mjs');
const skip = !existsSync(FILE) ? 'wasm-build/ is not part of the server image' : !MW ? 'no retail Morrowind.esm' : false;

test('s1982: the store room, its door, the rat and the spell are the retail ones', { skip }, async () => {
  const s = await import(FILE) as Scen;
  const { rooms, recs } = readEsm(join(MW!, 'Morrowind.esm'), [s.HOUSE, s.STORE], ['CREA', 'NPC_', 'SPEL', 'LEVC']);
  const house = rooms.get(s.HOUSE)!, store = rooms.get(s.STORE)!;
  const actor = (id: string) => recs.get(`CREA:${id}`) ?? recs.get(`NPC_:${id}`);
  assert.deepEqual(store.filter((x) => actor(x.id)).map((x) => x.id), [s.RAT], 'one creature in the store room');
  assert.ok(!house.some((x) => x.id === s.RAT), 'none of its kind in the tradehouse');
  assert.deepEqual(house.filter((x) => fightOf(actor(x.id)) >= 80).map((x) => x.id), [], 'nobody hostile in the tradehouse');
  assert.deepEqual([...house, ...store].filter((x) => recs.has(`LEVC:${x.id}`)).map((x) => x.id), [], 'and none from a list');

  const rat = recs.get(`CREA:${s.RAT}`)!;
  assert.ok(fightOf(rat) >= 80, 'hostile: a peaceful placed creature cannot be commanded (finding 881)');
  const cast = recs.get(`SPEL:${s.SPELL}`)!.subs.filter(([k]) => k === 'ENAM').map(([, b]) => b);
  assert.equal(cast.length, 1);
  assert.equal(cast[0]!.readInt16LE(0), 118, 'Command Creature');
  assert.equal(cast[0]!.readInt32LE(12), s.SPELL_S);
  assert.ok(cast[0]!.readInt32LE(16) >= field(rat, 'NPDT').readInt32LE(4), 'its least strength reaches the rat\'s level');

  const inn = doorAt(house, s.AT.house), out = doorAt(store, s.AT.store);
  assert.equal(inn.cell, s.STORE);
  assert.equal(out.cell, s.HOUSE);
  assert.ok(off(inn.to!, s.AT.store) < 3 && off(out.to!, s.AT.house) < 3, 'both places are where the doors put a player down');
  assert.ok(off(store.find((x) => x.id === s.RAT)!.at!, s.AT.store) < 800, 'the rat starts within the 800 units a follower comes from');
});
