// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s994 (OT3-978): THE FAR SHORE IS DRAWN SECONDS AFTER ARRIVAL. One retail client per tier
// (S994_TIERS, default high,mid; low's 8192 does not reach across the Seyda Neen bay by design)
// boots in Seyda Neen and stands still. From the moment the character is settled it reads, once a
// second for S994_WAIT_S (20) seconds, the live view distance (omw.state.viewDistance, OT3-212's
// controller), the controller's last decision (omw.state.viewDistanceWhy: "<why> <frame ms> c<ceiling>
// d<downs> u<ups>") and the engine's terrain view (globalThis.__omwTerrainStats: its view distance,
// chunks, rebuilds, chunk builds and their ms; quadtreeworld.cpp, OT3-978).
//
// Why: in s990 (17eabffd) the Bitter Coast trees and islands across the bay were drawn only on the
// first of 16 boots. The far shore sits in the last few thousand units of high's 16384, and the
// controller, reading the load-in's streamed-read stalls as frame cost, stepped the distance down in
// the first seconds after arrival and never climbed back: its 20-frame EMA made one 31 ms frame in
// twenty break the 6 s headroom hold (every boot after the first settled at p50 13-19 ms, p95 31,
// whatever the tier).
//
// Asserted, per tier:
//  * the engine publishes its terrain view (an engine without OT3-978 fails here: rebake);
//  * at the end of the wait the live view distance is the tier's ceiling, and the engine's terrain
//    view distance is at least that (it is the camera's over cos(fov/2));
//  * UNLESS the controller lowered it on frames really over its 20 ms target (viewDistanceWhy names
//    a frame estimate over 20 ms): then this box cannot hold the ceiling at 50 fps, which is a
//    capacity verdict, not this bug; it fails all the same (the far shore is not drawn) with that
//    reason, and S994_CAPACITY_OK=1 lets it pass with the reason logged.
// Logged: the first second the distance stood at the ceiling, and a PNG west across the bay
// (harness-out/s994/<tier>-coast.png) for the eye. NOT asserted: what the PNG shows.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's994');
export const bootTimeoutMs = 420_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const TIERS = (process.env.S994_TIERS || 'high,mid').split(',').map((t) => t.trim()).filter(Boolean);
const WAIT_S = Number(process.env.S994_WAIT_S || 20);
const CEILING = { low: 8192, mid: 12288, high: 16384 }; // play/index.html TIER.vd
const TARGET_MS = 20; // viewdistctl.lua M.TARGET (1/50 s)

// "down 23.4ms c16384 d1 u0" -> { why, frameMs, ceiling, downs, ups }
export function parseWhy(s) {
  const m = /^(\S+) ([0-9.]+)ms c(\d+) d(\d+) u(\d+)$/.exec(String(s || '').trim());
  return m ? { why: m[1], frameMs: Number(m[2]), ceiling: Number(m[3]), downs: Number(m[4]), ups: Number(m[5]) } : null;
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  mkdirSync(OUT, { recursive: true });
  for (const tier of TIERS) {
    const ceiling = CEILING[tier];
    assert.ok(ceiling, `unknown tier ${tier}`);
    const c = await ctx.launchClient(`far-${tier}`, `&tier=${tier}`, BOOT);
    await c.dismissTour();
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
    const read = async () => JSON.parse(await c.eval(`JSON.stringify({
      vd: Number(window.omw.state.viewDistance || 0),
      why: String(window.omw.state.viewDistanceWhy || ''),
      terrain: window.__omwTerrainStats || null })`));
    let firstAtCeiling = null;
    let last = null;
    const lowered = [];
    for (let s = 0; s <= WAIT_S; s++) {
      last = await read();
      const w = parseWhy(last.why);
      if (w && (w.why === 'down' || w.why === 'up-undone') && !lowered.some((x) => x.why === last.why)) lowered.push({ at: s, why: last.why, ...w });
      if (last.vd >= ceiling && firstAtCeiling === null) firstAtCeiling = s;
      if (last.vd < ceiling) firstAtCeiling = null; // the first second of the final run at the ceiling
      if (s < WAIT_S) await ctx.sleep(1000);
    }
    const t = last.terrain;
    ctx.log(`${tier}: view distance ${last.vd} (ceiling ${ceiling}), at the ceiling from ${firstAtCeiling === null ? 'never' : `${firstAtCeiling} s`}; controller "${last.why}"; terrain ${t ? `vd ${t.viewDistance}, ${t.entries} chunks, ${t.rebuilds} rebuilds, ${t.builds} builds in ${t.buildMs} ms` : 'not published'}`);
    for (const l of lowered) ctx.log(`${tier}:   lowered at +${l.at} s: "${l.why}"`);

    const pose = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
    if (pose) {
      await c.eval(`window.omw.send('face:${Math.round(pose.x - 9000)},${Math.round(pose.y + 1500)},${Math.round(pose.z + 100)}'); 1`);
      await ctx.sleep(3000);
      const path = join(OUT, `${tier}-coast.png`);
      await c.frameStats(undefined, path).catch(() => null);
      ctx.log(`${tier}: west across the bay -> ${path}`);
    }
    await c.close?.();

    assert.ok(t, `${tier}: the engine published no terrain view (globalThis.__omwTerrainStats): an engine without OT3-978, rebake`);
    if (last.vd < ceiling) {
      const w = parseWhy(last.why);
      const capacity = lowered.length > 0 && lowered.every((l) => l.frameMs > TARGET_MS);
      const msg = `${tier}: the far shore is not drawn ${WAIT_S} s after arrival: view distance ${last.vd} under the ceiling ${ceiling} ("${last.why}")`;
      if (capacity && process.env.S994_CAPACITY_OK === '1') {
        ctx.log(`${msg} -- every step down was on frames over ${TARGET_MS} ms (${lowered.map((l) => l.frameMs).join(', ')}): this box cannot hold the ceiling at 50 fps; passing (S994_CAPACITY_OK=1)`);
        continue;
      }
      assert.fail(capacity
        ? `${msg}; every step down was on frames over ${TARGET_MS} ms: a capacity verdict (S994_CAPACITY_OK=1 to accept)`
        : `${msg}; lowered on frames under target or never judged (${w ? `${w.frameMs} ms` : 'no estimate'}): the controller held it down`);
    }
    assert.ok(t.viewDistance >= ceiling, `${tier}: the engine's terrain view distance ${t.viewDistance} is under the live ${last.vd}`);
  }
}
