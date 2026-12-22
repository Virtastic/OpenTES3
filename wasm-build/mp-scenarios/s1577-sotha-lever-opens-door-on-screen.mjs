// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1577: A SOTHA SIL LEVER OPENS ITS DOOR ON THE PULLER'S SCREEN, AND THE DOME OF SERLYN LIGHTS FOLLOW
// THE MACHINE DOORS. Ticket OT3-1660 (OT3-1063 finding 178; finding 119's machine doors).
// Read from Tribunal.esm (pinned by server/test/sothalevers.test.ts):
//   act_sotha_lever1a (ACTI, script SothaLever1) stands in "Sotha Sil, Outer Flooded Halls" at
//   616 -384 80; its door act_sotha_pre_door1 (script LocalState, short state) at 1152 -128 -64.
//   SothaLever1 OnActivate: `"act_sotha_pre_door1"->playgroup "idle2"` and
//   `set "act_sotha_pre_door1".state to 1` while act_sotha_pre_door6.state == 0.
//   act_sotha_red00 (script sothalightScript) in "Sotha Sil, Dome of Serlyn": with
//   act_sotha_mach_door1.state == 1 it disables itself (red off, act_sotha_green00 on).
// Before the fix the levers and the Dome readers were world class: the door state and its PlayGroup
// stayed on the sim peer, so the door never opened on any screen.
// Asserted:
//   1. A pulls lever 1a: A's engine reads act_sotha_pre_door1.state 1 (the door opened on A's copy).
//      The lever is the puller's own (OT3-943 precedent): B's door is not asserted either way, logged.
//   2. In the Dome, A's machine door 1 is set open (state 1, what sotha_machine1's lever does, s1556
//      plays the real lever): A's red light act_sotha_red00 goes disabled within 10 s.
//   3. No Lua error on either client.
// THE SEAMS (logged): the door state is read by copying it into the marker global with mwscript:
// (there is no member-read hook); the machine door's state is set with mwscript: on act_sotha_monster1;
// the move into the Dome is jump() (PositionCell on the lever, a ref of the Halls).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Sotha Sil, Outer Flooded Halls" is a valid ?start= cell;
// snapto onto the lever's ledge stands; the activate: hook reaches act_sotha_lever1a from there.
// RETAIL DATA (Tribunal) + managed peer + the scanner's tables with [sharing] scriptClasses +
// TEST_HOOKS. Needs the peer rebuild (tables) with finding 178. Unrun at commit time (node --check only).
import { SCRIPT_CLASSES_RULES, scriptClassesEnv, waitClasses } from './_phase.mjs';
import { globalOf } from './_journey.mjs';
import { MARK, MARKS, findings, jump, pair, runLine, seam, skipped } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;

export const HALLS = 'Sotha Sil, Outer Flooded Halls';
export const LEVER = 'act_sotha_lever1a';
// The ref jump() runs PositionCell on must stand in the cell A is in (HALLS). Proof 16cdd7c5
// (OT3-1660) named door_sotha_load, which is not placed there ("nearestContentRef door_sotha_load:
// none of 1 cells"); the lever A just pulled is (pinned by s1577plan.test.ts on Tribunal.esm).
export const JUMP_VIA = LEVER;
const LEVER_AT = { x: 616, y: -384, z: 80 };
const DOOR = 'act_sotha_pre_door1';
export const DOME = 'Sotha Sil, Dome of Serlyn';
const DOME_AT = { x: 4352, y: 4408, z: 12560 };
const MACHINE = 'act_sotha_monster1';
const RED = 'act_sotha_red00';

/** `expr` as `c`'s engine reads it, through the marker global (restored after). */
async function readVia(ctx, c, mark, rec, expr) {
  await c.cmd(`gvar:${MARK}:-7`);
  await c.waitFor(`(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()===${JSON.stringify(MARK.toLowerCase())})return Number(g[k])===-7;return false;})()`, 30_000, `${c.name}: marker reset`);
  await runLine(ctx, c, rec, `set ${MARK} to ${expr}`);
  let v = -7;
  for (const until = Date.now() + 15_000; Date.now() < until && Number(v) === -7; await ctx.sleep(500)) v = await globalOf(c, MARK);
  await c.cmd(`gvar:${MARK}:${mark}`);
  return Number(v);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'sl', HALLS);
  for (const c of [a, b]) await waitClasses(c);
  const doorOf = (c, m) => readVia(ctx, c, m, LEVER, `"${DOOR}".state`);

  // --- 1. A pulls lever 1a: the door opens on A's engine.
  const a0 = await doorOf(a, MARKS.a), b0 = await doorOf(b, MARKS.b);
  ctx.log(`before: ${DOOR}.state A=${a0} B=${b0}`);
  if (a0 !== 0) f.add(`A's ${DOOR} already reads state ${a0} before any lever`);
  await a.cmd(`snapto:${LEVER_AT.x + 60},${LEVER_AT.y},${LEVER_AT.z + 10}`);
  await ctx.sleep(2_000);
  seam(ctx, a, `${LEVER} by the activate: hook`);
  await a.cmd(`activate:${LEVER}`);
  let a1 = a0;
  for (const until = Date.now() + 20_000; Date.now() < until && a1 !== 1; await ctx.sleep(2_000)) a1 = await doorOf(a, MARKS.a);
  if (a1 !== 1) f.add(`GAME BUG (finding 178): A pulled ${LEVER} but A's ${DOOR}.state reads ${a1} (the lever ran on the peer, the door stayed shut on A's screen)`);
  else ctx.log(`ok: A's ${DOOR} opened (state 1)`);
  ctx.log(`B's ${DOOR}.state after A's pull: ${await doorOf(b, MARKS.b)} (the puller's own lever; not asserted)`);

  // --- 2. The Dome of Serlyn: the red light follows A's machine door 1 (sothalightScript, client class).
  await jump(ctx, a, JUMP_VIA, DOME, DOME_AT, 'the walk to the Dome of Serlyn is not played');
  const red0 = await readVia(ctx, a, MARKS.a, MACHINE, `${RED}->GetDisabled`);
  ctx.log(`A's ${RED} GetDisabled before: ${red0}`);
  seam(ctx, a, 'act_sotha_mach_door1.state 1 by mwscript: (s1556 plays the real lever)');
  await runLine(ctx, a, MACHINE, 'set "act_sotha_mach_door1".state to 1');
  let red1 = red0;
  for (const until = Date.now() + 10_000; Date.now() < until && red1 !== 1; await ctx.sleep(2_000)) red1 = await readVia(ctx, a, MARKS.a, MACHINE, `${RED}->GetDisabled`);
  if (red1 !== 1) f.add(`GAME BUG (finding 178): A's machine door 1 is open but ${RED} still lit (GetDisabled ${red1}): sothalightScript is not running on A's engine`);
  else ctx.log(`ok: A's red light went out with machine door 1 open`);

  // --- 3. No Lua error.
  for (const c of [a, b]) {
    const errs = c.logMatches(/Lua error|stack traceback/i);
    if (errs.length) f.add(`${c.name}: Lua error: ${errs[0]}`);
  }
  f.check('s1577');
  ctx.log('PASS: the Sotha Sil lever opened its door on the puller\'s screen; the Dome light followed the machine door');
}
