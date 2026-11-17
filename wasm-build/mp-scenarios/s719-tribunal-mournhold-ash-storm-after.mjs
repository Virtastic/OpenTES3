// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s719: TRIBUNAL, MOURNHOLD AFTER THE ASH STORMS ARE RAISED: EACH CHARACTER'S CITY (OT3-646, beat
// "the post-quest Mournhold ash storms"). Once the weather machine is set to ash (s717 plays it),
// the city is ruled by two things, both from Tribunal.esm:
//   - the sky: tr_weathmachine's `ModRegion "Mournhold Region" 0 0 0 0 0 0 100 0` and
//     `ChangeWeather "Mournhold Region" 6` (filed as the running character's weather override,
//     OT3-278 [sharing] weatherOverrides = "character", s628);
//   - the trees: the story global MournWeather 7 makes treedeadScript ENABLE the dead trees
//     (act_flora_treedead_mh_01/02) and treeliveScript DISABLE the living ones (act_flora_tree_mh_01/02)
//     -- local scripts on shared objects, reading a per-character global.
// What it proves, in Mournhold, Great Bazaar:
//   1. Before: both characters see living trees and no Mournhold override.
//   2. A gets the end of A Show of Power (stage 100, MournWeather 7, the machine's two lines run
//      on A's engine): A's overrides hold the ash storm and A sees the dead trees, not the living
//      ones. B, beside A: no override, living trees, MournWeather unchanged (FINDING otherwise:
//      one character's storm withered the city for everyone).
//   3. Both relog: A's storm and trees come back from the server (the override replayed at join,
//      MournWeather restored); B's city is still green.
//   4. B gets the same end: B's city withers the same way; A's is unchanged.
// THE HOOKS, plainly: quest: TR_ShowPower 100, gvar: MournWeather 7 and the machine's ModRegion /
// ChangeWeather lines through mwscript: on a bazaar planter (all three played for real in s717;
// here they set up the aftermath), lscript: (reads a tree ref's enabled flag on this engine).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Mournhold, Great Bazaar" is a valid ?start= cell; the
// tree scripts compile in OpenMW despite their bare "( GetDisabled == 1 )" line (Tribunal.esm) and
// run on each client's copy; lscript: finds the bazaar's tree refs near (1100,50,700).
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { LONG, STEP, globalOf } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { MARKS, findings, globalByHook, pair, relogBoth, runLine, seam, skipped, stageByHook, stored, storedGlobal } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const BAZAAR = 'Mournhold, Great Bazaar';
const SPOT = { x: 1100, y: 50, z: 700 };
const PLANTER = 'furn_planter_mh_02';
const DEAD = 'act_flora_treedead_mh_01', LIVE = 'act_flora_tree_mh_01';
const ASH = 'w:mournhold region=6';
const sky = async (c) => String(await c.eval('window.omw.state.weatherOverrides||""')).split(',').filter(Boolean);

let nonce = 0;
/** This engine's enabled flag of the nearest `rec` (the lscript: hook). */
async function enabledOf(c, rec) {
  const n = `t${++nonce}`;
  await c.cmd(`lscript:${rec}:${n}`);
  await c.waitFor(`(JSON.parse(window.omw.state.localScript||"{}").nonce === ${JSON.stringify(n)})`, STEP, `${c.name}: the lscript: hook answered for ${rec}`);
  const r = JSON.parse(await c.eval('window.omw.state.localScript||"{}"'));
  assert.ok(r.present, `${c.name}: no ${rec} near the bazaar spot (lscript: ${JSON.stringify(r)})`);
  return r.enabled === true;
}
/** Polls until the trees read `withered` on `c` (the scripts act on their next frames). */
async function treesAre(ctx, c, withered, ms = LONG) {
  let d, l;
  for (const until = Date.now() + ms; ;) {
    [d, l] = [await enabledOf(c, DEAD), await enabledOf(c, LIVE)];
    if (d === withered && l === !withered) return null;
    if (Date.now() > until) return `${c.name} sees dead trees ${d ? 'up' : 'gone'} and living trees ${l ? 'up' : 'gone'}, expected the city ${withered ? 'withered' : 'green'} (MournWeather ${await globalOf(c, 'mournweather')})`;
    await ctx.sleep(2_000);
  }
}

async function storm(ctx, c) {
  await stageByHook(ctx, c, 'tr_showpower', 100, 'A Show of Power, finished (s717 plays the machine)');
  await globalByHook(ctx, c, 'MournWeather', 7, "tr_weathmachine's ash setting");
  seam(ctx, c, "the machine's ModRegion and ChangeWeather run through mwscript: (s717 plays the lever)");
  await runLine(ctx, c, PLANTER, 'ModRegion "Mournhold Region" 0 0 0 0 0 0 100 0');
  await runLine(ctx, c, PLANTER, 'ChangeWeather "Mournhold Region" 6');
  await c.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(ASH)}) >= 0`, STEP, `${c.name}: the ash storm is not in its weather overrides`);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'ash', BAZAAR);
  for (const [c, dx] of [[a, 0], [b, 150]]) await snapTo(ctx, c, { x: SPOT.x + dx, y: SPOT.y, z: SPOT.z }, { cell: BAZAAR, within: 500, what: 'among the bazaar trees' });

  // --- 1. a green city for both.
  for (const c of [a, b]) {
    f.add(await treesAre(ctx, c, false));
    assert.ok(!(await sky(c)).includes(ASH), `${c.name} starts with a Mournhold ash storm override`);
  }

  // --- 2. A's storm.
  await storm(ctx, a);
  f.add(await treesAre(ctx, a, true));
  await ctx.sleep(8_000);
  if ((await sky(b)).includes(ASH)) f.add("B's weather overrides hold A's Mournhold ash storm");
  if (Number(await globalOf(b, 'mournweather') ?? 0) === 7) f.add("B's MournWeather became 7 with A's storm");
  f.add(await treesAre(ctx, b, false, 10_000));

  // --- 3. relog: each city comes back as it was.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'ash', boot);
  for (const [c, dx] of [[a, 0], [b, 150]]) await snapTo(ctx, c, { x: SPOT.x + dx, y: SPOT.y, z: SPOT.z }, { cell: BAZAAR, within: 500, what: 'among the bazaar trees' });
  await a.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(ASH)}) >= 0`, LONG, "A's ash storm was not replayed at join")
    .catch((e) => f.add(e.message));
  f.add(await treesAre(ctx, a, true));
  f.add(await treesAre(ctx, b, false, 10_000));
  assert.equal(Number(storedGlobal(await stored(ctx, MARKS.a), 'mournweather')), 7, "A's stored MournWeather is not 7");

  // --- 4. B's storm; A's city unchanged.
  await storm(ctx, b);
  f.add(await treesAre(ctx, b, true));
  f.add(await treesAre(ctx, a, true, 10_000));
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('Mournhold after the ash storms, per character');
  ctx.log("PASS: each character's Mournhold withered under its own ash storm, across a relog, and never the other's");
}
