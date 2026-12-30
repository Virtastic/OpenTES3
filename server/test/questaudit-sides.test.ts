// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The quest audit of friends on opposite sides (docs/quest-audit/opposite-sides.md): a quest of one of them wants
// somebody dead who still has something to say to the other. Over the retail tables, with the server's own rule
// (content-table.ts storyGoesOnWith, finding 1180). Skipped without the retail ESMs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContentTable } from '../src/core/content-table';
import { buildEffectTables, sharedEffect } from '../src/phase/effectcheck';

const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(d, f))));
const skip = mw ? false : 'no retail Morrowind.esm + Tribunal.esm + Bloodmoon.esm under play/mwdata';

/* eslint-disable @typescript-eslint/no-explicit-any */
let loaded: Promise<{ t: any; table: ContentTable }> | undefined;
const data = (): Promise<{ t: any; table: ContentTable }> => (loaded ??= (async () => {
  // @ts-ignore -- plain .mjs tools, no types
  const { scan } = await import('../tools/scan-quests.mjs');
  const t = scan(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(mw!, f)));
  const table = ContentTable.defaults();
  table.effectTables = buildEffectTables(t.refEffects, t.quests);
  table.setStoryKills(t.storyKills);
  table.setStoryTalk(t.talk);
  table.setStoryParts(t.parts);
  return { t, table };
})());

// [who dies, the killer's quest and stage, the friend's quest and stage (0 = not begun)]
type Row = [string, string, number, string, number];
const OPPOSITE: Row[] = [
  // Fighters Guild against Thieves Guild
  ['aengoth', 'fg_killbosses', 10, 'tg_masterhelm', 10], ['big helende', 'fg_killbosses', 10, 'tg_grandmasterretort', 10], ['habasi', 'fg_killbosses', 10, 'tg_diamonds', 10],
  ['stacey', 'fg_bigbosses', 10, 'tg_killhardheart', 10], ['persius mercius', 'tg_enemyparley', 10, 'fg_killcronies', 10], ['sjoring hard-heart', 'tg_killhardheart', 10, 'fg_killbosses', 10],
  ['eydis fire-eye', 'fg_killcronies', 10, 'tg_bitterbribe', 10], ['hrundi', 'tg_hostage', 10, 'fg_tenimbounty', 10],
  // Mages Guild against House Telvanni, the Morag Tong's writs, the Hortator's duels
  ['aryon', 'mg_killtelvanni', 10, 'ht_monopoly', 10], ['therana', 'mg_killtelvanni', 10, 'ht_aurielbow', 10], ['baladas demnevanni', 'mt_writbaladas', 10, 'ht_spybaladas', 10],
  ['dram bero', 'mt_writbero', 10, 'hh_berosupport', 0], ['larrius varro', 'mt_writvarro', 10, 'mv_bastard', 10], ['toris saren', 'mt_writsaren', 10, 'hr_oldflame', 10],
  ['bolvyn venim', 'b5_venimhort', 30, 'hr_archmaster', 10], ['trebonius artorius', 'mg_guildmaster', 50, 'mg_killtelvanni', 10],
  // the Great Houses against each other
  ['brerama selas', 'ht_shishi', 10, 'hr_shishireport', 10], ['faves andas', 'hr_shishireport', 10, 'ht_shishi', 10], ['milyn faram', 'hh_odirniran', 10, 'ht_odirniran', 10], ['remasa othril', 'ht_odirniran', 10, 'hh_odirniran', 10],
  ['neminda', 'hh_disguisedarmor', 10, 'hr_guardsarethi', 50], ['odral helvi', 'hr_calderadisrupt', 10, 'hh_capturespy', 10],
  // Orvas Dren: the Camonna Tong's man, whom the other two Hlaalu councillors' price and Ilmeni's friends want dead, is the way to Hortator too
  ['orvas dren druglord', 'b6_omanihort', 5, 'b6_drenhortator', 0], ['orvas dren druglord', 'b6_uleshort', 5, 'b6_drenhortator', 0],
  ['orvas dren druglord', 'hh_wincamonna', 10, 'b6_drenhortator', 0], ['orvas dren druglord', 'b6_omanihort', 20, 'hh_wincamonna', 10],
  // Raven Rock: one works for Falco, one for Carnius
  ['carnius magius', 'co_13', 20, 'co_12a', 0],
  // slavers and abolitionists, the Temple and the clans, the Ashlanders
  ['im_kilaya', 'mv_slavemule', 10, 'mv_runawayslave', 97], ['ilmeni dren', 'tg_ss_greedyslaver', 10, 'hh_twinlamps1', 0], ['raxle berne', 'tt_galomdeus', 10, 'va_vampcountess', 10],
];
test('finding 1180: who has to kill for their quest does not take the dead from a friend who still needs them', { skip }, async () => {
  const { t, table } = await data();
  const bad: string[] = [];
  for (const [who, kq, ks, fq, fs] of OPPOSITE) {
    const kill = (t.storyKills[who] ?? []).some((k: any) => k.quest === kq && k.index > ks);
    if (!t.quests[kq] || !t.quests[fq]) bad.push(`${who}: no quest ${t.quests[kq] ? fq : kq}`);
    else if (!kill) bad.push(`${who}: ${kq} does not want the death (${JSON.stringify(t.storyKills[who])})`);
    else if (!table.storyGoesOnWith(who, fs ? { [fq]: fs } : {}, [{ [kq]: ks }])) bad.push(`${who}: lost to ${fq} ${fs} (${JSON.stringify(t.talk[who]?.filter((r: any) => r[0] === fq))})`);
  }
  assert.deepEqual(bad, []);
});

// Finding 1181: the friend is not there yet. [who dies, the killer's quest and stage, the friend's quest and stage]
const LATER: Row[] = [
  // the dead speaks only at a later step of the friend's quest
  ['falco galenus', 'co_12', 100, 'co_10', 20], ['im_kilaya', 'mv_slavemule', 10, 'mv_runawayslave', 10], ['neminda', 'hh_disguisedarmor', 10, 'hr_courier', 20],
  ['sonummu zabamat', 'b3_zainabkill', 0, 'mg_wisewoman', 0], ['raxle berne', 'tt_galomdeus', 10, 'va_vampcountess', 30],
  // one quest, a step behind: the death's own script asks for a later stage, so it would write nothing for the friend
  ['draramu hloran', 'il_knightshield', 60, 'il_knightshield', 30], ['velyna seran', 'ms_adulterer', 30, 'ms_adulterer', 20], ['uncle sweetshare', 'bm_moonsugar', 30, 'bm_moonsugar', 10],
  ['erna the quiet', 'bm_womanscorned', 30, 'bm_womanscorned', 10],
  ['ondres nerano', 'hr_honorchallenge', 50, 'hr_honorchallenge', 10], // finding 1852: his script returns unless the stage is 50
];
test('finding 1619: the giant bull netch is for each Fork of Horripilation once', { skip }, async () => {
  const { t, table } = await data(), netch = 'netch_giant_unique', q = 'da_sheogorath';
  assert.deepEqual(t.storyKills[netch].filter((k: any) => k.by).map((k: any) => [k.index, k.from, k.by]), [[55, 10, 'fork_horripilation_unique'], [60, 10, 'fork_horripilation_unique']]);
  for (const at of [10, 20, 30, 40, 50]) assert.equal(table.storyGoesOnWith(netch, { [q]: at }, [{ [q]: 50 }]), true, `a friend at ${at}`);
  assert.equal(table.storyGoesOnWith(netch, {}, [{ [q]: 50 }]), true, 'a friend who has not been to the shrine');
  assert.equal(table.storyGoesOnWith(netch, { [q]: 60 }, [{ [q]: 50 }]), false, 'done with it');
  assert.equal(table.killAhead(netch, { [q]: 50 }), true);
  assert.equal(table.killAhead(netch, { [q]: 50 }, 1), false);
  // Nothing else in the game is made like this one.
  assert.deepEqual(Object.entries(t.storyKills).filter(([, ks]: any) => ks.some((k: any) => k.by)).map(([a]) => a), [netch]);
});

test('finding 1181: nor from a friend who needs them only at a later step', { skip }, async () => {
  const { t, table } = await data();
  const bad: string[] = [];
  for (const [who, kq, ks, fq, fs] of LATER) {
    if (!(t.storyKills[who] ?? []).some((k: any) => k.quest === kq && k.index > ks)) bad.push(`${who}: ${kq} does not want the death (${JSON.stringify(t.storyKills[who])})`);
    else if (!table.storyGoesOnWith(who, fs ? { [fq]: fs } : {}, [ks ? { [kq]: ks } : { [kq]: 1 }])) bad.push(`${who}: lost to ${fq} ${fs}`);
  }
  assert.deepEqual(bad, []);
  assert.equal(table.storyGoesOnWith('draramu hloran', { il_knightshield: 60 }, [{ il_knightshield: 60 }]), false, 'at the step the death counts for, it is shared');
  assert.equal(table.storyGoesOnWith('draugr_aesliip', { bm_draugr: 30 }, [{ bm_draugr: 80 }]), false, 'nor kept where the death writes the stage whatever the friend\'s is');
});

// Finding 2094: each of the six counts the other five, and only a last death at stage 30 writes 40. Dead earlier, they end the quest for good.
test("finding 2094: Toralf and his men stay for a friend who has not armed them yet", { skip }, async () => {
  const { t, table } = await data(), q = 'co_13a', six = ['toralf', 'audmund', 'bryngrim', 'ormvard', 'alfbrand', 'valgeir'];
  const lost: string[] = [];
  for (const who of six) {
    for (const at of [0, 10, 20, 25]) if (!table.storyGoesOnWith(who, at ? { [q]: at } : {}, [{ [q]: 30 }])) lost.push(`${who} at ${at}`);
    assert.equal(table.storyGoesOnWith(who, { [q]: 30 }, [{ [q]: 30 }]), false, `${who}: one fight for two friends at 30`);
  }
  assert.deepEqual(lost, []);
  assert.equal(t.storyKills['tadera andules'][0].from, undefined, 'a body that is found, not a death that is heard once');
});

// Finding 2097, from the review: with one quest only there is no other one that needs the person (Im-Kilaya, Sosia Caristiana, Rigmor
// Halfhand and Gamin Girith were kept for a later line of the quest that wants them dead). And a word they have for the friend now is never lost.
test('finding 2097: the switch changes nothing for a friend with one quest; with two, a word that can be said now is kept', { skip }, async () => {
  const { t, table } = await data(), changed = new Set<string>(), lost = new Set<string>(), later = new Set<string>();
  const going = (q: string): number[] => (t.quests[q]?.stages ?? []).filter((s: number) => s > 0 && !table.effectTables?.questFinishing?.get(q)?.has(s));
  for (const [who, kills] of Object.entries<any>(t.storyKills)) {
    const talk: [string, number, number][] = t.talk[who] ?? [], quests = new Set<string>([...kills.map((k: any) => k.quest), ...talk.map((r) => r[0])]);
    for (const k of kills) for (const ks of going(k.quest).filter((s) => s < k.index && s >= (k.from ?? 0))) for (const q of quests) for (const s of going(q)) {
      const killer = [{ [k.quest]: ks }];
      if (table.storyGoesOnWith(who, { [q]: s }, killer) !== table.storyGoesOnWith(who, { [q]: s }, killer, false, undefined, true)) changed.add(`${who} | ${q} ${s}`);
      if (q === k.quest || table.questItemsCarriedBy(who).length > 0 || !talk.some(([x, , hi]) => x === q && s <= hi)) continue;
      if (table.storyGoesOnWith(who, { [q]: s, [k.quest]: ks }, killer, false, undefined, true)) continue;
      (talk.some(([x, lo, hi]) => x === q && lo <= s && s <= hi) ? lost : later).add(`${who} | ${q} ${s}, both on ${k.quest}`);
    }
  }
  assert.deepEqual([...changed].slice(0, 12), [], `${changed.size} changed`);
  assert.deepEqual([...lost].slice(0, 12), [], `${lost.size} lost`);
  // Still shared: only a later line, in a quest that wants the death itself.
  assert.deepEqual([...new Set([...later].map((x) => x.split(',')[0]!.replace(/ \d+$/, '')))].sort(), ['falco galenus | co_12', 'gamin girith | co_3', 'graring | co_8', 'trebonius artorius | ms_apologies']);
});

// Finding 2097 ([rules] partyKill = "needed"): both have the order, the friend has begun another quest that needs the person's word.
test('finding 2097: with the switch, nobody is taken from a friend whose other quest still needs them; without it, or without such a quest, as before', { skip }, async () => {
  const { t, table } = await data(), taken: string[] = [], people = new Set<string>();
  let shared = 0;
  for (const [who, kills] of Object.entries<any>(t.storyKills)) for (const k of kills) for (const at of (t.quests[k.quest]?.stages ?? []).filter((s: number) => s > 0 && s < k.index && s >= (k.from ?? 0))) {
    for (const [q, lo, hi] of t.talk[who] ?? []) if (!kills.some((x: any) => x.quest === q)) for (const f of (t.quests[q]?.stages ?? []).filter((s: number) => s > 0 && s >= lo && s <= hi && !table.effectTables?.questFinishing?.get(q)?.has(s))) {
      const mine = { [q]: f, [k.quest]: at }, killer = [{ [k.quest]: at }];
      if (table.storyGoesOnWith(who, mine, killer)) continue; // kept already
      shared++; people.add(who);
      if (!table.storyGoesOnWith(who, mine, killer, false, undefined, true)) taken.push(`${who}: ${k.quest} ${at}, ${q} ${f}`);
    }
  }
  assert.ok(people.size > 40 && shared > 200, `the rule without the switch takes ${people.size} people in ${shared} cases`);
  assert.deepEqual([...new Set(taken.map((x) => x.split(':')[0]))].filter((who) => table.questItemsCarriedBy(who!).length === 0), [], 'only a body with a quest item on it, killed without an order');
  for (const [who, q] of [['eydis fire-eye', 'fg_killcronies'], ['baladas demnevanni', 'mt_writbaladas'], ['therana', 'mt_writtherana'], ['aryon', 'mg_killtelvanni']] as const) {
    assert.equal(table.storyGoesOnWith(who, { [q]: 10 }, [{ [q]: 10 }], false, undefined, true), false, `${who}: a friend with only the order shares it`);
  }
});

test('finding 1180: friends on the same quest still share its kill', { skip }, async () => {
  const { t, table } = await data();
  const bad: string[] = [], spared: string[] = [];
  for (const [who, kills] of Object.entries<any>(t.storyKills)) {
    if (kills.some((k: any) => k.by)) continue; // finding 1619: each by the thing in their own hand
    for (const k of kills) {
      const at = Math.max(...[1, ...(t.quests[k.quest]?.stages ?? [])].filter((s: number) => s < k.index && !t.quests[k.quest]?.branches?.includes(s)));
      // Finding 2096: at a stage where nobody asks after the death, and the dead still has their own word to say, it is no kill of the quest's.
      const kept = kills.every((x: any) => x.quest !== k.quest || x.index <= at || x.mute?.includes(at)) && (t.talk[who] ?? []).some(([q, , hi]: any) => q === k.quest && at <= hi);
      if (kept) spared.push(`${who} ${k.quest} ${at}`);
      if (Number.isFinite(at) && at >= (k.from ?? 0) && table.storyGoesOnWith(who, { [k.quest]: at }, [{ [k.quest]: at }]) !== kept) bad.push(`${who} ${k.quest}:${k.index} at ${at}`);
    }
  }
  assert.equal(bad.length, 0, `${bad.length}: ${bad.slice(0, 8).join('; ')}`);
  // Im-Kilaya: whoever brings him Rabinna (95, 112) still has his thanks to come (114, the step only he can go on from), and no line asks after his death there.
  // Not Fevyn Ralen: the last stage before Cassius hears of his death is 100, and his last word is at 90. At 90 itself he stays: "finding 2096", above.
  assert.deepEqual([...new Set(spared)].sort(), ['im_kilaya mv_slavemule 112', 'im_kilaya mv_slavemule 95'], 'and nobody else');
});

test('finding 2332: who must live for a friend\'s quest is not taken by the blow of somebody without it', { skip }, async () => {
  const { t, table } = await data();
  const kept = new Set<string>();
  for (const [who, kills] of Object.entries<any>(t.storyKills)) if (!t.talk[who]) for (const q of new Set<string>(kills.map((k: any) => k.quest))) for (const at of t.quests[q]?.stages ?? []) {
    if (table.storyGoesOnWith(who, { [q]: at }, [{}]) && kills.some((k: any) => k.harm)) kept.add(who);
  }
  assert.deepEqual([...kept].sort(), ['assantushansar', 'bm_bear_be_unique', 'brethas deras', 'bulfim_gra_shugarz', 'gureryne selvilo', 'kwama queen_gnisis', 'lette']);
  assert.equal(table.storyGoesOnWith('brethas deras', { hr_cowarddisgrace: 10 }, [{}]), false, 'his death is what the quest is for; only once that is done nothing good comes of it');
  for (const at of [10, 50]) assert.equal(table.storyGoesOnWith('lette', { tt_curingtouch: at }, [{}]), true, `to be cured, ${at}`);
  assert.equal(table.storyGoesOnWith('lette', { tt_curingtouch: 100 }, [{}]), false, 'cured');
  assert.equal(table.storyGoesOnWith('lette', { tt_curingtouch: 10 }, [{ tt_curingtouch: 10 }]), false, 'both on it: shared, as every kill on one quest');
  for (const [who, q, at] of [['lugrub gro-ogdum', 'il_widowland', 70], ['meryaran', 'ic28_urjorad', 1], ['darns tedalen', 'hh_indesp4', 10], ['bm_werewolf_ritual', 'bm_wolfgiver', 105]] as const) {
    assert.ok(t.storyKills[who]?.length > 0, who);
    assert.equal(table.storyGoesOnWith(who, { [q]: at }, [{}]), false, `${who}: a death the quest pays for, or lives by`);
  }
});

// Finding 2740: an end of a quest that is a right, and a death that takes it back.
test('finding 2740: the clan\'s cattle: a friend\'s blow does not cast out who may feed on them', { skip }, async () => {
  const { t, table } = await data(), clans = [['va_vamphunter', 100], ['va_vampcountess', 60], ['va_vampamulet', 40]] as const;
  const cattle = Object.keys(t.storyKills).filter((a) => a.startsWith('cattle_')), lost: string[] = [];
  assert.equal(cattle.length, 19);
  for (const who of cattle) for (const [q, at] of clans) for (const [killer, alone, kept] of [[{}, false, true], [{ [q]: at - 10 }, false, true], [{ [q]: at }, false, false], [{ [q]: at }, true, true]] as const) {
    if (table.storyGoesOnWith(who, { [q]: at }, [killer], false, undefined, false, alone) !== kept) lost.push(`${who} ${q} ${JSON.stringify(killer)} ${alone}`);
  }
  assert.deepEqual(lost.slice(0, 8), [], `${lost.length} wrong`);
  assert.equal(table.storyGoesOnWith(cattle[0]!, { va_vamphunter: 100 }, [{ va_vampamulet: 40 }]), true, 'a friend of another clan');
  // Nobody else in the game: a death whose script writes a stage only from an end of the quest on.
  const others = Object.entries<any>(t.storyKills).filter(([, ks]) => ks.some((k: any) => k.fails && k.from !== undefined && table.effectTables?.questFinishing?.get(k.quest)?.has(k.from)));
  assert.deepEqual(others.map(([a]) => a).filter((a) => !a.startsWith('cattle_')), []);
});

// Finding 2549: people who carry a thing the killer's quest is for, and whom the friend's quest still needs. Both have some other quest in common.
const CARRIERS: [string, string, number, string, number][] = [ // who, the killer's quest and stage, the friend's
  ['vedam dren', 'hh_stronghold', 10, 'hh_wincamonna', 10], ['baren alen', 'hh_stronghold', 10, 'hh_bankfraud', 10], ['gavis velas', 'romance_ahnassi', 85, 'ms_summoner', 10],
  ['sovor trandel', 'tg_manorkey', 50, 'tg_manorkey', 10], ['galtis guvron', 'hr_sixthhousebase', 50, 'hr_sixthhousebase', 10], ['alven salas', 'ht_blackjinx', 50, 'ht_blackjinx', 10], ['j\'zhirr', 'eb_express', 40, 'eb_express', 20],
];
test('finding 2549: a thing in the dead one\'s pocket does not take them from a friend who still has to speak with them', { skip }, async (ctx) => {
  const { t, table } = await data();
  ctx.mock.method(table, 'questItemsCarriedBy', () => ['a thing']);
  const lost: string[] = [];
  for (const [who, kq, ks, fq, fs] of CARRIERS) {
    assert.ok(t.quests[kq] && t.quests[fq] && t.talk[who], `${who}: ${kq}, ${fq}`);
    if (!table.storyGoesOnWith(who, { [fq]: fs, a1_1_findspymaster: 5 }, [{ [kq]: ks, a1_1_findspymaster: 5 }])) lost.push(`${who}: ${fq} ${fs}`);
  }
  assert.deepEqual(lost, []);
  assert.equal(table.storyGoesOnWith('sovor trandel', { tg_manorkey: 50, a1_1_findspymaster: 5 }, [{ tg_manorkey: 50, a1_1_findspymaster: 5 }]), false, 'nothing left to say: the thing is for both');
});

// Finding 2096: a death somebody asks after at one stage of the way is no use to a friend at another, where the quest needs the person's own word.
const ASKED_ONCE: [string, string, number[], number][] = [ // who, the quest, the stages where only they can move it, one where the death counts
  ['gamin girith', 'co_3', [20], 10], ['hecerinde', 'tg_balmoradefenses', [10, 20], 50], ['bivale teneran', 'hh_indesp3', [10], 0], ['joncis dalomax', 'il_rescueknight', [10], 0],
  ['ralen tilvur', 'hh_guardmerchant', [10], 0], ['dangor', 'fg_elithpalsupply', [10], 0], ['novor drethan', 'fg_dissaplamine', [10], 0],
  ['fevyn ralen', 'eb_invisible', [20, 60, 90], 10], ['trebonius artorius', 'ms_apologies', [7], 5],
];
test('finding 2096: nobody asks after them at this step: they stay with the friend who still has to speak with them', { skip }, async () => {
  const { t, table } = await data(), lost: string[] = [];
  for (const [who, q, stages, counts] of ASKED_ONCE) {
    for (const at of stages) {
      assert.ok(t.quests[q]?.stages.includes(at), `${q} ${at}`);
      for (const killer of [{ [q]: at }, { [q]: counts || at }, {}]) if (!table.storyGoesOnWith(who, { [q]: at }, [killer])) lost.push(`${who} at ${q} ${at}, the killer at ${JSON.stringify(killer)}`);
    }
    if (counts) assert.equal(table.storyGoesOnWith(who, { [q]: counts }, [{ [q]: counts }]), false, `${who}: shared where the death is asked after`);
  }
  assert.deepEqual(lost, []);
});

test('finding 2333: a step that is thanked for with more or with less of one thing is each friend\'s own: Lassnr\'s pelts, Ranis Athrys\'s potions, and no other', { skip }, async () => {
  const { t } = await data();
  const picks: string[] = Object.entries(t.quests as Record<string, { pick?: number[] }>).flatMap(([q, v]) => (v.pick ?? []).map((i) => `${q.toLowerCase()} ${i}`));
  assert.deepEqual(['bm_tymvaul 100', 'mg_joinus 100'].filter((k) => !picks.includes(k)), []);
  assert.equal(picks.length, 69, 'the 65 whose lines give different things (finding 504), these two, and the two of finding 2684');
  const own = buildEffectTables({}, t.quests).pickStages;
  assert.deepEqual([own?.get('bm_tymvaul')?.has(100), own?.get('mg_joinus')?.has(100), own?.get('bm_tymvaul')?.has(50)], [true, true, false]);
});

test('finding 2096: a quest\'s thing on the dead one: two friends who both still have to speak with him are both after it', { skip }, async (ctx) => {
  const { table } = await data(), q = 'tg_ss_greedyslaver';
  ctx.mock.method(table, 'questItemsCarriedBy', () => ['a ring']);
  for (const at of [10, 20]) assert.equal(table.storyGoesOnWith('brallion', { [q]: at }, [{ [q]: at }]), false, `shared at ${at}`);
  assert.equal(table.storyGoesOnWith('brallion', { [q]: 10 }, [{}]), true, 'not with somebody who is not on that quest');
  // Trebonius carries things of other quests: at 7 a friend who also has his errand about the Dwemer keeps him.
  assert.equal(table.storyGoesOnWith('trebonius artorius', { ms_apologies: 7, mg_dwarves: 10 }, [{ ms_apologies: 7 }]), true);
});

// Finding 2551: a murder nobody's quest asked for, by a friend who has one quest with the dead in common with me. Every pair of quests of one speaker.
test('finding 2551: a quest of mine that the killer is not on keeps the person for me, whatever else we have together', { skip }, async () => {
  const { t, table } = await data(), lost: string[] = [], useless: string[] = [];
  let pairs = 0;
  const late = (q: string, lo: number, hi: number): number | undefined => (t.quests[q]?.stages ?? []).find((s: number) => s >= Math.max(1, lo) && s <= hi && !t.quests[q].branches?.includes(s));
  for (const [who, rows] of Object.entries<any>(t.talk)) {
    const at = rows.map(([q, lo, hi]: any) => [q, late(q, lo, hi)]).filter(([, s]: any) => s !== undefined) as [string, number][];
    const orders = (q: string, s: number): any[] => (t.storyKills[who] ?? []).filter((k: any) => k.quest === q && s < k.index && s >= Math.max(k.from ?? 0, k.asks ?? 0) && !k.mute?.includes(s));
    for (const [a, sa] of at) for (const [b, sb] of at) {
      if (a === b || (t.storyKills[who] ?? []).some((k: any) => (k.quest === a && sa < k.index && sa >= (k.from ?? 0)) || k.by)) continue; // ordered: the other findings
      pairs++;
      if (!table.storyGoesOnWith(who, { [a]: sa, [b]: sb }, [{ [a]: sa }])) lost.push(`${who}: ${a} ${sa} together, ${b} ${sb} alone`);
      // Whoever is kept with an order for this death at this very step has the other road, their word, at the same step.
      else if (orders(b, sb).some((k) => !k.fails) && !rows.some(([q, lo, hi]: any) => q === b && sb >= lo && sb <= hi)) useless.push(`${who}: ${b} ${sb}`);
    }
  }
  assert.ok(pairs > 1000, String(pairs));
  assert.equal(lost.length, 0, `${lost.length} of ${pairs}: ${lost.slice(0, 8).join('; ')}`);
  assert.equal(useless.length, 0, useless.slice(0, 8).join('; '));
  for (const [who, a, sa, b, sb] of [['bivale teneran', 'mv_traderlate', 10, 'hh_indesp3', 10], ['vedam dren', 'hh_winsaryoni', 10, 'hh_wincamonna', 5]] as const) {
    assert.equal(table.storyGoesOnWith(who, { [a]: sa, [b]: sb }, [{ [a]: sa }]), true, who);
    assert.equal(table.storyGoesOnWith(who, { [a]: sa }, [{ [a]: sa }]), false, `${who}: one quest, the same step for both: shared (OT3-2380 C)`);
  }
});

test('finding 2551, the rest: whoever has only something to do in my quest is kept for me, unless my quest asks for the death or the killer waits for the same', { skip }, async () => {
  const { t, table } = await data(), lost: string[] = [], useless: string[] = [], shared: string[] = [];
  let seen = 0;
  for (const [who, rows] of Object.entries<any>(t.parts)) for (const [q, lo, hi, alive] of rows) {
    if (alive !== 1) continue;
    for (const s of (t.quests[q]?.stages ?? []).filter((x: number) => x >= lo && x <= hi && table.effectTables!.questFinishing?.get(q)?.has(x) !== true)) {
      seen++;
      const ordered = (t.storyKills[who] ?? []).some((k: any) => k.quest === q && s < k.index && s >= Math.max(k.from ?? 0, k.asks ?? 0) && !k.fails && !k.harm && !k.mute?.includes(s) && table.effectTables!.deathEndings?.get(q)?.has(k.index) !== true);
      const kept = table.storyGoesOnWith(who, { [q]: s }, [{}]);
      if (!kept && !ordered) lost.push(`${who}: ${q} ${s}`);
      if (kept && ordered && !t.talk[who]?.length) useless.push(`${who}: ${q} ${s}`);
      if (!(t.talk[who]?.length || t.storyKills[who]?.length) && table.storyGoesOnWith(who, { [q]: s }, [{ [q]: s }])) shared.push(`${who}: ${q} ${s}`);
    }
  }
  assert.ok(seen > 20, String(seen));
  for (const [name, list] of Object.entries({ lost, useless, shared })) assert.equal(list.length, 0, `${name}, ${list.length} of ${seen}: ${list.slice(0, 8).join('; ')}`);
  assert.equal(table.storyGoesOnWith('alfbrand', { co_13a: 20 }, [{}]), true, 'one of the Nords who take their arms');
});

test('finding 2332, partyFailure = "killer": the bad end is the killer\'s alone, an order carried out is still for both', { skip }, async () => {
  const { t, table } = await data();
  const both = (who: string, q: string, at: number, alone: boolean): boolean => table.storyGoesOnWith(who, { [q]: at }, [{ [q]: at }], false, undefined, false, alone);
  for (const [who, q, at] of [['lette', 'tt_curingtouch', 10], ['din', 'mv_monsterdisease', 10], ['paur maston', 'mv_tradermissed', 10], ['dandsa', 'il_damsel', 50]] as const) {
    assert.deepEqual([both(who, q, at, false), both(who, q, at, true)], [false, true], who);
  }
  const wrong: string[] = [];
  for (const [who, kills] of Object.entries<any>(t.storyKills)) for (const k of kills) {
    if (k.quest === undefined || k.harm || (who.startsWith('cattle_') && k.fails)) continue; // the cattle: a failure too, the killer's alone (finding 2740, above)
    const at = Math.max(k.from ?? 0, k.asks ?? 0, ...(t.quests[k.quest]?.stages ?? []).filter((s: number) => s < k.index)); // the last step before a death that is no failure
    if (at < k.index && both(who, k.quest, at, false) !== both(who, k.quest, at, true)) wrong.push(`${who} ${k.quest} ${at}`);
  }
  assert.deepEqual(wrong, []);
});

test('finding 1180: somebody both sides want dead is dead for both, once they have nothing left to say', { skip }, async () => {
  const { table } = await data();
  for (const [who, kq, fq, at] of [['sjoring hard-heart', 'tg_killhardheart', 'fg_killhardheart', 10], ['bolvyn venim', 'b5_venimhort', 'hr_archmaster', 50]] as const) {
    assert.equal(table.storyGoesOnWith(who, { [fq]: at }, [{ [kq]: 10 }]), false, who);
  }
});

test('the spirit bear, hunted by a human and a werewolf of one party (BM_BearHunt1, BM_BearHunt2)', { skip }, async () => {
  const { table } = await data();
  const bear = 'bm_bear_spr_unique';
  assert.equal(table.storyGoesOnWith(bear, { bm_bearhunt2: 30 }, [{ bm_bearhunt1: 60 }]), false, 'its death writes a stage for each of them: shared');
  assert.equal(table.storyGoesOnWith(bear, { bm_bearhunt1: 60 }, [{ bm_bearhunt2: 30 }]), false, 'the other way round too');
  assert.equal(table.storyGoesOnWith(bear, { bm_bearhunt2: 10 }, [{ bm_bearhunt1: 60 }]), true, 'too soon for the wolf: it stays theirs to kill (finding 1181)');
});

test('finding 1180: Krish, whom one hunts for Karstaag and the other needs to open the door', { skip }, async () => {
  const { table } = await data();
  const krish = 'bm_riekling_krish_uniqu', wolf = { bm_frostgiant2: 50 };
  assert.equal(table.storyGoesOnWith(krish, { bm_frostgiant1: 50 }, [wolf]), true, 'the human keeps him, though his death writes a stage of theirs (85, the failure)');
  assert.equal(table.storyGoesOnWith(krish, { bm_frostgiant2: 50 }, [wolf]), false, 'a second wolf shares him: his death is counted');
  assert.equal(table.storyGoesOnWith(krish, { bm_frostgiant1: 10 }, [wolf]), true, 'the human on the way there (finding 1181)');
});

// Finding 1284: a death no stage names, chosen all the same: a line of the killer's own began the fight, or it makes them the guild's head.
test('finding 1284: Eno Hlaalu, Divayth Fyr and a murdered guild head stay with a friend on the same quest who only stood by', { skip }, async () => {
  const { t, table } = await data();
  table.setScriptClasses(t.scriptClasses);
  const ROWS: [string, Record<string, number>, Record<string, number>][] = [
    ['eno hlaalu', { mt_grandmaster: 20, mt_s_balancedarmor: 10 }, { mt_s_balancedarmor: 10 }], // "Slay him"
    ['divayth fyr', { a2_3_corpruscure: 10 }, { a2_3_corpruscure: 10 }], // "you have killed someone dear to me"
    ['sjoring hard-heart', { fg_bigbosses: 10 }, { fg_bigbosses: 10 }],
  ];
  for (const [who, killer, friend] of ROWS) {
    assert.equal(table.storyGoesOnWith(who, friend, [killer], true), true, `${who}: the friend's story goes on`);
    assert.equal(table.storyGoesOnWith(who, friend, [killer]), false, `${who}: just killed, by nobody's word: shared as before`);
  }
  assert.equal(table.storyGoesOnWith('sjoring hard-heart', { fg_killhardheart: 10 }, [{ fg_killhardheart: 10 }], true), false, 'both were sent to kill him: both have');
  const heads = [...new Set(Object.values<any>(t.scriptClasses).flatMap((r) => r.attachedTo ?? []))].filter((a: any) => table.isKillEffect(a, 'faction')).sort();
  assert.deepEqual(heads, ['bolvyn venim', 'eno hlaalu', 'sjoring hard-heart', 'trebonius artorius', 'varus vatinius'], 'whose death raises the killer');
});

// The clan war (va_vamphunter 90, va_vampcountess 50, va_vampamulet 30) counts every vampire of the two other clans, their heads too.
// No stage names those deaths. A friend of the dead's own clan needs the head from their first errand to the war itself.
test('two vampires of one party, each of another clan: the war of one does not take the other\'s clan head', { skip }, async () => {
  const { table } = await data();
  const CLANS: [string, string, number, string, number[]][] = [ // the head, their clan's line and its war, a rank-and-file vampire, the stages with an errand open
    ['dhaunayne aundae', 'va_vamphunter', 90, 'mororurg', [0, 60, 70, 80]],
    ['raxle berne', 'va_vampcountess', 50, 'gergio', [0, 10, 40, 50]],
    ['volrina quarra', 'va_vampamulet', 30, 'areas', [0, 10, 30]],
  ];
  for (const [head, line, , common, errands] of CLANS) for (const [, theirs, war] of CLANS) {
    if (theirs === line) continue;
    for (const at of errands) assert.equal(table.storyGoesOnWith(head, at ? { [line]: at } : {}, [{ [theirs]: war }]), true, `${head} for ${line} ${at}, killed in ${theirs}`);
    assert.equal(table.storyGoesOnWith(common, { [theirs]: war }, [{ [theirs]: war }]), false, `${common}: counts for both friends of one clan`);
  }
});

// Findings 1182 and 1183: people one friend's quest hides or moves. [who, how, the quest, the causer's stage, the friend's]
const GONE: [string, 'disable' | 'move', string, number, number][] = [
  // the friend is further on: she is back, or was sent on
  ['edwinna elbert', 'disable', 'tg_lootaldruhnmg', 10, 100], ['erranil', 'disable', 'tg_lootaldruhnmg', 10, 100], ['movis darys', 'disable', 'tg_lootaldruhnmg', 10, 100],
  ['mehra milo', 'move', 'a2_4_milogone', 1, 20], ['edd theman', 'disable', 'ht_eddiering', 50, 70], ['svenja snow-song', 'disable', 'bm_meadhall', 40, 70],
  ['saenus lusius', 'disable', 'bm_smugglers', 35, 93], ['gaea artoria', 'disable', 'bm_smugglers', 30, 93],
  // a step behind: not beside the causer when they took it, or the step is each character's own
  ['ingwold', 'disable', 'ms_hatandskirt', 50, 1], ['satyana', 'disable', 'ms_arenimtomb', 100, 50],
  ['glenmoril_witch_cave', 'disable', 'bm_wolfgiver', 30, 20], ['karrod', 'move', 'tr_champion', 20, 10],
];
test('findings 1182, 1183: whom one friend\'s quest sends away stays for a friend who is further on, or not there yet', { skip }, async () => {
  const { t, table } = await data();
  const bad: string[] = [];
  for (const [who, how, q, his, theirs] of GONE) {
    if (!sharedEffect(table.effectTables!, how, who, { [q]: his }, { [q]: his })) bad.push(`${who}: ${q} ${his} does not ${how} them for a friend at the same step`);
    if (sharedEffect(table.effectTables!, how, who, { [q]: theirs }, { [q]: his })) bad.push(`${who}: ${how} by ${q} ${his} reaches a friend at ${theirs}`);
    if (!t.quests[q]?.stages.includes(theirs)) bad.push(`${q} has no ${theirs}`);
  }
  assert.deepEqual(bad, []);
});

// [who dies, the quest of both, where the leader stands, where the friend stands]: at the friend's stage only the one who dies
// can move the quest on. The first list was lost before finding 1273, the second stays the kill of both.
const ASKED_LATER: [string, string, number, number][] = [
  ['hroldar the strange_b', 'co_9a', 70, 10], ['foryn gilnith', 'mv_deadtaxman', 70, 40], ['saprius entius', 'il_protectentius', 70, 10], ['malexa', 'mv_cultistvictim', 41, 20],
  ['athelyn malas', 'ms_crimsonplague', 50, 40], ['marcel maurard', 'eb_actor', 60, 20], ['elbert nermarc', 'ms_scrollsales', 50, 10], ['daren adryn', 'romance_ahnassi', 40, 30],
];
test('finding 1273: a friend whose quest does not ask after the dead yet keeps them, one whose quest does shares the kill', { skip }, async () => {
  const { table } = await data();
  const lost = ASKED_LATER.filter(([who, q, lead, friend]) => !table.storyGoesOnWith(who, { [q]: friend }, [{ [q]: lead }])).map(([who, q, , f]) => `${who}: lost to ${q} ${f}`);
  assert.deepEqual(lost, []);
  const alone = ASKED_LATER.filter(([who, q, lead]) => table.storyGoesOnWith(who, { [q]: lead }, [{ [q]: lead }])).map(([who, q, l]) => `${who}: not shared at ${q} ${l}`);
  assert.deepEqual(alone, []);
});

test('finding 1005: nor from a friend whose own quest nobody can begin once they are dead', { skip }, async () => {
  const { t, table } = await data();
  const spared = (who: string, friend: Record<string, number>, leader: Record<string, number>): boolean => table.storyGoesOnWith(who, friend, [leader]);
  // Ten-Tongues speaks of his offers (10) only while Ahnia lives: the pawnbroker, not she, is who the friend needs.
  assert.equal(spared('ahnia', {}, { ms_scrollsales: 30 }), true, 'Ahnia is alive for a friend who has not heard of the offers');
  assert.equal(spared('ahnia', { ms_scrollsales: 30 }, { ms_scrollsales: 30 }), false, 'both on it: she is dead for both');
  assert.equal(spared('ahnia', { ms_scrollsales: 100 }, { ms_scrollsales: 30 }), false, 'nothing is left for them');
  assert.equal(spared('dravil indrano', {}, { ms_performers: 30 }), true, 'Meryn sends nobody on the stage once Dravil is dead');
  assert.equal(spared('dravil indrano', { ms_performers: 30 }, { ms_performers: 30 }), false, 'his death is what both play for');
  assert.equal(spared('velyna seran', {}, { ms_adulterer: 30 }), true, 'Deldrise asks nobody once Velyna is dead');
  // Whoever has a line for "they are dead already" that goes on needs nobody spared: the giver sends them to the end.
  assert.equal(spared('rufinus alleius', {}, { fg_silencemagistrate: 10 }), false, 'Lorbumol takes the deed as done');
  assert.deepEqual(t.talk['ahnia'], [['ms_scrollsales', 0, 0]]);
});

// Finding 1286: the friend's quest has not begun. The victim's own OnDeath writes the stage only from a later one on, and no
// line asks after the death before: who has it already when the quest begins has nobody left to kill.
const NOT_BEGUN: [string, string, number][] = [
  ['bm_udyrfrykte', 'bm_meadhall', 30], ['golden saint_staada', 'da_azura', 10], ['ano vando', 'va_vamphunter', 20], ['merta', 'va_vampcountess', 20],
  ['corprus_stalker_danar', 'eb_deadmen', 30], ['grandfather frost', 'bm_moonsugar', 30], ['bm_bear_spr_unique', 'bm_bearhunt1', 60],
];
test('finding 1286: a friend who has not begun the quest keeps its quarry when they only stood by', { skip }, async () => {
  const { t, table } = await data();
  const lost = NOT_BEGUN.filter(([who, q, at]) => !table.storyGoesOnWith(who, {}, [{ [q]: at }])).map(([who, q]) => `${who}: lost to ${q}`);
  assert.deepEqual(lost, []);
  // where nobody was on the quest, and where the death is asked after later (a writ), it is shared as before
  assert.equal(table.storyGoesOnWith('merta', {}, [{}]), false, 'nobody\'s quest asked for the kill, and no line asks for her to be alive');
  // Svenja tells of the attack (BM_MeadHall 10) only while the beast lives (finding 1005): whoever stood by keeps it, asked for or not.
  assert.equal(table.storyGoesOnWith('bm_udyrfrykte', {}, [{}]), true, 'the quest could never begin for them');
  assert.ok(t.talk['bm_udyrfrykte'].some((r: any) => r.join() === 'bm_meadhall,0,0'), 'by Svenja\'s line');
  assert.equal(table.storyGoesOnWith('mathyn bemis', {}, [{ mt_writbemis: 10 }]), false, 'a writ counts a man who is dead already');
  assert.equal(table.storyGoesOnWith('bm_udyrfrykte', { bm_meadhall: 30 }, [{ bm_meadhall: 30 }]), false, 'friends on the quest share it');
  // nobody else on the retail list is left out
  const left: string[] = [];
  for (const [who, kills] of Object.entries<any>(t.storyKills)) for (const k of kills) {
    if (!(k.from > 0) || t.quests[k.quest]?.branches?.includes(k.index) || kills.some((r: any) => r.quest === k.quest && r.from === undefined && (r.asks ?? 0) < k.index)) continue;
    if (!table.storyGoesOnWith(who, {}, [{ [k.quest]: k.from }])) left.push(`${who} ${k.quest}:${k.index}`);
  }
  assert.equal(left.length, 0, `${left.length}: ${left.slice(0, 10).join('; ')}`);
});

// Finding 1007: nor from a friend in the middle of a quest, when a later line of somebody else in it asks that they live.
test('finding 1007: a friend on the way keeps whom a later step of their quest needs alive', { skip }, async () => {
  const { table } = await data();
  const spared = (who: string, friend: Record<string, number>, leader: Record<string, number>): boolean => table.storyGoesOnWith(who, friend, [leader]);
  // Graring takes the stalhrim of Falco's man (CO_8 40 to 50) only while Aenar and Hidar live; Carnius's man has all three killed (CO_8a 20).
  for (const who of ['aenar', 'hidar']) {
    for (const at of [10, 20, 30, 40]) assert.equal(spared(who, { co_choice: 40, co_8: at }, { co_choice: 50, co_8a: 10 }), true, `${who} at CO_8 ${at}`);
    assert.equal(spared(who, { co_choice: 40, co_8: 50 }, { co_choice: 50, co_8a: 10 }), false, `${who}: nothing asks for them after it`);
    assert.equal(spared(who, { co_choice: 50, co_8a: 10 }, { co_choice: 50, co_8a: 10 }), false, 'two of Carnius\'s people share the job');
  }
  // Trebonius hears the spy's name (MG_SpyCatch 80) only while Itermerel and Tashpi live: two guild jobs a friend may botch, or be paid for.
  for (const at of [10, 60, 80]) {
    assert.equal(spared('itermerel', { mg_spycatch: at }, { mg_escortscholar2: 10 }), true, `Itermerel at MG_SpyCatch ${at}`);
    assert.equal(spared('tashpi ashibael', { mg_spycatch: at }, { mg_killnecro2: 10 }), true, `Tashpi at MG_SpyCatch ${at}`);
  }
  // Over the retail files: whoever a friend's other quest has killed is left to everybody whose own quest under way still needs them.
  const { t } = await data(), lost: string[] = [];
  let n = 0;
  for (const [actor, rows] of Object.entries<any>(t.talk)) for (const k of t.storyKills[actor] ?? []) for (const [q, lo, hi] of rows) {
    if (!k.quest || q === k.quest) continue;
    const first = Math.max(k.from ?? 0, k.asks ?? 0, 1), his = { [k.quest]: first < k.index ? first : k.index - 1 };
    for (const at of t.quests[q]?.stages ?? []) {
      if (at < Math.max(1, lo) || at > hi || table.effectTables!.questFinishing?.get(q)?.has(at)) continue;
      n++;
      if (!spared(actor, { [q]: at }, his)) lost.push(`${actor}, killed for ${k.quest} ${k.index}: ${q} ${at}`);
    }
  }
  assert.ok(n > 1200, `only ${n} cases`);
  assert.deepEqual(lost.slice(0, 10), []);
});

// Finding 1008: nor a death their quest wants in one place only. The duels of Vivec's arena: the opponent's own script writes the
// stage for a player who stands in the arena, and nothing brings a dead one there.
const DUELS: [string, string, number][] = [
  ['bolvyn venim', 'b5_venimhort', 30], ['bolvyn venim', 'hr_archmaster', 50], ['trebonius artorius', 'mg_guildmaster', 50], ['varus vatinius', 'il_grandmaster', 10], ['garding', 'hh_berosupport', 50],
];
test('finding 1008: a friend whose duel is still to come keeps an opponent who was killed anywhere else', { skip }, async () => {
  const { t, table } = await data();
  const spared = (who: string, friend: Record<string, number>, leader: Record<string, number>, where: string): boolean => table.storyGoesOnWith(who, friend, [leader], false, where);
  for (const [who, quest, at] of DUELS) {
    assert.equal(spared(who, { [quest]: at }, {}, 'balmora, council club'), true, `${who}, murdered elsewhere beside a friend at ${quest} ${at}`);
    // Two on the same quest: nothing is written for either, so nothing is done yet. Garding's death out there is a failure of the quest (200), and theirs together (1288).
    assert.equal(spared(who, { [quest]: at }, { [quest]: at }, 'balmora, council club'), who !== 'garding', `${who}: and by somebody on the same quest`);
    assert.equal(spared(who, { [quest]: at }, { [quest]: at }, 'Vivec, Arena Pit'), false, `${who} in the pit: the duel is for both`);
  }
  // Two quests that both want Trebonius dead: the apology is content with him dead anywhere, the Arch-Mage's duel is not.
  assert.equal(spared('trebonius artorius', { mg_guildmaster: 50 }, { ms_apologies: 10 }, 'vivec, guild of mages'), true);
  assert.deepEqual([...new Set(Object.entries<any>(t.storyKills).flatMap(([who, rows]) => rows.filter((k: any) => k.place).map((k: any) => `${who} ${k.quest}:${k.index} ${k.place}`)))].sort(), [
    'bolvyn venim b5_venimhort:50 vivec, arena pit', 'bolvyn venim hr_archmaster:70 vivec, arena pit', 'garding hh_berosupport:70 vivec, arena pit',
    'rothis nethan hr_cowarddisgrace:70 vivec, arena', 'trebonius artorius mg_guildmaster:100 vivec, arena', 'varus vatinius il_grandmaster:100 vivec, arena pit',
  ]);
});

// Finding 1009: nor somebody on the way to safety behind them. After their last line it is their own script that writes the end of the
// quest, where they arrive: no line of theirs is left, and the kill of a friend's other quest was shared.
test('finding 1009: a friend keeps whom they are escorting when somebody else\'s quest has them killed', { skip }, async () => {
  const { table } = await data();
  const spared = (who: string, friend: Record<string, number>, leader: Record<string, number>): boolean => table.storyGoesOnWith(who, friend, [leader]);
  assert.equal(spared('vedelea othril', { hh_odirniran: 50 }, { ht_odirniran: 10 }), true, 'Hlaalu\'s friend brings her home, Telvanni\'s has her killed');
  assert.equal(spared('vedelea othril', { hh_odirniran: 70 }, { ht_odirniran: 10 }), false, 'she is home');
  assert.equal(spared('assaba-bentus', { il_rescuehermit: 25 }, { b4_erabenimsunkill: 0 }), true, 'the hermit on his way');
  assert.equal(spared('assaba-bentus', { il_rescuehermit: 30 }, { b4_erabenimsunkill: 0 }), false);
});

test('finding 1288: a death that is somebody\'s failure stays with who caused it', { skip }, async () => {
  const { t, table } = await data();
  const spared = (who: string, mine: Record<string, number>, his: Record<string, number>): boolean => table.storyGoesOnWith(who, mine, [his]);
  // Falco's man, sent to talk to Graring, beside Carnius's man, sent to kill him; and Falco's guard beside Carnius's assassin.
  assert.equal(spared('graring', { co_8: 10 }, { co_8a: 10 }), true, 'Graring at CO_8 10');
  assert.equal(spared('falco galenus', { co_12: 10 }, { co_12a: 30 }), true, 'Falco at CO_12 10');
  // Every victim whose own script writes a bad end beside a better one, at every stage they still have a line ahead of them.
  const bad: string[] = [];
  let n = 0;
  for (const [who, rows] of Object.entries(t.storyKills as Record<string, any[]>)) for (const k of rows) {
    const q = k.quest && t.quests[k.quest];
    if (!q || !k.source?.startsWith('script:') || !q.branches.includes(k.index)) continue;
    if (!q.branches.some((o: number) => o < k.index && !rows.some((r) => r.quest === k.quest && r.index === o))) continue;
    for (const at of q.stages) {
      if (q.branches.includes(at) || at < (k.from ?? 0) || !(t.talk[who] ?? []).some((l: any) => l[0] === k.quest && l[2] >= at)) continue;
      n++;
      if (!spared(who, { [k.quest]: at }, {})) bad.push(`${who}: lost at ${k.quest} ${at} (${k.index})`);
    }
  }
  assert.ok(n > 60, `only ${n} cases`);
  assert.deepEqual(bad, []);
  // Two on the same quest share it still: what one does there is done.
  assert.equal(spared('graring', { co_8: 10 }, { co_8: 10 }), false);
});

test('finding 1289: two of Carnius\'s people on the same job share Falco\'s death; his own man keeps him', { skip }, async () => {
  const { t, table } = await data();
  // His own script ends his life (`sethealth 0`, beside Journal CO_12a 40) once the arrow's poison and blindness are on him.
  assert.deepEqual(t.storyKills['falco galenus'].filter((k: any) => k.quest === 'co_12a').map((k: any) => [k.index, k.from]), [[40, 10]]);
  for (const at of [10, 20, 30]) assert.equal(table.storyGoesOnWith('falco galenus', { co_choice: 50, co_12a: at }, [{ co_choice: 50, co_12a: 30 }]), false, `a friend at CO_12a ${at}`);
  const falcos: Record<string, number>[] = [{ co_choice: 40 }, { co_choice: 40, co_11: 70, co_12: 10 }, { co_choice: 40, co_12: 110 }];
  for (const his of falcos) {
    assert.equal(table.storyGoesOnWith('falco galenus', his, [{ co_choice: 50, co_12a: 30 }]), true, `Falco's man at ${JSON.stringify(his)}`);
  }
});

// Finding 1164: the leader murders, by nobody's word, somebody the leader's quest had come to. The friend beside them has not begun it.
// [who dies, the quest, the leader's stage]
const NOT_YET: [string, string, number][] = [
  ['hassour zainsubani', 'a1_11_zainsubaniinformant', 5], ['alvela saram', 'a2_4_milogone', 5], ['widow vabdas', 'il_widowland', 10], ['sottilde', 'fg_sottilde', 10],
  ['jeanne', 'eb_bone', 50], ['balur salvu', 'ic1_marshmerrow', 5], ['alvan llarys', 'ms_thief', 10], ['dinara othrelas', 'tg_redorancookbook', 10],
];
test('finding 1164: a murder nobody asked for leaves the dead to a friend who has not begun the quest they are in, whether they open it or come later', { skip }, async () => {
  const { t, table } = await data();
  const rows = (who: string, q: string): string => JSON.stringify((t.talk[who] ?? []).filter((r: any) => r[0] === q));
  const lost = NOT_YET.filter(([who, q, at]) => !table.storyGoesOnWith(who, {}, [{ [q]: at }])).map(([who, q]) => `${who}: lost to ${q} ${rows(who, q)}`);
  assert.deepEqual(lost, []);
  // Friends on that quest together still share it, and so does a friend who has finished it.
  const kept = NOT_YET.filter(([who, q, at]) => table.storyGoesOnWith(who, { [q]: at }, [{ [q]: at }])).map(([who, q]) => `${who}: not shared at ${q}`);
  assert.deepEqual(kept, []);
  // Somebody whose death a quest has a use for is judged as before: Krish, above, and Brandr.
  assert.equal(table.storyGoesOnWith('brandr', {}, [{ bm_missionary: 10 }]), false);
});
