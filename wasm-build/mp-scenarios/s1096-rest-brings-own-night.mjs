// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1096: RESTING BRINGS THE NIGHT FOR THE RESTER'S QUESTS, UNDER ONE SHARED SKY (OT3-1096,
// DECISIONS-V2 "OT3-1096 Resting moves the character's own clock"). Under the SHIPPED rules
// ([rules] restSky = "shared", restClock = "character": no serverRules override for either) a
// Wait or a Rest moves the resting character's own clock in full -- GameHour as their scripts and
// dialogue filters read it -- while the drawn sky (sun, moons, torches) stays on the world's hour
// for everyone (world.lua MP_TimeOffset -> mp.setSkyLagHours -> DateTimeManager::getSkyTimeStamp).
// Before OT3-1096 only whole days reached the rester's clock, so no Wait could bring the night.
//
// The night-gated step is the Sleepers' (s1107 plays the whole of it under restSky "personal"):
// once a character is at A1_2_AntabolisInformant 10, Dralas Gilu's sleeperScript sets sleeperOn
// between 18:00 and 06:00 (GameHour, a client-class script on each player's engine) and her first
// sleeper greeting writes A1_SleepersAwake 1.
//   0. The world clock is frozen at the new world's 09:00 ([time] scale = 0), so B, who never
//      rests, stays in daylight. Both are marked for players.db, at A1_2 10 (SEAM: quest:; s493
//      plays Hasphat), placed beside Dralas on 0,-7 (SEAM: Position).
//   1. DAY: B stands by her for 20 s: nothing opens on B, no A1_SleepersAwake.
//   2. A WAITS FOR THE NIGHT: A rests 13 h, to 22:00 (rest:, the engine's clock write the jump
//      detector takes as a rest: the real path to WorldTimeRequest). A's clock must STAY at 22:00
//      (it was slewed back to 09:00 before); A's sky and B's sky must both read the world's 09:00
//      (skyHour; A's sky lag 13 h); B's clock must still read 09:00.
//   3. A talks to Dralas: her sleeper greeting writes A's A1_SleepersAwake 1. B, at 09:00 beside
//      her, is not greeted and has no A1_SleepersAwake.
//   4. A RELOGS: the clock is A's for good (persisted as the character's offset): A comes back at
//      22:00 under the 09:00 sky, and A1_SleepersAwake 1 is kept.
// A product answer that is wrong but lets the run go on is a FINDING; the run fails at the end.
// RETAIL DATA + managed peer + TEST_HOOKS (quest:, rest:, mwscript:). An engine baked with
// OT3-1096 (mp.setSkyLagHours, mp.skyHour) and a peer built with it. Written, not run.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, hasExpr, relogFresh } from './_journey.mjs';
import { goodbye, stageExpr, stageOf, talkTo } from './_dialogue.mjs';
import { MARK, scriptMove } from './_contract.mjs';
import { room, sees, seam, stageByHook } from './_mq.mjs';

export const managedPeer = true;
// Only the frozen clock: the rest rules are the shipped ones (restSky "shared", restClock
// "character"), which is what this scenario proves.
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n[time]\nscale = 0\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const DRALAS = 'dralas gilu';
const AWAKE = 'a1_sleepersawake';
const TAVERN = room('Pelagiad, Halfway Tavern', { x: 234, y: -261, z: 86 });
const DRALAS_AT = { x: 1145 + 60, y: -56978, z: 1400 + 10 }; // her placed spot on 0,-7 (s1107)
const MARKS = [1096, 1097];
const WORLD_HOUR = 9; // cellstore.ts: a new world starts at 09:00; [time] scale = 0 holds it
const NIGHT = 22;

/** The INFO the run expects (s1107's, checked on the masters by server/test/mqplans.test.ts). */
export const INFO = { awake: '31743148941256611391' };

/** Hours apart on a 24 h dial (23.9 and 0.1 are 0.2 apart). */
export const hourOff = (a, b) => { const d = Math.abs(((a - b) % 24 + 24) % 24); return Math.min(d, 24 - d); };
/** The character's clock: what its scripts and dialogue read (world.lua gameTime mirror). */
const clockOf = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').gameHour);
/** The hour its sky is drawn at (world.lua skyHour, DateTimeManager::getSkyTimeStamp). */
const skyOf = async (c) => Number(await c.eval('String(window.omw.state.skyHour||"")') || NaN);
const lagOf = async (c) => Number(await c.eval('String(window.omw.state.skyLag||"")') || NaN);
const uiMode = async (c) => String(await c.eval('window.omw.state.uiMode||"none"'));

/** No conversation opens on `c` for `ms` while it stands by Dralas. Returns the mode it saw, if any. */
async function noGreeting(ctx, c, ms = 20_000) {
  for (const until = Date.now() + ms; Date.now() < until;) {
    const m = await uiMode(c);
    if (m && m !== 'none') return m;
    await ctx.sleep(1_000);
  }
  return null;
}

/** `c`'s clock and sky both settle within half an hour of `clock` / `sky` (the slew runs at 4 Hz). */
async function settles(ctx, c, clock, sky, what) {
  let last = '';
  for (const until = Date.now() + 30_000; Date.now() < until; await ctx.sleep(1_000)) {
    const [h, s] = [await clockOf(c), await skyOf(c)];
    last = `clock ${h}, sky ${s}, lag ${await lagOf(c)}`;
    if (hourOff(h, clock) < 0.5 && hourOff(s, sky) < 0.5) { ctx.log(`  ${c.name}: ${last}`); return; }
  }
  assert.fail(`${what}: ${c.name} wants clock ${clock}:00 under a ${sky}:00 sky, reads ${last}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('0,-7')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const found = new Set();
  const finding = (what) => { found.add(what); ctx.log(`FINDING: ${what}`); };
  const boot = { ...BOOT, startCell: TAVERN.cell };
  let a = await ctx.launchClient('night-a', '', boot);
  const b = await ctx.launchClient('night-b', '', boot);

  // --- 0. marks, A1_2 10, the world's 09:00, beside Dralas.
  for (const [c, mark, i] of [[a, MARKS[0], 0], [b, MARKS[1], 1]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
    await stageByHook(ctx, c, 'a1_2_antabolisinformant', 10, "Hasphat's puzzle box: s493 plays it");
    seam(ctx, c, 'out of the tavern beside Dralas Gilu (0,-7) by Position');
    await scriptMove(ctx, c, 'yakum hairshashishi', `Player->Position ${DRALAS_AT.x + 45 * i} ${DRALAS_AT.y + 60 * i} ${DRALAS_AT.z} 0`, /^0,-7$/, 'placed beside Dralas Gilu on 0,-7');
    await sees(c, DRALAS, 'in Pelagiad');
    const sky = await skyOf(c);
    assert.ok(Number.isFinite(sky), `${c.name}: no skyHour mirror (an engine baked before OT3-1096: mp.skyHour)`);
    await settles(ctx, c, WORLD_HOUR, WORLD_HOUR, 'the frozen world clock');
  }

  // --- 1. day: no sleeper for B.
  const bDay = await noGreeting(ctx, b);
  if (bDay) finding(`at ${WORLD_HOUR}:00 a ${bDay} window opened on B beside Dralas (a sleeper's ForceGreeting by day?)`);
  assert.equal((await stageOf(b, AWAKE)) ?? null, null, 'B woke a sleeper by day');
  ctx.log(`ok 1: at ${WORLD_HOUR}:00 Dralas leaves B alone`);

  // --- 2. A waits for the night: A's clock moves, nobody's sky does.
  const by = NIGHT - WORLD_HOUR;
  seam(ctx, a, `waits ${by} h to ${NIGHT}:00 (rest:, the engine's own clock write; the jump detector asks the server)`);
  await a.cmd(`rest:${by}`);
  await ctx.sleep(5_000); // the server's TimeOffset, then a few slew ticks that used to pull A back
  await settles(ctx, a, NIGHT, WORLD_HOUR, "A's wait");
  const lag = await lagOf(a);
  if (hourOff(lag, by) >= 0.5) finding(`A's sky lag is ${lag} h, not the ${by} h of A's wait`);
  await settles(ctx, b, WORLD_HOUR, WORLD_HOUR, "B (who never rested) after A's wait");
  const [skyA, skyB] = [await skyOf(a), await skyOf(b)];
  assert.ok(hourOff(skyA, skyB) < 0.5, `A and B see different skies after A's wait (A ${skyA}, B ${skyB}): the sky must stay shared`);
  ctx.log(`ok 2: A's clock reads ${NIGHT}:00 for A's quests; both skies read ${WORLD_HOUR}:00 (A ${skyA}, B ${skyB})`);

  // --- 3. the night-gated step: for A, not for B.
  await ctx.sleep(3_000); // a frame of her sleeperScript at A's new hour
  const ra = await talkTo(ctx, a, DRALAS, { side: 0, firstTalk: true });
  await goodbye(a).catch(() => {});
  await a.waitFor(stageExpr(AWAKE, 1), STEP, `A: on A's own night Dralas's sleeper greeting did not write ${AWAKE} 1 (greeting INFO ${ra.info}${ra.adopted ? ', a conversation she opened' : ''})`);
  if (!ra.adopted && String(ra.info) !== INFO.awake) finding(`A's sleeper greeting was INFO ${ra.info}, not ${INFO.awake}`);
  const bDuring = await noGreeting(ctx, b, 10_000);
  if (bDuring) finding(`while A met the Sleeper on A's night, a ${bDuring} window opened on B in B's daylight`);
  assert.equal((await stageOf(b, AWAKE)) ?? null, null, "A's night woke the Sleeper for B");
  ctx.log(`ok 3: the night-only step passed for A (A1_SleepersAwake 1) and not for B, under one ${WORLD_HOUR}:00 sky`);

  // --- 4. the clock is A's for good: a relog keeps it.
  a = await relogFresh(ctx, a, 'night-a', boot);
  await settles(ctx, a, NIGHT, WORLD_HOUR, "A's relog");
  assert.equal(await stageOf(a, AWAKE), 1, 'A came back without A1_SleepersAwake 1');
  ctx.log(`ok 4: A came back at ${NIGHT}:00 under the ${WORLD_HOUR}:00 sky, A1_SleepersAwake kept`);

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  assert.equal(found.size, 0, `FINDINGS (${found.size}):\n - ${[...found].join('\n - ')}`);
  ctx.log("PASS: A's wait brought A's night for A's quest and nobody's sky moved; B stayed in the day; A's clock survived the relog");
}
