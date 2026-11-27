// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s964: AN ASH VAMPIRE'S DEATH WEAKENS ONLY ITS KILLER'S DAGOTH UR (OT3-900).
//
// WHAT MORROWIND.ESM DOES: `ashvampire` sits on the seven ash vampires. On OnDeath it runs
// "dagoth_ur_1"/"dagoth_ur_2"->ModStrength -5, ModWillpower -5, ModSpeed -5, ModHealth -50,
// ModFatigue -50, ModMagicka -250: each vampire YOU kill makes YOUR Dagoth Ur weaker.
// Dagoth Gilvoth stands in "Dagoth Ur, Lower Facility" (Morrowind.esm ref 471813, 131,-2353,195;
// phase-refs.json: op kill, a storied death). dagoth_ur_2 (Fight 100, DagothUrCreature2 keeps him
// at 1000 health while the Heart stands) fights in the SHARED world in Akulakhan's Chamber.
//
// THE DESIGN (DECISIONS-V2 OT3-900, server/src/core/deathweakens.ts): the peer never runs
// ashvampire ([sharing] peerClientScripts). A character's weakening is the number of vampires they
// hold a `dead` fact on. The one shared dagoth_ur_2 is held at the smallest count among the humans
// who landed a blow on him in the last 90 s (nobody: unweakened), re-sent on every ActorFought
// report (the peer reports at most once a minute per player) and when the fight lapses; the
// server logs phase.death_weaken {cellKey, ref, steps, fighters} each time the count changes and
// hands the peer a ScriptOrder of kind `weaken` (scriptorders.lua -> companion.lua applyWeaken).
//
// THE RUN:
//   0. A and B prepare in Arrille's Tradehouse (_heart.mjs toughened).
//   1. A alone goes to the Lower Facility (PositionCell: SEAM) and kills Dagoth Gilvoth with hitn:
//      blows (KEPT ALIVE by sethp: refills). The server logs his shared death; A holds `dead` on
//      his ref; B, who stayed in Seyda Neen, holds no fact on it.
//   2. Both go to Akulakhan's Chamber (PositionCell: SEAM; the citadel is not played). A strikes
//      dagoth_ur_2 (50-point hitn: blows: he cannot die, the Heart stands): phase.death_weaken
//      steps 1, fighters 1 -- A's one vampire.
//   3. B, who killed none, strikes him too: steps 0, fighters 2 -- the fight runs on the smaller
//      count; A's kill never weakens B's fight.
//   4. Nobody strikes for 100 s (the 90 s fighter window lapses), then A alone strikes again:
//      steps 1 -- B's count left with B's blows.
// SEAMS (logged): the trips by PositionCell, the toughening and refills, the blows by hitn:.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: a hitn: blow on dagoth_ur_2 is a blow the peer sees landed
// by the avatar (actors.lua noteHitBy -> ActorFought, as s963's kill relies on); PositionCell
// from in_dwrv_corr2_04 (the Lower Facility's one in_dwrv_corr2_04, 128,-2240,320) reaches the
// chamber; the spot below Gilvoth stands on the corridor floor (his z 195). The peer's own copy of
// Dagoth Ur's attributes is not readable from a client (a puppet's attributes are not streamed):
// the server's decision and the order it sends are what is asserted; the peer applying it is the
// Lua runner's (wasm-build/lua-tests, OT3-900).
// SERVER CONFIG: the shipped [sharing] scriptClasses = false (the default peerClientScripts with
// ashvampire), the scanner's real tables, [rules] respawnCellKey = "".
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 (hitn:, sethp:, setattr:,
// give:, equip:, mwscript:, snapto:). WRITTEN WITHOUT A RUN: unproven until its first sweep.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, acctName, factsOf, killUntil, ownerToken, realTables, resolveRef, srvEvents, standingExpr, waitSrv } from './_phase.mjs';
import { STEP, barsOf } from './_journey.mjs';
import { closeWindows, snapTo } from './_dayone.mjs';
import { ARRIVAL, CELL, PREP_CELL, toughened } from './_heart.mjs';
import { jump, seam } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = '\n[sharing]\nscriptClasses = false\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const TAG = 'av';
const PREP_ANCHOR = 'in_c_door_arched'; // a static of Arrille's Tradehouse (_heart.mjs)
const FACILITY = 'Dagoth Ur, Lower Facility';
const FACILITY_ANCHOR = 'in_dwrv_corr2_04'; // its one ref there (Morrowind.esm 234651, 128,-2240,320)
const GILVOTH = { rec: 'dagoth gilvoth', at: { x: 131, y: -2353, z: 195 } };
const BELOW_GILVOTH = { x: 131, y: -2620, z: 230 }; // the corridor south of him (in_dwrv_corr4_04 at 64,-2560)
const UR2 = 'dagoth_ur_2';
const UR2_BLOW = 50; // he is kept at 1000 while the Heart stands: a blow, never a kill
const LAPSE_MS = 100_000; // DeathWeakens.FIGHT_MS (90 s) + its 1 s re-check + margin

const lower = (s) => String(s ?? '').toLowerCase();
const factOn = (facts, cellKey, refKey) => {
  for (const c of facts?.cells ?? []) if (lower(c.cellKey) === lower(cellKey)) for (const f of c.facts ?? []) if (f.refKey === refKey) return f.fact;
  return undefined;
};
/** sethp: to `max` every 2 s until the returned stop() (the KEPT ALIVE seam, logged once). */
function keepAlive(ctx, c, max, why) {
  seam(ctx, c, `KEPT ALIVE: sethp:${max} every 2 s (${why})`);
  let on = true;
  const loop = (async () => {
    while (on) {
      const b = await barsOf(c).catch(() => null);
      if (b && b.c < max) await c.cmd(`sethp:${max}`).catch(() => {});
      await ctx.sleep(2_000);
    }
  })();
  return async () => { on = false; await loop; };
}
/** The chamber's weakening decisions logged since `from` (phase.death_weaken on the shared actor). */
const weakensSince = (ctx, from) => srvEvents(ctx, 'phase.death_weaken').slice(from).filter((e) => lower(e.cellKey) === lower(CELL) && e.variant !== true);
/** `c` strikes dagoth_ur_2 until the server logs a weakening of `steps` (or the budget runs out). */
async function strikeUntil(ctx, c, steps, from, what) {
  const until = Date.now() + 120_000;
  while (Date.now() < until) {
    const hit = weakensSince(ctx, from).find((e) => e.steps === steps);
    if (hit) return hit;
    await c.cmd(`hitn:${UR2}:${UR2_BLOW}`);
    await ctx.sleep(1_500);
  }
  throw new Error(`${what}: no phase.death_weaken steps ${steps} in ${CELL} (logged since: ${JSON.stringify(weakensSince(ctx, from))})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const gilRef = resolveRef(GILVOTH.rec, FACILITY);
  assert.ok(gilRef, `${GILVOTH.rec} is not phase-relevant in ${FACILITY} in these tables: his death would be an open-world mob's (no fact), and nothing could count it`);
  assert.ok(resolveRef(UR2, CELL), `${UR2} is not phase-relevant in ${CELL} in these tables (phase-refs.json): the server cannot tell his record from his ref`);
  const token = await ownerToken(ctx);

  // --- 0. both prepare.
  const boot = { ...BOOT, startCell: PREP_CELL };
  const a = await ctx.launchClient(`${TAG}-a`, '', boot);
  const b = await ctx.launchClient(`${TAG}-b`, '', boot);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await closeWindows(ctx, c).catch(() => {});
  }
  await Promise.all([toughened(ctx, a, 'A'), toughened(ctx, b, 'B')]);
  const maxA = (await barsOf(a))?.b ?? 635, maxB = (await barsOf(b))?.b ?? 635;
  const [whoA, whoB] = [acctName(ctx, `${TAG}-a`), acctName(ctx, `${TAG}-b`)];

  // --- 1. A alone kills Dagoth Gilvoth.
  await jump(ctx, a, PREP_ANCHOR, FACILITY, BELOW_GILVOTH, 'A at the ash vampire; Dagoth Ur\'s citadel is not played');
  await a.waitFor(standingExpr(GILVOTH.rec), 300_000, `A sees ${GILVOTH.rec} standing in ${FACILITY}`);
  await snapTo(ctx, a, BELOW_GILVOTH, { cell: FACILITY, what: `the corridor below ${GILVOTH.rec}` }).catch((e) => ctx.log(`  A: ${e.message} (striking from where A stands)`));
  const kills0 = srvEvents(ctx, 'world.kill').filter((k) => lower(k.refId) === GILVOTH.rec).length;
  const stopA1 = keepAlive(ctx, a, maxA, `${GILVOTH.rec} and the ash creatures near him`);
  const k = await killUntil(ctx, a, GILVOTH.rec, { dmg: 400, budgetMs: 180_000 });
  await stopA1();
  assert.ok(k.n >= 0, `${GILVOTH.rec} never died from A's blows (${k.why ?? k.how}; A's bars ${JSON.stringify(await barsOf(a))})`);
  await waitSrv(ctx, 'world.kill', (ev) => ev.filter((e) => lower(e.refId) === GILVOTH.rec).length > kills0, STEP, `the server logged no death of ${GILVOTH.rec}`);
  await ctx.sleep(5_000); // the dead fact and the progress flush
  const fa = await factsOf(ctx, token, whoA), fb = await factsOf(ctx, token, whoB);
  assert.equal(factOn(fa, FACILITY, gilRef.key)?.t, 'dead', `A, who killed ${GILVOTH.rec}, holds no dead fact on him (${gilRef.key}): ${JSON.stringify(fa).slice(0, 500)}`);
  assert.equal(factOn(fb, FACILITY, gilRef.key), undefined, `B, who was never there, holds a fact on ${GILVOTH.rec}: ${JSON.stringify(fb).slice(0, 500)}`);
  ctx.log(`A killed ${GILVOTH.rec} in ${k.n} blow(s) (${k.how}); A holds dead on ${gilRef.key}, B nothing`);

  // --- 2. the chamber: A's own count.
  await jump(ctx, a, FACILITY_ANCHOR, CELL, ARRIVAL, 'A into Akulakhan\'s Chamber');
  await jump(ctx, b, PREP_ANCHOR, CELL, ARRIVAL, 'B into Akulakhan\'s Chamber, no vampire killed');
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(UR2), 300_000, `${c.name} sees ${UR2} standing`);
    await closeWindows(ctx, c).catch(() => {});
  }
  const stopA = keepAlive(ctx, a, maxA, "Dagoth Ur's blows and wrath"), stopB = keepAlive(ctx, b, maxB, "Dagoth Ur's blows and wrath");
  try {
    const from = srvEvents(ctx, 'phase.death_weaken').length;
    const w1 = await strikeUntil(ctx, a, 1, from, 'A strikes dagoth_ur_2 with one ash vampire killed');
    assert.equal(w1.fighters, 1, `A alone fights him, but the weakening counted ${w1.fighters} fighter(s): ${JSON.stringify(w1)}`);
    assert.ok(!weakensSince(ctx, from).some((e) => e.steps > 1), `the shared Dagoth Ur was weakened past A's one kill: ${JSON.stringify(weakensSince(ctx, from))}`);
    ctx.log(`A alone: ${JSON.stringify(w1)}`);

    // --- 3. B joins with no kills: the fight runs on the smaller count.
    const w0 = await strikeUntil(ctx, b, 0, from, 'B (no vampire) joins the fight');
    assert.equal(w0.fighters, 2, `B joined A, but the weakening counted ${w0.fighters} fighter(s): ${JSON.stringify(w0)}`);
    ctx.log(`A and B: ${JSON.stringify(w0)}`);

    // --- 4. the fight lapses; A alone again.
    seam(ctx, a, `nobody strikes for ${LAPSE_MS / 1000} s (the fighter window lapses)`);
    await ctx.sleep(LAPSE_MS);
    const from2 = srvEvents(ctx, 'phase.death_weaken').length;
    const w2 = await strikeUntil(ctx, a, 1, from2, 'A strikes again after B\'s blows lapsed');
    assert.equal(w2.fighters, 1, `after the lapse only A fights, but the weakening counted ${w2.fighters}: ${JSON.stringify(w2)}`);
    ctx.log(`A alone again: ${JSON.stringify(w2)}`);
  } finally {
    await stopA();
    await stopB();
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: A's ash vampire kill weakened the shared Dagoth Ur by one while A alone fought him, not at all while B (no kills) fought beside A, and by one again once B's blows lapsed; B holds no fact on the vampire");
}
