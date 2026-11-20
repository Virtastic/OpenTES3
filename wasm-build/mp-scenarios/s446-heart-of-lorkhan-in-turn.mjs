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
//     With script classes on (OT3-847) each client runs its own LorkhanHeart and the peer holds
//     no story value, so the scenario asserts the opposite: no handover of HeartDestroyed.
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
import { probeOf as probeRec } from './_realfight.mjs';
import { STEP, docByGlobal, globalOf, hasExpr, pick, srv, stageOf } from './_journey.mjs';
import { FLAG, HEART, PREP_CELL, QUEST, destroyHeart, enterChamber, toughened } from './_heart.mjs';
import { closeWindows } from './_dayone.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
const MARK = 'FreedSlavesCounter';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  // OT3-620: both prepare in a peaceful interior and walk into the chamber ready (_heart.mjs).
  const boot = { ...BOOT, startCell: PREP_CELL };
  // --- 1. A, alone.
  const a = await ctx.launchClient('hl-a', '', boot);
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
  await a.cmd(`gvar:${MARK}:61`);
  await a.waitFor(hasExpr('globalVars', MARK, 61), STEP, 'A: marker global set');
  await closeWindows(ctx, a).catch(() => {});
  await toughened(ctx, a, 'A');
  await enterChamber(ctx, a, 'A');
  await destroyHeart(ctx, a, 'A', 0);
  await ctx.sleep(8_000);
  const docA = await docByGlobal(ctx, MARK, 61);
  assert.ok(docA, "A's record could not be found by its marker");
  assert.equal(pick(docA.journal ?? {}, QUEST), 20, `A's stored journal reads ${QUEST} ${pick(docA.journal ?? {}, QUEST)}, not 20`);

  // --- 2. B arrives later: A's destruction is A's.
  const b = await ctx.launchClient('hl-b', '', boot);
  await b.waitFor('window.omw.state.journalSynced === "true"', STEP, 'B: journal synced');
  await b.cmd(`gvar:${MARK}:62`);
  await b.waitFor(hasExpr('globalVars', MARK, 62), STEP, 'B: marker global set');
  const flagB = await globalOf(b, FLAG);
  assert.ok(!flagB, `B's ${FLAG} is ${flagB} on arrival: A's destruction of the Heart is in B's world (the seed kept it)`);
  assert.equal(await stageOf(b, QUEST), undefined, "B's journal already holds the C3 quest");
  await closeWindows(ctx, b).catch(() => {});
  await toughened(ctx, b, 'B');
  await enterChamber(ctx, b, 'B');
  const row = await probeRec(b, HEART);
  assert.ok(row && row.dead !== true, `the Heart is dead on B's screen on arrival (${JSON.stringify(row)})`);
  const handed0 = srv(ctx, 'quest.peer_story_handed').length;

  // --- 3. B does the same.
  // A is still online, still in the chamber, and still holds HeartDestroyed = 1.
  assert.equal(await globalOf(a, FLAG), 1, "A's HeartDestroyed is no longer 1 before B starts");
  await destroyHeart(ctx, b, 'B', Math.PI);
  const handed = srv(ctx, 'quest.peer_story_handed').slice(handed0);
  ctx.log(`  the peer's story values handed over during B's fight: ${JSON.stringify(handed.map((e) => [e.name, e.value, e.why]))}`);
  // OT3-847: THE HANDOVER IS A CLASSES-OFF RULE. With [sharing] scriptClasses on (the OT3-307
  // pass) LorkhanHeart is run=client: each player's own engine runs it against their own
  // HeartDestroyed, a story global never reaches the peer (OT3-284), and the peer has nobody's
  // value to hand over. That pass failed 2/2 here on 75690b46 with B's Heart destroyed and an
  // empty handover list. There the proof is B's own destruction (destroyHeart above) and that
  // the peer was never handed the flag at all.
  const classesOn = b.logMatches(/\[mp\] script classes: \d+ world/).length > 0;
  const heartHanded = handed.filter((e) => String(e.name).toLowerCase() === FLAG.toLowerCase());
  if (classesOn) {
    assert.equal(heartHanded.length, 0, `script classes on, yet the peer was handed ${FLAG}: ${JSON.stringify(heartHanded)} (OT3-284: a story global is never the peer's)`);
  } else {
    assert.ok(heartHanded.some((e) => e.value === 0),
      `the peer was never given B's own ${FLAG} (0) for B's fight: it kept A's 1 (OT3-670)`);
  }
  assert.equal(await stageOf(a, QUEST), 20, "B's destruction moved A's journal");
  await ctx.sleep(8_000);
  const [dA, dB] = [await docByGlobal(ctx, MARK, 61), await docByGlobal(ctx, MARK, 62)];
  assert.equal(pick(dA?.journal ?? {}, QUEST), 20, "A's stored journal changed");
  assert.equal(pick(dB?.journal ?? {}, QUEST), 20, `B's stored journal reads ${pick(dB?.journal ?? {}, QUEST)}, not 20`);

  // --- 4. the shared sky: logged for the decision.
  for (const c of [a, b]) ctx.log(`${c.name}: weather mirror "${await c.eval('String(window.omw.state.weather||window.omw.state.weatherNow||"(none mirrored)")')}"`);
  // OT3-737: Wraithguard / Sunder / Keening fortify the owner's attributes, so its fatigue maximum
  // rises past the record: ignored quietly, never refused as an implausible base step.
  const ftSteps = srv(ctx, 'state.implausible_gain', 1e9).filter((e) => e.kind === 'base_step' && e.stat === 'ft');
  assert.equal(ftSteps.length, 0, `fatigue maximum refused as base_step ${ftSteps.length}x: ${JSON.stringify(ftSteps.slice(-3))}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: A and then B destroyed the Heart of Lorkhan with their own swings; both reached C3_DestroyDagoth 20, each in their own world');
}
