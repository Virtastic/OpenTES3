// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1559: a pickup whose yes was heard and whose report was not, taken back by the session's end, was forgotten by a
// restart of the server; a quest's ring told right behind a dropped one passed for the dropped one come back; and a dropped thing
// that did come back at once was off the record for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GOLD, LOOSE, RING, SHIELD, everywhere, play, start, sum } from './everyplace';

const BEFORE = { pack: [{ id: GOLD, n: 100 }, { id: RING, n: 2 }, { id: SHIELD, n: 1 }], chest: [{ id: RING, n: 2 }, { id: GOLD, n: 50 }] };
const RULES = { warmMoves: true, opFirst: true };
const ACTS = [
  // The restart.
  'rush; loose 4711; stop; back token; declare', // the same page: it has the ring
  'rush; loose 4711; stop; back new; declare', // a new one: it has none, the ring lies there
  'loose 4711; left 0; loose 4712; lose; stop; back token; declare',
  'left 1; loose 4711; lose; stop; back new; stop; back new; declare', // two restarts, no pack told in between
  'left 1; loose 4711; lose; stop; back new; quest; declare', // a new page, and then one like it from somewhere else
  `left 1; loose 4711; lose; stop; back new; take ${RING} 1; declare`,
  'left 1; loose 4711; lose; back new; loose 4711; lose; stop; back new; declare', // picked up twice, undone twice
  'left 1; loose 4711; lose; kill; back new; stop; back new; quest; declare',
  // The reward behind the drop.
  `rush; drop ${RING} 1; quest; lose; back login; declare`,
  `rush; drop ${RING} 1; quest; lose; back new; declare`,
  `rush; drop ${RING} 1; quest; rush off; declare; declare`,
  `rush; drop ${GOLD} 5; quest; stop; back new; declare`,
  `rush; put ${RING} 2; quest; drop ${RING} 1; lose; back new; declare`,
  `put ${RING} 2; rush; take ${RING} 1; drop ${RING} 1; quest; take ${RING} 1; lose; back new; declare`,
  `rush; drop ${RING} 1; gift ${RING} 1; rush off; declare`,
  // Dropped and back in the pack at once.
  ...[RING, SHIELD, GOLD].flatMap((id) => ['settle', 'lose; back new', 'lose; back token', 'stop; back new'].map((end) => `native ${id}; ${end}; declare`)),
];
for (const acts of ACTS) test(`finding 1559: everything is there once: ${acts}`, async (t) => {
  const m = await start(t, 'Mover', RULES, BEFORE);
  await play(t, m, acts);
  const all = await everywhere(m, [RING, GOLD, SHIELD]);
  all[RING]!['loose'] = LOOSE.length - (await m.taken()).length;
  m.c.close();
  const quest = acts.includes('quest') ? 1 : 0;
  for (const [id, want] of [[RING, 8 + quest + (m.gifts.get(RING) ?? 0)], [GOLD, 200 + 20 * quest], [SHIELD, 1]] as const) {
    assert.equal(sum(all[id]!), want, `${id} in all: ${JSON.stringify(all[id])}`);
    assert.equal(all[id]!['pack'], m.have(id), `${id}: the record against the page`);
  }
});

test('finding 1559: given one like it while they were away: the picked-up one lies there still', async (t) => {
  const m = await start(t, 'Mover', RULES, BEFORE);
  await play(t, m, 'left 1; loose 4711; lose; stop');
  const store = m.w.server.playerStore;
  await store.get(m.charId);
  assert.equal(store.getCached(m.charId)?.undoneTakes?.length, 1, 'it stands in the record');
  store.update(m.charId, (doc) => { doc.inventory!.find((i) => i.id === RING)!.n++; }, 'now');
  await play(t, m, 'back new; declare');
  const all = (await everywhere(m, [RING]))[RING]!, loose = LOOSE.length - (await m.taken()).length;
  assert.deepEqual([all['pack'], m.have(RING), loose], [3, 3, 2], JSON.stringify(all));
  assert.equal(m.rec()?.undoneTakes, undefined, 'settled');
});
