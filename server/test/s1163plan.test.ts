// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1163 plays a writ whose target carries a Sanguine item (MT_WritGuril and
// MT_S_HornyFist) for two players. Pins, without a browser, the scenario's shape, and on the retail
// masters: the five lines (speaker, filters, results: the 1000 gold, the glove taken, the
// ThreadsWebspinner count), Guril's OnDeath 80/90, that the glove is a quest item Guril alone
// carries (server/tools/quest-items.mjs: the per-character corpse loot), the landings, and the
// matrix planner's lines for both quests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { filters, infoOf, landingOf, loadedAt, plansOf, resultHas, retail, scriptOn, shape, skipRetail, skipUnless } from './tmaplan';

const FILE = 's1163-morag-tong-sanguine-writ.mjs';

test('s1163: one scenario of that id, both kills, both hand-ins, the counter, documented in JOURNEY.md', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  srcMatch(s, /WRIT = 'mt_writguril'/);
  srcMatch(s, /ROSE = 'mt_s_hornyfist'/);
  srcMatch(s, /COUNTER = 'ThreadsWebspinner'/);
  srcMatch(s, /strike\(ctx, a, f\)/); srcMatch(s, /await strike\(ctx, b, f\)/);
  srcMatch(s, /privateKillProof\(ctx, c, GURIL, k\.marks, \{ item: GLOVE \}\)/);
  srcMatch(s, /f\.add\(`\$\{GURIL\} is not standing on B's screen/);
});

test('s1163 on the retail masters: the lines, Guril, the glove, the landings and the planner agree', { skip: skipRetail(FILE) }, async () => {
  const { db, files } = await retail();
  const m = await import('../../wasm-build/mp-scenarios/s1163-morag-tong-sanguine-writ.mjs' as string) as {
    INFO: { take: string; paid80: string; paid90: string; roseMenu: string; rose: string }; ENO: string; GURIL: string; GLOVE: string; BEFORE: string[];
    CLUB: { line: string; re: RegExp; via: string }; HALL: { line: string; re: RegExp };
  };
  const writ = (id: string) => { const i = infoOf(db, 'guril retheran', id); assert.equal(i.faction, 'morag tong'); assert.equal(i.rank, 7); return i; };
  const take = writ(m.INFO.take);
  for (const q of m.BEFORE) filters(take, q, 100);
  resultHas(take, /Journal MT_WritGuril 10\b/i, /AddItem "writ_guril" 1/i);
  const p80 = writ(m.INFO.paid80), p90 = writ(m.INFO.paid90);
  filters(p80, 'mt_writguril', 80); filters(p90, 'mt_writguril', 90);
  for (const p of [p80, p90]) resultHas(p, /Journal MT_WritGuril 100/i, /AddItem Gold_001 1000/i);
  const menu = infoOf(db, 'sanguine horny fist', m.INFO.roseMenu, m.ENO);
  filters(menu, m.GLOVE);
  resultHas(menu, /Choice "Yes, here it is" 1/i);
  const rose = infoOf(db, 'sanguine horny fist', m.INFO.rose, m.ENO);
  filters(rose, '', 1);
  resultHas(rose, /Journal MT_S_HornyFist 100/i, new RegExp(`RemoveItem ${m.GLOVE} 1`, 'i'), /Set ThreadsWebspinner to ThreadsWebspinner \+ 1/i);
  assert.ok(/if \( OnDeath == 1 \)[\s\S]*GetJournalIndex MT_WritGuril > 0[\s\S]*Journal MT_WritGuril 80[\s\S]*Journal MT_WritGuril 90/i.test(scriptOn(db, m.GURIL)), 'Guril writes 80/90 on his death for a writ holder');
  // The glove: a quest item, and Guril its one carrier (a corpse never runs out of it for another character).
  const { newState, collect, finish } = await import('../tools/quest-items.mjs' as string) as { newState: () => unknown; collect: (s: unknown, r: unknown) => void; finish: (s: unknown) => { questItems: string[]; questCarriers: Record<string, string[]> } };
  const { readRecords } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<unknown> };
  const st = newState();
  for (const f of files) for (const r of readRecords(f)) collect(st, r);
  const qi = finish(st);
  assert.ok(qi.questItems.includes(m.GLOVE), `${m.GLOVE} is a quest item`);
  assert.deepEqual(Object.entries(qi.questCarriers).filter(([, held]) => held.includes(m.GLOVE)).map(([who]) => who), [m.GURIL], 'Guril is the glove\'s only carrier');
  // The landings.
  const club = landingOf(m.CLUB.line), hall = landingOf(m.HALL.line);
  assert.ok(m.CLUB.re.test(club.cell) && m.HALL.re.test(hall.cell));
  loadedAt(db, m.GURIL, club); loadedAt(db, m.CLUB.via, club); loadedAt(db, m.ENO, hall);
  // The planner.
  const plans = await plansOf(/^(mt_writguril|mt_s_hornyfist)$/);
  const g = plans.find((p) => p.id === 'mt_writguril')!, h = plans.find((p) => p.id === 'mt_s_hornyfist')!;
  assert.equal(g.steps.find((x) => x.stage === 10)?.expectInfo, m.INFO.take);
  assert.equal(g.steps.find((x) => x.stage === 100)?.expectInfo, m.INFO.paid90);
  const h100 = h.steps.find((x) => x.stage === 100)!;
  assert.equal(h100.expectInfo, m.INFO.roseMenu);
  assert.deepEqual(h100.choices?.map((c) => [c.n, c.expectInfo]), [[1, m.INFO.rose]]);
});
