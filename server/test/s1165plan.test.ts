// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1165 plays the Temple's "False Incarnate" (TT_FalseIncarnate) for two players by its two
// endings (A talks Elvil Vidron out of it, B kills him). Pins, without a browser, the scenario's
// shape, and on the retail masters: the six lines (speaker, filters, results), the disposition
// filters the persuasion check rests on (65 for the talk, 40 for the refusal) and that the fresh
// character's estimated disposition (quest-plans.mjs estimatedDisposition) sits between them while
// A's raise lifts it over 65, Elvil's OnDeath 60, the landings, and the matrix planner's lines and
// disposition seam.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { filters, infoOf, landingOf, loadedAt, plansOf, resultHas, retail, scriptOn, shape, skipRetail, skipUnless } from './tmaplan';

const FILE = 's1165-temple-false-incarnate.mjs';

test('s1165: one scenario of that id, both endings, the disposition finding, documented in JOURNEY.md', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  srcMatch(s, /QUEST = 'tt_falseincarnate'/);
  srcMatch(s, /a\.cmd\(`mwscript:\$\{ELVIL\}:ModDisposition \$\{RAISE\}`\)/, 'only A is persuaded');
  assert.ok(!/b\.cmd\(`mwscript:\$\{ELVIL\}:ModDisposition/.test(s), 'B is never persuaded');
  srcMatch(s, /killUntil\(ctx, b, ELVIL,/);
  srcMatch(s, /f\.add\(`B, with no persuasion/);
});

test('s1165 on the retail masters: the lines, the disposition filters, the script, the landings and the planner agree', { skip: skipRetail(FILE) }, async () => {
  const { db, files } = await retail();
  const m = await import('../../wasm-build/mp-scenarios/s1165-temple-false-incarnate.mjs' as string) as {
    INFO: Record<string, string>; TULS: string; ELVIL: string; RAISE: number; SURAN: { line: string; re: RegExp; via: string }; HOME: { line: string; re: RegExp };
  };
  resultHas(infoOf(db, 'false incarnate', m.INFO.take!, m.TULS), /Journal TT_FalseIncarnate 10\b/i);
  const menu = infoOf(db, 'false incarnate', m.INFO.menu!, m.ELVIL);
  filters(menu, 'tt_falseincarnate', 10); resultHas(menu, /Choice "[^"]+" 1 "[^"]+" 2/i);
  const talked = infoOf(db, 'false incarnate', m.INFO.talked!, m.ELVIL);
  filters(talked, '', 2); resultHas(talked, /SetFight 0/i, /Journal TT_FalseIncarnate 50/i);
  const refused = infoOf(db, 'false incarnate', m.INFO.refused!, m.ELVIL);
  filters(refused, '', 2); assert.ok(!/Journal/i.test(refused.result), 'the refusal writes nothing');
  const p50 = infoOf(db, 'false incarnate', m.INFO.paid50!, m.TULS), p60 = infoOf(db, 'false incarnate', m.INFO.paid60!, m.TULS);
  filters(p50, 'tt_falseincarnate', 50); filters(p60, 'tt_falseincarnate', 60);
  resultHas(p50, /Journal TT_FalseIncarnate 100/i, /AddItem "p_restore_health_e" 3/i);
  resultHas(p60, /Journal TT_FalseIncarnate 100/i);
  assert.ok(!/AddItem/i.test(p60.result), 'the kill ending gives no potions');
  // The disposition filters, and where the fresh character and A's raise stand between them.
  const { loadExtras, estimatedDisposition } = await import('../tools/quest-plans.mjs' as string) as {
    loadExtras: (f: string[]) => { infos: Map<string, { disposition: number }>; npcs: Map<string, { race: string; disposition: number }> };
    estimatedDisposition: (npc: unknown) => number;
  };
  const ex = loadExtras(files);
  assert.equal(ex.infos.get(m.INFO.talked!)?.disposition, 65);
  assert.equal(ex.infos.get(m.INFO.refused!)?.disposition, 40);
  const fresh = estimatedDisposition(ex.npcs.get(m.ELVIL));
  assert.ok(fresh >= 40 && fresh < 65, `a fresh character stands at ${fresh} with Elvil: B must get the refusal`);
  assert.ok(fresh + m.RAISE >= 65, `A's raise of ${m.RAISE} must lift ${fresh} to 65`);
  assert.ok(/if \( OnDeath == 1 \)[\s\S]*GetJournalIndex TT_FalseIncarnate > 0[\s\S]*Journal TT_FalseIncarnate 60/i.test(scriptOn(db, m.ELVIL)), 'his death writes 60 for a player on the quest');
  const suran = landingOf(m.SURAN.line), home = landingOf(m.HOME.line);
  assert.ok(m.SURAN.re.test(suran.cell) && m.HOME.re.test(home.cell));
  loadedAt(db, m.ELVIL, suran); loadedAt(db, m.SURAN.via, suran); loadedAt(db, m.TULS, home);
  const plan = (await plansOf(/^tt_falseincarnate$/)).find((p) => p.id === 'tt_falseincarnate')!;
  assert.equal(plan.steps.find((x) => x.stage === 10)?.expectInfo, m.INFO.take);
  const s50 = plan.steps.find((x) => x.stage === 50)!;
  assert.equal(s50.expectInfo, m.INFO.menu);
  assert.deepEqual(s50.choices?.map((c) => [c.n, c.expectInfo]), [[2, m.INFO.talked]]);
  assert.deepEqual(s50.seams?.filter((x) => x.k === 'disposition').map((x) => x.value), [65], 'the planner persuades to 65 too');
  assert.equal(plan.steps.find((x) => x.stage === 100)?.expectInfo, m.INFO.paid60);
});
