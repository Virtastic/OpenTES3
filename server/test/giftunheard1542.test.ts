// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1542: A GIFT THAT NEVER REACHED THE PAGE, AND ANOTHER OF THE SAME THING TAKEN MEANWHILE. The line is dead one way: the page
// does not hear the server, the server still hears the page. The ring out of the chest passed for the ring that was given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GOLD, RING, everywhere, play, start, sum } from './everyplace';

const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };

// G the server gives; T one is taken out of the chest; D the pack is told.
for (const how of ['lose; back new', 'lose; back token', 'kill; back new']) for (const story of ['GT', 'GTD', 'TGD', 'GTGD', 'GTTD']) for (const id of [RING, GOLD]) {
  test(`1542: ${story} of ${id}; ${how}`, async (t) => {
    const m = await start(t, 'Mover', { warmMoves: true, opFirst: true }, BEFORE), n = id === GOLD ? 5 : 1;
    const before = sum((await everywhere(m, [id]))[id]!);
    m.line = 'deaf';
    let gifts = 0;
    for (const c of story) {
      if (c === 'G') { await m.gift(id, n); gifts += n; } else if (c === 'T') await m.take(301, id, 1); else m.declare();
      await m.w.server.world.drain();
      await new Promise((r) => setTimeout(r, 10));
    }
    await play(t, m, `settle; ${how}; declare; settle`);
    const at = (await everywhere(m, [id]))[id]!;
    m.c.close();
    assert.equal(sum(at), before + gifts, JSON.stringify(at));
    assert.equal(m.have(id), at['pack'], 'the page and the record');
  });
}
