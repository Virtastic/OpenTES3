// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1167 plays a Temple promotion, an expulsion and a readmission for two players at one
// steward. Pins, without a browser, the scenario's shape, and on the retail masters: the three lines
// (Temple speakers of rank 8; the RankRequirement 3 filter of the raise, the PCExpelled filter of
// the forgiveness, their results), that Tuls Valen can say them, that the scenario's requirement
// seams are the matrix planner's rank:temple seams, and that the planner's readmission uses the same
// two lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { infoOf, resultHas, retail, shape, skipRetail, skipUnless, MW, type Info } from './tmaplan';

const FILE = 's1167-temple-rank-expel.mjs';
const fn = (i: Info, code: string, value: number) => assert.ok(i.conds.some((c) => c.type === '1' && c.fn === code && c.value === value),
  `INFO ${i.id} has no function filter ${code} = ${value}: ${JSON.stringify(i.conds)}`);

test('s1167: one scenario of that id, only A is raised and expelled, documented in JOURNEY.md', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  srcMatch(s, /FACTION = 'temple'/);
  srcMatch(s, /a\.cmd\(`mwscript:\$\{TULS\}:Player->PCExpell "Temple"`\)/);
  assert.ok(!/b\.cmd\(`(mwscript|setskill)/.test(s), 'B gets no requirement and no expulsion');
  srcMatch(s, /f\.add\(`B, with none of the second rank's requirements/);
});

test('s1167 on the retail masters: the lines, the steward and the planner\'s seams agree', { skip: skipRetail(FILE) }, async () => {
  const { db, files } = await retail();
  const m = await import('../../wasm-build/mp-scenarios/s1167-temple-rank-expel.mjs' as string) as {
    INFO: { raise: string; forgive: string; cleared: string }; TULS: string;
    NEEDS: { attributes: Record<string, number>; skills: Record<string, number>; reputation: number };
  };
  const temple8 = (topic: string, id: string) => { const i = infoOf(db, topic, id); assert.equal(i.faction, 'temple'); assert.equal(i.rank, 8); return i; };
  const raise = temple8('advancement', m.INFO.raise);
  fn(raise, '02', 3); resultHas(raise, /^PCRaiseRank$/i);
  const forgive = temple8('join the temple', m.INFO.forgive);
  fn(forgive, '39', 1); resultHas(forgive, /Choice "[^"]+" 3 "[^"]+" 4/i);
  const cleared = temple8('join the temple', m.INFO.cleared);
  fn(cleared, '50', 3); resultHas(cleared, /PCClearExpelled/i);
  // The other "advancement" answers write nothing: B, short of a requirement, cannot be raised.
  for (const [id, i] of db.dials.get('advancement')!.infos) if (i.faction === 'temple' && id !== m.INFO.raise) assert.ok(!/PCRaiseRank/i.test(i.result), `INFO ${id} also raises`);
  const { loadExtras, buildPlans } = await import('../tools/quest-plans.mjs' as string) as {
    loadExtras: (f: string[]) => { npcs: Map<string, { faction?: string; rank: number }> };
    buildPlans: (f: string[], o: object) => { plans: { id: string; kind: string; steps: { expectInfo?: string; choices?: { n: number; expectInfo: string }[]; seams?: { k: string; id?: string; faction?: string; value?: number }[] }[] }[] };
  };
  const tuls = loadExtras(files).npcs.get(m.TULS);
  assert.equal(tuls?.faction, 'temple'); assert.ok((tuls?.rank ?? 0) >= 8);
  const plans = buildPlans(files, {}).plans; // rank and readmit plans come only from an unfiltered build
  const rank = plans.find((p) => p.id === 'rank:temple')!, readmit = plans.find((p) => p.id === 'readmit:temple')!;
  assert.ok(rank && readmit, `the planner plans rank:temple and readmit:temple (MW ${MW})`);
  const rs = rank.steps[0]!;
  assert.equal(rs.expectInfo, m.INFO.raise);
  const seams = rs.seams ?? [];
  for (const [attr, v] of Object.entries(m.NEEDS.attributes)) assert.ok(seams.some((s) => s.k === 'attribute' && s.id === attr && s.value === v), `the planner's ${attr} ${v}`);
  for (const [skill, v] of Object.entries(m.NEEDS.skills)) assert.ok(seams.some((s) => s.k === 'skill' && s.id === skill && s.value === v), `the planner's ${skill} ${v}`);
  assert.ok(seams.some((s) => s.k === 'reputation' && s.faction === 'temple' && s.value === m.NEEDS.reputation), 'the planner\'s reputation');
  const rd = readmit.steps[0]!;
  assert.equal(rd.expectInfo, m.INFO.forgive);
  assert.deepEqual(rd.choices?.map((c) => [c.n, c.expectInfo]), [[3, m.INFO.cleared]]);
});
