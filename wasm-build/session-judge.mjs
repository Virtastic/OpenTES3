// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Did an hour of play get slower or fuller (s1921, OT3-1980)? Pure: the samples in, the verdict out.
// The run walks one route over and over, so each stop is compared with ITSELF: an early lap against
// the last ones, at a like number of draws. A busier place is not a slower game.
export const LIMITS = {
  slower: 1.25,      // late / early engine ms per frame at one stop. Live, 10 of 11 long sessions read 0.79-1.15
  slowerMs: 1.5,     // ... and at least this many ms: 1.0 -> 1.3 ms is noise
  drawsApart: 0.2,   // laps whose draws differ by more than this are not the same picture
  memGrowth: 0.15,   // the last laps' lowest JS heap and allocator use over the early lap's
  memGrowthMb: 60,
};
const median = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const low = (xs) => { const s = xs.filter((x) => Number.isFinite(x) && x > 0); return s.length ? Math.min(...s) : NaN; };

/** One row per visit from its samples ({ frameMs, draws, fps, jsMb, usedMb, phase }). */
export function visitRow(lap, stop, min, samples) {
  const phase = {};
  for (const k of Object.keys(samples.find((s) => s.phase)?.phase ?? {})) phase[k] = +median(samples.map((s) => s.phase?.[k])).toFixed(2);
  return { lap, stop, min, n: samples.length, frameMs: median(samples.map((s) => s.frameMs)), draws: median(samples.map((s) => s.draws)),
    fps: median(samples.map((s) => s.fps)), jsMb: low(samples.map((s) => s.jsMb)), usedMb: low(samples.map((s) => s.usedMb)), phase };
}

/** The verdict. Lap 1 is loading and shader work, so lap 2 is "early"; the last two laps are "late". */
export function judge(visits, limits = LIMITS) {
  const laps = Math.max(0, ...visits.map((v) => v.lap));
  const failures = [], stops = [];
  if (laps < 4) return { pass: false, laps, stops, failures: [`only ${laps} laps: too short to compare early with late`] };
  const late = visits.filter((v) => v.lap >= laps - 1), early = visits.filter((v) => v.lap === 2);
  for (const e of early) {
    const l = late.filter((v) => v.stop === e.stop && v.frameMs > 0 && e.frameMs > 0 && Math.abs(v.draws - e.draws) <= limits.drawsApart * e.draws);
    if (!l.length) { stops.push({ stop: e.stop, compared: false }); continue; }
    const lateMs = median(l.map((v) => v.frameMs)), ratio = lateMs / e.frameMs;
    const grew = Object.fromEntries(Object.keys(e.phase).map((k) => [k, +(median(l.map((v) => v.phase[k])) - e.phase[k]).toFixed(2)])
      .filter(([, d]) => d >= 0.5).sort((a, b) => b[1] - a[1]));
    stops.push({ stop: e.stop, compared: true, earlyMs: e.frameMs, lateMs, ratio: +ratio.toFixed(2), grew });
    if (ratio > limits.slower && lateMs - e.frameMs > limits.slowerMs) {
      failures.push(`${e.stop}: ${e.frameMs.toFixed(1)} -> ${lateMs.toFixed(1)} ms a frame (x${ratio.toFixed(2)}); grew: ${JSON.stringify(grew)}`);
    }
  }
  const compared = stops.filter((s) => s.compared).length;
  if (compared < Math.ceil(early.length / 2) || !compared) failures.push(`only ${compared} of ${early.length} stops could be compared`);
  const memory = {};
  for (const k of ['jsMb', 'usedMb']) {
    const a = low(early.map((v) => v[k])), b = low(late.map((v) => v[k]));
    memory[k] = { early: a, late: b };
    if (b - a > limits.memGrowthMb && b > a * (1 + limits.memGrowth)) failures.push(`${k}: ${a} -> ${b} MB`);
  }
  if (!Number.isFinite(memory.jsMb.early) && !Number.isFinite(memory.usedMb.early)) failures.push('no memory reading at all');
  return { pass: failures.length === 0, laps, stops, memory, failures };
}
