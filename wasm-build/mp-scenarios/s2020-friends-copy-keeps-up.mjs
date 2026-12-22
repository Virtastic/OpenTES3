// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2020: A FRIEND WHO RUNS, JUMPS OR WEARS HEAVY ARMOUR IS SEEN DOING IT (OT3-1063 findings 456, 571 and 577; OT3-1862,
// OT3-1944, OT3-2047). Three fixes that had host tests only: a copy moved with its own body's stats, so a friend faster
// than 1.25x that ran away from it and was teleported at every 256 u; one in more than 150 of armour could not walk at
// all; a trained friend's leap was a hop.
//   1. A, Athletics 100 and Speed +20, runs there, back and there again on open ground past B.
//   2. A, Acrobatics 75, jumps four times.
//   3. A puts on 166 of ebony and runs the same three legs.
// Judged on B: the engine's own drift line (drift.lua: 5 samples a second of how far the copy is from the newest pose,
// published every 10 s) never comes near the 256 u at which a copy is teleported, and the copy's jump is a leap. Each
// leg has its control on A: it really ran that fast, jumped that high, wore that much.
// The ground: s2020plan.test.ts (Morrowind.esm: 2400 u without a step over 14 u or anything within 500 u).
// RETAIL DATA + managed peer + TEST_HOOKS. About 6 minutes. Unrun at commit time.
import assert from 'node:assert/strict';
import { setStat } from './_contract.mjs';
import { snapTo } from './_dayone.mjs';
import { poseOf } from './_journey.mjs';
import { BOOT, RETAIL } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const FROM = { x: -39936, y: -47872 }, TO = { x: -39056, y: -45747 }, WATCH = { x: -39727, y: -46714 }; // cell -5,-6
const DROP_Z = 400; // snapto: lands on the ground
export const HASTE = 'daedric speed', HASTE_S = 90; // Fortify Speed 20 on oneself
export const EBONY = [['ebony_closed_helm', 0], ['ebony_cuirass', 1], ['ebony_greaves', 2], ['ebony_bracer_left', 5], ['ebony_bracer_right', 6], ['ebony_boots', 7]];
export const STRENGTH = 50; // carries 250
const RUN_MS = 5_000, LEGS = 3;
const FAST_U = 1700; // of A in RUN_MS: 340 u/s; a copy without finding 456 does 315 at the most
const LADEN_U = 900;
export const APART_U = 225; // the copy is teleported at 256
const LEAP_U = 130, HOP_U = 110; // A's own rise at least; the copy's (a copy without finding 577 rises 67)

/** The largest gap of the published drift lines, or -1 without one: "p50=.. p95=.. max=.. n=.. delayMs=.. .." */
export const widest = (lines) => Math.max(-1, ...lines.map((l) => /\bmax=(\d+) n=([1-9]\d*)\b/.exec(l)).filter(Boolean).map((m) => Number(m[1])));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('pace-a', '', BOOT), b = await ctx.launchClient('pace-b', '', BOOT);
  for (const c of [a, b]) {
    await c.dismissTour().catch(() => {});
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name}: settled`);
  }
  const id = String(await a.eval('window.omw.state.playerId'));
  const copy = async () => JSON.parse(await b.eval('window.omw.state.puppets||"{}"'))[id] ?? null;
  await snapTo(ctx, b, { ...WATCH, z: DROP_Z }, { within: 200, what: 'the watcher\'s place' });
  await snapTo(ctx, a, { ...FROM, z: DROP_Z }, { within: 200, what: 'the start of the run' });
  for (const until = Date.now() + 60_000; ; await ctx.sleep(500)) {
    const q = await copy(), p = await poseOf(a);
    if (q && Math.hypot(q.x - p.x, q.y - p.y) < 60) break;
    assert.ok(Date.now() < until, `B never saw A arrive (copy ${JSON.stringify(q && { x: q.x, y: q.y })}, A ${JSON.stringify({ x: p.x, y: p.y })})`);
  }
  await setStat(ctx, a, 'skill', 'athletics', 100, 'a trained runner');
  await setStat(ctx, a, 'skill', 'acrobatics', 75, 'a trained jumper');

  /** The drift lines B publishes in `ms`, each once. */
  const drift = async (ms) => {
    const seen = []; let last = String(await b.eval('window.omw.state.puppetDrift||""'));
    for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(500)) {
      const now = String(await b.eval('window.omw.state.puppetDrift||""'));
      if (now !== last) { seen.push(now); last = now; }
    }
    return seen;
  };
  /** Three legs between FROM and TO; how far A got in each, and the widest gap on B's screen. */
  const race = async (what, atLeast) => {
    await ctx.sleep(22_000); // two windows: the lines from here on are of the run
    const lines = drift(LEGS * (RUN_MS + 2_500) + 24_000), went = [];
    for (let i = 0; i < LEGS; i++) {
      const p = await poseOf(a), to = i % 2 ? FROM : TO;
      await a.cmd(`face:${to.x},${to.y},${Math.round(p.z + 100)}`);
      await ctx.sleep(400);
      await a.cmd(`walk:0,1,${RUN_MS}:run`);
      await ctx.sleep(RUN_MS + 1_600);
      const q = await poseOf(a);
      went.push(Math.round(Math.hypot(q.x - p.x, q.y - p.y)));
    }
    const got = await lines, wide = widest(got);
    ctx.log(`${what}: A ran ${went.join(', ')} u; B's drift lines: ${got.join(' / ') || 'none'}`);
    assert.ok(Math.min(...went) >= atLeast, `SETUP: ${what}: A ran only ${went.join(', ')} u in ${RUN_MS / 1000} s, under ${atLeast}`);
    assert.ok(wide >= 0, `${what}: B published no drift line, so nothing was measured`);
    assert.ok(wide < APART_U, `${what}: A's copy fell ${wide} u behind on B's screen (it is teleported at 256)`);
  };

  // --- 1. fast.
  await a.cmd(`selfcast:${HASTE}`);
  await a.waitFor(`window.omw.state.selfCast === ${JSON.stringify(`cast:${HASTE}`)}`, 15_000, `A is under ${HASTE}`);
  await race('fast (456)', FAST_U);

  // --- 2. high.
  const rises = { a: 0, copy: 0 };
  for (let i = 0; i < 4; i++) {
    const a0 = (await poseOf(a)).z, c0 = (await copy()).z;
    await a.cmd('jump');
    for (const until = Date.now() + 2_600; Date.now() < until; await ctx.sleep(60)) {
      rises.a = Math.max(rises.a, (await poseOf(a)).z - a0);
      rises.copy = Math.max(rises.copy, (await copy()).z - c0);
    }
  }
  ctx.log(`high (577): A rose ${Math.round(rises.a)} u, the copy ${Math.round(rises.copy)}`);
  assert.ok(rises.a >= LEAP_U, `SETUP: A rose only ${Math.round(rises.a)} u`);
  assert.ok(rises.copy >= HOP_U, `A leapt ${Math.round(rises.a)} u and the copy on B's screen hopped ${Math.round(rises.copy)}`);

  // --- 3. heavy. The server takes +10 at once, then +5 every 11 s (_heart.mjs).
  await a.eval('window.omw.state.attrOf = ""; 1');
  await a.cmd('attrof:strength');
  await a.waitFor('/^[0-9.]+\\//.test(String(window.omw.state.attrOf||""))', 10_000, 'attrof strength');
  for (let s = parseFloat(await a.eval('window.omw.state.attrOf')), by = 10; s < STRENGTH; by = 5) {
    s = Math.min(STRENGTH, s + by);
    await a.cmd(`setattr:strength:${s}`);
    if (s < STRENGTH) await ctx.sleep(11_000);
  }
  for (const [item, slot] of EBONY) { await a.cmd(`equip:${item}:${slot}`); await ctx.sleep(300); }
  for (const until = Date.now() + 60_000; ; await ctx.sleep(500)) {
    const worn = (await copy())?.eq ?? [], lacks = EBONY.map(([i]) => i).filter((i) => !worn.some((w) => String(w).toLowerCase() === i));
    if (!lacks.length) break;
    assert.ok(Date.now() < until, `A's copy on B's screen does not wear ${lacks.join(', ')}`);
  }
  await race('heavy (571)', LADEN_U);

  const errs = [...a.luaErrors(), ...b.luaErrors()];
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: a friend's copy keeps up with a fast one, leaps with a trained one and walks in heavy armour");
}
