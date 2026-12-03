// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s496 plays the Legion's Grandmaster duel and the Mages' Arch-Mage duel for two players
// in the one Vivec Arena Pit. It rests on Morrowind.esm's arena machinery (vivecArenaScript on the
// pit's hidden ring, the opponents' OnDeath scripts) and on three INFO ids; a misread makes a
// harness run fail after an hour of baking. This pins, without a browser: the scenario's shape
// (a unique id, the JOURNEY.md row), and on the retail masters (skipped without them) the INFOs,
// the ring's cell, both scripts' line-end blocks, each hall's door for the trips, and the planner's
// steps for both quests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's496-arena-duels-two-lines.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s496: one scenario of that id, A the Legion and B the Mages in one pit, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s496-/.test(f)), ['s496-arena-duels-two-lines.mjs']);
  const s = src();
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /await lineEnd\(ctx, a, LEGION\);\s+await lineEnd\(ctx, b, MAGES\);/);
  assert.match(s, /await duel\(ctx, a, LEGION, f\);[\s\S]*await duel\(ctx, b, MAGES, f\);/, 'A duels first, B second');
  assert.match(s, /seam\(ctx, c, `\$\{npc\} fetched into the pit/, 'a fetch is a logged seam, after a finding');
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s496 \| s496-arena-duels-two-lines\.mjs \|/m, 'JOURNEY.md has the s496 row');
  // OT3-1474: Varus turns away a Legion member out of uniform (greeting 1, Goodbye), so A is
  // dressed (WearingLegionUni 1) before the "duel" talk (the 91d737a5 sweep: goodbye-only).
  assert.match(s, /await dress\(ctx, a\);\s+await converse\(ctx, a, LEGION\.npc/, 'A puts on the uniform before Varus');
  assert.match(s, /equip:imperial_chain_cuirass:1[\s\S]*WearingLegionUni/, 'dress equips the cuirass and waits for WearingLegionUni');
});

test('s496 on the retail masters: Varus answers a rank 9 Legion member out of uniform with Goodbye, in uniform with a talk (OT3-1474)', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { loadDialogue, answer } = await import('../tools/dialogue-filter.mjs' as string) as {
    loadDialogue: (f: string[]) => unknown; answer: (db: unknown, q: object) => { info: string; result: string; unsure: unknown[] } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const db = loadDialogue(defaultContentList(MW!));
  // function 47 = FactionRankDifference (Varus and a rank 9 PC: <= 1), 60 = PCVampire.
  const greet = (uni: number) => answer(db, { npc: 'varus vatinius', topic: 'greeting', cell: 'Ebonheart, Grand Council Chambers',
    state: { factions: { 'imperial legion': 9 }, globals: { wearinglegionuni: uni }, funcs: { '47': 0, '60': 0 } } });
  const out = greet(0);
  assert.equal(out.info, '2350315055279237208', 'out of uniform: "You\'re out of uniform."');
  assert.match(out.result, /^\s*goodbye\s*$/im);
  assert.notEqual(greet(1).info, '2350315055279237208', 'in uniform: the out-of-uniform greeting stays away');
});

type Info = { id: string; actor?: string; result: string; pcFaction?: string; conds: { name: string; value: number | null }[] };

test('s496 on the retail masters: the INFOs, the arena scripts, the halls and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    dials: Map<string, { infos: Map<string, Info> }>; scripts: Map<string, string>; attached: Map<string, string[]>;
    refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: { id: string; steps: { stage: number; act: string; npc?: string; cell?: string; expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: { k: string; [x: string]: unknown }[] }[] }[] } };
  const files = defaultContentList(MW!);
  const db = load(files);
  const s = src();
  const id = (k: string) => new RegExp(`${k}: '(\\d+)'`).exec(s)![1]!;
  const duel = db.dials.get('duel')!.infos.get(id('duel'))!;
  assert.equal(duel.actor, 'varus vatinius');
  assert.match(duel.result, /Journal IL_Grandmaster 10/i);
  const offer = db.dials.get('arch-mage')!.infos.get(id('archmage'))!;
  assert.equal(offer.actor, 'trebonius artorius');
  assert.equal(offer.pcFaction, 'mages guild');
  assert.match(offer.result, /Choice "I will meet you in the Arena\." 1/i);
  assert.match(db.dials.get('arch-mage')!.infos.get(id('meet'))!.result, /Journal MG_Guildmaster 50/i);
  assert.deepEqual(db.attached.get('vivecarenascript'), ['common_ring_01_arena']);
  assert.deepEqual((db.refsById.get('common_ring_01_arena') ?? []).map((r) => r.cell), ['vivec, arena pit'], 'the ring stands in the pit');
  const arena = String(db.scripts.get('vivecarenascript'));
  for (const [q, st, npc] of [['IL_Grandmaster', 10, 'Varus Vatinius'], ['MG_Guildmaster', 50, 'trebonius artorius']] as const) {
    assert.match(arena, new RegExp(`GetJournalIndex ${q} == ${st} \\)\\s+if \\( GetDeadCount "${npc}" == 0 \\)\\s+"${npc}"->PositionCell 1 1 -325 270 "Vivec, Arena Pit"`, 'i'), `the ring brings ${npc} in at ${q} ${st}`);
  }
  assert.match(String(db.scripts.get('varusvantiniusscript')), /if \( OnDeath == 1 \)[\s\S]*PCRaiseRank "Imperial Legion"\s+Journal IL_Grandmaster 100/i);
  assert.match(String(db.scripts.get('treboniusscript')), /if \( OnDeath == 1 \)[\s\S]*PCRaiseRank "Mages Guild"\s+PCRaiseRank "Mages Guild"\s+Journal MG_Guildmaster 100/i);
  for (const m of s.matchAll(/name: '([^']+)', at: \[[^\]]+\], via: '([^']+)'/g)) {
    assert.ok((db.refsById.get(m[2]!) ?? []).some((r) => r.cell === m[1]!.toLowerCase()), `${m[2]} has a ref in "${m[1]}" for the trip's script line`);
  }
  const plans = buildPlans(files, { quests: /^(il|mg)_(grandmaster|guildmaster)$/ }).plans;
  const step = (q: string, st: number) => plans.find((p) => p.id === q)?.steps.find((x) => x.stage === st);
  assert.equal(step('il_grandmaster', 10)?.expectInfo, id('duel'));
  assert.equal(step('il_grandmaster', 100)?.act, 'kill');
  assert.equal(step('mg_guildmaster', 50)?.expectInfo, id('archmage'));
  assert.deepEqual(step('mg_guildmaster', 50)?.choices?.map((c) => [c.n, c.expectInfo]), [[1, id('meet')]]);
  assert.equal(step('mg_guildmaster', 100)?.act, 'kill');
});
