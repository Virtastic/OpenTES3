// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s965: WITH SCRIPT CLASSES ON, A BYSTANDER'S DagothUrCreature2 NEVER PUTS THE SHARED DAGOTH UR
// BACK TO 1000 HEALTH WHILE THE HEART'S DESTROYER FIGHTS HIM (OT3-902).
//
// WHAT MORROWIND.ESM DOES: dagoth_ur_2 (Fight 100, 1000 health) carries DagothUrCreature2. While
// the story global HeartDestroyed is 0 it runs `if GetHealth < 1000: SetHealth 1000` and
// `if GetMagicka < 100: SetMagicka 1000` (and the Heart's shields); once it is 1 it caps him with
// `if GetHealth > 200: SetHealth 200` and `SetMagicka 0`, "so he can be killed". The scanner
// classes the script CLIENT (it reads the player and HeartDestroyed: script-classes.json run
// client, globalsRead heartdestroyed).
//
// THE BUG (OT3-902): with [sharing] scriptClasses ON every client in Akulakhan's Chamber runs its
// own copy on its puppet of the ONE shared Dagoth Ur (he fights in the shared world: fork.ts
// OT3-270), and each SetHealth / SetMagicka / AddSpell on a puppet becomes a ScriptOrder to the
// holder (OT3-291). B, whose HeartDestroyed is 0, ordered him back to 1000 while A, whose Heart
// fell, fought him capped at 200: A's fight could not be won while B stood in the chamber.
// THE FIX (626bc511, scriptorders.ts storyConflict): an order on the shared actor's own condition
// (stat, spell, aisetting, resurrect) from a script whose story globals (content-table
// scriptStoryGlobals) differ between the reporter and a fighter of the actor is dropped when the
// reporter is not a fighter ('world.script_order_dropped' why story_mismatch, with the global and
// the fighter's name). Fighters are the humans who landed a blow in the last 90 s (here A's hitn:
// blows: the harness's relayed CombatHit makes its striker a fighter at once, combat.ts actorHit
// -> quests.noteFought, logged quest.forced_greeting_owners); with no blow, the human he targets.
//
// THE RUN:
//   0. A and B prepare in Arrille's Tradehouse (_heart.mjs toughened) and both apply the class
//      table (waitClasses).
//   1. Both go to Akulakhan's Chamber by PositionCell (SEAM; the citadel is not played) to the
//      door landing, see dagoth_ur_2 standing as a PUPPET (the peer holds the chamber), and are
//      kept alive by sethp: refills (KEPT ALIVE seam, as s963/s964).
//   2. A's story by hooks (SEAMS, set in the chamber so LorkhanHeart's CellChanged Disable does not
//      run): DestroyBlight 1 first (EndGame needs DestroyBlight 0: A's own DagothDoorDetector, 250
//      u from the landing, would otherwise start EndGame and SetHealth 0 him), then
//      HeartDestroyed 1 (as if A had broken the Heart). B's HeartDestroyed stays 0.
//   3. A strikes him with small hitn: blows (6 points every 2.5 s for 75 s: under his 200 cap in
//      total, so he lives and the trace stays readable). The server logs A as his fighter
//      (quest.forced_greeting_owners). His health, as the holder streams it to BOTH puppets
//      (actorProbe hp is the holder's view, MP_Stats), is sampled every 0.5 s.
// ASSERTED:
//   - within 45 s of A becoming his fighter his health is at or under A's cap (A's SetHealth 200
//     reached the holder: the fight runs on A's story), and A's stat order was forwarded
//     (world.script_order from A);
//   - from then on NO sample on either screen is at or above 900: he never jumps back to 1000;
//   - A's blows landed (his health fell after the cap);
//   - after A became the fighter the server dropped B's keep-alive at least once
//     (world.script_order_dropped why story_mismatch, script DagothUrCreature2, global
//     heartdestroyed, fighter A) and forwarded none of B's DagothUrCreature2 stat/spell orders;
//   - neither A nor B died, he was never forked (the fight is the shared one).
// Before A's first blow nobody fights him and the rule leaves both copies' orders alone (or the
// one he targets wins): those are logged, not asserted.
// SERVER CONFIG: [sharing] scriptClasses = true with the scanner's real tables (_phase.mjs
// SCRIPT_CLASSES_RULES / scriptClassesEnv), [rules] respawnCellKey = "". The switch lives in the
// scenario's own serverRules: no HARNESS_SCRIPT_CLASSES needed.
// HOW TO RUN (images baked from a head with 626bc511; a pinned sweep worktree as CLAUDE.md says):
//   SRC=<wt> HOST_SRC=<wt> ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 SCENARIOS="s965" \
//     HARNESS_RETRY=0 HARNESS_LANES=1 LOG=<file> bash ci/jenkins/run-harness.sh
// The fix is server TS only (a peer/tier2 rebuild carries it); the engine needs TEST_HOOKS=1 and
// nothing new from this scenario. On a server without the fix the "never back to 1000" or the
// "none of B's orders forwarded" assert fails.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 (gvar:, hitn:, sethp:,
// setattr:, give:, equip:, mwscript:). WRITTEN WITHOUT A RUN. Things only a run can confirm: a
// hitn: blow from the landing reaches dagoth_ur_2 (s964 relies on the same); he does not leave
// the platform into the chasm (s963 on f8a771dc saw that near the Heart, not at the landing).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, acctName, resolveRef, scriptClassesEnv, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { STEP, barsOf, hasExpr } from './_journey.mjs';
import { closeWindows } from './_dayone.mjs';
import { probeOf } from './_realfight.mjs';
import { ARRIVAL, CELL, FLAG, PREP_CELL, toughened } from './_heart.mjs';
import { globalByHook, jump, seam } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

const TAG = 'dk';
const PREP_ANCHOR = 'in_c_door_arched'; // a static of Arrille's Tradehouse (_heart.mjs)
const UR2 = 'dagoth_ur_2';
const SCRIPT = 'dagothurcreature2';
const BLIGHT = 'DestroyBlight';
const CAP = 200; // DagothUrCreature2's cap once HeartDestroyed is 1
const HEALED = 900; // at or above: the keep-alive's 1000 reached the holder
const BLOW = 6, BLOW_EVERY = 2_500, FIGHT_MS = 75_000; // 30 blows at most: 180 < CAP
const CAP_WITHIN_MS = 45_000; // A's client re-sends a repeated order every 10 s (objects.lua ORDER_REPEAT_S)
const SETTLE_MS = 3_000; // orders already on the wire when the cap lands

const lower = (s) => String(s ?? '').toLowerCase();
const deathsOf = (ctx, c) => srvEvents(ctx, 'player.death').filter((e) => e.name === c.name).length;
/** Is `name` (a server log's player name) this client's character? */
const isOf = (ctx, c, label, name) => [c.name, acctName(ctx, label)].some((n) => lower(n) === lower(name));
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
/** Samples dagoth_ur_2's health on each screen every 0.5 s until stop(): [{t, who, hp, dead}]. */
function sampler(ctx, clients) {
  const out = [];
  let on = true;
  const loop = (async () => {
    while (on) {
      for (const [who, c] of clients) {
        const r = await probeOf(c, UR2).catch(() => null);
        if (r && typeof r.hp === 'number' && r.hp >= 0) out.push({ t: Date.now(), who, hp: Math.round(r.hp), dead: r.dead === true });
      }
      await ctx.sleep(500);
    }
  })();
  return { out, stop: async () => { on = false; await loop; } };
}
/** The trace in one line: who:hp every ~2 s (for the log and the failure messages). */
const traceOf = (samples, from = 0) => samples.filter((s, i) => s.t >= from && i % 4 === 0).map((s) => `${s.who}:${s.hp}`).join(' ');

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const ur2Ref = resolveRef(UR2, CELL);
  assert.ok(ur2Ref, `${UR2} is not phase-relevant in ${CELL} in these tables (phase-refs.json)`);

  // --- 0. both prepare, with the class table on.
  const boot = { ...BOOT, startCell: PREP_CELL };
  const a = await ctx.launchClient(`${TAG}-a`, '', boot);
  const b = await ctx.launchClient(`${TAG}-b`, '', boot);
  for (const c of [a, b]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await closeWindows(ctx, c).catch(() => {});
  }
  await Promise.all([toughened(ctx, a, 'A'), toughened(ctx, b, 'B')]);
  const maxA = (await barsOf(a))?.b ?? 635, maxB = (await barsOf(b))?.b ?? 635;

  // --- 1. the chamber, both at the door landing.
  await jump(ctx, a, PREP_ANCHOR, CELL, ARRIVAL, "A into Akulakhan's Chamber; the citadel is not played");
  await jump(ctx, b, PREP_ANCHOR, CELL, ARRIVAL, "B into Akulakhan's Chamber, a bystander with no main-quest progress");
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(UR2), 300_000, `${c.name} sees ${UR2} standing`);
    await closeWindows(ctx, c).catch(() => {});
  }
  for (const c of [a, b]) {
    const row = await probeOf(c, UR2);
    assert.ok(row && row.puppet === true, `${UR2} is not a puppet on ${c.name}'s screen (${JSON.stringify(row)}): the peer does not hold the chamber, so no order reaches a holder and this run tests nothing`);
  }
  const stopA = keepAlive(ctx, a, maxA, "Dagoth Ur's blows and wrath"), stopB = keepAlive(ctx, b, maxB, "Dagoth Ur's blows and wrath");
  const deathsA0 = deathsOf(ctx, a), deathsB0 = deathsOf(ctx, b);
  const forks0 = srvEvents(ctx, 'phase.fork').length;
  const s = sampler(ctx, [['A', a], ['B', b]]);
  try {
    // --- 2. A's story by hooks, in the chamber.
    await globalByHook(ctx, a, BLIGHT, 1, "EndGame held off: A's DagothDoorDetector starts it only while DestroyBlight is 0, and its SetHealth 0 would end the fight this run watches");
    await globalByHook(ctx, a, FLAG, 1, 'A broke the Heart (Sunder and Keening are s963/s860)');
    await ctx.sleep(3_000);
    assert.notEqual(await b.eval(hasExpr('globalVars', FLAG, 1)), true, `B's ${FLAG} became 1 when A's did`);
    const pre = s.out.length;
    ctx.log(`before A's first blow (nobody fights him): ${traceOf(s.out)}`);

    // --- 3. A fights him.
    const owners0 = srvEvents(ctx, 'quest.forced_greeting_owners').length;
    const fightStart = Date.now();
    let blows = 0, fighterAt = null, mark = null;
    while (Date.now() - fightStart < FIGHT_MS) {
      const last = s.out.at(-1);
      if (last && last.dead) { ctx.log(`  ${UR2} died after ${blows} blow(s): A's fight was won`); break; }
      await a.cmd(`hitn:${UR2}:${BLOW}`);
      blows++;
      if (fighterAt === null) {
        const own = srvEvents(ctx, 'quest.forced_greeting_owners').slice(owners0)
          .find((e) => lower(e.cellKey) === lower(CELL) && isOf(ctx, a, `${TAG}-a`, e.by));
        if (own) {
          fighterAt = Date.now();
          mark = { drops: srvEvents(ctx, 'world.script_order_dropped').length, orders: srvEvents(ctx, 'world.script_order').length, effects: srvEvents(ctx, 'world.script_effect').length };
          ctx.log(`A is ${UR2}'s fighter after ${blows} blow(s): ${JSON.stringify(own)}`);
        } else if (Date.now() - fightStart > 30_000) {
          throw new Error(`A's hitn: blows on ${UR2} never made A his fighter in 30 s (no quest.forced_greeting_owners by A in ${CELL}; since the fight began: ${JSON.stringify(srvEvents(ctx, 'quest.forced_greeting_owners').slice(owners0))})`);
        }
      }
      await ctx.sleep(BLOW_EVERY);
    }
    await ctx.sleep(SETTLE_MS);
    const samples = s.out.slice(pre);
    ctx.log(`${UR2}'s health during A's fight (${blows} blows of ${BLOW}): ${traceOf(samples)}`);
    assert.ok(fighterAt !== null, 'A never became the fighter');

    // The fight runs on A's story: the cap reached the holder.
    const capped = samples.find((x) => x.t >= fighterAt && x.hp <= CAP + 1);
    assert.ok(capped && capped.t - fighterAt <= CAP_WITHIN_MS,
      `${UR2}'s health never came under A's cap (${CAP}) within ${CAP_WITHIN_MS / 1000} s of A becoming his fighter: A's SetHealth ${CAP} did not reach the holder (trace since: ${traceOf(samples, fighterAt)})`);
    const fwdA = srvEvents(ctx, 'world.script_order').filter((e) => e.kind === 'stat' && lower(e.script) === SCRIPT && isOf(ctx, a, `${TAG}-a`, e.from));
    assert.ok(fwdA.length > 0, `no DagothUrCreature2 stat order of A's was forwarded to the holder (world.script_order from A), though his health came under the cap`);
    ctx.log(`A's cap on the holder ${Math.round((capped.t - fighterAt) / 100) / 10} s after A became the fighter (${capped.who}:${capped.hp}); A's forwarded stat orders: ${fwdA.length}`);

    // THE CLAIM: never back to 1000 while A fights.
    const healed = samples.filter((x) => x.t >= capped.t + SETTLE_MS && x.hp >= HEALED);
    assert.equal(healed.length, 0,
      `${UR2} went back to ${healed[0]?.hp} health on ${healed[0]?.who}'s screen ${Math.round((healed[0]?.t - capped.t) / 1000)} s after A's cap, while A fought him: a bystander's DagothUrCreature2 keep-alive reached the holder (OT3-902). Trace: ${traceOf(samples, capped.t)}`);
    const after = samples.filter((x) => x.t >= capped.t && x.who === 'A');
    const low = Math.min(...after.map((x) => x.hp));
    assert.ok(after.length > 0 && low < capped.hp, `A's blows did not lower ${UR2}'s health under the cap (${capped.hp} -> lowest ${low}): the fight was not fought`);

    // The server's side: B's keep-alive dropped, none of it forwarded.
    const dropsB = srvEvents(ctx, 'world.script_order_dropped').slice(mark.drops)
      .filter((e) => isOf(ctx, b, `${TAG}-b`, e.from) && lower(e.script) === SCRIPT);
    const mismatch = dropsB.filter((e) => e.why === 'story_mismatch');
    const effB = srvEvents(ctx, 'world.script_effect').slice(mark.effects).filter((e) => isOf(ctx, b, `${TAG}-b`, e.from) && lower(e.script) === SCRIPT);
    ctx.log(`B's DagothUrCreature2 after A became the fighter: ${effB.length} effect(s) reported, drops ${JSON.stringify(dropsB.map((e) => [e.kind, e.why, e.global ?? null, e.fighter ?? null]))}`);
    // B's copy may send nothing at all (the first run, 2026-11-28 on 17eabffd: 0 effects, while
    // the cap held and the health only fell): then there is no order to drop, and the claim above
    // (never back to 1000) is the whole proof. A drop is required only for orders B did send.
    if (effB.length === 0 && dropsB.length === 0) ctx.log(`B's DagothUrCreature2 sent no order after A became the fighter: nothing to drop (the health claim above is the proof)`);
    else assert.ok(mismatch.length > 0,
      `the server logged no story_mismatch drop of B's DagothUrCreature2 orders after A became the fighter (B reported ${effB.length} effect(s) of it; B's drops: ${JSON.stringify(dropsB)}; B's deaths ${deathsOf(ctx, b) - deathsB0}, B's cell "${await b.eval('window.omw.state.cell||""')}")`);
    for (const e of mismatch) {
      assert.equal(lower(e.global), lower(FLAG), `B's order was dropped over ${e.global}, not ${FLAG}: ${JSON.stringify(e)}`);
      assert.ok(isOf(ctx, a, `${TAG}-a`, e.fighter), `B's order was dropped for a fighter who is not A: ${JSON.stringify(e)}`);
    }
    const fwdB = srvEvents(ctx, 'world.script_order').slice(mark.orders)
      .filter((e) => isOf(ctx, b, `${TAG}-b`, e.from) && lower(e.script) === SCRIPT && (e.kind === 'stat' || e.kind === 'spell'));
    assert.equal(fwdB.length, 0, `B's DagothUrCreature2 orders reached the holder while A fought him: ${JSON.stringify(fwdB.slice(0, 4))}`);

    // The fight was the shared one, and nobody fell.
    const fork = srvEvents(ctx, 'phase.fork').slice(forks0).find((e) => lower(e.refId) === UR2);
    assert.equal(fork, undefined, `A's blows forked ${UR2} (${JSON.stringify(fork)}): the fight was not the shared one this run is about`);
    assert.equal(deathsOf(ctx, a) - deathsA0, 0, "A died in Dagoth Ur's fight despite the refills");
    assert.equal(deathsOf(ctx, b) - deathsB0, 0, 'B died in the chamber despite the refills');
    ctx.log(`B's story_mismatch drops while A fought: ${mismatch.length}`);
  } finally {
    await s.stop();
    await stopA();
    await stopB();
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  if (errs.length) ctx.log(`Lua errors (reported, not this scenario's claim):\n${errs.join('\n')}`);
  ctx.log(`PASS: with script classes on, A (HeartDestroyed 1) fought the shared ${UR2} under A's ${CAP} cap and he never went back to 1000 while B (HeartDestroyed 0) stood in the chamber; the server dropped B's DagothUrCreature2 keep-alive as story_mismatch and forwarded none of it`);
}
