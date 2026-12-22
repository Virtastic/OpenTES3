// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1941: FINDING 696 (OT3-1063, OT3-2031): TWO FRIENDS HEAR ALMALEXIA OUT TOGETHER, AND BOTH CAN MOVE WHEN SHE ATTACKS.
// Sotha_Alma takes the player's controls within 240 units, gives them back after her speech and writes TR_SothaSil 70;
// at 70 or more it returns before either. The first friend's 70 is credited to the other, whose speech then never ends.
//   1. A and B in the dome, partied, both at TR_SothaSil 20; A finds Sotha Sil's body and reads its box for 8 s: both at
//      50, and the body's `state` is B's too, else Almalexia never comes for B (findings 1002 and 885).
//   2. both stand within 240 of her spot, B about 8 s after A: neither can walk (her speech holds them).
//   3. both read 70 (A by the script, B by credit). Each then walks with a held W key: both must move.
// SEAMS (logged): journal: hook for 20, activate:, msgbox bot, snapTo, 300 more health each and topped up from the speech
// on: at 70 she is level 100 with 3000 health and a level-1 player dies at once, and a death here is a respawn in Seyda
// Neen, a "walk" of thousands of units.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: B's own copy has begun before A's ends (8 s against about 90 s); the W
// key moves a body the script does not hold more than 60 units in 3 s in the middle of the dome.
// SERVER CONFIG: real phase tables, managed sim peer. RETAIL (Tribunal). Needs an engine rebake
// (mp/controlhold.lua) and a peer of the same head. Unrun.
import { partyUp, realTables, standingExpr } from './_phase.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { LONG, STEP, toughen } from './_journey.mjs';
import { bot } from './_dialogue.mjs';
import { poseOf, snapTo } from './_dayone.mjs';
import { W, focus } from './_realfight.mjs';
import { findings, pair, skipped, stageByHook, stageNow, stageWithin } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\npartyCredit = "adjacent"\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const DOME = 'Sotha Sil, Dome of Sotha Sil';
const BODY = { rec: 'in_sotha_sil00', at: { x: 4032, y: 4096, z: 12288 } };
const ALMA = { rec: 'almalexia_warrior', at: { x: 4048, y: 3358, z: 12287 } };
const QUEST = 'tr_sothasil';
const SPEECH_MS = 4 * 60_000;
const READ_MS = 8_000; // finding 885: more than the 5 s a credit once waited for the local

/** How far 3 s of a held W key takes this player, facing the middle of the dome. */
async function strides(ctx, c) {
  await c.cmd(`face:${BODY.at.x},${BODY.at.y},${BODY.at.z + 100}`);
  await ctx.sleep(500);
  const from = await poseOf(c);
  await c.keyHold(W, 3_000);
  await ctx.sleep(500);
  const to = await poseOf(c);
  if (!from || !to) throw new Error(`${c.name}: no pose to measure a walk with`);
  return Math.hypot(to.x - from.x, to.y - from.y);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (creditLocals come from the scanner)'); return; }
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'alm', DOME);
  await partyUp(ctx, a, [[b, 'alm-b']]);
  for (const c of [a, b]) await stageByHook(ctx, c, QUEST, 20, 'both at the Clockwork City stage');
  await Promise.all([a, b].map(async (c) => { maxHp[c.name] = await toughen(ctx, c, 5); }));
  for (const c of [a, b]) {
    await focus(c);
    const free = await strides(ctx, c);
    ctx.log(`  ${c.name} before the speech: 3 s of W moved ${Math.round(free)} units`);
    if (free <= 60) throw new Error(`${c.name} moved ${Math.round(free)} units with W held before anything took the controls: the key does not reach the game, so this run proves nothing`);
  }

  // --- 1. A finds the body, B beside A: both at 50.
  await snapTo(ctx, b, { x: BODY.at.x + 250, y: BODY.at.y - 250, z: BODY.at.z }, { cell: DOME, within: 400, what: 'B beside the body' });
  await snapTo(ctx, a, { x: BODY.at.x + 150, y: BODY.at.y + 100, z: BODY.at.z }, { cell: DOME, within: 400, what: "A at Sotha Sil's body" });
  await a.cmd(`activate:${BODY.rec}`);
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    const r = await bot(a, 'msgbox', { allowFail: true });
    if (r.msgbox) {
      await ctx.sleep(READ_MS); // A reads it: the body's `state` is set once it is answered, and B is credited with that too
      await bot(a, 'msgbox:0', { what: "Ok on the body's box" }); break;
    }
  }
  for (const c of [a, b]) if (!(await stageWithin(c, QUEST, 50, STEP))) throw new Error(`${c.name} never reached 50 (reads ${await stageNow(c, QUEST)}): not finding 696's scene`);

  // --- 2. both in front of her; B's copy of the speech starts later than A's.
  await snapTo(ctx, a, { x: ALMA.at.x + 120, y: ALMA.at.y + 100, z: ALMA.at.z }, { cell: DOME, within: 220, what: 'A before Almalexia' });
  await ctx.sleep(8_000);
  await snapTo(ctx, b, { x: ALMA.at.x - 120, y: ALMA.at.y + 100, z: ALMA.at.z }, { cell: DOME, within: 220, what: 'B before Almalexia' });
  for (const c of [a, b]) await c.waitFor(standingExpr(ALMA.rec), LONG, `${c.name}: Almalexia appears`);
  await ctx.sleep(3_000);
  const held = await strides(ctx, b);
  ctx.log(`  B in her speech: 3 s of W moved ${Math.round(held)} units`);
  if (held > 60) throw new Error(`B walked ${Math.round(held)} units during the speech: their copy never took the controls, so this run proves nothing`);

  // --- 3. the speech is over for both, and she attacks.
  const stops = [a, b].map((c) => keepFull(ctx, c));
  for (const c of [a, b]) if (!(await stageWithin(c, QUEST, 70, SPEECH_MS))) throw new Error(`${c.name} never reached 70 (reads ${await stageNow(c, QUEST)})`);
  for (const [c, who] of [[a, 'A'], [b, 'B']]) {
    let d = 0;
    for (let i = 0; i < 3 && d <= 60; i++) d = Math.max(d, await strides(ctx, c)); // a blow or her body can stop one try
    noDeath(ctx, c.name, 'before their walk was measured');
    ctx.log(`  ${who} at 70: 3 s of W moved ${Math.round(d)} units`);
    if (d <= 60) f.add(`${who} cannot move after the speech (${Math.round(d)} units in 3 s): the controls never came back (finding 696)`);
  }
  await Promise.all(stops.map((stop) => stop()));
  for (const [c, w] of [[a, 'A'], [b, 'B']]) if (c.luaErrors().length) f.add(`${w} Lua errors:\n${c.luaErrors().join('\n')}`);
  f.check('s1941');
  ctx.log('PASS: both friends could move when Almalexia attacked');
}
