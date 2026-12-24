// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s725: THE NIGHT ATTACK THAT CARRIES THE SLEEPER TO HIRCINE'S HUNT, PER CHARACTER. Ticket OT3-646
// (Bloodmoon beat 4: the scripted sleep attack, OT3-344/OT3-416). Bloodmoon.esm: Korst's "hunter's
// plan" (INFO 3071122502250459764) writes BM_WildHunt 15 and starts the global wildhuntStartScript.
// The next time that player sleeps (GetPCSleep) the script does PlaceAtPC of four werewolves
// (bm_werewolf_wildhunt, ...2, ...3, ...4) around the sleeper, WakeUpPC, fades out, moves the player
// into "Solstheim, Mortrag Glacier: Entry" (PositionCell), fades in and writes BM_WildHunt 20 for a
// player who is not in wolf form. s458 proved the Dark Brotherhood's sleep attack is private; this is
// the Bloodmoon one, which also kidnaps: a bystander asleep in the same hut must be neither attacked
// nor carried off.
//
// What it proves (A and B in the Shaman's Hut; A at BM_WildHunt 10: SEAM for the Bloodmoon prophecy):
//   1. A asks Korst "hunter's plan" by real clicks: BM_WildHunt 15. B has no such quest.
//   2. A and B sleep one hour at a time side by side (sleep:, the engine's rest) until A's engine
//      builds a bm_werewolf_wildhunt* net actor (at most 12 sleeps); B is shown none of them, then or
//      15 s later.
//   3. A arrives in "Solstheim, Mortrag Glacier: Entry" and reads BM_WildHunt 20; B is still in the
//      hut with no journal entry; the server flags no teleport, spawn or rubber-band refusal.
//   4. The stored records agree; A relogs and is still in the glacier at 20.
//   5. B takes the same plan and sleeps alone: B is carried off the same way. A reads 20, or 30 if A's own Hircine
//      is done by then (6).
//   6. Hircine's speech (hircine1Script: Say, SayDone, Say, SayDone, then BM_WildHunt 30 and the controls back,
//      about 65 s). B hears it from start to end: the walking keys do nothing during it and move B after 30. A
//      signed in again in the middle of it: it goes on by itself, 30 comes, and the keys move A.
// THE HOOKS, plainly: quest: for BM_WildHunt 10 (SEAM: the three signs are not played), sleep: for the
// rest (s458), sethpbase:/sethp: so the woken sleeper survives the four wolves until the move (toughen).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - GetPCSleep reads true while sleep: runs (OT3-714: one hour per frame with the engine's sleeping
//     flag held, as the rest window does). There is no fallback here: if the natural path never fires
//     the scenario fails and says so, because the abduction IS the beat;
//   - Korst's greeting at BM_WildHunt 10 keeps the window open (INFO 290657327146159536).
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT } from './_phase.mjs';
import { LONG, STEP, dist, poseOf, relogFresh, srvMatching, toughen } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { closeWindows } from './_dayone.mjs';
import { S, W } from './_realfight.mjs';
import { converse } from './_contract.mjs';
import {
  noLuaErrors, pairIn, seamStage, skipWithoutBloodmoon, stageIs, storedOf, storedStage, tablesEnv,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
const HUT = "Skaal Village, Shaman's Hut", KORST = 'korst wind-eye', HUNT = 'bm_wildhunt';
const GLACIER = /^solstheim, mortrag glacier: entry$/i, NIGHTS = 12;
const MARKS = [730, 731];
const SPEECH = 180_000; // two lines of 31.5 and 32.4 s and 1.2 s more
const KEYS = [W, S, { key: 'a', code: 'KeyA', keyCode: 65 }, { key: 'd', code: 'KeyD', keyCode: 68 }];
const isHunter = (r) => /^bm_werewolf_wildhunt/i.test(String(r));
const hunters = async (c) => Object.values(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))).filter(isHunter).length;
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));

async function takePlan(ctx, c, side) {
  await seamStage(ctx, c, HUNT, 10, "Korst's three signs of the Bloodmoon prophecy are not played");
  await converse(ctx, c, KORST, [{ topic: "hunter's plan", expectInfo: '3071122502250459764' }], { side });
  await stageIs(c, HUNT, 15, "Korst's plan");
}
/** Sleeps `sleeper` (and `beside`, if given, in step) an hour at a time until the hunt takes the
 *  sleeper: the wolves on its screen or the move into the glacier. Returns the number of sleeps. */
async function sleepUntilTaken(ctx, sleeper, beside) {
  for (const c of [sleeper, beside].filter(Boolean)) {
    // OT3-757: Tribunal's dbattackScript rolls a Dark Brotherhood ambush on every rest (GetPCSleep,
    // Random 100): WakeUpPC and an assassin. Its own exit is TR_dbAttack >= 50 (as s453).
    await c.cmd('quest:tr_dbattack:50');
    await c.waitFor(`Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()==="tr_dbattack"&&v>=50)`,
      STEP, 'TR_DBAttack reads 50 (the ambush script stands down)');
  }
  for (let n = 1; n <= NIGHTS; n++) {
    for (const c of [sleeper, beside].filter(Boolean)) {
      await c.eval("window.omw.state.slept = ''; 1");
      await c.cmd('sleep:1');
      await c.waitFor('String(window.omw.state.slept||"") !== ""', STEP, `${c.name}: the engine answered the sleep`);
    }
    await ctx.sleep(1_500); // the global script runs on frames: it must see the sleep, then the wake
    if ((await hunters(sleeper)) > 0 || GLACIER.test(await cellOf(sleeper))) return n;
  }
  throw new Error(`${sleeper.name}: ${NIGHTS} real sleeps at BM_WildHunt 15 brought no werewolves and no move (wildhuntStartScript: is it running? GetPCSleep inside sleep:? console: ${sleeper.logMatches(/wildhunt|PlaceAtPC|scriptspawn/i).slice(-3).join(' | ')})`);
}

/** How far the real walking keys take `c`: the longest of four strides, ending at the first real one (as s2036). */
async function stride(ctx, c) {
  await closeWindows(ctx, c);
  await c.eval(`document.getElementById('canvas').focus()`);
  let best = 0;
  for (const key of KEYS) {
    const p = await poseOf(c);
    await c.keyHold(key, 900);
    await ctx.sleep(600);
    best = Math.max(best, dist(await poseOf(c), p));
    if (best > 40) break;
  }
  return Math.round(best);
}
/** Hircine has finished: 30 by his own script, and the keys move `c` again. */
async function spokenTo(ctx, c, what) {
  await stageIs(c, HUNT, 30, `${what}: Hircine's speech did not end (hircine1Script)`, SPEECH);
  await ctx.sleep(1_000);
  let far = 0;
  for (let i = 0; i < 3 && far <= 40; i++) far = await stride(ctx, c);
  assert.ok(far > 40, `${c.name}: ${what}: BM_WildHunt reads 30 and no key moves them (${far} u)`);
  ctx.log(`ok: ${c.name}: ${what}: BM_WildHunt 30, and the keys take them ${far} u`);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer('-20,25')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, HUT, 'wh', MARKS);
  for (const c of [a, b]) assert.equal(await stageOf(c, HUNT), undefined, `${c.name} already has ${HUNT}`);
  const noise0 = srvMatching(ctx, /spawn_refused|implausible|rubber|kick|teleport.*refus/i).length;

  // --- 1. the plan.
  await takePlan(ctx, a, 0);
  assert.equal(await stageOf(b, HUNT), undefined, `A's plan wrote B's ${HUNT}`);
  await Promise.all([toughen(ctx, a, 3), toughen(ctx, b, 3)]);
  const hutB = await cellOf(b);

  // --- 2-3. both sleep; the hunt takes A only.
  const nights = await sleepUntilTaken(ctx, a, b);
  ctx.log(`ok: the hunt came for A after ${nights} sleep(s)`);
  await a.waitFor(`${GLACIER}.test(String(window.omw.state.cell||""))`, 90_000, `A was not carried into the Mortrag Glacier entry (cell "${await cellOf(a)}")`);
  await stageIs(a, HUNT, 20, 'woken in the glacier', LONG);
  await ctx.sleep(15_000);
  assert.equal(await hunters(b), 0, `the sleeper beside A was shown ${await hunters(b)} of A's hunt werewolves`);
  assert.equal(await cellOf(b), hutB, `B was moved by A's abduction (cell "${await cellOf(b)}")`);
  assert.equal(await stageOf(b, HUNT), undefined, `A's abduction wrote B's ${HUNT}`);
  const noise = srvMatching(ctx, /spawn_refused|implausible|rubber|kick|teleport.*refus/i).slice(noise0)
    .filter((e) => !(e.event === 'state.implausible_gain')); // toughen's health steps are the setup
  assert.deepEqual(noise.map((e) => e.event), [], `the server flagged the abduction: ${JSON.stringify(noise).slice(0, 500)}`);

  // --- 4. records and a relog.
  await ctx.sleep(5_000);
  assert.equal(storedStage(await storedOf(ctx, MARKS[0]), HUNT), 20, "A's stored BM_WildHunt is not 20");
  assert.equal(storedStage(await storedOf(ctx, MARKS[1]), HUNT), undefined, "B's stored record holds A's hunt");
  a = await relogFresh(ctx, a, 'wh-a', { ...BOOT, startCell: HUT });
  await stageIs(a, HUNT, 20, 'after the relog');
  assert.ok(GLACIER.test(await cellOf(a)), `A came back outside the glacier ("${await cellOf(a)}")`);

  // --- 5. B's turn.
  await takePlan(ctx, b, Math.PI);
  await sleepUntilTaken(ctx, b, null);
  await b.waitFor(`${GLACIER}.test(String(window.omw.state.cell||""))`, 90_000, `B was not carried into the glacier (cell "${await cellOf(b)}")`);
  await stageIs(b, HUNT, 20, 'B woken in the glacier', LONG);
  const atA = await stageOf(a, HUNT);
  assert.ok(atA === 20 || atA === 30, `B's abduction moved A's journal (${atA})`);

  // --- 6. his speech: whole for B, cut by a login for A.
  await ctx.sleep(3_000);
  const bound = await stride(ctx, b);
  assert.equal(await stageOf(b, HUNT), 20, 'Hircine was done with B before the keys were tried');
  assert.ok(bound <= 15, `the keys took B ${bound} u while Hircine speaks: nothing holds them`);
  await spokenTo(ctx, a, 'a login in the middle of the speech');
  await spokenTo(ctx, b, 'the whole speech');
  noLuaErrors(a, b);
  ctx.log('PASS: the Bloodmoon sleep attack took only the sleeper on the hunt, into the glacier, each in turn; Hircine spoke to both and let them go');
}
