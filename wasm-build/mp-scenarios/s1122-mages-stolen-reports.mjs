// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1122: THE MAGES GUILD'S MIDDLE FOR TWO PLAYERS: AJIRA'S STOLEN REPORTS (MG_StolenReport), the
// guild's quest whose proof items are two placed books every character needs. OT3-1030 (the full
// game for two players: the Mages Guild's middle had no two-player proof; s480 plays its first
// contract). bk_ajira1 and bk_ajira2 are the server's default quest items (content-table.ts
// DEFAULT_QUEST_ITEMS: "Learwolf's questFixes special case"): in a shared world whoever picked them
// up first ended the quest for everyone else. OT3-165 records a take of a placed content item
// against the character, and OT3-600 asks for a book's take only once its window's Take moved it.
// The skeleton and what it proves: _contract.mjs (OT3-511): join by real dialogue at once, take,
// A finishes while B stands by, the stored records, a relog, B finishes.
// The ids, read from Morrowind.esm (pinned by server/test/s1122plan.test.ts), all in Balmora,
// Guild of Mages:
//   prepare: MG_Flowers 100 by quest: (SEAM: Ajira's two contracts before this one are the s710
//         matrix's mg_sabotage and mg_flowers plans).
//   join: Ranis Athrys, "join the mages guild", choice 1 (s480's path).
//   take: Ajira, "stolen reports" (MG_Flowers >= 100) = INFO 2878922371139488232: MG_StolenReport 10.
//   work: the two reports, placed in the hall (bk_ajira1 at 293,-182,-251; bk_ajira2 at
//         -313,-1486,-763; unowned). Their script ajiraReports keeps them DISABLED until the
//         character's MG_StolenReport > 0, then enables them: a per-character enable. Each is
//         taken by the hand's own path: takeref: (activateBy: the Book window opens, a read is not a
//         take) and the window's Take button (bot:take); objects.pollBookReads then asks the
//         server for the take. B takes THE SAME TWO OBJECTS (takeref:#<id> of A's), after A has
//         handed its copies in: they are still there for B.
//   hand: "stolen reports" (MG_StolenReport >= 10) = INFO 21708303161485031644, a Yes/No menu;
//         choice 1 = INFO 7300276011471223511 (holds both reports): MG_StolenReport 100, both
//         reports taken, p_fire_shield_e, p_frost_shield_e, "p_lightning shield_e" 1 each and
//         p_spell_absorption_e 2, +5 guild reputation.
// Beyond the skeleton: after A's take B (on the quest but not yet at the books) holds no report;
// after A's hand-in B still holds none and A holds none (they went to Ajira); B's own takes land
// and stay (no refusal: the server's per-character copy), A's pack does not move with B's takes;
// the stored records keep A's 100 and B's 10 and then B's 100.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: ajiraReports enables the books on each engine once that
// character's journal reads 10 (the script runs in the active cell; script classes off); the
// Book window's Take works on a book takeref: opened (s722's letter, s590's papers).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, takeref:, quest:, topic:). Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, countOf } from './_journey.mjs';
import { bot, stageExpr } from './_dialogue.mjs';
import { run as contract, seam } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

export const QUEST = 'mg_stolenreport', BEFORE = 'mg_flowers';
export const REPORTS = ['bk_ajira1', 'bk_ajira2'];
export const REWARDS = [['p_fire_shield_e', 1], ['p_frost_shield_e', 1], ['p_lightning shield_e', 1], ['p_spell_absorption_e', 2]];
export const INFO = { take: '2878922371139488232', menu: '21708303161485031644', paid: '7300276011471223511' };
/** The object ids A's takes picked (takeref: reports them): B aims at exactly the same objects. */
const picked = new Map();

async function prepare(ctx, c) {
  seam(ctx, c, `${BEFORE} 100 by the quest: hook (Ajira's earlier contracts, mg_sabotage and mg_flowers, are the s710 matrix's)`);
  await c.cmd(`quest:${BEFORE}:100`);
  await c.waitFor(stageExpr(BEFORE, 100), STEP, `${c.name}: quest: did not write ${BEFORE} 100`);
}

/** Take one report off the floor the way a hand does: takeref: activates it (the Book window
 *  opens; that read alone is no take), then the window's Take button. Resolves with the object
 *  id it took. */
async function takeReport(ctx, c, rec, aim) {
  const before = await countOf(c, rec);
  await c.eval("if (window.omw.state) window.omw.state.takeRef = ''; 1");
  await c.cmd(`takeref:${aim ? `#${aim}` : rec}`);
  await c.waitFor('(window.omw.state.takeRef||"") !== ""', STEP, `${c.name}: takeref: looked for ${rec}`);
  const pick = JSON.parse(await c.eval('window.omw.state.takeRef'));
  assert.ok(!pick.none, `${c.name}: no ${rec} in the hall to take (${pick.none}): ajiraReports did not enable it for a character at ${QUEST} 10, or ${aim ? `the object A took (${aim}) is gone for ${c.name}` : 'it is not placed here'}`);
  assert.equal(String(pick.rec).toLowerCase(), rec, `${c.name}: takeref: picked ${pick.rec}, not ${rec}`);
  if (aim) assert.equal(String(pick.id), String(aim), `${c.name}: takeref: picked object ${pick.id}, not A's ${aim}`);
  await c.waitFor('/^(Book|Scroll)$/.test(String(window.omw.state.uiMode||""))', STEP, `${c.name}: activating ${rec} did not open its Book window (uiMode "${await c.eval('String(window.omw.state.uiMode||"")')}")`);
  await bot(c, 'take', { what: `take ${rec}` });
  let n = before;
  for (const until = Date.now() + STEP; Date.now() < until && n <= before;) { await ctx.sleep(1_000); n = await countOf(c, rec); }
  assert.equal(n, before + 1, `${c.name}: the Take did not put ${rec} in the pack (${before} -> ${n})`);
  await ctx.sleep(8_000); // the take request's answer: a refusal removes the copy again (objects.lua)
  const kept = await countOf(c, rec);
  const refused = c.logMatches(/\[mp\] (object take|take) .*(refus|reject|denied)/i);
  assert.equal(kept, before + 1, `${c.name}: the server took ${rec} back after the Take (${before + 1} -> ${kept}; ${refused.slice(-2).join(' | ') || 'no refusal line'})`);
  return String(pick.id);
}

async function work(ctx, c, h) {
  if (h.who === 'b') {
    for (const rec of REPORTS) assert.equal(await countOf(c, rec), 0, `B already holds ${rec} before its own take (A's reached B)`);
    assert.equal(picked.size, REPORTS.length, 'A did not record the objects it took');
  }
  for (const rec of REPORTS) {
    const id = await takeReport(ctx, c, rec, h.who === 'b' ? picked.get(rec) : null);
    if (h.who === 'a') picked.set(rec, id);
    ctx.log(`ok: ${c.name} took ${rec} (object ${id})`);
  }
  if (h.who === 'a') {
    for (const rec of REPORTS) assert.equal(await countOf(h.other, rec), 0, `B holds ${rec} after A's take`);
  } else {
    for (const rec of REPORTS) assert.equal(await countOf(h.other, rec), 0, `A holds ${rec} again after B's take (A's went to Ajira)`);
  }
}

/** Step 3: A's reports went to Ajira; B holds none and none of A's reward. */
async function afterA(ctx, { a, b }) {
  for (const rec of REPORTS) {
    assert.equal(await countOf(a, rec), 0, `Ajira did not take A's ${rec}`);
    assert.equal(await countOf(b, rec), 0, `B holds ${rec} after A's hand-in`);
  }
  ctx.log('ok: A handed both reports in; B, on the quest at 10, holds none');
}

export default (ctx) => contract(ctx, {
  tag: 'sr', cell: 'Balmora, Guild of Mages', mark: [91, 92], faction: 'mages guild',
  prepare, afterA,
  join: { npc: 'ranis athrys', steps: [{ topic: 'join the mages guild' }, { choice: 1 }] },
  take: { npc: 'ajira', steps: [{ topic: 'stolen reports', expectInfo: INFO.take }], quest: QUEST, stage: 10 },
  work,
  hand: {
    npc: 'ajira', steps: [{ topic: 'stolen reports', expectInfo: INFO.menu }, { choice: 1, expectInfo: INFO.paid }], stage: 100,
    takes: REPORTS.map((r) => [r, 1]), gets: REWARDS,
  },
});
