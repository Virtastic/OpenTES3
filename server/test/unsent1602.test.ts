// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1602: A FRIEND NOBODY HAS SENT, BESIDE THE LEADER AT DAGOTH GARES. He stands only for whom Caius has sent (A2_2_6thHouse 5
// enables him); a friend who comes along sees the leader's world. He spoke to them, their journal began at 40 and his death wrote
// 50, with Corprus: from then on Caius has only the line for 50, and his first five orders are gone for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openTable, skip } from './partydrops';
import { tmpDataDir } from './helpers';
import { harness } from './crossleak319.test';
import { CONTENT, MW } from './partydrops';
import { ContentTable } from '../src/core/content-table';
import { buildEffectTables } from '../src/phase/effectcheck';
import { join } from 'node:path';

test('1602: only what somebody not yet in their world says past the quest\'s own order is refused', () => {
  const says = (at: number | undefined, idx: number, o: { agrees?: boolean; stages?: string[]; beside?: boolean } = {}): number | undefined => {
    const h = harness({ extra: { ownWorldAgrees: () => o.agrees === true, comesWith: (ref: string) => (ref === 'c:1:0' ? { cellKey: 'cave', stages: o.stages ?? ['q:5'] } : undefined) } });
    const b = h.add(2);
    if (at !== undefined) h.docs.set(b.charId, { journal: { q: at } } as never);
    h.quests.speakersOf = () => (o.beside ? ['c:2:0', 'c:1:0'] : ['c:1:0']);
    h.quests.handleEvent(b, 'JournalEntry', new Map(Object.entries({ questId: 'q', index: idx })) as never);
    return (h.docs.get(b.charId) as { journal?: Record<string, number> } | undefined)?.journal?.['q'];
  };
  assert.equal(says(undefined, 40), undefined, 'never sent');
  assert.equal(says(2, 40), 2, 'the order (5) has not come yet');
  assert.equal(says(5, 40), 40, 'sent');
  assert.equal(says(undefined, 40, { agrees: true }), 40, 'he stands in their own world too');
  assert.equal(says(undefined, 5), 5, 'the line that brings him');
  assert.equal(says(undefined, 40, { stages: ['other:5'] }), 40, 'another quest brings him');
  assert.equal(says(undefined, 40, { beside: true }), 40, 'they talk to somebody of their own world as well');
});

test('1602: the line is of whoever they talk to now, not of the one they left a moment ago', () => {
  const h = harness({}), b = h.add(2), q = h.quests as unknown as { dialogueLocks: Map<string, Set<number>>; recentlyHeld: Map<string, { at: number }> }, now = Date.now();
  q.recentlyHeld.set('c:1:0#2', { at: now - 1000 });
  q.recentlyHeld.set('c:3:0#2', { at: now - 3000 });
  q.recentlyHeld.set('c:4:0#12', { at: now });
  assert.deepEqual(h.quests.speakersOf(b.id), ['c:1:0'], 'the last one, just after the goodbye');
  q.dialogueLocks.set('c:2:0', new Map([[b.id, 1]]) as never);
  assert.deepEqual(h.quests.speakersOf(b.id), ['c:2:0']);
});

// From the review: Ahnassi has moved house for a leader who is at 80. For a friend at 30 her 33 (she is angry and leaves) was taken for
// the stage that brings her, and her 40 was refused; the same with who is only fetched, led or given something by the quest.
test('1602: a quest that only moves somebody does not bring them', { skip }, async () => {
  const { scan } = await import(new URL('../tools/scan-quests.mjs', import.meta.url).href) as { scan(f: string[]): { refs: never; refEffects: never } };
  const { refs, refEffects } = scan(CONTENT.map((f) => join(MW!, f))), table = await ContentTable.load(tmpDataDir());
  table.setPhaseRefs(refs);
  table.effectTables = buildEffectTables(refEffects);
  const of = (id: string, quest: string): number[] => {
    const at = table.phaseRefsOf(id).filter((r) => r.home === undefined);
    assert.ok(at.length > 0, `${id} is a phase ref`);
    return [...new Set(at.flatMap((r) => table.comesWith(r.refKey)?.stages ?? []).filter((x) => x.startsWith(`${quest}:`)).map((x) => Number(x.split(':')[1])))].sort((a, b) => a - b);
  };
  assert.deepEqual(of('ahnassi', 'romance_ahnassi'), []);
  assert.deepEqual(of('goval ralen', 'ms_matchmaker'), []);
  assert.deepEqual(of('varus vatinius', 'il_knightshield'), []);
  assert.deepEqual(of('king hlaalu helseth', 'tr_champion'), [], 'TR_Bamz 50 brings him');
  assert.deepEqual(of('dagoth gares', 'a2_2_6thhouse'), [5]);
  assert.deepEqual(of('hroldar the strange', 'co_2'), [10]);
  assert.deepEqual(of('rolf long-tooth', 'bm_bearhunt1'), [15]);
  assert.deepEqual(of('ragash gra-shuzgub', 'il_rescueragash').slice(0, 1), [0], 'her own script shows her');
});

test('1602: a friend nobody has sent goes along to Dagoth Gares and still gets every order from Caius', { skip, timeout: 900_000 }, async () => {
  const table = await openTable(/^a(1_1_findspymaster|2_2_6thhouse)$/i, undefined, true);
  try {
    const { bad, stood } = await table.joinsLate([{ id: 'a1_1_findspymaster' }, { id: 'a2_2_6thhouse' }], 1);
    assert.deepEqual(bad, []);
    assert.match(stood['a2_2_6thhouse'] ?? 'level with the leader', /^(-|0)\/50$/, 'they were there, no more: it is not their errand yet');
  } finally { await table.world.close(); }
});
