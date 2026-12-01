// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// _house.mjs: the House STRONGHOLD for two players, shared by s1440 (Telvanni) and s1441 (Hlaalu)
// (OT3-1044; s1183 is the Redoran one and keeps its own copy). The stronghold is the one quest
// every House runs the same way: a giver in the House's hall takes the contract (stage 10), a
// payment starts a global script that counts the character's OWN days (Strong_Build_Start_x,
// run on the character's client: peerClientScripts strong*) and, after more than five and with the
// character away from the site, writes stage 55 and sets the global Stronghold to 1; the giver
// sends the character to the site (60), the foreman there greets it (70), the next payment (90)
// starts Strong_Build1_x, six more days make stage 100 and Stronghold 2. At the site every part
// is a local script that reads the character's own Stronghold (strong1, strong1_construct,
// strong1_only, strong_foreman): the wall, the clutter and the foreman come and go per character.
// The runner plays A through all of it by real dialogue and A's own days; B, the same House and the
// same rank, stands at the same site and must see none of it.
// Seams are logged (seam()): the rank (faction:), what a payment needs that is not played (give:,
// an AddItem line, givesoul:), the days (rest:24, the clock-only personal rest), the trips
// (PositionCell / Position run by mwscript: on a content ref beside the player).
import assert from 'node:assert/strict';
import { countOf, give, mirror, pick, relogFresh, toughen } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { goldOf } from './_dialogue.mjs';
import { RETAIL, goneExpr, standingExpr } from './_phase.mjs';
import { MARKS, converse, findings, pair, reaches, seam, stageByHook, stageNow, stageWithin, stored, storedGlobal, storedStage } from './_trib.mjs';

export const GLOBAL = 'stronghold';
const timeOf = async (c) => JSON.parse(await c.eval('window.omw.state.gameTime||"{}"'));
export const globalNow = async (c, name = GLOBAL) => pick(await mirror(c, 'globalVars'), name) ?? null;
export const reCell = (name) => new RegExp(`^${String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

/** true when an enabled ref of `rec` stands around `c` (s635: mwscript:<rec>:GetDisabled answers
 *  "mpTestRunScript: <rec> id=..." on the nearest enabled ref, "no ref of" when none). */
export async function standing(c, rec) {
  const before = c.logMatches(/mpTestRunScript/).length;
  await c.cmd(`mwscript:${rec}:GetDisabled`);
  for (const until = Date.now() + 15_000; ;) {
    const said = c.logMatches(/mpTestRunScript/).slice(before).find((l) => l.toLowerCase().includes(rec));
    if (said) return !/no ref of/.test(said);
    if (Date.now() > until) throw new Error(`${c.name}: the mwscript: read of ${rec} never answered (TEST_HOOKS engine?)`);
    await new Promise((r) => setTimeout(r, 300));
  }
}
export async function settle(ctx, c, rec, want, timeoutMs = 60_000) {
  for (const until = Date.now() + timeoutMs; ;) {
    if ((await standing(c, rec)) === want) return true;
    if (Date.now() > until) return false;
    await ctx.sleep(2_000);
  }
}

/** Rest one personal day at a time until `quest` reads `stage` (at most `max` days). Returns days. */
export async function restUntil(ctx, c, quest, stage, max = 8) {
  let days = 0;
  for (; days < max && !(await stageWithin(c, quest, stage, 1_000)); days++) {
    const t0 = await timeOf(c);
    seam(ctx, c, `a day passes by rest:24 (day ${days + 1}; the clock-only personal rest)`);
    await c.cmd('rest:24');
    for (const until = Date.now() + 30_000; Date.now() < until;) {
      const t1 = await timeOf(c);
      if (`${t1.month}/${t1.day}` !== `${t0.month}/${t0.day}`) break;
      await ctx.sleep(1_000);
    }
    await ctx.sleep(3_000); // a few frames of the build script on the new day
  }
  return days;
}

export async function setGlobal(ctx, c, v) {
  seam(ctx, c, `Stronghold = ${v} by the gvar: hook (the build script did not set it)`);
  await c.cmd(`gvar:Stronghold:${v}`);
  await c.waitFor(`(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()==="stronghold")return Number(g[k])===${v};return false;})()`, 30_000, `${c.name}: Stronghold never read ${v}`);
}

async function toSite(ctx, c, via, site) {
  seam(ctx, c, `to the stronghold site (${site.cell}) by Position (the ride is not played)`);
  await scriptMove(ctx, c, via, site.line, reCell(site.cell), `placed at the stronghold site (${site.cell})`);
  await ctx.sleep(5_000); // CellChanged: the foreman's and the walls' scripts settle
}
async function toHome(ctx, c, site, home) {
  const [x, y, z] = home.at;
  seam(ctx, c, `from the site back to "${home.name}" by PositionCell (the ride is not played)`);
  await scriptMove(ctx, c, site.via, `Player->PositionCell ${x} ${y} ${z} 0 "${home.name}"`, reCell(home.name), `placed in ${home.name}`);
  await ctx.sleep(3_000);
}
const said = (r) => [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];

/** The two-player stronghold. cfg (see s1440 and s1441):
 *  tag, name, faction, rank, quest, giver, home {name, at, via}, site {cell, line, via, peer},
 *  walls {up: [rec built from Stronghold 1 on], construct: [rec at Stronghold 1 only], two: [rec at Stronghold 2]},
 *  foreman, info {take, payMenu, paid, check, foreman, build}, bStage (B's stage after the shared
 *  take line), beforePay, pay, afterPhase2, bReturnsHome. */
export async function runStronghold(ctx, cfg) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(cfg.site.peer ?? cfg.site.cell)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const { quest, giver, home, site, info } = cfg;
  const snap = async (c) => ({ q: await stageNow(c, quest), stronghold: await globalNow(c), gold: await goldOf(c), contract: await countOf(c, 'bk_stronghold_c_hlaalu') });
  let { a, b, boot } = await pair(ctx, cfg.tag, home.name);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(giver), 180_000, `${c.name} sees ${giver} in "${home.name}"`);
    seam(ctx, c, `${cfg.faction} rank ${cfg.rank} by the faction: hook (the line before the stronghold is the s710 matrix's)`);
    await c.cmd(`faction:${cfg.faction}:${cfg.rank}`);
    await c.waitFor(`(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()===${JSON.stringify(cfg.faction)})return Number(String(f[k]).split("|")[0])>=${cfg.rank};return false;})()`, 30_000, `${c.name} is ${cfg.faction} rank ${cfg.rank}`);
    assert.equal(await stageNow(c, quest), null, `${c.name} already holds ${quest}`);
    const s0 = await globalNow(c);
    assert.ok(s0 === null || Number(s0) === 0, `${c.name} starts with Stronghold ${s0}`);
  }

  // --- 1. both are given the quest by real clicks.
  await converse(ctx, a, giver, [{ topic: 'stronghold', expectInfo: info.take }]);
  await converse(ctx, b, giver, [{ topic: 'stronghold', expectInfo: info.take }], { side: Math.PI });
  for (const c of [a, b]) await reaches(c, quest, 10, `${giver}'s "stronghold" (INFO ${info.take})`);
  ctx.log(`ok: both hold ${quest} 10 by real clicks`);
  if (cfg.beforePay) await cfg.beforePay({ ctx, a, b, f, snap });

  // --- 2. A pays; B does not move.
  const b0 = await snap(b);
  await cfg.pay({ ctx, a, b, f, snap });
  await ctx.sleep(4_000);
  const b1 = await snap(b);
  if (JSON.stringify(b1) !== JSON.stringify(b0)) f.add(`A's payment moved B: ${JSON.stringify(b0)} -> ${JSON.stringify(b1)}`);
  ctx.log(`ok: A paid for the stronghold (${quest} 50); B did not move`);

  // --- 3. six days on A's own clock: A's build script finishes the first phase.
  const b2 = await snap(b), tb0 = await timeOf(b);
  const days = await restUntil(ctx, a, quest, 55);
  if (!(await stageWithin(a, quest, 55, 30_000))) {
    f.add(`the build script did not finish on A's client after ${days} personal days (${quest} ${await stageNow(a, quest)}, Stronghold ${await globalNow(a)})`);
    await stageByHook(ctx, a, quest, 55, 'the build script did not write it (FINDING above)');
    await setGlobal(ctx, a, 1);
  }
  assert.equal(Number(await globalNow(a)), 1, `A's Stronghold is ${await globalNow(a)} after the first phase, not 1`);
  ctx.log(`ok: A's first phase is done after ${days} day(s) of A's own clock (${quest} 55, Stronghold 1)`);
  await ctx.sleep(4_000);
  const b3 = await snap(b), tb1 = await timeOf(b);
  if (JSON.stringify(b3) !== JSON.stringify(b2)) f.add(`A's build moved B: ${JSON.stringify(b2)} -> ${JSON.stringify(b3)}`);
  if (Number.isFinite(tb1.abs) && Number.isFinite(tb0.abs) && tb1.abs - tb0.abs > 12) f.add(`B's clock moved ${(tb1.abs - tb0.abs).toFixed(1)} h on A's rests`);

  // --- 4. A asks again.
  await converse(ctx, a, giver, [{ topic: 'stronghold', expectInfo: info.check }]);
  await reaches(a, quest, 60, `${giver}'s "go and check" (INFO ${info.check})`);

  // --- 5. both at the site: A sees the first phase, B nothing.
  await toughen(ctx, a, 1);
  await toughen(ctx, b, 1);
  await toSite(ctx, a, home.via, site);
  await toSite(ctx, b, home.via, site);
  for (const rec of [...cfg.walls.up, ...(cfg.walls.construct ?? [])]) {
    if (!(await settle(ctx, a, rec, true))) f.add(`${rec} is down for A at Stronghold 1`);
    if (!(await settle(ctx, b, rec, false))) f.add(`${rec} stands for B, whose Stronghold is ${await globalNow(b)}: A's stage reached B's world`);
  }
  if (!(await a.waitFor(standingExpr(cfg.foreman), 60_000, 'x').then(() => true, () => false))) f.add(`the foreman ${cfg.foreman} does not stand for A at Stronghold 1 (strong_foreman)`);
  if (!(await b.waitFor(goneExpr(cfg.foreman), 60_000, 'x').then(() => true, () => false))) f.add(`the foreman stands for B (Stronghold ${await globalNow(b)}): A's stage reached B's world`);
  for (let i = 0; i < 10; i++) {
    const wall = [...cfg.walls.up, ...(cfg.walls.construct ?? [])][0];
    if (await standing(b, wall)) { f.add(`${wall} rose on B's screen ${i * 2} s after both stood at the site`); break; }
    if (!(await standing(a, wall))) { f.add(`${wall} fell on A's screen ${i * 2} s after both stood at the site`); break; }
    await ctx.sleep(2_000);
  }
  ctx.log('ok: at the one site, A sees the first phase and the foreman, B sees neither');
  const greet = await converse(ctx, a, cfg.foreman, []);
  if (!said(greet).includes(info.foreman)) f.add(`the foreman greeted A with INFO ${greet.info}, not ${info.foreman}`);
  await reaches(a, quest, 70, `the foreman's greeting (INFO ${info.foreman})`);
  assert.equal(await stageNow(b, quest), cfg.bStage, "the foreman's greeting of A moved B's journal");

  // --- 6. phase two: back to the giver, the next payment, six more days, Stronghold 2.
  await toHome(ctx, a, site, home);
  await a.waitFor(standingExpr(giver), 120_000, `A sees ${giver} again`);
  await converse(ctx, a, giver, [{ topic: 'stronghold', expectInfo: info.build }]);
  await reaches(a, quest, 90, `the giver's next phase (INFO ${info.build})`);
  const days2 = await restUntil(ctx, a, quest, 100);
  if (!(await stageWithin(a, quest, 100, 30_000))) {
    f.add(`Strong_Build1 did not finish on A's client after ${days2} personal days (${quest} ${await stageNow(a, quest)}, Stronghold ${await globalNow(a)})`);
    await stageByHook(ctx, a, quest, 100, 'the phase-one script did not write it (FINDING above)');
    await setGlobal(ctx, a, 2);
  }
  assert.equal(Number(await globalNow(a)), 2, `A's Stronghold is ${await globalNow(a)} after the second phase, not 2`);
  ctx.log(`ok: A's second phase is done after ${days2} day(s) (${quest} 100, Stronghold 2)`);
  if (cfg.bReturnsHome) await toHome(ctx, b, site, home);
  if (cfg.afterPhase2) await cfg.afterPhase2({ ctx, a, b, f, snap });

  // --- 7. both at the site again: A's second phase, B's nothing.
  await toSite(ctx, a, home.via, site);
  if (cfg.bReturnsHome) await toSite(ctx, b, home.via, site);
  for (const rec of cfg.walls.up) if (!(await settle(ctx, a, rec, true))) f.add(`${rec} fell for A at Stronghold 2`);
  for (const rec of cfg.walls.construct ?? []) if (!(await settle(ctx, a, rec, false))) f.add(`${rec} (the first phase's clutter) still stands for A at Stronghold 2`);
  for (const rec of cfg.walls.two ?? []) if (!(await settle(ctx, a, rec, true))) f.add(`${rec} (the second phase) is down for A at Stronghold 2 (strong1_only / strong1_complete)`);
  if (!(await a.waitFor(goneExpr(cfg.foreman), 60_000, 'x').then(() => true, () => false))) f.add(`the foreman still stands for A at Stronghold 2 (strong_foreman disables him)`);
  for (const rec of [...cfg.walls.up, ...(cfg.walls.construct ?? []), ...(cfg.walls.two ?? [])]) if (!(await settle(ctx, b, rec, false, 20_000))) f.add(`${rec} stands for B at the site (B's Stronghold ${await globalNow(b)}): A's second phase reached B's world`);
  ctx.log('ok: at Stronghold 2, A sees the second phase, B still sees none of it');

  // --- 8. B relogs at the site; the stored records.
  b = await relogFresh(ctx, b, `${cfg.tag}-b`, boot);
  if (String(await b.eval('window.omw.state.cell||""')) !== site.cell) ctx.log(`(B came back in "${await b.eval('window.omw.state.cell||""')}", not at the site; the site checks after the relog are skipped)`);
  else {
    await ctx.sleep(5_000);
    for (const rec of [...cfg.walls.up, ...(cfg.walls.two ?? [])]) if (!(await settle(ctx, b, rec, false))) f.add(`${rec} stands for B after B's relog at the site`);
    const keep = [...cfg.walls.up, ...(cfg.walls.two ?? [])][0];
    if (!(await settle(ctx, a, keep, true, 10_000))) f.add(`${keep} fell on A's screen when B came back`);
  }
  await ctx.sleep(6_000);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, quest), 100, `A's stored ${quest}`);
  assert.equal(storedStage(sb, quest), cfg.bEnd ?? cfg.bStage, `B's stored ${quest}`);
  if (Number(storedGlobal(sa, GLOBAL)) !== 2) f.add(`A's stored Stronghold is ${storedGlobal(sa, GLOBAL)}, not 2`);
  if (storedGlobal(sb, GLOBAL) !== undefined && Number(storedGlobal(sb, GLOBAL)) !== 0) f.add(`B's stored Stronghold is ${storedGlobal(sb, GLOBAL)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check(`the ${cfg.name} stronghold for two players`);
  ctx.log(`PASS: A started, timed and saw two phases of a ${cfg.name} stronghold by real dialogue and A's own days; B, a ${cfg.name} at the same site, saw nothing of it`);
}

export { give, goldOf };
