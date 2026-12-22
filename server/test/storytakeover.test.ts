// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2180: the talk steps the audit of the main quest and Tribunal left open (docs/quest-audit/main-tribunal-bloodmoon.md,
// "The takeover replay"): one friend writes every stage before the step and is gone; the other, credited or not, plays the
// step alone. `start`: stages each has by their own talk; `a`: what the one who leaves writes, through the server's credit;
// `b`: what the other brings themselves (gold, an item, a level, a standing); `ask`: their clicks, a topic or a choice, and the answers.
// Played elsewhere: TR_DBAttack 30, TR_MHAttack 100 (s2060), A1_2 20, A1_4 25, A1_1 18 (s2057), B4 41 to B5 (s2058).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rig, storySkip } from './storyreplay';

type S = [string, number];
interface Step { q: string; stage: number; npc: string; cell: string; start?: S[]; a?: S[]; b?: { items?: Record<string, number>; globals?: Record<string, number>; funcs?: Record<string, number> }; ask: [string | number, string][] }
const PIECE = 'misc_dwrv_artifact50', FYR = { npc: 'divayth fyr', cell: 'tower of tel fyr, hall of fyr' }, DRATHA = { npc: 'dratha', cell: 'tel mora, upper tower' };
const HLIRENI = { npc: 'hlireni indavel', cell: 'ald daedroth, antechamber' }, WARES = { npc: 'ten-tongues_weerhat', cell: 'mournhold, pawnbroker' }, HALL = "mournhold, craftsmen's hall";
const MAN: Record<string, number> = { SameSex: 0 };
const STEPS: Step[] = [
  { q: 'a1_7huleeyainformant', stage: 2, npc: 'huleeya', cell: 'vivec, black shalk cornerclub', start: [['a1_v_vivecinformants', 1]], ask: [['troublesome fools', '6972632857616578']] },
  { q: 'a2_1_meetsulmatuul', stage: 35, npc: 'zabamund', cell: "urshilaku camp, zabamund's yurt", start: [['a2_1_meetsulmatuul', 1]], b: { funcs: { 5: 20 } }, ask: [['nerevarine prophecies', '7361308292213827751'], [2, '2832611212443226088']] },
  { q: 'a2_3_corpruscure', stage: 10, ...FYR, start: [['a2_3_corpruscure', 1]], a: [['a2_3_corpruscure', 5]], b: { items: { [PIECE]: 1 } }, ask: [[2, '1713964751441821381']] },
  { q: 'a2_3_corpruscure', stage: 12, ...FYR, start: [['a2_3_corpruscure', 1]], a: [['a2_3_corpruscure', 5]], b: { items: { [PIECE]: 1 } }, ask: [['dwemer piece', '12699311651998919274'], [2, '2106143222751712899']] },
  { q: 'a2_3_corpruscure', stage: 15, ...FYR, start: [['a2_3_corpruscure', 1]], a: [['a2_3_corpruscure', 5], ['a2_3_corpruscure', 12]], b: { items: { [PIECE]: 1 } }, ask: [['dwemer piece', '12699311651998919274'], [1, '264121530229865298']] },
  { q: 'b2_ahemmusasafe', stage: 25, ...HLIRENI, start: [['b2_ahemmusasafe', 1]], a: [['b2_ahemmusasafe', 15]], b: { funcs: { 6: 20 } }, ask: [['player of the game', '5931163601306119252'], [2, '2368029490148805117']] },
  { q: 'b2_ahemmusasafe', stage: 30, ...HLIRENI, start: [['b2_ahemmusasafe', 1]], a: [['b2_ahemmusasafe', 15]], b: { funcs: { 5: 20 } }, ask: [['player of the game', '5931163601306119252'], [2, '11989208482831924119']] },
  { q: 'a2_2_6thhouse', stage: 2, npc: 'caius cosades', cell: "balmora, caius cosades' house", start: [['a2_1_meetsulmatuul', 1]], a: [['a2_1_meetsulmatuul', 60]], ask: [[5, '148482385536758819']] },
  { q: 'b7_drathahort', stage: 30, ...DRATHA, start: [['a2_6_incarnate', 50]], b: { funcs: MAN }, ask: [['telvanni hortator', '3612301291764127765'], [1, '15647131411600330980']] },
  // The one who leaves had begun, which gives a friend without an entry nothing: they hear the question and tell the whole story.
  { q: 'b7_drathahort', stage: 60, ...DRATHA, start: [['a2_6_incarnate', 50]], a: [['b7_drathahort', 30]], b: { funcs: MAN }, ask: [['telvanni hortator', '3612301291764127765'], [1, '15647131411600330980'], [4, '220831367616332370']] },
  { q: 'b8_meetvivec', stage: 25, npc: 'tholer saryoni', cell: 'vivec, high fane', start: [['b8_all_hortator', 1], ['b8_all_nerevarine', 1]], a: [['b8_all_hortator', 50], ['b8_all_nerevarine', 50]], ask: [["temple's doctrine", '31552175137823012'], [1, '2797614330243724767']] },
  { q: 'tr09_journalist', stage: 10, npc: 'granny varis', cell: 'mournhold temple: reception area', start: [['tr09_journalist', 1]], ask: [['anonymous writer', '2650212341770911832']] },
  // 110 for whom he likes; 100 is the same answer for one he does not.
  { q: 'tr09_journalist', stage: 110, npc: 'tienius delitian', cell: 'mournhold, royal palace throne room', start: [['tr09_journalist', 1]], a: [['tr09_journalist', 10], ['tr09_journalist', 60]], ask: [['anonymous writer', '5853306335186408'], [5, '92471633303278']] },
  // The two old people: whichever the friend asks after A has gone finds the other's word in their own journal.
  { q: 'tr09_varis', stage: 50, npc: 'granny varis', cell: 'mournhold temple: reception area', start: [['tr09_journalist', 1], ['tr09_gee-pop', 10]], a: [['tr09_gee-pop', 20]], ask: [['trels varis', '176817386118212416']] },
  { q: 'ms_scrollsales', stage: 20, ...WARES, start: [['ms_scrollsales', 10]], ask: [[3, '196130823143679631']] },
  { q: 'ms_scrollsales', stage: 30, ...WARES, start: [['ms_scrollsales', 10]], a: [['ms_scrollsales', 20]], ask: [['ahnia', '105685401251218947']] },
  { q: 'ms_estatesale', stage: 50, npc: 'arnsa thendas', cell: 'mournhold, thendas manor', start: [['ms_estatesale', 10]], a: [['ms_estatesale', 20]], b: { globals: { pcgold: 700 } }, ask: [['particular item', '27341780087733755'], [1, '5220141162079420788']] },
  // The match itself: her choice is a story count, handed on with the stage.
  { q: 'ms_matchmaker', stage: 100, npc: 'sunel hlas', cell: 'mournhold, trader', start: [['ms_matchmaker', 10]], a: [['ms_matchmaker', 70]], ask: [['marena gilnith', '25964180101920321526']] },
  { q: 'ms_matchmaker', stage: 110, npc: 'goval ralen', cell: 'mournhold, temple courtyard', start: [['ms_matchmaker', 10]], a: [['ms_matchmaker', 80]], ask: [['marena gilnith', '9531286492498716446']] },
  { q: 'merc_calvus', stage: 11, npc: 'calvus horatius', cell: 'mournhold, royal palace: courtyard', start: [['merc_calvus', 1]], b: { items: { gold_001: 250 } }, ask: [['available for hire', '952027324223343'], [4, '764412791127635506']] },
  // The three pieces came to both with the stages that give them.
  { q: 'tr_blade', stage: 60, npc: 'yagak gro-gluk', cell: HALL, start: [['tr_blade', 10]], a: [['tr_blade', 20], ['tr_blade', 35], ['tr_blade', 50]], ask: [['forge the blade', '223891965526824559']] },
];

test('the steps the takeover replay left open are played by the friend who stayed', { skip: storySkip() }, async () => {
  const bad: string[] = [];
  for (const s of STEPS) {
    const r = await rig(), tag = `${s.q} ${s.stage}`;
    try {
      for (const [q, i] of s.start ?? []) for (const n of ['a', 'b']) r.apply(n, `Journal ${q} ${i}`, undefined, true);
      for (const [q, i] of s.a ?? []) {
        r.write('a', q, i);
        if (r.stage('b', q) !== undefined && r.stage('b', q)! < i) bad.push(`${tag}: ${q} ${i} by the one who leaves is not credited (${r.stage('b', q)})`);
      }
      Object.assign(r.st['b']!.items, s.b?.items ?? {});
      r.st['b']!.disposition[s.npc] = 100; // their own standing with the speaker, which several of these lines ask for
      for (const [g, v] of Object.entries(s.b?.globals ?? {})) r.apply('b', `set ${g} to ${v}`, undefined, true);
      let topic = String(s.ask.find(([k]) => typeof k === 'string')?.[0] ?? [...r.db.dials].find(([, d]) => d.infos.has(s.ask[0]![1]))?.[0]), text = '';
      for (const [k, want] of s.ask) {
        if (typeof k === 'string') topic = k;
        const got = r.ask('b', s.npc, topic, s.cell, typeof k === 'number' ? k : undefined, s.b?.funcs);
        if (String(got.info) !== want) bad.push(`${tag}: "${topic}"${typeof k === 'number' ? ` choice ${k}` : ''} answers INFO ${got.info}, not ${want}`);
        text = got.result ?? '';
        r.apply('b', text, s.npc);
      }
      if (r.stage('b', s.q) !== s.stage) bad.push(`${tag}: the friend's journal reads ${r.stage('b', s.q)}`);
    } finally { await r.close(); }
  }
  assert.deepEqual(bad, []);
});
