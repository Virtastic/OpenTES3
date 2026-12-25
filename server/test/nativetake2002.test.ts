// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2002: TAKEN WITH A WINDOW OPEN, AND THE LINE WAS DEAD. The game puts the thing into the pack and the server is told
// afterwards. Nobody heard it, nobody said it again: it was in the pack and still in the world. (The model of the page: everyplace.ts.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { GOLD, LOOSE, RING, SHIELD, everywhere, play, start, sum } from './everyplace';

const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }, { id: SHIELD, n: 1 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
const RULES = { warmMoves: true, opFirst: true, grabOnce: process.env.OMW_OLD?.includes('grab') === true };

/** [what happens, the thing counted, how many there are, how many the pack has at the end, the acts]. Rings: 2 in the pack, 2 in each chest, 2 loose. */
const CASES: [string, string, number, number, string][] = [
  ['on a line that holds', RING, 8, 3, 'grab 4711; declare'],
  ['nobody heard it', RING, 8, 3, 'left 0; grab 4711; lose; back token; declare'],
  ['nobody heard it, signed in anew', RING, 8, 3, 'left 0; grab 4711; lose; back login; declare'],
  ['nobody heard it, and out of the door', RING, 8, 3, 'left 0; grab 4711; go house; lose; back token; declare'],
  ['heard, the report not', RING, 8, 3, 'left 1; grab 4711; lose; back token; declare'],
  ['heard and reported, the answer not', RING, 8, 3, 'left 2; grab 4711; lose; back token; declare'],
  ['all of it heard, no answer', RING, 8, 3, 'left 3; grab 4711; lose; back token; declare'],
  ['nobody heard it, and the page reloaded: it did not happen', RING, 8, 2, 'left 0; grab 4711; lose; back new; declare'],
  ['heard, and the page reloaded', RING, 8, 3, 'left 3; grab 4711; lose; back new; declare'],
  ['something dropped, taken back unheard', SHIELD, 1, 1, 'drop ebony_shield 1; declare; left 0; grab; lose; back token; declare'],
  ['...and out of the door', SHIELD, 1, 1, 'drop ebony_shield 1; declare; left 0; grab; go house; lose; back token; declare'],
  ['...and across the square', SHIELD, 1, 1, 'drop ebony_shield 1; declare; left 0; grab; walk 100; lose; back token; declare'],
  ['...and laid down again', SHIELD, 1, 0, 'drop ebony_shield 1; declare; left 0; grab; drop ebony_shield 1; lose; back token; declare'],
  ['a pile dropped, taken back unheard', GOLD, 200, 100, 'drop gold_001 30; declare; left 0; grab; lose; back token; declare'],
  ['...heard, the report not', GOLD, 200, 100, 'drop gold_001 30; declare; left 1; grab; lose; back token; declare'],
  ['unheard, and the server killed', RING, 8, 3, 'left 0; grab 4711; kill; back login; declare'],
  ['heard, and the server killed at once', RING, 8, 3, 'left 1; grab 4711; kill; back login; declare'],
  ['heard and reported, and the server killed at once', RING, 8, 3, 'left 2; grab 4711; kill; back login; declare'],
  ['a drop taken back, and the server killed at once', SHIELD, 1, 1, 'drop ebony_shield 1; declare; left 1; grab; kill; back login; declare'],
  ['taken unheard and put into a chest', RING, 8, 2, 'left 0; grab 4711; put ring_test_a 1; lose; back token; declare'],
];
for (const [what, id, n, pack, acts] of CASES) test(`2002: taken with a window open: ${what}`, async (t) => {
  const m = await start(t, 'Grabber', RULES, BEFORE);
  await play(t, m, acts);
  const at = (await everywhere(m, [id]))[id]!;
  if (id === RING) at['where the game put it'] = LOOSE.length - (await m.taken()).length;
  m.c.close();
  const say = `${JSON.stringify(at)}, the page has ${m.have(id)}; ${m.log.join('; ')}`;
  assert.equal(sum(at), n, say);
  assert.equal(m.have(id), at['pack'], `the page and the record: ${say}`);
  assert.equal(at['pack'], pack, say);
});
