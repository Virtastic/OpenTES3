// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1161 ends the Temple's line for two players (TT_Assarnibibi, the Ebony Mail, Patriarch).
// Pins, without a browser, the scenario's shape, and on the retail masters: Tholer Saryoni's three
// lines (speaker, PC rank filter, journal filter, result), the shrine's script (the four corners it
// checks are the scenario's seams, its 100 and the mail), that both landings load what the run
// needs there, and that the matrix planner takes the quest with the same line and rank seam.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { expectedIds, filters, infoOf, landingOf, loadedAt, plansOf, resultHas, retail, scriptOn, shape, skipRetail, skipUnless, src } from './tmaplan';

const FILE = 's1161-temple-patriarch.mjs';

test('s1161: one scenario of that id, the seams, both hand-ins, documented in JOURNEY.md', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  srcMatch(s, /QUEST = 'tt_assarnibibi'/);
  srcMatch(s, /RANK = 9\b/);
  srcMatch(s, /stageByHook\(ctx, c, q, 100, 'the four corners/);
  srcMatch(s, /activateShrine\(ctx, c, SHRINE, \{ plain: true \}\)/, 'the hand\'s Activate on the shrine, whose message is plain (OT3-1462)');
  srcMatch(s, /f\.add\(`B activated the shrine/, 'a mail withheld from B is a finding');
  srcMatch(s, /storedHas\(d, MAIL\)/);
});

test('s1161 on the retail masters: the lines, the shrine, the landings and the planner agree', { skip: skipRetail(FILE) }, async () => {
  const { db, files } = await retail();
  const m = await import('../../wasm-build/mp-scenarios/s1161-temple-patriarch.mjs' as string) as {
    INFO: { take: string; menu: string; hand: string }; THOLER: string; SHRINE: string; MAIL: string; CORNERS: string[]; RANK: number;
    MOUNT: { line: string; re: RegExp }; FANE: { line: string; re: RegExp };
  };
  const take = infoOf(db, 'ebony mail', m.INFO.take, m.THOLER);
  resultHas(take, /Journal TT_Assarnibibi 10\b/i);
  const menu = infoOf(db, 'ebony mail', m.INFO.menu, m.THOLER);
  resultHas(menu, /Choice "Yes, here it is\." 1/i);
  filters(menu, 'tt_assarnibibi', 10);
  const hand = infoOf(db, 'ebony mail', m.INFO.hand, m.THOLER);
  resultHas(hand, /Journal TT_Assarnibibi 110/i, /PCRaiseRank Temple/i);
  filters(hand, m.MAIL);
  filters(hand, '', 1);
  const { loadExtras } = await import('../tools/quest-plans.mjs' as string) as { loadExtras: (f: string[]) => { infos: Map<string, { pcRank: number }> } };
  const ex = loadExtras(files);
  for (const id of Object.values(m.INFO)) assert.equal(ex.infos.get(id)?.pcRank, m.RANK - 1, `INFO ${id} wants PC rank ${m.RANK - 1} (the faction: hook's ${m.RANK})`);
  assert.deepEqual(expectedIds(src(FILE)).sort(), [], 'the ids are named through INFO, not inline');
  // The shrine: the four corners, then 100 and the mail.
  const script = scriptOn(db, m.SHRINE);
  const corners = [...script.matchAll(/GetJournalIndex (TT_\w+) < 100/gi)].map((x) => x[1]!.toLowerCase()).filter((q) => q !== 'tt_assarnibibi').sort();
  assert.deepEqual(corners, [...m.CORNERS].sort(), 'the four journals the shrine checks are the scenario\'s seams');
  assert.ok(/Journal TT_Assarnibibi 100/i.test(script) && new RegExp(`AddItem "${m.MAIL}" 1`, 'i').test(script), 'the shrine writes 100 and gives the mail');
  assert.ok(!/GetButtonPressed/i.test(script), 'the shrine asks no question (one message)');
  // OT3-1462: and no MessageBox of it has a button, so the engine shows a transient message, never
  // the interactive box bot:msgbox reads: the scenario activates it { plain: true }.
  assert.ok(/MessageBox "/i.test(script) && !/MessageBox "[^"]*"[ \t]+"/i.test(script), 'every message of the shrine is plain');
  const mount = landingOf(m.MOUNT.line), fane = landingOf(m.FANE.line);
  assert.ok(m.MOUNT.re.test(mount.cell) && m.FANE.re.test(fane.cell), `the landings are the cells waited for (${mount.cell}, ${fane.cell})`);
  loadedAt(db, m.SHRINE, mount);
  loadedAt(db, m.THOLER, fane);
  // The planner: the same take, behind the same rank seam.
  const plan = (await plansOf(/^tt_assarnibibi$/)).find((p) => p.id === 'tt_assarnibibi');
  assert.ok(plan, 'the planner plans tt_assarnibibi');
  const s10 = plan.steps.find((x) => x.stage === 10)!;
  assert.equal(s10.expectInfo, m.INFO.take);
  assert.deepEqual(s10.seams?.filter((x) => x.k === 'faction'), [{ k: 'faction', id: 'temple', rank: m.RANK }]);
});
