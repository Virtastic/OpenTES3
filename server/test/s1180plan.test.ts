// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1180 plays the Redoran line end (the Archmaster duel with Bolvyn Venim) and Hlaalu's
// Councilman step (Dram Bero's champion Garding) for two players in the one Vivec Arena Pit. It
// rests on Morrowind.esm's arena machinery (vivecArenaScript on the pit's hidden ring, bolvynScript
// and gardingScript) and on six INFO ids; a misread makes a harness run fail after an hour of
// baking. This pins, without a browser: the scenario's shape (a unique id, the JOURNEY.md row), and
// on the retail masters (skipped without them) every INFO it clicks or expects (speaker, topic,
// filter, result), the ring's two blocks, both opponents' line-end blocks, each hall's door for the
// trips, and the planner's steps and seams for both quests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1180-redoran-hlaalu-arena-line-ends.mjs');
const skip = existsSync(FILE) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const src = () => readFileSync(FILE, 'utf8');

test('s1180: one scenario of that id, A Redoran and B Hlaalu in one pit, documented in JOURNEY.md', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1180-/.test(f)), ['s1180-redoran-hlaalu-arena-line-ends.mjs']);
  const s = src();
  assert.match(s, /export const managedPeer = true/);
  assert.match(s, /from '\.\/s496-arena-duels-two-lines\.mjs'/, 'the pit and its door are s496\'s');
  assert.match(s, /await lineEnd\(ctx, a, REDORAN\);\s+await lineEnd\(ctx, b, HLAALU\);/);
  assert.match(s, /killUntil\(ctx, a, REDORAN\.npc[\s\S]*hitUntil\(ctx, b, HLAALU\.npc/, 'A duels first, B second');
  assert.match(s, /seam\(ctx, c, `\$\{npc\} fetched into the pit/, 'a fetch is a logged seam, after a finding');
  assert.match(s, /const want = gardingDead \? INFO\.killedGarding : INFO\.sparedGarding;/, 'Dram Bero\'s line follows B\'s own Garding');
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  assert.match(journey, /^\| s1180 \| s1180-redoran-hlaalu-arena-line-ends\.mjs \|/m, 'JOURNEY.md has the s1180 row');
});

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; result: string; pcFaction?: string; conds: Cond[] };
type Step = { stage: number; act: string; npc?: string; cell?: string; topic?: string | null; expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: { k: string; [x: string]: unknown }[] };

// What each id the scenario names must be.
const LINES: Record<string, { key: string; topic: string; actor: string; result: RegExp[]; cond?: (c: Cond[]) => boolean }> = {
  archmaster: { key: 'archmaster', topic: 'greeting 5', actor: 'bolvyn venim', result: [/Journal HR_Archmaster 50/i, /Goodbye/i],
    cond: (c) => ['hr_stronghold', 'hr_arobarkidnap', 'hr_calderadisrupt'].every((q) => c.some((x) => x.name === q)) },
  beroTake: { key: 'beroTake', topic: 'dram bero', actor: 'crassius curio', result: [/Journal HH_BeroSupport 10/i],
    cond: (c) => c.some((x) => x.name === 'hh_destroyteluvirith' && x.value === 100) },
  support: { key: 'support', topic: 'support on the council', actor: 'dram bero', result: [/Choice "Yes\." 1/i],
    cond: (c) => c.length === 1 && c[0]!.name === 'hh_berosupport' && c[0]!.value === 10 },
  meet: { key: 'meet', topic: 'support on the council', actor: 'dram bero', result: [/Journal HH_BeroSupport 50/i] },
  killedGarding: { key: 'killedGarding', topic: 'support on the council', actor: 'dram bero', result: [/Journal HH_BeroSupport 100/i],
    cond: (c) => c.some((x) => x.type === '6' && x.name === 'garding') },
  sparedGarding: { key: 'sparedGarding', topic: 'support on the council', actor: 'dram bero', result: [/Journal HH_BeroSupport 100/i],
    cond: (c) => !c.some((x) => x.name === 'garding') && c.some((x) => x.name === 'hh_berosupport' && x.value === 70) },
};

test('s1180 on the retail masters: the INFOs, the arena scripts, the halls and the planner agree with the scenario', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    dials: Map<string, { infos: Map<string, Info> }>; scripts: Map<string, string>; attached: Map<string, string[]>;
    refsById: Map<string, { refKey: string; cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { buildPlans, loadExtras } = await import('../tools/quest-plans.mjs' as string) as {
    buildPlans: (f: string[], o: object) => { plans: { id: string; steps: Step[] }[] };
    loadExtras: (f: string[]) => { infos: Map<string, { pcRank: number }> } };
  const files = defaultContentList(MW!);
  const db = load(files);
  const s = src();
  const id = (k: string) => new RegExp(`\\b${k}: '(\\d+)'`).exec(s)![1]!;
  for (const [k, want] of Object.entries(LINES)) {
    const info = db.dials.get(want.topic)?.infos.get(id(want.key));
    assert.ok(info, `INFO ${k} (${id(want.key)}) is not in "${want.topic}"`);
    assert.equal(info.actor, want.actor, `INFO ${k} is said by ${info.actor}`);
    for (const r of want.result) assert.match(info.result, r, `INFO ${k}: result ${JSON.stringify(info.result)}`);
    if (want.cond) assert.ok(want.cond(info.conds), `INFO ${k} lacks its filter: ${JSON.stringify(info.conds)}`);
  }
  // Bolvyn's challenge: a Redoran of 0-based rank 8, the scenario's faction: rank 9 (1-based).
  const arch = db.dials.get('greeting 5')!.infos.get(id('archmaster'))!;
  assert.equal(arch.pcFaction, 'redoran');
  assert.equal(loadExtras(files).infos.get(id('archmaster'))?.pcRank, 8);
  assert.match(s, /faction: 'redoran', rank: 9,/);
  // The ring brings each opponent in at the stage the scenario reaches.
  assert.deepEqual((db.refsById.get('common_ring_01_arena') ?? []).map((r) => r.cell), ['vivec, arena pit']);
  const arena = String(db.scripts.get('vivecarenascript'));
  for (const [q, npc] of [['HR_Archmaster', 'bolvyn venim'], ['HH_BeroSupport', 'Garding']] as const) {
    assert.match(arena, new RegExp(`GetJournalIndex ${q} == 50 \\)\\s+if \\( GetDeadCount "${npc}" == 0 \\)\\s+"${npc}"->PositionCell 1 1 -325 270 "Vivec, Arena Pit"`, 'i'), `the ring brings ${npc} in at ${q} 50`);
  }
  // The line ends: Bolvyn's OnDeath in the pit (rank and 70), and outside it RedoranMurdered.
  const bolvyn = String(db.scripts.get('bolvynscript'));
  assert.match(bolvyn, /if \( OnDeath == 1 \)\s+Set DuelActive to 0\s+Set doOnce to 1\s+if \( GetJournalIndex HR_Archmaster >= 50 \)\s+PCRaiseRank "Redoran"\s+Journal HR_Archmaster 70/i);
  assert.match(bolvyn, /Set RedoranMurdered to 1/i);
  assert.match(s, /end: 70, npc: 'bolvyn venim'/);
  const garding = String(db.scripts.get('gardingscript'));
  assert.match(garding, /if \( OnDeath == 1 \)\s+Set DuelActive to 0\s+Journal HH_BeroSupport 70/i, 'his death in the pit ends the duel');
  assert.match(garding, /if \( GetHealth < 70 \)\s+Set DuelActive to 0\s+Journal HH_BeroSupport 70/i, 'so does his yield');
  assert.match(s, /end: 70, npc: 'garding'/);
  // Each hall's door for the trips, and the speakers in the halls the scenario puts them in.
  for (const m of s.matchAll(/name: '([^']+)', at: \[[^\]]+\], via: '([^']+)'/g)) {
    assert.ok((db.refsById.get(m[2]!) ?? []).some((r) => r.cell === m[1]!.toLowerCase()), `${m[2]} has a ref in "${m[1]}" for the trip's script line`);
  }
  for (const [npc, cell] of [['bolvyn venim', 'ald-ruhn, venim manor private quarters'], ['crassius curio', 'vivec, curio manor'], ['dram bero', 'vivec, st. olms haunted manor'], ['garding', 'vivec, st. olms haunted manor']]) {
    assert.deepEqual((db.refsById.get(npc!) ?? []).map((r) => r.cell), [cell], `${npc} is placed once, in "${cell}"`);
  }
  // The planner walks both quests the same way, with the same seams before the line end.
  const plans = buildPlans(files, { quests: /^(hr_archmaster|hh_berosupport)$/ }).plans;
  const step = (q: string, st: number) => plans.find((p) => p.id === q)?.steps.find((x) => x.stage === st);
  assert.equal(step('hr_archmaster', 50)?.expectInfo, id('archmaster'));
  assert.equal(step('hr_archmaster', 50)?.topic, null, 'the greeting answers');
  const seams = step('hr_archmaster', 50)?.seams ?? [];
  assert.deepEqual(seams.filter((x) => x.k === 'journal').map((x) => [x.quest, x.value]).sort(), [['hr_arobarkidnap', 100], ['hr_calderadisrupt', 100], ['hr_stronghold', 200]]);
  assert.deepEqual(seams.filter((x) => x.k === 'faction').map((x) => [x.id, x.rank]), [['redoran', 9]]);
  assert.equal(step('hr_archmaster', 70)?.act, 'kill');
  assert.equal(step('hh_berosupport', 10)?.expectInfo, id('beroTake'));
  assert.deepEqual(step('hh_berosupport', 10)?.seams?.map((x) => [x.k, x.quest, x.value]), [['journal', 'hh_destroyteluvirith', 100]]);
  assert.equal(step('hh_berosupport', 50)?.expectInfo, id('support'));
  assert.deepEqual(step('hh_berosupport', 50)?.choices?.map((c) => [c.n, c.expectInfo]), [[1, id('meet')]]);
  assert.equal(step('hh_berosupport', 70)?.act, 'kill');
  assert.ok([id('killedGarding'), id('sparedGarding')].includes(String(step('hh_berosupport', 100)?.expectInfo)), 'the planner\'s report line is one of the two the scenario accepts');
});
