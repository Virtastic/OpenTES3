// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1052: s1422 plays the Dark Brotherhood contact chain (MT_DB_Contact) for two players on
// per-character dispositions. Pins the scenario's shape and, on the retail masters, the five INFO
// lines (speakers, results, the disposition thresholds), the NPCs' base dispositions the raises
// are sized for, the scrolls the hand-in gives and the landings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filters, infoOf, landingOf, loadedAt, plansOf, resultHas, retail, shape, skipRetail, skipUnless } from './tmaplan';

const FILE = 's1422-morag-tong-db-contact.mjs';

test('s1422: one scenario of that id, a probe before each raise, both characters play the chain, documented in JOURNEY.md', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  assert.match(s, /pair\(ctx, 'dbc', CELL\)/);
  assert.match(s, /await chain\(ctx, a, 0, f\)/);
  assert.match(s, /await chain\(ctx, b, Math\.PI, f\)/);
  assert.match(s, /another character's raise was this one's/);
  assert.match(s, /sameAs\(b0,/);
});

test('s1422 on the retail masters: the lines, thresholds, base dispositions, scrolls and landings agree', { skip: skipRetail(FILE) }, async () => {
  const { db, files } = await retail();
  const m = await import('../../wasm-build/mp-scenarios/s1422-morag-tong-db-contact.mjs' as string) as {
    INFO: Record<'take' | 'miun' | 'menu' | 'choice2' | 'paid', string>; ENO: string; MIUN: string; TSRAZAMI: string; RAISE: { miun: number; tsrazami: number };
    SCROLLS: [string, number][]; PLACES: Record<'hall' | 'miun' | 'tsrazami', { line: string; re: RegExp }>;
  };
  resultHas(infoOf(db, 'dark brotherhood', m.INFO.take, m.ENO), /Journal MT_DB_Contact 10\b/i);
  const miun = infoOf(db, 'dark brotherhood', m.INFO.miun, m.MIUN);
  resultHas(miun, /Journal MT_DB_Contact 50\b/i);
  const tsr = infoOf(db, 'dark brotherhood', m.INFO.choice2, m.TSRAZAMI);
  resultHas(tsr, /Journal MT_DB_Contact 70\b/i);
  infoOf(db, 'dark brotherhood', m.INFO.menu, m.TSRAZAMI);
  const paid = infoOf(db, 'dark brotherhood', m.INFO.paid, m.ENO);
  filters(paid, 'mt_db_contact', 70);
  resultHas(paid, /Journal MT_DB_Contact 100\b/i, /ModPCFacRep 5 "Morag Tong"/i);
  for (const [id, n] of m.SCROLLS) resultHas(paid, new RegExp(`AddItem "${id}" ${n}\\b`, 'i'));
  // The thresholds: the INFO's own disposition field (scan-quests `index`).
  assert.ok(miun.conds.length === 0, 'Miun-Gei\'s line has no journal filter: only his disposition gates it');
  const idx = (t: string, id: string) => (db.dials.get(t)!.infos.get(id) as unknown as { index: number }).index;
  const need = { miun: idx('dark brotherhood', m.INFO.miun), tsrazami: idx('dark brotherhood', m.INFO.choice2) };
  assert.equal(need.miun, 70); assert.equal(need.tsrazami, 90);
  // A fresh Dark Elf (Personality 30) is under both; the raises reach both.
  const { loadExtras, estimatedDisposition } = await import('../tools/quest-plans.mjs' as string) as {
    loadExtras: (f: string[]) => { npcs: Map<string, { disposition?: number; race?: string }> }; estimatedDisposition: (n: unknown) => number;
  };
  const npcs = loadExtras(files).npcs;
  const base = { miun: estimatedDisposition(npcs.get(m.MIUN)), tsrazami: estimatedDisposition(npcs.get(m.TSRAZAMI)) };
  assert.ok(base.miun < need.miun && base.miun + m.RAISE.miun >= need.miun, `Miun-Gei ${base.miun} + ${m.RAISE.miun} reaches ${need.miun}`);
  assert.ok(base.tsrazami < need.tsrazami && base.tsrazami + m.RAISE.tsrazami >= need.tsrazami, `Tsrazami ${base.tsrazami} + ${m.RAISE.tsrazami} reaches ${need.tsrazami}`);
  // Landings: each NPC (and Eno in the hall) is loaded there.
  for (const [k, npc] of [['hall', m.ENO], ['miun', m.MIUN], ['tsrazami', m.TSRAZAMI]] as const) {
    const l = landingOf(m.PLACES[k].line);
    assert.ok(m.PLACES[k].re.test(l.cell), `${k} landing cell ${l.cell}`);
    loadedAt(db, npc, l);
  }
  // The planner's chain is this one.
  const plan = (await plansOf(/^mt_db_contact$/)).find((p) => p.id === 'mt_db_contact')!;
  assert.deepEqual(plan.steps.map((x) => x.stage), [10, 50, 70, 100]);
  assert.deepEqual(plan.steps.map((x) => x.npc), [m.ENO, m.MIUN, m.TSRAZAMI, m.ENO]);
});
