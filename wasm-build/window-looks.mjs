// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1245: the pictures of Mournhold's lit windows and what is judged of them (s2467); pinned by server/test/s2467plan.test.ts.
// Mournhold's streets are an interior with a sky: their windows are lit by Objects, not by ObjectPaging, which s2009 shows.

export const CELL = 'Mournhold, Godsreach', REGION = 'Mournhold Region', NEAR_BY = 'ordinator_mournhold';
/** In this order the clock is only ever rested forward. `sky`: how much of the picture may be one colour. */
export const HOURS = [{ name: 'noon', hour: 12 }, { name: 'dusk', hour: 19.3 }, { name: 'evening', hour: 23 }, { name: 'late', hour: 2 }];
/** z: where the drop to the ground begins. */
export const VIEWS = [
  { name: 'street', x: -1520, y: 1973, z: 317, yaw: 150, pitch: -6, what: 'a street of Godsreach: at 23:00 the windows of three houses, at 2:00 those of Velas Manor alone, farther off' },
  { name: 'wall', x: 2371, y: -2211, z: 1163, yaw: 315, pitch: 12, what: 'from the city wall over the quarter: at 23:00 the Winged Guar, the manors and the museum, at 2:00 Velas Manor alone' },
];
export const FRAMES = 5, ALIKE = 0.0002, PART = 0.15, WEAK = 16, STRONG = 48, DAY = 0.005, LINE = 'web window light = true';
export const queryOf = (on) => `&tier=high&windowlight=${on ? 1 : 0}`;
export const shotName = (view, hour, on, i) => `${view}-${hour}-${on ? 'on' : 'off'}${i ? `-${i + 1}` : ''}.png`;

/** The share of the picture that is warmer and brighter in every `on` picture than in any `off` one: what burns stands still, who walks past does not,
 *  and a flickering flame is seldom brighter in all. `rise`: by how much in red. `where`, a grid of window-view.mjs: only there. Without the sky
 *  (solid), for the clouds of two boots stand elsewhere, and white where blue was is warmer too; or at the lit windows alone (panes). */
export function warmShare(off, on, { rise: least = WEAK, where = null } = {}) {
  const { width, height } = off[0], n = width * height;
  if ([...off, ...on].some((p) => p.width !== width || p.height !== height)) throw new Error('pictures of different size');
  let warm = 0;
  for (let q = 0; q < n; q++) {
    if (where && !where.cells[Math.floor((Math.floor(q / width) * where.height) / height) * where.width + Math.floor(((q % width) * where.width) / width)]) continue;
    const i = 4 * q;
    const rise = [0, 1, 2].map((k) => Math.min(...on.map((p) => p.data[i + k])) - Math.max(...off.map((p) => p.data[i + k])));
    if (rise[0] >= least && rise[0] >= rise[1] && rise[1] >= rise[2]) warm++;
  }
  return warm / n;
}

/** What is wrong: rows [{ view, name (of the hour), lit, glass (window-view.mjs burning() at the clock's hour), share (warmShare from WEAK on, at the
 *  windows alone) and strong (from STRONG on, all but the sky) }]. Who stands still through all frames of one boot and stood elsewhere in the other is
 *  brighter too: so whether a lamp burns is asked at the glass, and by day the rest may differ by DAY, a handful of people. The leading between the panes stays dark and a far lamp is weak, so a PART of the glass has to be seen. Bloom lights the wall
 *  round a pane by some 35, on three times the glass: so what else shines is asked of STRONG alone. */
export function judge(rows) {
  const bad = [], pc = (x) => `${(100 * x).toFixed(3)}%`;
  for (const v of VIEWS) {
    const at = Object.fromEntries(rows.filter((r) => r.view === v.name).map((r) => [r.name, r]));
    for (const { name } of HOURS) {
      const r = at[name];
      if (!r || !Number.isFinite(r.share) || !Number.isFinite(r.strong)) bad.push(`${v.name} ${name}: no pair`);
      else if (!r.lit && r.share > ALIKE) bad.push(`${v.name} ${name}: no lamp burns, yet ${pc(r.share)} of the picture is brighter at the windows`);
      else if (!r.lit && r.strong > DAY) bad.push(`${v.name} ${name}: no lamp burns, yet ${pc(r.strong)} of the picture shines strongly`);
      else if (r.lit && r.share < Math.max(ALIKE, PART * r.glass)) bad.push(`${v.name} ${name}: ${r.lit} windows burn, ${pc(r.glass)} of the picture, and only ${pc(r.share)} shines there`);
      else if (r.lit && r.strong > 2 * r.glass + ALIKE) bad.push(`${v.name} ${name}: ${pc(r.strong)} of the picture shines strongly, but the glass is only ${pc(r.glass)}: something else shines too`);
    }
    if (at.evening && at.late && !(at.late.share < 0.7 * at.evening.share)) bad.push(`${v.name}: at 2:00 (${pc(at.late.share)}) as much shines as at 23:00 (${pc(at.evening.share)}): nobody went to bed`);
  }
  return bad;
}

export const sheet = (rows, renderer) => `<!doctype html><meta charset="utf-8"><title>Mournhold's windows</title><style>body{background:#222;color:#ddd;font:14px sans-serif}img{width:48vw}</style>
<h1>Mournhold's windows (OT3-1245, ?windowlight=1), ${renderer}: left off, right on</h1>
${rows.map((r) => `<h2>${r.view}, ${r.name} (${r.clock ?? '?'}): ${r.lit} windows burn, ${r.share === null ? 'no pair' : `${(100 * r.share).toFixed(2)}% of the picture shines at the windows`}</h2><p>${VIEWS.find((v) => v.name === r.view).what}</p>
<img src="${shotName(r.view, r.name, false, 0)}"> <img src="${shotName(r.view, r.name, true, 0)}">`).join('\n')}\n`;
