// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2164: a quest line pays the player, and in the same moment the server gives them the same kind of thing (a
// helper's gold, a reward) on a line that is about to die: the line's report passed for the gift, and one of the two was gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { giveItem } from '../src/core/owedgives';
import { GOLD, RING, SHIELD, everywhere, play, start, sum } from './everyplace';

const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }, { id: SHIELD, n: 1 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
// `quest` gives a ring and 20 gold; `left 3`: the server hears of the stage, the ring and the gold, and of no pack after them.
const ACTS = ['back new', 'back token', 'back login'].flatMap((back) => [
  `left 3; quest; GIFT; lose; ${back}; declare`, `GIFT; left 3; quest; lose; ${back}; declare`, `left 2; quest; GIFT; lose; ${back}; declare`,
  `quest; GIFT; lose; ${back}; declare`]).concat('quest; GIFT; declare; lose; back new; declare');
const STORIES = [GOLD, RING].flatMap((id) => ACTS.map((acts) => ({ id, n: 50, acts, had: id === GOLD ? 220 : 7 }))).concat(
  // The pack is told as well, and shows as many as the gift alone would have made.
  ['back new', 'back token', 'back login'].flatMap((back) => [`put ${RING} 2; left 4; GIFT; quest; lose; ${back}; declare`, `put ${RING} 2; left 4; GIFT; quest; put ${RING} 1; lose; ${back}; declare`,
    `put ${RING} 2; left 4; quest; GIFT; lose; ${back}; declare`, `left 0; GIFT; quest; lose; ${back}; lose; ${back}; declare`]).map((acts) => ({ id: RING, n: 1, acts, had: 7 })));
for (const { id, n, acts, had } of STORIES) test(`finding 2164: ${n} of ${id}: ${acts}`, async (t) => {
  const m = await start(t, 'Mover', { warmMoves: true, opFirst: true }, BEFORE);
  for (const act of acts.split('; ')) {
    if (act !== 'GIFT') { await play(t, m, act); continue; }
    giveItem(m.w.server.roster.inWorld().find((x) => x.name === m.name)!, m.w.server.playerStore as never, id, n);
    await m.answers();
  }
  const all = await everywhere(m, [id]);
  m.c.close();
  assert.equal(sum(all[id]!), had + n, JSON.stringify(all[id]));
});
