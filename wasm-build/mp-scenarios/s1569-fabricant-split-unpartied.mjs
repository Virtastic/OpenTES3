// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1569: TWO FRIENDS NOT IN A PARTY SPLIT TR_MHATTACK'S FABRICANTS AND BOTH STILL FINISH
// (OT3-1063 finding 163, OT3-1637).
// Read from Tribunal.esm: fab_attack_1 / fab_attack_2 (client class, on fabricant_hulkin_attack x4
// and fabricant_verm_attack x4 in Mournhold, Plaza Brindisi Dorom: phase refs) enable the attackers
// while FabAttack == 1 and write TR_MHAttack 10; TribFabAttackCheck (startup, client class) writes
// TR_MHAttack 30 once GetDeadCount "fabricant_hulkin_attack" >= 4 and "fabricant_verm_attack" >= 4
// (each character's own tally, OT3-319: the killer and their party, never a bystander).
// Before 163 a phase copy's death was every witness's `dead` fact, but the tally only the
// killer's: two unpartied friends in one phase who split the kills held all eight dead with 2+2
// each, and neither could ever reach 30.
// Asserted (A and B side by side in the plaza, no party, both toughened, FabAttack 1 on each):
//   1. Both engines read TR_MHAttack 10 and draw both attacker records standing.
//   2. A kills 2 hulkin + 2 verm, then B kills 2 hulkin + 2 verm (each kill read from the
//      killer's own tally, killCountOf).
//   3. After the split each friend still draws a STANDING hulkin and verm: the friend's kills left
//      their own copies (the bystander keeps the copy, finding 163).
//   4. Each kills on to a tally of 4 + 4 and reaches TR_MHAttack 30 within 60 s.
//   5. No Lua error on either client.
// THE SEAMS (logged): FabAttack by the gvar: hook (TR_MazedBand 100 and the next day are not
// played); the kills are hitn: blows.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Mournhold, Plaza Brindisi Dorom" is a valid ?start=
// cell; hitn: strikes the nearest LIVING body of the record; window.omw.state.killCountOf reads
// "<rec>=<the striker's own tally of rec>" after each kill; toughen keeps both up for the fight; the probe's row
// for a record is its NEAREST body, so step 3 kills off nothing more before it looks (a nearer corpse
// would read as no standing attacker: check the probe's n then).
// RETAIL DATA (Tribunal) + managed peer + the scanner's tables with [sharing] scriptClasses +
// TEST_HOOKS (gvar:, hitn:). Needs the server with OT3-1637 (no rebake for it). Unrun at commit
// time (node --check only).
import { toughen } from './_journey.mjs';
import { SCRIPT_CLASSES_RULES, killTally, scriptClassesEnv, standingExpr, waitClasses } from './_phase.mjs';
import { findings, globalByHook, pair, reaches, skipped, stageWithin } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 16 * 60_000;

export const PLAZA = 'Mournhold, Plaza Brindisi Dorom';
export const HULKIN = 'fabricant_hulkin_attack';
export const VERM = 'fabricant_verm_attack';
export const QUEST = 'tr_mhattack';

/** Blows at the nearest living `rec` until `c`'s own tally of it reads `want`. */
async function killTo(ctx, c, rec, want, budgetMs = 120_000) {
  const until = Date.now() + budgetMs;
  for (;;) {
    const t = await killTally(c);
    if (t && t.rec === rec && t.n >= want) return t.n;
    if (Date.now() > until) throw new Error(`${c.name}: tally of ${rec} never reached ${want} (killCountOf ${JSON.stringify(t)})`);
    await c.cmd(`hitn:${rec}:80`);
    await ctx.sleep(1_500);
  }
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'fs', PLAZA);
  for (const c of [a, b]) await waitClasses(c);
  for (const c of [a, b]) await toughen(ctx, c, 3);

  // --- 1. the attack, on each engine.
  for (const c of [a, b]) await globalByHook(ctx, c, 'FabAttack', 1, 'TR_MazedBand 100 and the next day are not played');
  for (const c of [a, b]) {
    await reaches(c, QUEST, 10, 'fab_attack_1/2 (FabAttack 1)', 60_000);
    for (const rec of [HULKIN, VERM]) await c.waitFor(standingExpr(rec), 60_000, `${c.name} draws no standing ${rec}`);
  }
  ctx.log('ok: the attack is on for both');

  // --- 2. the split: 2 + 2 each.
  for (const c of [a, b]) {
    for (const rec of [HULKIN, VERM]) {
      await killTo(ctx, c, rec, 1);
      await killTo(ctx, c, rec, 2);
    }
    ctx.log(`${c.name}: 2 hulkin + 2 verm killed`);
  }

  // --- 3. each friend still has their own attackers to fight.
  await ctx.sleep(5_000);
  let gone = 0;
  for (const c of [a, b]) {
    for (const rec of [HULKIN, VERM]) {
      if (!(await c.eval(standingExpr(rec)))) gone++, f.add(`${c.name} draws no standing ${rec} after the 2+2 split: the friend's kills took ${c.name}'s copies (finding 163)`);
    }
  }
  if (gone) return finish();

  // --- 4. each on to 4 + 4, then TR_MHAttack 30.
  for (const c of [a, b]) {
    for (const rec of [HULKIN, VERM]) {
      try { await killTo(ctx, c, rec, 4); } catch (e) { f.add(String(e.message)); }
    }
    if (!(await stageWithin(c, QUEST, 30, 60_000))) f.add(`${c.name} never reached ${QUEST} 30 after killing 4 + 4`);
  }
  return finish();

  function finish() {
    for (const c of [a, b]) {
      const errs = c.luaErrors();
      if (errs.length) f.add(`${c.name}: Lua errors:\n${errs.join('\n')}`);
    }
    f.check('s1569 unpartied friends split the fabricant attack');
    ctx.log('PASS: both friends kept their own attackers and reached TR_MHAttack 30');
  }
}
