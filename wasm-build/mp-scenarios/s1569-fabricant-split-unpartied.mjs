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
//   1. Both engines read TR_MHAttack 10 (or 20/25, a guard's shout) and draw both attacker records standing.
//   2. A kills 2 hulkin + 2 verm, then B kills 2 hulkin + 2 verm (each kill read from the
//      killer's own tally, killCountOf).
//   3. After the split, a copy still standing on a friend's engine is theirs to fight (the bystander
//      keeps the copy, finding 163). None standing is fine: the plaza guards kill fabricants too,
//      and a death no human fought is every witness's dead fact and tally (OT3-1637 proof 13).
//   4. Each kills what still stands to a tally of 4 + 4 and reaches TR_MHAttack 30 within 60 s.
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
import { findings, globalByHook, pair, skipped, stageWithin } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 16 * 60_000;

export const PLAZA = 'Mournhold, Plaza Brindisi Dorom';
export const HULKIN = 'fabricant_hulkin_attack';
export const VERM = 'fabricant_verm_attack';
export const QUEST = 'tr_mhattack';

const stageAtLeast = (quest, n) => `(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");return Object.keys(j).some(function(k){return k.toLowerCase()===${JSON.stringify(quest)}&&Number(j[k])>=${n};});})()`;

/** The next blow at `rec`: at the probe's own body (hitnet:) while it stands, else hitn:'s nearest
 *  living one. */
export function blowFor(rec, row, dmg = 80) {
  return row && row.dead !== true && row.net ? `hitnet:${row.net}:${dmg}` : `hitn:${rec}:${dmg}`;
}
/** Blows at `rec` until `c`'s own tally of it reads `want`, ONE BLOW IN FLIGHT AT A TIME: after each
 *  blow it waits for the kill's tally (or for the body to show it still stands) before the next.
 *  Proof 16cdd7c5 (OT3-1637): a blow every 1.5 s against a tally that lags the kill killed past the
 *  target (A's hulkin tally read 4 after a "kill to 2"), the late WorldKillCounts flipped
 *  killCountOf back to the hulkin, and the overkilled verm left no living body for hitn:. */
async function killTo(ctx, c, rec, want, budgetMs = 120_000) {
  const until = Date.now() + budgetMs;
  const probe = async () => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[rec];
  for (;;) {
    const t = await killTally(c);
    if (t && t.rec === rec && t.n >= want) return t.n;
    if (Date.now() > until) throw new Error(`${c.name}: tally of ${rec} never reached ${want} (killCountOf ${JSON.stringify(t)})`);
    const n0 = t && t.rec === rec ? t.n : -1;
    const row = await probe();
    await c.cmd(blowFor(rec, row));
    await ctx.sleep(800);
    for (const by = Date.now() + 8_000; Date.now() < by; await ctx.sleep(500)) {
      const r = await probe();
      const t2 = await killTally(c);
      if (t2 && t2.rec === rec && t2.n > n0) break;
      if (r && r.dead !== true && (!row || r.net === row.net) && (r.hp ?? 0) > 0 && (r.hp !== row?.hp || !row)) break; // it stood the blow
    }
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
    // 10 or past it: the plaza guards' shouts write 20 and 25 once the player is near (proof 13b's retry read 20).
    await c.waitFor(stageAtLeast(QUEST, 10), 60_000, `${c.name}: fab_attack_1/2 (FabAttack 1) did not write ${QUEST} 10`);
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

  // --- 3. what each friend still has to fight. OT3-1637 proof 13 (and live): Helseth's guards and
  // the High Ordinators in the plaza fight the fabricants too (vanilla) and killed most of them;
  // a death no human fought belongs to every witness (killeffects.deathOwners), so it is a `dead`
  // fact AND a tally on both, and no copy is left standing. That is not finding 163 (dead for
  // both, counted for one): the quest stage below is the check. A copy still standing is fought.
  await ctx.sleep(5_000);
  const standing = new Map();
  for (const c of [a, b]) {
    for (const rec of [HULKIN, VERM]) {
      const up = !!(await c.eval(standingExpr(rec)));
      standing.set(`${c.name}|${rec}`, up);
      if (!up) ctx.log(`${c.name}: no standing ${rec} after the split (the guards' kills count for every witness); stage 30 decides`);
    }
  }

  // --- 4. each on to 4 + 4 where a copy stands, then TR_MHAttack 30 (finding 163: never reached).
  for (const c of [a, b]) {
    for (const rec of [HULKIN, VERM]) {
      if (!standing.get(`${c.name}|${rec}`)) continue;
      try { await killTo(ctx, c, rec, 4); } catch (e) { f.add(String(e.message)); }
    }
    if (!(await stageWithin(c, QUEST, 30, 60_000))) f.add(`${c.name} never reached ${QUEST} 30 after the 8 fabricants fell (finding 163: a death counted for one friend only)`);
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
