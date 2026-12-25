// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Does the memory of places left behind stay (s2069 WebGPU, s2070 WebGL2)? Pure: the rows in, the verdict out.
// The tour comes back to one spot, "home", after every few new places. What the tab holds at home is
// home's own memory plus whatever the places in between left, so each home row is compared with the first.
//
// The limits are first-run limits. usedMb moves in steps of 64 MB (the allocator takes that much at a time)
// and never falls, so two steps are no finding. Before finding 1040 the navigation mesh alone was about
// 1.7 MB a cell and body size: a dozen places of nine cells came to several hundred.
export const LIMITS = {
  used: { mb: 160, share: 0.25 }, // the engine's allocator
  js: { mb: 60, share: 0.2 },     // the page's own objects
  gpu: { mb: 200, share: 0.25 },  // the GPU process, as the kernel counts it
  slower: 1.25, slowerMs: 1.5, drawsApart: 0.2, // the frame at home, late against early (session-judge.mjs)
  minHomes: 3, minPlaces: 6,
};
// Where the tour stops: beside an NPC of the retail data, so there is ground to stand on (goTo adds 60 to x).
export const HOME = { name: 'Seyda Neen', cell: '-2,-9', pos: [-12288, -69632, 120] };
export const PLACES = [
  { name: 'Pelagiad', cell: '0,-7', pos: [2974, -56566, 1556] },
  { name: 'Suran', cell: '6,-7', pos: [56747, -54802, 1192] },
  { name: 'Vivec', cell: '4,-11', pos: [36136, -89371, 604] },
  { name: 'Ebonheart', cell: '2,-13', pos: [20570, -101315, 86] },
  { name: 'Balmora', cell: '-3,-2', pos: [-18651, -14572, 198] },
  { name: 'Caldera', cell: '-2,2', pos: [-11303, 20564, 1559] },
  { name: 'Ald-ruhn', cell: '-2,6', pos: [-12325, 55097, 2371] },
  { name: 'Maar Gan', cell: '-3,12', pos: [-22301, 100047, 2418] },
  { name: 'Gnisis', cell: '-11,11', pos: [-86109, 92711, 1021] },
  { name: 'Ald Velothi', cell: '-11,15', pos: [-86447, 128887, 89] },
  { name: 'Khuul', cell: '-9,17', pos: [-67214, 140629, 278] },
  { name: 'Dagon Fel', cell: '7,22', pos: [60843, 181478, 576] },
  { name: 'Vos', cell: '11,14', pos: [93906, 116667, 1668] },
  { name: 'Tel Mora', cell: '13,14', pos: [107464, 120469, 204] },
  { name: 'Tel Aruhn', cell: '15,5', pos: [124678, 48903, 804] },
  { name: 'Sadrith Mora', cell: '17,4', pos: [145980, 35993, 635] },
  { name: 'Tel Branora', cell: '15,-13', pos: [123271, -104900, 782] },
  { name: 'Molag Mar', cell: '13,-8', pos: [111168, -62832, 2048] },
  { name: 'Hla Oad', cell: '-6,-5', pos: [-46838, -39142, 227] },
  { name: 'Gnaar Mok', cell: '-8,3', pos: [-60692, 26990, 303] },
  { name: 'Ghostgate', cell: '2,4', pos: [21774, 35026, 1958] },
];
const good = (xs) => xs.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
const low = (xs) => good(xs)[0] ?? NaN;
const median = (xs) => { const s = good(xs); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

/** One row per stop from its samples ({ frameMs, draws, usedMb, jsMb, gpuMb }): the lowest memory, the middle frame. */
export function tourRow(stop, min, places, samples) {
  const pick = (f, k) => f(samples.map((s) => s[k]));
  return { stop, min, places, frameMs: pick(median, 'frameMs'), draws: pick(median, 'draws'),
    used: pick(low, 'usedMb'), js: pick(low, 'jsMb'), gpu: pick(low, 'gpuMb') };
}

/** The line of a stop, printed as it happens (about two a minute), so growth is seen while the tour runs: the engine's allocator, the page's
 *  objects, the GPU process, the wasm heap; how many places were visited and how many different cells were entered; the longest frame of the
 *  walk out of the place, which is when what the last place held is let go (finding 1660). */
export function tourLine(row) {
  const mb = (v) => (Number.isFinite(v) ? Math.round(v) : '?');
  const long = row.long ? `, longest frame of the walk ${Math.round(row.long.t)} ms ${row.long.at} s in${row.long.top ? ` (${row.long.top})` : ''}` : '';
  const waits = row.waits ? `, ${row.waits.n} pieces waited for on the walk (${Math.round(row.waits.ms)} ms)` : '';
  return `${row.min} min, ${row.stop}: wasm heap ${mb(row.heap)}, used ${mb(row.used)}, js ${mb(row.js)}, gpu ${mb(row.gpu)} MB; ${row.places} places, ${row.cells} cells so far; `
    + `${Number.isFinite(row.frameMs) ? row.frameMs.toFixed(1) : '?'} ms a frame, ${row.draws} draws${long}${waits}`;
}
/** Every time home (every 3 minutes or so): each memory against the first time home. */
export function homeLine(homes) {
  const a = homes[0], b = homes.at(-1);
  const one = (k, name) => (Number.isFinite(a[k]) && Number.isFinite(b[k]) ? `${name} ${Math.round(a[k])} -> ${Math.round(b[k])} MB` : `${name} no reading`);
  return `GROWTH at home, time ${homes.length}, ${b.min} min, ${b.places} places, ${b.cells} cells: ${[['heap', 'wasm heap'], ['used', 'used'], ['js', 'js'], ['gpu', 'gpu']].map(([k, n]) => one(k, n)).join(', ')}`;
}

/** homes: the rows at home, in order. rows: every row, for the peak. budgetMb: the tier's (page, omwMemory). */
export function judgeTour(homes, rows, { budgetMb = 0, limits = LIMITS } = {}) {
  const failures = [], growth = {};
  const first = homes[0], last = homes.at(-1);
  const places = last?.places ?? 0;
  if (homes.length < limits.minHomes || places < limits.minPlaces)
    return { pass: false, places, growth, peakMb: NaN, failures: [`${homes.length} times home after ${places} places: too short to judge`] };
  for (const k of ['used', 'js', 'gpu']) {
    const a = first[k], b = last[k];
    if (!Number.isFinite(a) || !Number.isFinite(b)) { failures.push(`${k}: no reading, so nothing is proved about it`); continue; }
    growth[k] = { first: a, last: b, perPlace: +((b - a) / Math.max(1, places - first.places)).toFixed(1) };
    if (b - a > limits[k].mb && b > a * (1 + limits[k].share)) failures.push(`${k}: ${a} -> ${b} MB at home after ${places - first.places} more places (${growth[k].perPlace} MB each)`);
  }
  const peakMb = Math.max(...good(rows.map((r) => r.used + r.js)), 0);
  if (budgetMb > 0 && peakMb > budgetMb) failures.push(`the tab held ${peakMb} MB, over the tier's ${budgetMb}`);
  const alike = Math.abs(last.draws - first.draws) <= limits.drawsApart * first.draws;
  const frame = { first: first.frameMs, last: last.frameMs, compared: alike };
  if (alike && last.frameMs > first.frameMs * limits.slower && last.frameMs - first.frameMs > limits.slowerMs)
    failures.push(`home: ${first.frameMs.toFixed(1)} -> ${last.frameMs.toFixed(1)} ms a frame`);
  return { pass: failures.length === 0, places, growth, peakMb, frame, failures };
}
