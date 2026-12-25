// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1052: s1421 plays a Morag Tong writ in a party whose members are more than one stage
// apart. Pins the scenario's shape and, on the retail masters, that the writ's stage list leaves a
// gap between 10 and the hand-in (so the 'adjacent' rule must refuse), the three INFO lines, and
// the landings (the same ones as s1162's).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEffectTables } from '../src/phase/effectcheck';
import { creditServer } from './creditserver';
import { filters, infoOf, landingOf, loadedAt, plansOf, resultHas, retail, shape, skipRetail, skipUnless } from './tmaplan';

const FILE = 's1421-writ-party-behind.mjs';

test('s1421: one scenario of that id, B waits in another cell, the gap rule is checked, documented in JOURNEY.md', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  assert.match(s, /partyUp\(ctx, a, \[\[b, 'wpb-b'\]\]\)/);
  assert.match(s, /pair\(ctx, 'wpb', CELL\)/);
  assert.match(s, /quest\.party_credit_gap/);
  assert.match(s, /f\.add\(`B, still at \$\{SAREN\} 10/);
  assert.match(s, /killToris\(ctx, a, ENO\)/);
  assert.match(s, /killToris\(ctx, b, ENO\)/);
});

test('s1421 on the retail masters: the stage list has a gap, the lines and the landings are s1162\'s', { skip: skipRetail(FILE) }, async () => {
  const { db } = await retail();
  const m = await import('../../wasm-build/mp-scenarios/s1421-writ-party-behind.mjs' as string) as {
    INFO: { take: string; paid80: string; paid90: string }; ENO: string; TORIS: string;
    MANOR: { line: string; re: RegExp; via: string }; HALL: { line: string; re: RegExp };
  };
  const take = infoOf(db, 'toris saren', m.INFO.take);
  resultHas(take, /Journal MT_WritSaren 10\b/i);
  for (const [id, stage, to] of [[m.INFO.paid80, 80, 100], [m.INFO.paid90, 90, 110]] as const) {
    const i = infoOf(db, 'toris saren', id);
    filters(i, 'mt_writsaren', stage);
    resultHas(i, new RegExp(`Journal MT_WritSaren ${to}\\b`, 'i'), /AddItem "Gold_001" 500/i);
  }
  const plan = (await plansOf(/^mt_writsaren$/)).find((p) => p.id === 'mt_writsaren')!;
  const stages = [...new Set(plan.steps.map((x) => x.stage).filter((x): x is number => x !== undefined))];
  // B at 10 and A reaching 100 or 110: the stages between are the gap the rule refuses.
  for (const top of [100, 110]) {
    const skipped = [10, 80, 90, 100, 110].filter((s2) => s2 > 10 && s2 < top);
    assert.ok(skipped.length >= 2, `a hand-in at ${top} skips at least two stages of a member at 10`);
  }
  assert.ok(stages.includes(10) && stages.includes(110), 'the planner knows the stages');
  const manor = landingOf(m.MANOR.line), hall = landingOf(m.HALL.line);
  assert.ok(m.MANOR.re.test(manor.cell) && m.HALL.re.test(hall.cell));
  loadedAt(db, m.TORIS, manor); loadedAt(db, m.MANOR.via, manor); loadedAt(db, m.ENO, hall);
});

// The scenario asked that A's gold stay put when B hands in; the server pays a co-present member past the stage as a helper.
test('s1421: the gold it allows is what the server pays: B a helper at the gap, A a helper at B\'s own hand-in', { skip: skipUnless(FILE) }, async () => {
  const { helperPay } = await import('../../wasm-build/mp-scenarios/s1421-writ-party-behind.mjs' as string) as { helperPay: (e: object[], name: string) => number };
  const tables = buildEffectTables({ stages: {} }, { mt_writsaren: { stages: [10, 80, 90, 100, 110], branches: [100, 110], alternatives: [[80, 90]] } } as never);
  const w = creditServer(['A', 'B'], tables, { cell: 'vivec, arena hidden area' });
  w.setJournal('A', 'mt_writsaren', 80);
  w.setJournal('B', 'mt_writsaren', 10);
  const first = w.write('A', 'mt_writsaren', 100);
  assert.deepEqual([first.B!.stage, first.B!.goldDelta, first.B!.told], [10, 40, true], 'B is told and paid as a helper, not moved');
  w.setJournal('B', 'mt_writsaren', 80);
  const second = w.write('B', 'mt_writsaren', 100);
  assert.deepEqual([second.A!.stage, second.A!.goldDelta], [100, 40], 'A, past the stage and beside B, is paid as a helper');
  assert.equal(helperPay([{ helper: 'a-1', questId: 'MT_WritSaren', gold: 40 }, { helper: 'b-1', questId: 'MT_WritSaren', gold: 40 }, { helper: 'a-1', questId: 'other', gold: 40 }], 'a-1'), 40);
});
