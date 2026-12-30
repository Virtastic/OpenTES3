// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1500: THE SERVER GIVES A RING, AND A QUEST'S LINE GIVES ONE LIKE IT. The page did not hear of the first one: what it says and
// shows is the quest's, and the other is still owed at the end of the session.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GOLD, RING, everywhere, play, start, sum } from './everyplace';

const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
// G the server gives a ring; S the line gives a ring and 20 gold; D the pack is told.
for (const how of ['lose; back new', 'lose; back token', 'kill; back new', 'kill; back token']) for (const story of ['GS', 'SG', 'GSD', 'GDS', 'SGD', 'GGS', 'GSG'])
  test(`1500: ${story}; ${how}`, async (t) => {
    const m = await start(t, 'Mover', { warmMoves: true, opFirst: true }, BEFORE);
    m.line = 'deaf';
    for (const c of story) {
      if (c === 'G') await m.gift(RING, 1); else if (c === 'S') await m.quest(); else m.declare();
      await m.w.server.world.drain();
      await new Promise((r) => setTimeout(r, 10));
    }
    await play(t, m, `settle; ${how}; declare; settle`);
    const at = await everywhere(m, [RING, GOLD]);
    m.c.close();
    assert.deepEqual([sum(at[RING]!), sum(at[GOLD]!)], [6 + story.replace('D', '').length, 220], JSON.stringify(at));
    assert.deepEqual([m.have(RING), m.have(GOLD)], [at[RING]!['pack'], at[GOLD]!['pack']], 'the page and the record');
  });
