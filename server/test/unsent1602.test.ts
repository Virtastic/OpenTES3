// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1602: A FRIEND NOBODY HAS SENT, BESIDE THE LEADER AT DAGOTH GARES. He stands only for whom Caius has sent (A2_2_6thHouse 5
// enables him); a friend who comes along sees the leader's world. He spoke to them, their journal began at 40 and his death wrote
// 50, with Corprus: from then on Caius has only the line for 50, and his first five orders are gone for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openTable, skip } from './partydrops';
import { harness } from './crossleak319.test';

test('1602: only what somebody not yet in their world says past the quest\'s own order is refused', () => {
  const says = (at: number | undefined, idx: number, o: { agrees?: boolean; stages?: string[] } = {}): number | undefined => {
    const h = harness({ extra: { ownWorldAgrees: () => o.agrees === true, comesWith: () => ({ cellKey: 'cave', stages: o.stages ?? ['q:5'] }) } });
    const b = h.add(2);
    if (at !== undefined) h.docs.set(b.charId, { journal: { q: at } } as never);
    h.quests.talkingWith = () => ['c:1:0'];
    h.quests.handleEvent(b, 'JournalEntry', new Map(Object.entries({ questId: 'q', index: idx })) as never);
    return (h.docs.get(b.charId) as { journal?: Record<string, number> } | undefined)?.journal?.['q'];
  };
  assert.equal(says(undefined, 40), undefined, 'never sent');
  assert.equal(says(2, 40), 2, 'the order (5) has not come yet');
  assert.equal(says(5, 40), 40, 'sent');
  assert.equal(says(undefined, 40, { agrees: true }), 40, 'he stands in their own world too');
  assert.equal(says(undefined, 5), 5, 'the line that brings him');
  assert.equal(says(undefined, 40, { stages: ['other:5'] }), 40, 'another quest brings him');
});

test('1602: a friend nobody has sent goes along to Dagoth Gares and still gets every order from Caius', { skip, timeout: 900_000 }, async () => {
  const table = await openTable(/^a(1_1_findspymaster|2_2_6thhouse)$/i, undefined, true);
  try {
    const { bad, stood } = await table.joinsLate([{ id: 'a1_1_findspymaster' }, { id: 'a2_2_6thhouse' }], 1);
    assert.deepEqual(bad, []);
    assert.match(stood['a2_2_6thhouse'] ?? 'level with the leader', /^(-|0)\/50$/, 'they were there, no more: it is not their errand yet');
  } finally { await table.world.close(); }
});
