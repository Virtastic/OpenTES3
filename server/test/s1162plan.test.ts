// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1162 plays a Morag Tong writ (MT_WritSaren) carried out by a party and the next writ's
// gate (MT_WritSadus) per character. Pins, without a browser, the scenario's shape, and on the
// retail masters: the four writ lines (said by any Morag Tong member of rank 7: Eno Hlaalu is one),
// their filters and results, the target's OnDeath script (80 seen / 90 unseen, for a player holding
// the writ), the landings, and the matrix planner's lines and Sadus's journal seams.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { filters, infoOf, landingOf, loadedAt, plansOf, resultHas, retail, scriptOn, shape, skipRetail, skipUnless } from './tmaplan';

const FILE = 's1162-morag-tong-writ-party.mjs';

test('s1162: one scenario of that id, the party, the kill by blows, the gate check, documented in JOURNEY.md', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  srcMatch(s, /partyUp\(ctx, a, \[\[b, 'mtp-b'\]\]\)/, 'the launch label of B is the party invite\'s');
  srcMatch(s, /pair\(ctx, 'mtp', CELL\)/);
  srcMatch(s, /killUntil\(ctx, a, TORIS,/, 'A kills with blows through the peer; B never strikes');
  assert.ok(!/(killUntil|hitUntil)\(ctx, b,|b\.cmd\(`hitn:/.test(s), 'B never strikes');
  srcMatch(s, /stageByHook\(ctx, a, YASAL, 100,/, 'only A has the earlier writ');
  srcMatch(s, /f\.add\(`B, a co-present party member/);
  srcMatch(s, /f\.add\(`B, without \$\{YASAL\}/);
  // OT3-1463: for B the gate holding means Eno never lists "sarayn sadus" (no INFO passes), so the
  // bot's "not-offered" is the pass, not a thrown step (59a34a14 proof).
  const at = s.indexOf("converse(ctx, b, ENO, [{ topic: 'sarayn sadus' }]");
  assert.ok(at >= 0, "B asks Eno for sarayn sadus");
  const gate = s.slice(at);
  assert.ok(gate.length > 0 && /^[^;]*\.catch\([\s\S]{0,200}not-offered/.test(gate), 'B\'s "sarayn sadus" accepts not-offered as the gate holding');
});

test('s1162 on the retail masters: the writ lines, the target script, the landings and the planner agree', { skip: skipRetail(FILE) }, async () => {
  const { db, files } = await retail();
  const m = await import('../../wasm-build/mp-scenarios/s1162-morag-tong-writ-party.mjs' as string) as {
    INFO: { take: string; paid80: string; paid90: string; sadus: string }; ENO: string; TORIS: string;
    MANOR: { line: string; re: RegExp; via: string }; HALL: { line: string; re: RegExp };
  };
  const writLine = (topic: string, id: string) => {
    const i = infoOf(db, topic, id);
    assert.equal(i.actor, undefined, `INFO ${id} names no speaker`);
    assert.equal(i.faction, 'morag tong'); assert.equal(i.rank, 7);
    return i;
  };
  resultHas(writLine('toris saren', m.INFO.take), /Journal MT_WritSaren 10\b/i, /AddItem "writ_saren" 1/i);
  const p80 = writLine('toris saren', m.INFO.paid80), p90 = writLine('toris saren', m.INFO.paid90);
  filters(p80, 'mt_writsaren', 80); filters(p90, 'mt_writsaren', 90);
  resultHas(p80, /Journal MT_WritSaren 100/i, /AddItem "Gold_001" 500/i);
  resultHas(p90, /Journal MT_WritSaren 110/i, /AddItem "Gold_001" 500/i);
  const sadus = writLine('sarayn sadus', m.INFO.sadus);
  filters(sadus, 'mt_writyasalmibaal', 100); filters(sadus, 'mt_writsaren', 100);
  resultHas(sadus, /Journal MT_WritSadus 10\b/i, /AddItem "writ_sadus" 1/i);
  // Eno Hlaalu is a member of rank 7 or more: the lines are his.
  const { loadExtras } = await import('../tools/quest-plans.mjs' as string) as { loadExtras: (f: string[]) => { npcs: Map<string, { faction?: string; rank: number }> } };
  const eno = loadExtras(files).npcs.get(m.ENO);
  assert.equal(eno?.faction, 'morag tong'); assert.ok((eno?.rank ?? 0) >= 7);
  // Toris's OnDeath: 80 when the crime level rose, 90 when not, for a player holding the writ.
  const script = scriptOn(db, m.TORIS);
  assert.ok(/if \( OnDeath == 1 \)[\s\S]*GetJournalIndex MT_WritSaren > 0[\s\S]*Journal MT_WritSaren 80[\s\S]*Journal MT_WritSaren 90/i.test(script), 'the target writes 80/90 on its death for a writ holder');
  // The landings: Toris and the trapdoor in the manor, Eno in the hall.
  const manor = landingOf(m.MANOR.line), hall = landingOf(m.HALL.line);
  assert.ok(m.MANOR.re.test(manor.cell) && m.HALL.re.test(hall.cell));
  loadedAt(db, m.TORIS, manor); loadedAt(db, m.MANOR.via, manor); loadedAt(db, m.ENO, hall);
  // The planner: the same take, the same 90 pay line; Sadus behind the two journals.
  const plans = await plansOf(/^mt_writ(saren|sadus)$/);
  const saren = plans.find((p) => p.id === 'mt_writsaren')!, sad = plans.find((p) => p.id === 'mt_writsadus')!;
  assert.equal(saren.steps.find((x) => x.stage === 10)?.expectInfo, m.INFO.take);
  assert.equal(saren.steps.find((x) => x.stage === 110)?.expectInfo, m.INFO.paid90);
  assert.deepEqual(saren.steps.filter((x) => x.act === 'kill').map((x) => x.npc), [m.TORIS, m.TORIS], 'the planner kills Toris for 80 and 90');
  const s10 = sad.steps.find((x) => x.stage === 10)!;
  assert.equal(s10.expectInfo, m.INFO.sadus);
  assert.deepEqual(s10.seams?.filter((x) => x.k === 'journal').map((x) => `${x.quest}=${x.value}`).sort(), ['mt_writsaren=100', 'mt_writyasalmibaal=100']);
});
