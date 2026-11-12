// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s225: WITH SCRIPT CLASSES ON, WHAT A WORLD SCRIPT SHOWS ON THE PEER REACHES THE PLAYERS
// (OT3-307; PROTOCOL.md ObjectPose / ScriptSound / ScriptMessage).
//
// THE SWITCH: `[sharing] scriptClasses = true` with the scanner's real tables (_phase.mjs), so
// world-class scripts run on the managed sim peer only and the browsers run none of them.
//
// PART 1 -- A COUNTER GATE TURNS ON EVERY SCREEN. The outfitter in Balmora (Clagius Clanler) has
// an active_de_bar_door behind the counter; its script BarDoor is world-class and reads
// OnActivate (scanner: run=world, on-activate). A click is forwarded to the peer (OT3-290), whose
// copy turns `Rotate x, 110` for one second -- a pose a frame on the peer and, before OT3-307,
// nothing at all on the screens. Now the peer sends ONE ObjectPose once the gate stands still and
// both clients snap their copy to it: the gate's angles on A (the clicker) and on B (a bystander
// in the room) move off the content-file pose and agree with each other. A second click shuts it
// (`SetAtStart`): both copies are back at the start pose.
//
// PART 2 -- A WORLD SCRIPT'S MESSAGE IS THE CLICKER'S ALONE. The cursed chest in Sandas Ancestral
// Tomb (s211's target, BILL_GTs_Cursed_Chest, world-class OnActivate) answers its first
// activation with MessageBox "You suddenly feel quite cold...". On the peer that box was shown to
// a headless engine; now it is noted, sent as ScriptMessage with the causer and shown to A only:
// A's page mirror `scriptMessage` holds the line, B's never does.
//
// MIRRORS: `objpose:<record>` publishes objPose = "<record>|rotX|rotY|rotZ|x|y|z" for the nearest
// ref of that record (global.lua mpTestObjPose); player.lua's MP_ScriptMessage writes the text to
// `scriptMessage`. RETAIL DATA + the managed peer. NOT RUN YET: written with OT3-307, untested
// against a built engine and peer.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, STEP, scriptClassesEnv, waitClasses } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;

const SHOP = 'Balmora, Clagius Clanler: Outfitter';
const GATE = 'active_de_bar_door';
const NEAR_GATE = '600,330,-100'; // the gate stands at 656,372,-59 (Morrowind.esm), rotZ 1.571
const TOMB = 'Sandas Ancestral Tomb';
const CHEST = 'chest_tomb_sandas';
const NEAR_CHEST = '-1080,1500,160';
const COLD = 'You suddenly feel quite cold...';

const parsePose = (s) => {
  const p = String(s || '').split('|');
  if (p.length !== 7) return null;
  const n = p.slice(1).map(Number);
  return n.every(Number.isFinite) ? { rec: p[0], rot: n.slice(0, 3), pos: n.slice(3) } : null;
};
// Angles compared as a turn, not as numbers: 2pi apart is the same pose.
const angleGap = (a, b) => Math.max(...a.map((v, i) => { const d = Math.abs(v - b[i]) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); }));

async function poseOf(c) {
  await c.eval("window.omw.state.objPose = null; 'cleared'");
  await c.cmd(`objpose:${GATE}`);
  await c.waitFor('typeof window.omw.state.objPose === "string"', 10_000, `${c.name}: objpose answered`);
  const p = parsePose(await c.eval('window.omw.state.objPose'));
  assert.ok(p, `${c.name}: no ${GATE} near the player (objPose=${await c.eval('window.omw.state.objPose')})`);
  return p;
}

/** Poll both clients until `ok(poseA, poseB)` or the budget runs out; the last poses. */
async function waitPoses(ctx, a, b, ok, budgetMs = STEP) {
  let pa, pb;
  for (const until = Date.now() + budgetMs; Date.now() < until; await ctx.sleep(1_000)) {
    pa = await poseOf(a); pb = await poseOf(b);
    if (ok(pa, pb)) break;
  }
  return [pa, pb];
}

async function settle(ctx, clients, startCell, near) {
  for (const c of clients) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 300_000, `${c.name}: ${startCell} has a holder (the managed peer)`);
    await c.cmd(`snapto:${near}`);
  }
  await ctx.sleep(3_000);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // ---------------------------------------------------------------- part 1: the counter gate
  const a = await ctx.launchClient('fx-a', '', { ...BOOT, startCell: SHOP });
  const b = await ctx.launchClient('fx-b', '', { ...BOOT, startCell: SHOP });
  await settle(ctx, [a, b], SHOP, NEAR_GATE);
  const [a0, b0] = [await poseOf(a), await poseOf(b)];
  ctx.log(`gate before: A ${a0.rot.map((v) => v.toFixed(3))} B ${b0.rot.map((v) => v.toFixed(3))}`);
  assert.ok(angleGap(a0.rot, b0.rot) < 0.05, 'the two clients disagree about the shut gate before anything happened');

  await a.cmd(`activate:${GATE}`);
  // The peer turns it for a second, waits 0.3 s of stillness, sends one ObjectPose.
  let [a1, b1] = await waitPoses(ctx, a, b, (pa, pb) => angleGap(pa.rot, a0.rot) > 0.5 && angleGap(pb.rot, b0.rot) > 0.5);
  ctx.log(`gate open: A ${a1.rot.map((v) => v.toFixed(3))} B ${b1.rot.map((v) => v.toFixed(3))}`);
  assert.ok(angleGap(a1.rot, a0.rot) > 0.5, `the gate never turned on A's screen (the clicker): ${a1.rot} vs ${a0.rot} -- is the activation forwarded (s211), the pose noted on the peer (OpRotate notePose), ObjectPose relayed?`);
  assert.ok(angleGap(b1.rot, b0.rot) > 0.5, `the gate never turned on B's screen (a bystander in the room): ${b1.rot} vs ${b0.rot}`);
  assert.ok(angleGap(a1.rot, b1.rot) < 0.05, `A and B see the open gate at different angles: ${a1.rot} vs ${b1.rot}`);
  assert.ok(Math.hypot(a1.pos[0] - a0.pos[0], a1.pos[1] - a0.pos[1], a1.pos[2] - a0.pos[2]) < 5, 'the gate moved instead of turning in place');

  // Shut it again: the script's SetAtStart is a pose too.
  await ctx.sleep(2_000);
  await a.cmd(`activate:${GATE}`);
  const [a2, b2] = await waitPoses(ctx, a, b, (pa, pb) => angleGap(pa.rot, a0.rot) < 0.1 && angleGap(pb.rot, b0.rot) < 0.1);
  assert.ok(angleGap(a2.rot, a0.rot) < 0.1 && angleGap(b2.rot, b0.rot) < 0.1,
    `the gate did not shut on both screens: A ${a2.rot} B ${b2.rot} (start ${a0.rot})`);
  ctx.log('part 1 PASS: a world-script Rotate on the peer turned the gate on the clicker\'s and a bystander\'s screen, and shut it again');
  a.close(); b.close();
  await ctx.sleep(3_000);

  // ---------------------------------------------------------------- part 2: the clicker's message
  const c = await ctx.launchClient('fx-c', '', { ...BOOT, startCell: TOMB });
  const d = await ctx.launchClient('fx-d', '', { ...BOOT, startCell: TOMB });
  await settle(ctx, [c, d], TOMB, NEAR_CHEST);
  for (const x of [c, d]) await x.eval("window.omw.state.scriptMessage = ''; 'cleared'");
  await c.cmd(`activate:${CHEST}`);
  await c.waitFor(`String(window.omw.state.scriptMessage||"") === ${JSON.stringify(COLD)}`, STEP,
    "the chest script's MessageBox reached the player who activated it (ScriptMessage to the causer)");
  for (let i = 0; i < 5; i++) {
    assert.equal(String(await d.eval('window.omw.state.scriptMessage||""')), '', 'the message of C\'s activation was shown to D, who activated nothing');
    await ctx.sleep(1_000);
  }
  ctx.log('PASS: a world script\'s pose reached every viewer of the cell, and its MessageBox the causer alone');
}
