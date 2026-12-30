// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2453: THE DOOR THE OTHER LEFT OPEN. Two strangers, retail Tribunal, script classes on. S2453_ONLY=269001 plays the part where the mend is not in the tree.
//   269001 (finding 2690, OT3-3691) A, on no quest, opens the first door of Barenziah's anteroom and signs out. B has been sent by the king (TR_Assassins 80), finds the door open, shuts it as he asked,
//          stands behind the screens and lets it be night. WANTED: the scene begins (TR_Assassins 85).
// WHERE IT IS RED: on every engine without the mend, the live one too (by reading; never played). The door's script counts B's click, the first, as "open".
// THE CONTROL: when they do not come, B clicks the door once more, which is what helps in the live game. They come then: the count was the reason, FAIL. They do not come then either: something else is
//          wrong with this night, NOT JUDGED.
// NOT JUDGED: the door is not open on B's page when B comes, not shut after B's click, no night on B's page, B not behind the screens.
// SEAMS (logged): stage 80, more health, B's and A's steps in the room by snapto, the night by a rest of the hook (a whole day before it: the script wants a later day than Helseth's FightDay, 0 here).
// ONLY LOGGED: whether B sees the first assassin (their own script lets them in at 85, through server and simulator: another fault, if it is one, and a ticket then); whether the assassins leave the first door open for the next player. The page says 2690 is likely because of that; nobody has seen it.
// NOT PLAYED: the fight and stage 90, the second door, a friend who shuts the door while B waits (Lua runner).
// RETAIL DATA with Tribunal, real tables, managed peer, TEST_HOOKS. About 5 minutes, a guess. Unrun at commit time. Pinned by server/test/s2453plan.test.ts.
import { SCRIPT_CLASSES_RULES, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, STEP } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { hourOf } from './_bm2.mjs';
import { stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;
export const CLAIMS = { 269001: "Helseth's assassins come although somebody else had left the door open that the king asked to be shut" };
export const NEEDS = { 269001: ['openmw/files/data/scripts/mp/quests.lua', 'function quests.countClickDoors(now)'] };
export const { ORDER, EXTRA } = inTree([269001], NEEDS);
export const LIMIT_MS = { 269001: 15 * 60_000 };
export const ROOM = {
  cell: "Mournhold, Royal Palace: Barenziah's Chambers", quest: 'tr_assassins', sent: 80, come: 85,
  door: 'in_mh_door_02_bar1_uni', shut: 1.57, // its turn in Tribunal.esm, radians
  hallSide: { x: 1300, y: 10, z: -110 }, roomSide: { x: 1004, y: 10, z: -110 }, // some 150 units on each side of its hinge, out of its swing
  hides: { x: 372, y: -350, z: -91 }, near: 150, // active_assassin_unique; the script wants 192 or less
  first: 'hels_assassin1', from: 20, to: 4, // the script's night
};
export const LOOKS = { 269001: [[ROOM.quest], [ROOM.first, 'barenziah'], /DoorState|door_locked|script_order|party_credit/] };

/** What an objpose: answer says about the door: true = open, false = shut, null = no word. */
export function openSaid(pose, shut = ROOM.shut) {
  const p = String(pose ?? '').split('|').map(Number);
  if (p.length !== 7 || !Number.isFinite(p[3])) return null;
  const off = Math.abs(Math.atan2(Math.sin(p[3] - shut), Math.cos(p[3] - shut)));
  return off > 0.3;
}
export const isNight = (h) => h >= ROOM.from || h <= ROOM.to;
/** came: stage 85 before the second click, however late; after: only with it. The stage alone decides. */
export function judgeNight({ came, after }) {
  if (came) return null;
  if (!after) throw new Unjudged('they came neither with the door shut nor after one more click on it: not this fault');
  return 'the door was shut and the player hidden, and nobody came; after one more click on the door they did';
}

const openNow = async (c) => {
  await c.eval("window.omw.state.objPose = ''; 1");
  await c.cmd(`objpose:${ROOM.door}`);
  await c.waitFor('String(window.omw.state.objPose||"") !== ""', 10_000, `${c.name}: objpose answered`);
  return openSaid(await c.eval('window.omw.state.objPose'));
};
const doorIs = async (ctx, c, open) => await until(ctx, async () => (await openNow(c)) === open, 12_000);
const at = (ctx, c, spot, what, within = 120) => snapTo(ctx, c, spot, { cell: ROOM.cell, within, what });

export const PARTS = {
  async 269001(ctx, P) {
    const [a, b] = await P.setup('two strangers in her chambers, B sent by the king', async () => {
      const { cs } = await players(ctx, P, 'doors', ROOM.cell);
      for (const c of cs) await waitClasses(c);
      await stageByHook(ctx, cs[1], ROOM.quest, ROOM.sent, 'the plot and the three talks about it');
      await strong(ctx, P, [cs[1]], 3);
      return cs;
    });
    await P.setup('A opens the first door and signs out', async () => {
      if (await openNow(a) !== false) throw new Unjudged('the first door is not shut at the start');
      await at(ctx, a, ROOM.hallSide, 'the first door');
      await a.cmd(`activate:${ROOM.door}`);
      if (!await doorIs(ctx, a, true)) throw new Unjudged("the door did not open under A's hand");
      if (!await doorIs(ctx, b, true)) throw new Unjudged("the door is not open on B's page");
      P.off(a);
      await a.close();
    });
    await P.setup('B shuts it and hides', async () => {
      await at(ctx, b, ROOM.roomSide, 'the first door, inside');
      await b.cmd(`activate:${ROOM.door}`);
      if (!await doorIs(ctx, b, false)) throw new Unjudged("the door did not shut under B's hand");
      await at(ctx, b, ROOM.hides, 'the place behind the screens', ROOM.near);
    });
    await P.setup('a day later, at night', async () => {
      const h = await hourOf(b), by = 24 + ((21 - h) + 24) % 24;
      ctx.log(`SEAM (${b.name}): rest:${by.toFixed(1)}, the clock says ${h.toFixed(1)}`);
      await b.cmd(`rest:${by.toFixed(2)}`);
      if (!await until(ctx, async () => isNight(await hourOf(b)) && Math.abs(await hourOf(b) - 21) < 2, STEP)) throw new Unjudged(`no night: the clock says ${(await hourOf(b)).toFixed(1)}`);
      if (await stageNow(b, ROOM.quest) >= ROOM.come) return; // begun already: the first of them may have opened the door
      const open = await openNow(b);
      if (await stageNow(b, ROOM.quest) >= ROOM.come) return;
      if (open !== false) throw new Unjudged('the door is not shut any more');
      await at(ctx, b, ROOM.hides, 'the place behind the screens', ROOM.near);
    });
    let came = await stageWithin(b, ROOM.quest, ROOM.come, LONG);
    ctx.log(`   with the door shut: ${ROOM.quest} ${await stageNow(b, ROOM.quest)}`);
    let after = false;
    if (!came) after = await P.setup('one more click on the door', async () => {
      if (!isNight(await hourOf(b))) throw new Unjudged('the night is over');
      await at(ctx, b, ROOM.roomSide, 'the first door, inside');
      if (await stageNow(b, ROOM.quest) >= ROOM.come) { // the last look before the click
        came = true;
        ctx.log(`   LATE: ${ROOM.quest} ${ROOM.come} came after more than ${LONG / 1000} s, without a second click`);
        return false;
      }
      await b.cmd(`activate:${ROOM.door}`);
      if (!await doorIs(ctx, b, true)) throw new Unjudged("the door did not open under B's hand");
      await at(ctx, b, ROOM.hides, 'the place behind the screens', ROOM.near);
      return await stageWithin(b, ROOM.quest, ROOM.come, STEP);
    });
    if (came) {
      const stands = await b.waitFor(standingExpr(ROOM.first), STEP, 'the first of them').then(() => true, () => false);
      ctx.log(stands ? `   ONLY LOGGED: ${ROOM.first} stands there for B` : `   !!! ONLY LOGGED, NEEDS A TICKET: ${ROOM.quest} has ${ROOM.come} and ${ROOM.first} does not stand there for B within ${STEP / 1000} s`);
      const left = await until(ctx, async () => (await openNow(b)) === true, 45_000, 1_000).catch(() => null);
      ctx.log(`   ONLY LOGGED: the first door ${left ? 'stands open after they came in' : 'did not open for them within 45 s'}`);
    }
    ofPlayer(ctx, P, 269001, b, judgeNight({ came, after }), `shut the door, hid, and the scene began (${ROOM.quest} ${ROOM.come})`);
  },
};

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2453', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2453_ONLY);
