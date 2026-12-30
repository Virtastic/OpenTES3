// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Is there a light in a film (film.mjs), at one place of its pictures and after its zero? For the flash of a spell, whose picture nobody else can count: the engine
// draws it and tells nobody. A page of the harness reads the pictures (there is no JPEG reader here) when the film is over, so nothing is slowed down while it runs.
// The place is cut into CELLS x CELLS squares; a square is lit when its strongest colour is RISE above what it was before the zero. Strongest colour, not brightness:
// a violet or blue flash is dark to the eye's scale. Everything but gridsOf is pure and pinned by server/test/filmlight.test.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CELLS = 24, RISE = 30, LEAST = 0.08, QUIET_LEAST = 3;
/** Half of the view's height at distance 1: 60 degrees from top to bottom on every screen. */
const HALF = Math.tan(Math.PI / 6);

/** The part of the picture round its middle that shows `halfW` x `halfH` units to each side of a thing `dist` away, as fractions of the picture. */
export function boxAt(dist, halfW, halfH, aspect) {
  const h = Math.min(0.5, halfH / (dist * HALF) / 2), w = Math.min(0.5, halfW / (dist * HALF * aspect) / 2);
  return { x: 0.5 - w, y: 0.5 - h, w: 2 * w, h: 2 * h };
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1]; };

/** Can this film be trusted for its first `untilMs`? null, or why not: too few pictures before the zero, or a hole longer than `gapMs` in which a flash could have come and gone. */
export function blindOf(frames, { untilMs = 2_000, gapMs = 300 } = {}) {
  const quiet = frames.filter((f) => f.ms < 0), t = [quiet.at(-1)?.ms, ...frames.filter((f) => f.ms >= 0).map((f) => f.ms)];
  if (quiet.length < QUIET_LEAST) return `${quiet.length} pictures before the zero`;
  for (let i = 0; i < t.length; i++) {
    const to = t[i + 1] ?? Infinity;
    if (t[i] >= untilMs) break;
    if (to - t[i] > gapMs) return to === Infinity ? `no picture after ${t[i]} ms` : `no picture from ${t[i]} to ${to} ms`;
  }
  return null;
}

/** frames: [{ ms, grid: [CELLS x CELLS numbers, 0 to 255] }] in the order of time. -> { peak, noise, quiet, fromMs, forMs, at, white, series }:
 *  peak, noise = the largest share of lit squares after and before the zero; fromMs, forMs = when it was lit, and for how long; at = the brightest picture's ms;
 *  white = the share of squares with nothing left to add (250 and more) in it, what it had before the zero taken off. null without QUIET_LEAST pictures before the zero.
 *  `under`: the series of a film of the same thing without what is looked for (the same cast at nobody, the same bolt flying on). What the place showed there within SLACK_MS of the same moment is taken off each picture. */
export const SLACK_MS = 250;
export function lightOf(frames, { untilMs = 3_500, rise = RISE, least = LEAST, under = null } = {}) {
  const before = frames.filter((f) => f.ms < 0), after = frames.filter((f) => f.ms >= 0 && f.ms <= untilMs);
  if (before.length < QUIET_LEAST || !after.length) return null;
  const n = before[0].grid.length, base = Array.from({ length: n }, (_, i) => median(before.map((f) => f.grid[i])));
  const share = (f) => f.grid.reduce((a, v, i) => a + (v > base[i] + rise ? 1 : 0), 0) / n;
  const noise = Math.max(...before.map(share)), series = after.map((f) => [f.ms, Math.max(0, share(f) - (under ? there(under, f.ms) : 0))]);
  const best = series.reduce((a, b) => (b[1] > a[1] ? b : a)), on = series.filter((s) => s[1] >= Math.max(least, 2 * noise));
  const whites = (g) => g.filter((v) => v >= 250).length / n, top = after.find((f) => f.ms === best[0]);
  return { peak: best[1], noise, quiet: before.length, at: best[0], fromMs: on[0]?.[0] ?? null, forMs: on.length ? on.at(-1)[0] - on[0][0] : 0,
    lit: on.length, white: Math.max(0, whites(top.grid) - whites(base)), series };
}
/** The most a control showed round the moment `ms`; its nearest picture always counts. */
function there(series, ms) {
  const near = series.reduce((a, b) => (Math.abs(b[0] - ms) < Math.abs(a[0] - ms) ? b : a));
  return Math.max(near[1], ...series.filter((s) => Math.abs(s[0] - ms) <= SLACK_MS).map((s) => s[1]));
}
/** What a control still shows `ms` after its brightest moment: a bolt that has flown on leaves nothing. */
export const leftOf = (l, ms = 600) => Math.max(0, ...l.series.filter((s) => s[0] > l.at + ms).map((s) => s[1]));
/** Is it a light? Two pictures at least, and well above what the same place shows without one (`control`: the peak of the film in which nothing may shine). */
export const isLit = (l, control = 0) => !!l && l.lit >= 2 && l.peak >= Math.max(LEAST, 2 * l.noise, 2 * control);
/** Can a light be told from what happens there anyway? */
export const canTell = (control) => 2 * control < 0.6;
export const sayLight = (l) => (l ? `${Math.round(l.peak * 100)} % of the place at ${l.at} ms${l.fromMs === null ? '' : ` (from ${l.fromMs} ms on, for ${l.forMs} ms)`}, before it ${Math.round(l.noise * 100)} %` : 'no pictures before the zero');

/** For each blow: was it one, was there a light. -> { blows, misses, bare (a blow without a light), empty (a light without a blow) } */
export function dice(swings) {
  const of = (struck, lit) => swings.filter((s) => s.struck === struck && s.lit === lit).length;
  return { blows: of(true, true) + of(true, false), misses: of(false, true) + of(false, false), bare: of(true, false), empty: of(false, true) };
}

/** How lively the liveliest squares are (a mouth in a face): the mean step from one picture to the next in the LIVE liveliest squares, in the best `windowMs` of the film; `rows` = [from, to], the part of the place from top (0) to bottom (1). null with under four pictures there. */
export const LIVE = 12;
export function stirOf(frames, windowMs = 2_000, [top, bottom] = [0, 1]) {
  const inside = (k) => { const y = Math.floor(k / CELLS) / CELLS; return y >= top && y < bottom; };
  const steps = frames.slice(1).map((f, i) => ({ ms: f.ms, d: f.grid.map((v, k) => Math.abs(v - frames[i].grid[k])).filter((_, k) => inside(k)) }));
  let best = null;
  for (const s of steps) {
    const w = steps.filter((t) => t.ms >= s.ms && t.ms < s.ms + windowMs);
    if (w.length < 4 || w.at(-1).ms - s.ms < windowMs * 0.6) continue;
    const by = s.d.map((_, k) => w.reduce((a, t) => a + t.d[k], 0) / w.length).sort((a, b) => b - a).slice(0, LIVE);
    best = Math.max(best ?? 0, by.reduce((a, b) => a + b, 0) / by.length);
  }
  return best;
}

/** Reads the squares of `region` (fractions) in every picture of `film` (what film.mjs answers), on page `c`. */
export async function gridsOf(c, dir, film, region) {
  const out = [];
  for (let i = 0; i < film.frames.length; i += 6) {
    const part = film.frames.slice(i, i + 6), data = part.map((f) => readFileSync(join(dir, f.file)).toString('base64'));
    const text = await c.evalAsync(`(async () => {
      const r = ${JSON.stringify(region)}, n = ${CELLS}, all = [];
      for (const b of ${JSON.stringify(data)}) {
        const img = new Image(); img.src = 'data:image/jpeg;base64,' + b; await img.decode();
        const w = Math.max(n, Math.round(img.width * r.w)), h = Math.max(n, Math.round(img.height * r.h));
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, Math.round(img.width * r.x), Math.round(img.height * r.y), w, h, 0, 0, w, h);
        const d = g.getImageData(0, 0, w, h).data, sum = new Float64Array(n * n * 3), num = new Uint32Array(n * n);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const k = Math.floor(y * n / h) * n + Math.floor(x * n / w), p = (y * w + x) * 4;
          num[k]++; for (let q = 0; q < 3; q++) sum[k * 3 + q] += d[p + q];
        }
        all.push(Array.from(num, (m, k) => Math.round(Math.max(sum[k * 3], sum[k * 3 + 1], sum[k * 3 + 2]) / m)));
      }
      return JSON.stringify(all);
    })()`).catch((e) => { throw new Error(`the pictures of ${film.name} were not read: ${String(e?.message ?? e).slice(-200)}`); }); // the message holds the whole question, megabytes
    const got = JSON.parse(text);
    part.forEach((f, k) => out.push({ ms: f.ms, grid: got[k] }));
  }
  return out;
}
