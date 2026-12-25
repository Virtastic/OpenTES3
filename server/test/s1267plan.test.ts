// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1267 plays Umbra (MS_Umbra) for two players: two warrior's deaths for one orc whose
// death no script turns into a stage. This pins, without a browser: the scenario's shape and its
// JOURNEY.md row, and on the retail masters (skipped without them) the five INFOs' speakers,
// filters and results, Umbra's place and sword, that no script writes MS_Umbra (so no story-kill
// entry can fork him), the hill's arrival, the anchors, and that the quest matrix plans MS_Umbra
// with the same lines in its misc slice (the `fullgame` preset).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { MW, dist, holdersOf, infoOf, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const FILE = scenarioFile('s1267');
const skip = skipWithout(FILE);
type Pt = { x: number; y: number; z: number };

test('s1267: one scenario of that id, two duels, the question of B\'s Umbra, documented in JOURNEY.md', { skip }, () => {
  const s = readFileSync(FILE!, 'utf8');
  srcMatch(s, /export const managedPeer = true/);
  srcMatch(s, /QUEST = 'ms_umbra'/);
  srcMatch(s, /stageByHook\(ctx, c, 'bm_rumors', BM_HEARD,[\s\S]*converse\(ctx, a, HELVIANE, \[\{ topic: 'latest rumors'/, 'Bloodmoon\'s rumour is past before Helviane is asked');
  srcMatch(s, /\{ topic: 'die like a warrior', expectInfo: INFO\.warrior \},\s+\{ choice: 1, expectInfo: INFO\.fight \}/);
  srcMatch(s, /await challenge\(ctx, f, a, 0\);[\s\S]*slay\(ctx, a, UMBRA,[\s\S]*await challenge\(ctx, f, b, Math\.PI\);[\s\S]*slay\(ctx, b, UMBRA,/);
  srcMatch(s, /f\.add\(`Umbra is dead or gone on B's screen after A's duel/, 'a shared death is a finding');
  srcMatch(journeyText(), journeyRow('s1267'), 'JOURNEY.md has the s1267 row');
});

test('s1267 on the retail masters: the INFOs, Umbra and the planner agree with the scenario', { skip: retailSkip(FILE) }, async () => {
  const { db, items, plan, presetsOf } = await retail();
  const m = await scenarioExports(FILE!) as { UMBRA: string; HELVIANE: string; SWORD: string; HOUSE: string; HILL: string; BM_HEARD: number; INFO: Record<string, string>; AT: Record<string, Pt>; ANCHOR: Record<string, string> };
  const want: Record<string, { topic: string; actor: string; result: RegExp }> = {
    rumour: { topic: 'latest rumors', actor: m.HELVIANE, result: /Journal "MS_Umbra" 10/i },
    name: { topic: 'name is unimportant', actor: m.UMBRA, result: /Journal "MS_Umbra" 20/i },
    warrior: { topic: 'die like a warrior', actor: m.UMBRA, result: /Journal "MS_Umbra" 30\s+Choice "I will give you the death you deserve\." 1 "No, I'm sorry\." 2/i },
    fight: { topic: 'die like a warrior', actor: m.UMBRA, result: /Journal "MS_Umbra" 40\s+SetFight 100\s+StartCombat Player/i },
    spare: { topic: 'die like a warrior', actor: m.UMBRA, result: /Journal "MS_Umbra" 50/i },
  };
  for (const [k, w] of Object.entries(want)) {
    const info = infoOf(db, w.topic, m.INFO[k]!);
    assert.ok(info, `INFO ${m.INFO[k]} (${k}) is in "${w.topic}"`);
    assert.equal(info.actor, w.actor, `${k}: the speaker`);
    srcMatch(info.result, w.result, `${k}: ${JSON.stringify(info.result)}`);
  }
  assert.ok(infoOf(db, 'latest rumors', m.INFO.rumour!)!.conds.some((c) => c.name === 'ms_umbra' && c.cmp === '0' && c.value === 0), 'the rumour is for a character at 0');
  // OT3-1030: Bloodmoon's Frostmoth rumour (no speaker) shadows Helviane's while BM_Rumors < BM_HEARD.
  const bm = [...(db.dials.get('latest rumors')?.infos.values() ?? [])].filter((i) => !i.actor && i.conds.some((c) => c.name === 'bm_rumors'));
  const holds = (cmp: string, a: number, b: number) => [a === b, a !== b, a > b, a >= b, a < b, a <= b][Number(cmp)];
  for (const i of bm) assert.ok(i.conds.some((c) => c.name === 'bm_rumors' && !holds(c.cmp, m.BM_HEARD, c.value ?? 0)), `Bloodmoon's rumour ${i.id} stands down at BM_Rumors ${m.BM_HEARD}: ${JSON.stringify(i.conds)}`);
  assert.ok(bm.length === 0 || bm.some((i) => i.conds.some((c) => c.name === 'bm_rumors' && holds(c.cmp, 0, c.value ?? 0))), 'and one of them is what a fresh character hears');
  assert.ok(infoOf(db, 'die like a warrior', m.INFO.fight!)!.conds.some((c) => c.fn === '50' && c.value === 1), 'the fight answers choice 1');
  const umbra = placesOf(db, m.UMBRA);
  assert.deepEqual(umbra.map((p) => p.cell), [m.HILL]);
  assert.ok(dist(umbra[0]!.pos!, m.AT.hill!) < 300, 'the hill arrival is beside him');
  assert.deepEqual(holdersOf(items, m.SWORD), [m.UMBRA], 'the sword is his alone');
  assert.deepEqual([...db.scripts].filter(([, t]) => /ms_umbra/i.test(t)).map(([k]) => k), [], 'no script writes MS_Umbra: his death is no stage');
  assert.deepEqual(placesOf(db, m.HELVIANE).map((p) => p.cell), [m.HOUSE.toLowerCase()]);
  for (const [cell, rec] of Object.entries(m.ANCHOR)) assert.equal(placesOf(db, rec).filter((p) => p.cell === cell).length, 1, `anchor ${rec} is placed once in "${cell}"`);
  const p = plan('ms_umbra');
  assert.ok(p, 'the planner plans ms_umbra');
  const talk = Object.fromEntries(p.steps.filter((x) => x.act === 'talk').map((x) => [x.stage, x.expectInfo]));
  assert.equal(talk[10], m.INFO.rumour);
  assert.equal(talk[20], m.INFO.name);
  assert.equal(talk[30], m.INFO.warrior);
  // 40 (he attacks the character) and 50 (they decline) are two ends of one question: nobody asks him again while he fights. The
  // plan of the quest declines since 42f4ce705, the duel is a plan of its own; before, one plan fought him and then declined.
  assert.deepEqual(p.steps.find((x) => x.stage === 50)?.choices?.map((c) => [c.n, c.expectInfo]), [[2, m.INFO.spare]]);
  assert.equal(p.steps.some((x) => x.stage === 40), false);
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: NonNullable<ReturnType<typeof plan>>[] } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const duel = buildPlans(defaultContentList(MW!), { quests: /^ms_umbra$/, endings: true }).plans.find((x) => x.id === 'ms_umbra+40');
  assert.deepEqual(duel?.steps.find((x) => x.stage === 40)?.choices?.map((c) => [c.n, c.expectInfo]), [[1, m.INFO.fight]]);
  assert.deepEqual(presetsOf(p), ['misc']);
});
