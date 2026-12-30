// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1611 (OT3-1693): FRIENDS IN ONE STORM SEE THE SAME LIGHTNING.
// Each engine threw its own dice, so two players side by side in one thunderstorm saw and heard different strikes.
// mwmp/sharedlightning.hpp takes the die from the region, the weather and the quarter second on the server's clock; a
// test engine says every strike as `[sky] strike step=<n> dist=<0..3> wall=<ms> region=<name>`.
// Asserted:
//   0. GUARD: at least one client says a strike in the window, else the engine has no shared lightning.
//   1. Both clients, in one region (Seyda Neen, Bitter Coast), are put into a Thunderstorm by ChangeWeather, each their own sky
//      (the `weather:5` command is only heard from the region's weather holder: 28 December, no storm and no strike) and listened to for S1611_SAMPLE_S (120 s: in 60 s there is no strike at all once in 55 runs).
//   2. Every strike one client has inside the window both observed, the other has too: same step, same distance, same
//      region, and no more than APART_MS later on the wall clock (one computer runs both browsers).
//   3. The rate on each client is in the vanilla range (STRIKES_MIN..STRIKES_MAX per minute at full
//      storm: thunderChance = Thunder Frequency * 10 / 60 per second, 0.4 in Morrowind.ini).
//   4. No Lua error on either client.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: both skies finish the transition within S1611_SETTLE_S;
// Debug::Info lines reach the page console (c.logMatches), as the [gpu] lines do.
// RETAIL DATA + managed peer + TEST_HOOKS engine. Unrun at commit time (node --check only).
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 HARNESS_LANES=1 \
//     SCENARIOS="s1611" LOG=<file> bash ci/jenkins/run-harness.sh
import { seydaPair } from './_phase.mjs';
import { findings, skipped } from './_trib.mjs';
import { draftMissing } from './_draft.mjs';
import { forceWeather } from './_fixedpose.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;

export const THUNDERSTORM = 5;
const REGION = 'Bitter Coast Region';
export const STRIKE_RE = /\[sky\] strike step=(\d+) dist=(\d) wall=(\d+) region=(.+?)\s*$/;
export const APART_MS = 1000; // a quarter second of clock error, and a frame of a slow harness
export const STRIKES_MIN = 1;
export const STRIKES_MAX = 12;
const SAMPLE_S = Number(process.env.S1611_SAMPLE_S ?? 120);
const SETTLE_S = Number(process.env.S1611_SETTLE_S ?? 45);

/** Parses strike lines into { bucket, dist, wall, region }, in log order. */
export function strikesOf(lines) {
  const out = [];
  for (const l of lines) {
    const m = STRIKE_RE.exec(String(l));
    if (m) out.push({ bucket: Number(m[1]), dist: Number(m[2]), wall: Number(m[3]), region: m[4] });
  }
  return out;
}

/**
 * Compares two clients' strikes over the buckets both observed (the overlap of their first..last).
 * Returns { overlap: [lo, hi] | null, missing: [{ side, strike }], regions: boolean }.
 */
export function matchStrikes(sa, sb) {
  const regions = new Set([...sa, ...sb].map((s) => s.region)).size <= 1;
  if (!sa.length || !sb.length) return { overlap: null, missing: [], regions };
  const lo = Math.max(sa[0].bucket, sb[0].bucket), hi = Math.min(sa.at(-1).bucket, sb.at(-1).bucket);
  const missing = [];
  const check = (side, mine, theirs) => {
    for (const s of mine) {
      if (s.bucket < lo || s.bucket > hi) continue;
      if (!theirs.some((t) => t.bucket === s.bucket && t.dist === s.dist && Math.abs(t.wall - s.wall) <= APART_MS)) missing.push({ side, strike: s });
    }
  };
  check('a', sa, sb);
  check('b', sb, sa);
  return { overlap: lo <= hi ? [lo, hi] : null, missing, regions };
}

/** Strikes per minute in the vanilla range. */
export const rateOk = (n, seconds) => {
  const perMin = (n * 60) / seconds;
  return perMin >= STRIKES_MIN && perMin <= STRIKES_MAX;
};

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (draftMissing(ctx, 'openmw/apps/openmw/mwworld/weather.cpp', 'sharedStrikes', 'the shared lightning (OT3-1693)')) return;
  const f = findings(ctx);
  const [a, b] = await seydaPair(ctx, ['sw-a', 'sw-b']);

  // --- 1. one storm, one region.
  for (const c of [a, b]) if (!(await forceWeather(ctx, c, [REGION], THUNDERSTORM)).length) throw new Error(`NOT JUDGED: ${c.name} has no thunderstorm`);
  ctx.log(`forced Thunderstorm on both; settling ${SETTLE_S} s`);
  await ctx.sleep(SETTLE_S * 1000);
  const fromA = a.logMatches(STRIKE_RE).length, fromB = b.logMatches(STRIKE_RE).length;
  await ctx.sleep(SAMPLE_S * 1000);
  const sa = strikesOf(a.logMatches(STRIKE_RE).slice(fromA)), sb = strikesOf(b.logMatches(STRIKE_RE).slice(fromB));
  ctx.log(`${a.name}: ${sa.length} strikes ${sa.map((s) => `${s.bucket}/${s.dist}`).join(' ')}`);
  ctx.log(`${b.name}: ${sb.length} strikes ${sb.map((s) => `${s.bucket}/${s.dist}`).join(' ')}`);

  // --- 0. the guard.
  if (!sa.length && !sb.length) throw new Error('no shared lightning in this build: no "[sky] strike" line on either client in the window');

  // --- 2. the same strikes.
  const m = matchStrikes(sa, sb);
  if (!m.regions) f.add('the two clients name different regions: not one storm');
  if (!m.overlap) f.add(`no overlapping strike window (${a.name} ${sa.length}, ${b.name} ${sb.length})`);
  for (const x of m.missing.slice(0, 5)) f.add(`${x.side === 'a' ? a.name : b.name}'s strike bucket=${x.strike.bucket} dist=${x.strike.dist} has none on the other of the same step and distance within ${APART_MS} ms`);
  if (m.missing.length > 5) f.add(`... ${m.missing.length - 5} more unmatched strikes`);

  // --- 3. the vanilla rate.
  for (const [c, s] of [[a, sa], [b, sb]]) {
    if (!rateOk(s.length, SAMPLE_S)) f.add(`${c.name}: ${s.length} strikes in ${SAMPLE_S} s, outside ${STRIKES_MIN}..${STRIKES_MAX}/min`);
  }

  // --- 4.
  for (const c of [a, b]) {
    const errs = c.luaErrors();
    if (errs.length) f.add(`${c.name}: Lua errors:\n${errs.join('\n')}`);
  }
  f.check('s1611 friends in one storm see the same lightning');
  ctx.log(`PASS: ${sa.length}/${sb.length} strikes, all the same on both`);
}
