// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1183: A REDORAN STRONGHOLD IS STARTED, TIMED AND BUILT FOR ITS BUILDER ONLY, BY REAL DIALOGUE
// (OT3-1030: the House lines' stronghold quests, the per-character world change; s635 sets the
// Stronghold global with a hook at the Hlaalu site, and no scenario played the quest itself).
// Both players are Redoran, so they share one site (Bal Isra, exterior -5,9) and one giver, at
// different stages. Read from Morrowind.esm (pinned by server/test/s1183plan.test.ts):
//   Galsa Gindu ("Ald-ruhn, Galsa Gindu's House"), "stronghold":
//     20438147671853114989  Redoran pcRank 4 (Kinsman; the scenario's faction: rank 5): HR_Stronghold 10.
//     13110297411303130332  HR_Stronghold >= 10: the menu "Yes, here they are." 1 / "No, not yet." 2;
//     3225412092449315536   choice 1, holding bk_stronghold_c_hlaalu and 5000 drakes: HR_Stronghold 50,
//                           both taken, StartScript Strong_Build_Start_R.
//     172776430285026284    HR_Stronghold >= 55: HR_Stronghold 60, ShowMap "Bal Isra".
//   Strong_Build_Start_R (a global script, run on the character's client: peerClientScripts strong*)
//     counts the days it sees go by and, after more than five and with the player not in Bal Isra,
//     writes HR_Stronghold 55 and sets the global Stronghold to 1.
//   At the site, the local scripts read the character's own Stronghold: Strong1 enables
//   ex_r_pcfort_01 while Stronghold > 0; strong_foreman enables Bugdul gro-Kharbush at Stronghold 1
//   only (on CellChanged). Bugdul's "greeting 1" 3187015302332632 (60 <= HR_Stronghold < 80):
//   HR_Stronghold 70.
// What it proves (A builds, B stops at 10; not a party):
//   1. Both are given the stronghold quest by real clicks (HR_Stronghold 10).
//   2. A pays (the contract from Duke Dren and the 5000 drakes are a SEAM): HR_Stronghold 50,
//      contract and gold gone. B, beside A, holds no contract and B's purse did not move.
//   3. A rests six days, one at a time (rest:24, the personal clock: s135/s472): A's own
//      Strong_Build_Start_R writes HR_Stronghold 55 and Stronghold 1. B's clock, journal and
//      Stronghold do not move.
//   4. A asks again: HR_Stronghold 60.
//   5. Both stand at the site at once: A sees the first wall (ex_r_pcfort_01) and the foreman; B
//      sees neither, for 20 s. A is greeted by the foreman: HR_Stronghold 70.
//   6. B relogs at the site: still nothing built for B, while A's wall stands. The stored records
//      hold A at 70 with Stronghold 1, B at 10 with no Stronghold.
// THE SEAMS (logged): Redoran rank 5 (faction:), the contract (give:), the 5000 drakes (an AddItem
// line: mwscript:), the days (rest:24, the clock-only rest), the trips (PositionCell / Position).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Strong_Build_Start_R keeps running on A's client across
// the six rests (a script StartScript'ed by a dialogue result) and sees Day change on each (s472:
// the day turns on A's engine within the slew); "Ald-ruhn, Galsa Gindu's House" is a valid ?start=
// cell; Position from that interior lands at the site (-5,9) on open ground; the faction: rank is
// 1-based (5 = pcRank 4).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, give:, mwscript:, rest:). The scanner's
// tables (the fort refs and the foreman are phase refs). Unrun at commit time (node --check and
// server/test/s1183plan.test.ts only).
import assert from 'node:assert/strict';
import { countOf, give, mirror, pick, relogFresh, toughen } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { goldOf } from './_dialogue.mjs';
import { RETAIL, goneExpr, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, runLine, seam, stageByHook, stageNow, stageWithin, stored, storedGlobal, storedStage } from './_trib.mjs';

export const managedPeer = true;
// The scanner's tables, so the fort refs and the foreman are the character's facts (s635).
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const REDORAN = { faction: 'redoran', rank: 5, quest: 'hr_stronghold', giver: 'galsa gindu', foreman: 'bugdul gro-kharbush' };
const CONTRACT = 'bk_stronghold_c_hlaalu', GOLD = 'gold_001', WALL = 'ex_r_pcfort_01', GLOBAL = 'stronghold';
export const INFO = { take: '20438147671853114989', payMenu: '13110297411303130332', paid: '3225412092449315536', check: '172776430285026284', foreman: '3187015302332632' };
export const HOUSE = { name: "Ald-ruhn, Galsa Gindu's House", at: [-166, -14, -80], via: 'in_r_s_door_01' };
export const SITE = { cell: '-5,9', line: 'Player->Position -34765 78685 1950 0' };
const timeOf = async (c) => JSON.parse(await c.eval('window.omw.state.gameTime||"{}"'));
const globalNow = async (c, name) => pick(await mirror(c, 'globalVars'), name) ?? null;

/** true when an enabled ref of `rec` stands around `c` (s635: mwscript:<rec>:GetDisabled answers
 *  "mpTestRunScript: <rec> id=..." on the nearest enabled ref, "no ref of <rec>" when none). */
async function standing(c, rec) {
  const before = c.logMatches(/mpTestRunScript/).length;
  await c.cmd(`mwscript:${rec}:GetDisabled`);
  for (const until = Date.now() + 15_000; ;) {
    const said = c.logMatches(/mpTestRunScript/).slice(before).find((l) => l.toLowerCase().includes(rec));
    if (said) return !/no ref of/.test(said);
    if (Date.now() > until) throw new Error(`${c.name}: the mwscript: read of ${rec} never answered (TEST_HOOKS engine?)`);
    await new Promise((r) => setTimeout(r, 300));
  }
}
async function settle(ctx, c, rec, want, what, timeoutMs = 60_000) {
  let got;
  for (const until = Date.now() + timeoutMs; ;) {
    got = await standing(c, rec);
    if (got === want) return true;
    if (Date.now() > until) return false;
    await ctx.sleep(2_000);
  }
}
async function toSite(ctx, c, via) {
  seam(ctx, c, `to the stronghold site (${SITE.cell}) by Position (the ride to Bal Isra is not played)`);
  await scriptMove(ctx, c, via, SITE.line, new RegExp(`^${SITE.cell}$`), `placed at the stronghold site (${SITE.cell})`);
  await ctx.sleep(5_000); // CellChanged: the foreman's and the walls' scripts settle
}
const snapB = async (c) => ({ hr: await stageNow(c, REDORAN.quest), stronghold: await globalNow(c, GLOBAL), contract: await countOf(c, CONTRACT), gold: await goldOf(c) });

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SITE.cell)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'rs', HOUSE.name);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(REDORAN.giver), 180_000, `${c.name} sees Galsa Gindu in "${HOUSE.name}"`);
    seam(ctx, c, `${REDORAN.faction} rank ${REDORAN.rank} (Kinsman) by the faction: hook (the line before the stronghold is the s710 matrix's)`);
    await c.cmd(`faction:${REDORAN.faction}:${REDORAN.rank}`);
    await c.waitFor(`(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()==="redoran")return Number(String(f[k]).split("|")[0])>=${REDORAN.rank};return false;})()`, 30_000, `${c.name} is Redoran rank ${REDORAN.rank}`);
    assert.equal(await stageNow(c, REDORAN.quest), null, `${c.name} already holds ${REDORAN.quest}`);
    const s0 = await globalNow(c, GLOBAL);
    assert.ok(s0 === null || Number(s0) === 0, `${c.name} starts with Stronghold ${s0}`);
  }

  // --- 1. both are given the quest.
  await converse(ctx, a, REDORAN.giver, [{ topic: 'stronghold', expectInfo: INFO.take }]);
  await converse(ctx, b, REDORAN.giver, [{ topic: 'stronghold', expectInfo: INFO.take }], { side: Math.PI });
  for (const c of [a, b]) await reaches(c, REDORAN.quest, 10, `Galsa's "stronghold" (INFO ${INFO.take})`);
  ctx.log(`ok: both hold ${REDORAN.quest} 10 by real clicks`);

  // --- 2. A pays; B does not move.
  let b0 = await snapB(b);
  seam(ctx, a, `${CONTRACT} by give: (Duke Dren's construction contract in Ebonheart is not played)`);
  await give(ctx, a, CONTRACT, 1);
  seam(ctx, a, '5000 drakes by "Player->AddItem gold_001 5000" (mwscript:)');
  const had = await goldOf(a);
  await runLine(ctx, a, REDORAN.giver, 'Player->AddItem gold_001 5000');
  for (const until = Date.now() + 30_000; (await goldOf(a)) < had + 5000 && Date.now() < until;) await ctx.sleep(1_000);
  assert.ok((await goldOf(a)) >= had + 5000, `A's 5000 drakes never arrived (${had} -> ${await goldOf(a)})`);
  const g1 = await goldOf(a);
  await converse(ctx, a, REDORAN.giver, [{ topic: 'stronghold', expectInfo: INFO.payMenu }, { choice: 1, expectInfo: INFO.paid }]);
  await reaches(a, REDORAN.quest, 50, `paying Galsa (INFO ${INFO.paid})`);
  await ctx.sleep(2_000);
  assert.equal(await countOf(a, CONTRACT), 0, 'Galsa did not take the construction contract');
  assert.equal(await goldOf(a), g1 - 5000, `Galsa did not take 5000 drakes (${g1} -> ${await goldOf(a)})`);
  await ctx.sleep(4_000);
  const b1 = await snapB(b);
  if (JSON.stringify(b1) !== JSON.stringify(b0)) f.add(`A's payment moved B: ${JSON.stringify(b0)} -> ${JSON.stringify(b1)}`);
  ctx.log('ok: A paid for the stronghold (HR_Stronghold 50); B did not move');

  // --- 3. six days on A's own clock: A's build script finishes the first phase.
  b0 = await snapB(b);
  const tb0 = await timeOf(b);
  let days = 0;
  for (; days < 8 && !(await stageWithin(a, REDORAN.quest, 55, 1_000)); days++) {
    const t0 = await timeOf(a);
    seam(ctx, a, `a day passes by rest:24 (day ${days + 1}; the clock-only personal rest)`);
    await a.cmd('rest:24');
    for (const until = Date.now() + 30_000; Date.now() < until;) {
      const t1 = await timeOf(a);
      if (`${t1.month}/${t1.day}` !== `${t0.month}/${t0.day}`) break;
      await ctx.sleep(1_000);
    }
    await ctx.sleep(3_000); // a few frames of the build script on the new day
  }
  if (!(await stageWithin(a, REDORAN.quest, 55, 30_000))) {
    f.add(`Strong_Build_Start_R did not finish on A's client after ${days} personal days (HR_Stronghold ${await stageNow(a, REDORAN.quest)}, Stronghold ${await globalNow(a, GLOBAL)})`);
    await stageByHook(ctx, a, REDORAN.quest, 55, 'the build script did not write it (FINDING above)');
    await setStronghold(ctx, a, 1);
  }
  assert.equal(Number(await globalNow(a, GLOBAL)), 1, `A's Stronghold is ${await globalNow(a, GLOBAL)} after the first phase, not 1`);
  ctx.log(`ok: A's first phase is done after ${days} day(s) of A's own clock (HR_Stronghold 55, Stronghold 1)`);
  await ctx.sleep(4_000);
  const b2 = await snapB(b), tb1 = await timeOf(b);
  if (JSON.stringify(b2) !== JSON.stringify(b0)) f.add(`A's build moved B: ${JSON.stringify(b0)} -> ${JSON.stringify(b2)}`);
  if (Number.isFinite(tb1.abs) && Number.isFinite(tb0.abs) && tb1.abs - tb0.abs > 12) f.add(`B's clock moved ${(tb1.abs - tb0.abs).toFixed(1)} h on A's rests`);

  // --- 4. A asks Galsa again.
  await converse(ctx, a, REDORAN.giver, [{ topic: 'stronghold', expectInfo: INFO.check }]);
  await reaches(a, REDORAN.quest, 60, `Galsa's "go and check" (INFO ${INFO.check})`);

  // --- 5. both at the site.
  await toughen(ctx, a, 1);
  await toSite(ctx, a, HOUSE.via);
  await toSite(ctx, b, HOUSE.via);
  if (!(await settle(ctx, a, WALL, true))) f.add(`${WALL} is down for A at Stronghold 1 (Strong1)`);
  if (!(await a.waitFor(standingExpr(REDORAN.foreman), 60_000, 'x').then(() => true, () => false))) f.add(`the foreman ${REDORAN.foreman} does not stand for A at Stronghold 1 (strong_foreman)`);
  if (!(await settle(ctx, b, WALL, false))) f.add(`${WALL} stands for B, whose Stronghold is ${await globalNow(b, GLOBAL)}: A's stage reached B's world`);
  if (!(await b.waitFor(goneExpr(REDORAN.foreman), 60_000, 'x').then(() => true, () => false))) f.add(`the foreman stands for B (Stronghold ${await globalNow(b, GLOBAL)}): A's stage reached B's world`);
  for (let i = 0; i < 10; i++) {
    if (await standing(b, WALL)) { f.add(`${WALL} rose on B's screen ${i * 2} s after both stood at the site`); break; }
    if (!(await standing(a, WALL))) { f.add(`${WALL} fell on A's screen ${i * 2} s after both stood at the site`); break; }
    await ctx.sleep(2_000);
  }
  ctx.log('ok: at the one site, A sees the first wall and the foreman, B sees neither');
  const greet = await converse(ctx, a, REDORAN.foreman, []);
  const said = [String(greet.info), ...(greet.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
  if (!said.includes(INFO.foreman)) f.add(`the foreman greeted A with INFO ${greet.info}, not ${INFO.foreman}`);
  await reaches(a, REDORAN.quest, 70, `the foreman's greeting (INFO ${INFO.foreman})`);
  assert.equal(await stageNow(b, REDORAN.quest), 10, "the foreman's greeting of A moved B's journal");

  // --- 6. B relogs at the site; the stored records.
  b = await relogFresh(ctx, b, 'rs-b', boot);
  if (String(await b.eval('window.omw.state.cell||""')) !== SITE.cell) ctx.log(`(B came back in "${await b.eval('window.omw.state.cell||""')}", not at the site; the site checks after the relog are skipped)`);
  else {
    await ctx.sleep(5_000);
    if (!(await settle(ctx, b, WALL, false))) f.add(`${WALL} stands for B after B's relog at the site`);
    if (!(await settle(ctx, a, WALL, true, 'x', 10_000))) f.add(`${WALL} fell on A's screen when B came back`);
  }
  await ctx.sleep(6_000);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, REDORAN.quest), 70, `A's stored ${REDORAN.quest}`);
  assert.equal(storedStage(sb, REDORAN.quest), 10, `B's stored ${REDORAN.quest}`);
  if (Number(storedGlobal(sa, GLOBAL)) !== 1) f.add(`A's stored Stronghold is ${storedGlobal(sa, GLOBAL)}, not 1`);
  if (storedGlobal(sb, GLOBAL) !== undefined && Number(storedGlobal(sb, GLOBAL)) !== 0) f.add(`B's stored Stronghold is ${storedGlobal(sb, GLOBAL)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Redoran stronghold for two players');
  ctx.log('PASS: A started, timed and saw the first phase of a Redoran stronghold by real dialogue and A\'s own days; B, a Redoran at the same site, saw nothing of it');
}

/** Stronghold set by the gvar: hook when the build script did not (after a FINDING). */
async function setStronghold(ctx, c, v) {
  seam(ctx, c, `Stronghold = ${v} by the gvar: hook (the build script did not set it)`);
  await c.cmd(`gvar:Stronghold:${v}`);
  await c.waitFor(`(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()==="stronghold")return Number(g[k])===${v};return false;})()`, 30_000, `${c.name}: Stronghold never read ${v}`);
}
