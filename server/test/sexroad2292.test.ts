// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2292: THE WOMAN'S ROAD FOR A MAN. Maurrie sends whoever brings her Nelos's note to a friend of hers to be thanked:
// a man to Emusette Bracques (MV_VictimRomance 105), a woman to Barnand Erelie (100), who has a word for a woman only. A man whose
// friend, a woman, gave the note was credited with her 100: Barnand had nothing to say to him, and Maurrie would not take his note.
// The real server, two in a party and a stranger beside them; the table comes from the retail files when they are there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEffectTables } from '../src/phase/effectcheck';
import { MW } from './sideplan';
import { storySkip } from './storyreplay';
import { questWorld, settle } from './questmpworld';

const Q = 'mv_victimromance', WHERE = { 100: 'female' };
const ROW = { name: 'The Beauty and the Bandit', stages: [10, 20, 30, 40, 50, 60, 100, 105, 110, 115], branches: [50, 110, 115], choices: [[40, 50]], roads: { 100: [105], 105: [110] }, onlyFor: WHERE };
const look = (name: string, isMale: boolean) => ({ race: 'dark elf', head: `b_n_dark elf_${isMale ? 'm' : 'f'}_head_01`, hair: `b_n_dark elf_${isMale ? 'm' : 'f'}_hair_01`, isMale, class: 'warrior', name });

test('finding 2292: whoever is handed a stage can go on from it: a woman\'s errand is not a man\'s', async (t) => {
  const w = await questWorld(t, {}, { tables: { 'phase-quests.json': { [Q]: ROW }, 'phase-ref-effects.json': { targets: {}, stages: {} } }, config: { sharing: { partyQuestCredit: true }, limits: { harness: true, loginPerMinPerIp: 240 } } });
  const people = { woman: false, man: true, sister: false, brother: true, stranger: true } as const;
  const at: Record<string, Awaited<ReturnType<typeof w.join>>> = {};
  for (const [name, isMale] of Object.entries(people)) {
    const p = at[name] = await w.join(name);
    p.c.sendEvent('PlayerAppearance', look(name, isMale));
    for (const index of [10, 20, 30, 40, 60]) p.c.sendEvent('JournalEntry', { questId: Q, index });
  }
  await settle(400);
  await w.party(at['woman']!, at['man']!); await w.party(at['woman']!, at['sister']!); await w.party(at['woman']!, at['brother']!);
  for (const p of w.server.roster.inWorld()) p.lastActivityAt = Date.now(); // at the keyboard: nobody away gets a friend's step
  const stage = (n: string): number | undefined => w.server.playerStore.getCached(at[n]!.charId)?.journal?.[Q];
  for (const [n, isMale] of Object.entries(people)) {
    assert.equal(stage(n), 60, `${n} has the note`);
    assert.equal(w.server.playerStore.getCached(at[n]!.charId)?.appearance?.isMale, isMale, `${n} looks as they said`);
  }
  at['woman']!.c.sendEvent('JournalEntry', { questId: Q, index: 100 });
  await settle(400);
  assert.deepEqual([stage('sister'), stage('man'), stage('brother'), stage('stranger')], [100, 60, 60, 60], 'the sister goes to Barnand with her, the men still have their note to give');
  at['woman']!.c.sendEvent('JournalEntry', { questId: Q, index: 110 });
  await settle(400);
  assert.deepEqual([stage('woman'), stage('sister'), stage('man'), stage('brother')], [110, 110, 60, 60], 'her thanks are the sister\'s too, as ever');
  at['man']!.c.sendEvent('JournalEntry', { questId: Q, index: 105 });
  await settle(400);
  assert.deepEqual([stage('man'), stage('brother'), stage('woman'), stage('sister'), stage('stranger')], [105, 105, 110, 110, 60], 'a man beside a man is credited as before');
  at['man']!.c.sendEvent('JournalEntry', { questId: Q, index: 115 });
  await settle(400);
  assert.deepEqual([stage('man'), stage('brother'), stage('woman'), stage('sister')], [115, 115, 110, 110]);
});

test('finding 2292: on the retail files it is this one stage of all quests', { skip: storySkip() }, async () => {
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const { scan } = await import('../tools/scan-quests.mjs' as string) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const t = scan(defaultContentList(MW!));
  const only = Object.entries<{ onlyFor?: object }>(t.quests).filter(([, r]) => r.onlyFor).map(([q, r]) => [q, r.onlyFor]);
  assert.deepEqual(only, [[Q, WHERE]]);
  assert.equal(buildEffectTables(t.refEffects, t.quests).sexStages?.get(`${Q}:100`), 'female');
});
