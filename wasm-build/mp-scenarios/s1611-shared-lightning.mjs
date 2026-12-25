// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1611 (OT3-1693, OT3-1065 SW1): FRIENDS IN ONE STORM SEE THE SAME LIGHTNING.
// Before SW1, Weather::calculateThunder rolled each client's own world prng, so two players side by
// side in one thunderstorm saw and heard different strikes. sw1-lightning.diff rolls once per
// quarter-second bucket of the shared sky clock from a hash of (region, weather, bucket), and logs
// every strike as `[sky] sw1 strike bucket=<n> dist=<0..3> region=<seed>`.
// Asserted:
//   0. GUARD: neither client logs a single strike line in the window: FAIL 'SW1 not in this build'
//      (an engine without sw1-lightning.diff logs nothing; the scenario cannot prove anything there).
//   1. Both clients, in one region (Seyda Neen, Bitter Coast), forced into a Thunderstorm with the
//      `weather:5` test command (player.lua -> mpTestWeather), log strikes for S1611_SAMPLE_S (60 s).
//   2. Every strike one client logs inside the window both observed has a strike on the other within
//      one bucket (+/-1, 0.25 s) with the same distance, and both name the same region seed.
//   3. The rate on each client is in the vanilla range (STRIKES_MIN..STRIKES_MAX per minute at full
//      storm: thunderChance = Thunder Frequency * 10 / 60 per second, 0.4 in Morrowind.ini).
//   4. No Lua error on either client.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: both skies finish the transition within S1611_SETTLE_S;
// Debug::Info lines reach the page console (c.logMatches), as the [gpu] lines do.
// RETAIL DATA + managed peer + TEST_HOOKS engine WITH sw1-lightning.diff applied (rebake) and the
// peer rebuilt. Unrun at commit time (node --check and the plan test only).
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 HARNESS_LANES=1 \
//     SCENARIOS="s1611" LOG=<file> bash ci/jenkins/run-harness.sh
import { seydaPair } from './_phase.mjs';
import { findings, skipped } from './_trib.mjs';
import { draftMissing } from './_draft.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;

export const THUNDERSTORM = 5;
export const STRIKE_RE = /\[sky\] sw1 strike bucket=(\d+) dist=(\d) region=(\d+)/;
export const STRIKES_MIN = 1;
export const STRIKES_MAX = 12;
const SAMPLE_S = Number(process.env.S1611_SAMPLE_S ?? 60);
const SETTLE_S = Number(process.env.S1611_SETTLE_S ?? 45);

/** Parses strike lines into { bucket, dist, region }, in log order. */
export function strikesOf(lines) {
  const out = [];
  for (const l of lines) {
    const m = STRIKE_RE.exec(String(l));
    if (m) out.push({ bucket: Number(m[1]), dist: Number(m[2]), region: m[3] });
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
      if (!theirs.some((t) => Math.abs(t.bucket - s.bucket) <= 1 && t.dist === s.dist)) missing.push({ side, strike: s });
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
  if (draftMissing(ctx, 'openmw/apps/openmw/mwworld/weather.cpp', 'sw1 strike', 'SW1, the shared lightning (OT3-1693, sw1-lightning.diff),')) return;
  const f = findings(ctx);
  const [a, b] = await seydaPair(ctx, ['sw-a', 'sw-b']);

  // --- 1. one storm, one region.
  for (const c of [a, b]) await c.cmd(`weather:${THUNDERSTORM}`);
  ctx.log(`forced Thunderstorm on both; settling ${SETTLE_S} s`);
  await ctx.sleep(SETTLE_S * 1000);
  const fromA = a.logMatches(STRIKE_RE).length, fromB = b.logMatches(STRIKE_RE).length;
  await ctx.sleep(SAMPLE_S * 1000);
  const sa = strikesOf(a.logMatches(STRIKE_RE).slice(fromA)), sb = strikesOf(b.logMatches(STRIKE_RE).slice(fromB));
  ctx.log(`${a.name}: ${sa.length} strikes ${sa.map((s) => `${s.bucket}/${s.dist}`).join(' ')}`);
  ctx.log(`${b.name}: ${sb.length} strikes ${sb.map((s) => `${s.bucket}/${s.dist}`).join(' ')}`);

  // --- 0. the guard.
  if (!sa.length && !sb.length) throw new Error('SW1 not in this build: no "[sky] sw1 strike" line on either client in the window');

  // --- 2. the same strikes.
  const m = matchStrikes(sa, sb);
  if (!m.regions) f.add('the two clients name different region seeds: not one storm');
  if (!m.overlap) f.add(`no overlapping strike window (${a.name} ${sa.length}, ${b.name} ${sb.length})`);
  for (const x of m.missing.slice(0, 5)) f.add(`${x.side === 'a' ? a.name : b.name}'s strike bucket=${x.strike.bucket} dist=${x.strike.dist} has no match within one bucket on the other`);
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
  ctx.log(`PASS: ${sa.length}/${sb.length} strikes, all matched within one bucket`);
}
