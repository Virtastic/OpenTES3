// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s905's own sums (OT3-2405), apart from the scenario so that server/test/boatload2405.test.ts can run them.
const NAMED = ['nif', 'tex', 'phys', 'land', 'page', 'obj', 'act', 'out', 'scr'];
const REST = ['name', 'ref', 'nav', 'map'];

/** MEASURE_PASSES -> the passes it names; anything else is left out. A page switch (name=value) is a pass. */
export const passesOf = (s) => String(s).split(',').map((p) => p.trim()).filter((p) => /^(area|noarea|nobites|[a-z][a-z0-9]*=[\w.-]+)$/i.test(p));

/** Four parts that are only in the engine's own line, `[cell] load to=…`: finding the files' names, the things' references, the paths, the map. */
export function restOf(lines) {
  const out = { name: 0, ref: 0, nav: 0, map: 0 };
  for (const l of lines) if (/\[cell\] load to=/.test(l)) for (const k of Object.keys(out)) out[k] += Number(new RegExp(` ${k}Ms=(\\d+)`).exec(l)?.[1] ?? 0);
  return out;
}

/** What the engine counted between two readings of globalThis.__omwCross (running totals): null without a cell load. `rest`: restOf. */
export function crossParts(a, b, rest = {}) {
  if (!b || !(Number(b.n) > Number(a?.n ?? 0))) return null;
  const d = (k) => Math.max(0, Math.round((Number(b[k]) || 0) - (Number(a?.[k]) || 0))), out = { n: d('n'), ms: d('ms'), sfs: d('sfs') };
  for (const k of NAMED) out[k] = d(k);
  for (const k of REST) out[k] = rest[k] || 0;
  out.unnamed = Math.max(0, out.ms - [...NAMED, ...REST].reduce((s, k) => s + out[k], 0));
  return out;
}

/** The programs linked in the windows seen (window.__omwGlPerf, read once a second: each window counts once, and none that was over at `old`). */
export function linksOf(windows, old = 0) {
  const seen = new Map();
  for (const w of windows) if (w && w.at > old) seen.set(w.at, w);
  const all = [...seen.values()];
  return { windows: all.length, n: all.reduce((s, w) => s + (w.programsNew || 0), 0), ms: Math.round(all.reduce((s, w) => s + (w.linkMs || 0), 0)),
    maxMs: Math.round(all.reduce((s, w) => Math.max(s, w.linkMaxMs || 0), 0)) };
}

/** `renderer`: on WebGPU the links are in the hidden context, and only for a program the shader bake lacks once it is quiet. */
export const partsLine = (p, l, renderer = '?') => (p ? `cell load ${p.ms} ms, of it files ${p.sfs}; ${[...NAMED, ...REST].filter((k) => p[k]).map((k) => `${k} ${p[k]}`).join(', ')}, unnamed ${p.unnamed}` : 'the engine counted no cell load')
  + `; on ${renderer}, WebGL links ${l && l.windows ? `${l.n}, ${l.ms} ms, longest ${l.maxMs}, at least` : 'not measured'}`;
