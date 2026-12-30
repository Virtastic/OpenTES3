// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1500: SOMETHING GIVEN WHILE A PICKUP OF THE SAME THING IS UNHEARD. A line of dialogue or the server gives a ring, a ring
// off the ground lies in the pack by the record and not on the page, and the line dies: there are as many rings as there were
// and were given (everyplace.ts counts them), wherever it dies and whoever comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GOLD, LOOSE, RING, SHIELD, everywhere, play, start, sum } from './everyplace';

const RULES = { warmMoves: true, opFirst: true };
const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }, { id: SHIELD, n: 1 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };

/** [what happens, the thing counted, how many there are of it with all of it done, the acts]. */
const CASES: [string, string, number, string][] = [
  ['a line gives, its reports are heard, the pack is not', RING, 9, 'drop ring_test_a 2; left 4; pickup; quest; lose; back new; declare'],
  ['the same, and the page comes back as it was', RING, 9, 'drop ring_test_a 2; left 4; pickup; quest; lose; back token; declare'],
  ['the same with gold', GOLD, 220, 'drop gold_001 2; left 4; pickup; quest; lose; back new; declare'],
  ['the ring is told, the gold is not', RING, 9, 'drop ring_test_a 2; left 3; pickup; quest; lose; back new; declare'],
  ['the reports are heard, the server killed', RING, 9, 'drop ring_test_a 2; left 4; pickup; quest; kill; back new; declare'],
  ['the same, killed, and the page comes back as it was', RING, 9, 'drop ring_test_a 2; left 4; pickup; quest; kill; back token; declare'],
  ['a line and the server give one each', RING, 10, 'drop ring_test_a 2; left 4; pickup; quest; gift ring_test_a 1; lose; back new; declare'],
  ['a line and the server give one each, one more laid down before', RING, 10, 'drop ring_test_a 1; left 5; pickup; drop ring_test_a 1; quest; gift ring_test_a 1; lose; back new; declare'],
  ['a line gives, one more laid down before', RING, 9, 'drop ring_test_a 1; left 5; pickup; drop ring_test_a 1; quest; lose; back new; declare'],
  ['a line gives, one more laid down before, the server gives later', RING, 10, 'drop ring_test_a 1; left 5; pickup; drop ring_test_a 1; quest; settle; gift ring_test_a 1; lose; back new; declare'],
  ['a line and the server give one each, no pickup', RING, 10, 'left 3; quest; gift ring_test_a 1; lose; back new; declare'],
  ['a line gives, the server later, no pickup', RING, 10, 'left 3; quest; settle; gift ring_test_a 1; lose; back new; declare'],
  ['one of their own laid down, and a line gives one', RING, 9, 'left 4; drop ring_test_a 1; quest; lose; back new; declare'],
  ['a line gives, only its stage is heard', RING, 9, 'drop ring_test_a 2; left 2; pickup; quest; lose; back new; declare'],
];
for (const [what, id, n, acts] of CASES) test(`1500: ${what}`, async (t) => {
  const m = await start(t, 'Mover', RULES, BEFORE);
  await play(t, m, acts);
  const at = (await everywhere(m, [id]))[id]!;
  if (id === RING) at['where the game put it'] = LOOSE.length - (await m.taken()).length;
  m.c.close();
  assert.equal(sum(at), n, `${JSON.stringify(at)}, the page has ${m.have(id)}; ${m.log.join('; ')}`);
  assert.equal(m.have(id), at['pack'], 'the page and the record');
});

// G the server gives; H the page has it and says so; D the page tells its pack; K a ring off the ground is taken, and the answer is not heard.
// K before H cannot be: the two answers come down one line, and the page would have heard the first.
for (const how of ['lose; back new', 'lose; back token', 'kill; back new']) for (const story of ['GK', 'KG', 'GHK', 'GHDK', 'GDK', 'GKD', 'GHKG']) {
  test(`1500: a gift and a pickup: ${story}; ${how}`, async (t) => {
    const m = await start(t, 'Mover', RULES, BEFORE);
    await m.drop(RING, 1);
    const before = sum((await everywhere(m, [RING]))[RING]!);
    m.line = 'deaf';
    let gifts = 0, unheard = 0;
    for (const c of story) {
      if (c === 'G') { await m.gift(RING, 1); gifts++; unheard++; }
      else if (c === 'K') await m.pick({ net: [...m.floor.keys()][0]! });
      else if (c === 'D') m.declare();
      else {
        m.add(RING, unheard); m.one('PlayerItemAcquired', { id: RING, n: unheard }); unheard = 0;
        for (const e of m.c.inbox.events) if (e.name === 'AdminGive') m.had.add(String((e.value as { k?: string }).k));
      }
      await m.w.server.world.drain();
      await new Promise((r) => setTimeout(r, 10));
    }
    await play(t, m, `settle; ${how}; declare; settle`);
    const at = (await everywhere(m, [RING]))[RING]!;
    m.c.close();
    assert.equal(sum(at), before + gifts, JSON.stringify(at));
    assert.equal(m.have(RING), at['pack'], 'the page and the record');
  });
}

test('1500: a gift, a ring the game put there taken unheard, the gift reported, a second gift; the server killed: the pickup is undone, not half', async (t) => {
  const m = await start(t, 'Mover', RULES, BEFORE);
  m.line = 'deaf';
  await m.gift(RING, 1);
  await m.pick({ loose: 4711 });
  m.add(RING, 1); m.one('PlayerItemAcquired', { id: RING, n: 1 });
  await m.w.server.world.drain();
  await m.gift(RING, 1);
  await play(t, m, 'settle; kill; back new; declare; settle');
  const at = (await everywhere(m, [RING]))[RING]!, taken = (await m.taken()).includes(4711) ? 1 : 0;
  m.c.close();
  assert.equal(at['pack'], 4 + taken, JSON.stringify(at));
  assert.equal(m.have(RING), at['pack'], 'the page and the record');
});
