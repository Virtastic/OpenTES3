// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s446: MAIN-QUEST KILL GATE, PART 2: THE HEART OF LORKHAN, DESTROYED BY A AND THEN BY B, EACH
// WITH THEIR OWN WORLD (OT3-438; audit quests-main-and-factions.md #15, trace T5). The Heart is
// not a kill: LorkhanHeart (on heart_akulakhan, Akulakhan's Chamber) is hit with Sunder once and
// with Keening five times, then sets the GLOBAL HeartDestroyed; the door-detector script starts
// EndGame, which writes the journal C3_DestroyDagoth 20 and changes the weather of the Red
// Mountain Region. Two worries: the globals persist after the first winner (the peer's seed may
// keep HeartDestroyed = 1, so the next player finds a dead Heart and no way to the quest stage),
// and a shared world effect (the sky) following the first player's choice.
//
// A goes first, alone in the chamber, with real swings of equipped Sunder and Keening. B is
// launched only after A is done, as a player who arrives later would be.
//   1. A: Sunder (a few swings) then Keening (swings until HeartDestroyed = 1 on A's screen);
//      A's journal reaches C3_DestroyDagoth 20 (EndGame), and the server's record says so.
//   2. B joins: B's globals do NOT hold HeartDestroyed = 1, B's journal has no C3 entry, and the
//      Heart stands on B's screen (not dead, not disabled): A's destruction is A's.
//   3. B does the same: B reaches C3_DestroyDagoth 20 on its own swings; A stays at 20.
//   4. The record of each character reads 20, and the weather decision is logged for the run
//      (not asserted: what the sky should do for the second player is the open weather decision).
// The two weapons are handed out with give: (finding them is not the path under test).
// OT3-620 (sweep 4, the first run: "C3_DestroyDagoth never reached 20"; HeartDestroyed WAS 1):
//   - WRAITHGUARD FIRST. ouch_sunder / ouch_keening take 50-125 hp a second from a wielder whose
//     wraithguardEquipped is 0; A died over and over at the Heart (stood up each time on the
//     peer's word). wraithguard (a right gauntlet, slot 6) runs wraithguardScript, which sets the
//     global while OnPCEquip is 1 (the Lua equip sets it, mwlua/types/actor.cpp).
//   - WALK BACK. DagothDoorDetector starts EndGame only within 1,200 u of a "dagoth destroy
//     detector" bucket: (131,1327,1726) by the door and (-225,246,-11) off the bridge. The Heart
//     is at (-12,3870,-270), 3,240 / 3,630 u from them: in the game you destroy it and walk out.
//     The scenario goes back to where it arrived, then beside the nearest bucket if still far.
// OT3-670 (release sweep 5: A done at stage 20, then "B: HeartDestroyed never became 1" after 76
// Keening swings, 87 blows applied by the peer; the retry lost A to Dagoth Ur at 215 health):
//   - THE SECOND PLAYER, WITH THE FIRST STILL ONLINE, is what this scenario is for, so A stays in
//     the chamber while B fights. With script classes off only the PEER's copy of LorkhanHeart
//     sees HitOnMe, and it read the peer's one HeartDestroyed, which was A's 1 until A logged
//     out. The server now gives the peer the fighter's own value when their fork of the Heart
//     starts (quests.ts peerStoryForFight; the log line is quest.peer_story_handed, asserted).
//   - HEALTH. Dagoth Ur's blows are 75-100 and A lost 171 of 215 in the run that passed: ten
//     base steps (+600) instead of three. No refill between the weapons: the peer rules the
//     bars, and a client's own raise of its current health is not a legal move.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Akulakhan's Chamber" is a valid ?start= cell; the player arrives within reach of the
//     bucket-shaped door detectors (1,200 u) for EndGame to start; otherwise step 1 times out
//     waiting for stage 20 and says HeartDestroyed was reached.
//   - the equip: hook accepts wraithguard in slot 6 and sunder / keening in slot 16 and a swing with each registers as
//     HitOnMe Sunder / Keening on the Heart (a creature with SetHealth 5000).
//   - Dagoth Ur (dagoth_ur_2, teleported in when the player is within 500 u of the Heart) does
//     not kill a +600 health level-1 character in the time the blows take; a death is reported
//     as such.
// SERVER CONFIG: the harness default (script classes off: every client runs every script), the
// scanner's real tables, [rules] respawnCellKey = "", the server's own sim peer.
// RETAIL DATA (Morrowind.esm: the Heart, Sunder and Keening are all its records) + the managed sim
// peer + an engine baked with TEST_HOOKS=1. A's half passed in release sweep 5; B's half is unrun
// since OT3-670.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, realTables } from './_phase.mjs';
import { focus, poseOf, probeOf as probeRec, snapBeside, swingUntil } from './_realfight.mjs';
import { STEP, LONG, barsOf, dist, docByGlobal, globalOf, hasExpr, pick, srv, stageOf, toughen } from './_journey.mjs';
import { closeWindows } from './_dayone.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
const CELL = "Akulakhan's Chamber";
const HEART = 'heart_akulakhan';
const QUEST = 'c3_destroydagoth';
const FLAG = 'HeartDestroyed';
const MARK = 'FreedSlavesCounter';
const GUARD = 'wraithguardEquipped';
const STEPS = 10; // toughen: +60 health each, one per 11 s
// Morrowind.esm, Akulakhan's Chamber: the two DagothDoorDetector refs (frmr 262016, 262017).
const DETECTORS = [{ x: 131, y: 1327, z: 1726 }, { x: -225, y: 246, z: -11 }];
const DETECT_RANGE = 1200;
const nearestDetector = (p) => DETECTORS.map((d) => ({ d, u: dist(p, d) })).sort((l, r) => l.u - r.u)[0];

// Back toward the way out, as a player leaves the Heart: the spawn pose (the door side), then
// beside the nearest bucket if that is still not within range.
async function leaveHeart(ctx, c, who, start) {
  if (start) {
    await c.cmd(`snapto:${Math.round(start.x)},${Math.round(start.y)},${Math.round(start.z)}`);
    await c.waitFor(`(function(){ var p = JSON.parse(window.omw.state.pose||"null"); return !!p && Math.hypot(p.x - (${Math.round(start.x)}), p.y - (${Math.round(start.y)})) < 150; })()`, 20_000, `${who}: back at the arrival spot`).catch(() => {});
  }
  let me = await poseOf(c);
  let near = me && nearestDetector(me);
  ctx.log(`  ${who} left the Heart: ${near ? Math.round(near.u) : '?'} u from the nearest door detector`);
  if (!near || near.u > DETECT_RANGE - 100) {
    const t = (near ?? { d: DETECTORS[1] }).d;
    await snapBeside(ctx, c, { x: t.x, y: t.y, z: t.z }, 0);
    me = await poseOf(c);
    near = me && nearestDetector(me);
    ctx.log(`  ${who} snapped beside the bucket: ${near ? Math.round(near.u) : '?'} u from it`);
  }
}

// OT3-620 / sweep of 1d545cd5 (both tries): "A died ... (Dagoth Ur?)" with the ladder refused
// (state.implausible_gain base_step hp 35 -> 640) and A at 35 health on the peer: the fight was
// never the one this scenario means. The +600 must be ON THE AVATAR (the body Dagoth Ur hits)
// and filled before the Heart, or the run says so instead of dying at it.
async function toughened(ctx, c, who) {
  const b0 = await barsOf(c);
  await toughen(ctx, c, STEPS);
  const b = await barsOf(c);
  const want = (b0?.b ?? 35) + 60 * STEPS - 1;
  assert.ok(b && b.b >= want && b.c >= Math.floor(b.b * 0.9),
    `${who}: the avatar was not toughened before the Heart (peer bars ${JSON.stringify(b)}, wanted ${want + 1} and filled): a death there would be the ladder's, not Dagoth Ur's`);
}

async function destroyHeart(ctx, c, who, side) {
  const start = await poseOf(c);
  await c.cmd('give:sunder');
  await c.cmd('give:keening');
  await c.cmd('equip:wraithguard:6');
  await c.waitFor(`(window.omw.state.equippedIds||"").indexOf("wraithguard") >= 0`, 15_000, `${who}: Wraithguard worn`);
  await c.waitFor(hasExpr('globalVars', GUARD, 1), STEP, `${who}: ${GUARD} never became 1 (wraithguardScript did not see the equip): Sunder and Keening would kill the wielder`);
  await ctx.sleep(2_000);
  await focus(c);
  const heartOn = () => probeRec(c, HEART);
  const destroyed = async () => (await c.eval(hasExpr('globalVars', FLAG, 1))) === true;
  // one Sunder hit first (the script waits for it), then Keening until the flag is set
  for (const [weapon, skill, opts] of [['sunder', 'bluntweapon', { maxSwings: 4 }], ['keening', 'shortblade', {}]]) {
    await c.cmd(`equip:${weapon}:16`);
    await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(weapon)}) >= 0`, 15_000, `${who}: ${weapon} in hand`);
    await c.cmd(`setskill:${skill}:100`);
    await c.cmd('stance:weapon');
    await c.waitFor('window.omw.state.stance === "weapon"', 10_000, `${who}: ${weapon} drawn`);
    const r = await swingUntil(ctx, c, heartOn, destroyed, { reach: 250, budgetMs: 150_000, side, ...opts });
    ctx.log(`  ${who} swung ${weapon}: ${JSON.stringify(r)}`);
    assert.ok(!r.died, `${who} died in Akulakhan's Chamber while at the Heart (Dagoth Ur?)`);
    if (r.done) break;
  }
  await c.waitFor(hasExpr('globalVars', FLAG, 1), LONG, `${who}: HeartDestroyed never became 1 on ${who}'s screen after Sunder and Keening`);
  await leaveHeart(ctx, c, who, start);
  await c.waitFor(hasExpr('journalEngine', QUEST, 20), 120_000, `${who}: C3_DestroyDagoth never reached 20 within ${DETECT_RANGE} u of a door detector (EndGame did not start)`);
  ctx.log(`  ${who}: ${GUARD} ${await globalOf(c, GUARD)} at the end`);
  ctx.log(`ok: ${who} destroyed the Heart and is at ${QUEST} 20`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: CELL };
  // --- 1. A, alone.
  const a = await ctx.launchClient('hl-a', '', boot);
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HEART)}]`, 300_000, 'A sees the Heart');
  await a.cmd(`gvar:${MARK}:61`);
  await a.waitFor(hasExpr('globalVars', MARK, 61), STEP, 'A: marker global set');
  await closeWindows(ctx, a).catch(() => {});
  await toughened(ctx, a, 'A');
  await destroyHeart(ctx, a, 'A', 0);
  await ctx.sleep(8_000);
  const docA = await docByGlobal(ctx, MARK, 61);
  assert.ok(docA, "A's record could not be found by its marker");
  assert.equal(pick(docA.journal ?? {}, QUEST), 20, `A's stored journal reads ${QUEST} ${pick(docA.journal ?? {}, QUEST)}, not 20`);

  // --- 2. B arrives later: A's destruction is A's.
  const b = await ctx.launchClient('hl-b', '', boot);
  await b.waitFor('window.omw.state.journalSynced === "true"', STEP, 'B: journal synced');
  await b.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HEART)}]`, 300_000, 'B sees the Heart');
  await b.cmd(`gvar:${MARK}:62`);
  await b.waitFor(hasExpr('globalVars', MARK, 62), STEP, 'B: marker global set');
  const flagB = await globalOf(b, FLAG);
  assert.ok(!flagB, `B's ${FLAG} is ${flagB} on arrival: A's destruction of the Heart is in B's world (the seed kept it)`);
  assert.equal(await stageOf(b, QUEST), undefined, "B's journal already holds the C3 quest");
  const row = await probeRec(b, HEART);
  assert.ok(row && row.dead !== true, `the Heart is dead on B's screen on arrival (${JSON.stringify(row)})`);
  await closeWindows(ctx, b).catch(() => {});
  await toughened(ctx, b, 'B');
  const handed0 = srv(ctx, 'quest.peer_story_handed').length;

  // --- 3. B does the same.
  // A is still online, still in the chamber, and still holds HeartDestroyed = 1.
  assert.equal(await globalOf(a, FLAG), 1, "A's HeartDestroyed is no longer 1 before B starts");
  await destroyHeart(ctx, b, 'B', Math.PI);
  const handed = srv(ctx, 'quest.peer_story_handed').slice(handed0);
  ctx.log(`  the peer's story values handed over during B's fight: ${JSON.stringify(handed.map((e) => [e.name, e.value, e.why]))}`);
  assert.ok(handed.some((e) => String(e.name).toLowerCase() === FLAG.toLowerCase() && e.value === 0),
    `the peer was never given B's own ${FLAG} (0) for B's fight: it kept A's 1 (OT3-670)`);
  assert.equal(await stageOf(a, QUEST), 20, "B's destruction moved A's journal");
  await ctx.sleep(8_000);
  const [dA, dB] = [await docByGlobal(ctx, MARK, 61), await docByGlobal(ctx, MARK, 62)];
  assert.equal(pick(dA?.journal ?? {}, QUEST), 20, "A's stored journal changed");
  assert.equal(pick(dB?.journal ?? {}, QUEST), 20, `B's stored journal reads ${pick(dB?.journal ?? {}, QUEST)}, not 20`);

  // --- 4. the shared sky: logged for the decision.
  for (const c of [a, b]) ctx.log(`${c.name}: weather mirror "${await c.eval('String(window.omw.state.weather||window.omw.state.weatherNow||"(none mirrored)")')}"`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: A and then B destroyed the Heart of Lorkhan with their own swings; both reached C3_DestroyDagoth 20, each in their own world');
}
