// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-2480: placed objects that touch nothing (they float) and objects under the ground (they are
// sunk out of sight). A list to read, no repair: a reference belongs to the game's masters.
//
//   node tools/mesh-loose.mjs --data-dir <Data Files> [--part 0/4] --json out.json

import { writeFileSync } from 'node:fs';
import { ANY, gridKey, landHeights, openWorld } from './mesh-scene.mjs';
import { isEarly } from './mesh-faults.mjs';

const DIRS = [[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];

/** Points on a placed model's surface, spread over its triangles, the lowest first. */
export function surfacePoints(inst, max = 60) {
  const M = inst.model, out = [], step = Math.max(1, Math.floor(M.n / 200));
  for (let k = 0; k < M.n; k += step) for (const o of [0, 3, 6]) { const l = [0, 1, 2].map((i) => M.pos[9 * k + o + i]); out.push([0, 1, 2].map((i) => inst.p[i] + inst.s * (inst.m[3 * i] * l[0] + inst.m[3 * i + 1] * l[1] + inst.m[3 * i + 2] * l[2]))); }
  out.sort((a, b) => a[2] - b[2]);
  const low = out.slice(0, max / 2), rest = out.slice(max / 2), every = Math.max(1, Math.floor(rest.length / (max / 2)));
  return [...low, ...rest.filter((_, i) => i % every === 0).slice(0, max / 2)];
}

/** How far an object is from anything else in the scene, up to `far`: Infinity when nothing is that near. */
export function apart(scene, inst, far) {
  let best = Infinity;
  // An edge of it that goes through another surface: it is stuck in that.
  const M = inst.model, step = Math.max(1, Math.floor(M.n / 400)), at = (q) => [0, 1, 2].map((i) => inst.p[i] + inst.s * (inst.m[3 * i] * M.pos[q] + inst.m[3 * i + 1] * M.pos[q + 1] + inst.m[3 * i + 2] * M.pos[q + 2]));
  for (let k = 0; k < M.n; k += step) for (const [a, b] of [[0, 3], [3, 6], [6, 0]]) {
    const p = at(9 * k + a), q = at(9 * k + b), l = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    if (l > 1e-3 && scene.trace(p, [0, 1, 2].map((i) => (q[i] - p[i]) / l), ANY, 0, l, (it) => it !== inst)) return 0;
  }
  for (const p of surfacePoints(inst)) for (const d of DIRS) {
    const h = scene.trace(p, d, ANY, -0.01, Math.min(best, far), (it) => it !== inst);
    if (h && h.t < best) best = Math.max(0, h.t);
    if (best < 1) return best;
  }
  return best;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const [part, parts] = opt('--part', '0/1').split('/').map(Number), W = openWorld(opt('--data-dir')), floating = [], sunk = [];
  const HANGS = /light_|lantern|banner|chandel|flame|fire|smoke|steam|cloud|fx|bubble|sound|marker|effect|magic|ghost|waterfall|door|corona|sky|rope|chain/;
  let looked = 0;
  [...W.world.cells.values()].forEach((c, i) => {
    if (i % parts !== part || !c.refs.length) return;
    if (i % 200 === part) W.forget();
    const S = W.scene(c.key), h = c.interior ? null : W.world.land.get(gridKey(c.x, c.y)), H = h && landHeights(h);
    for (const inst of S.list) {
      const r = inst.ref; if (!r || r.cell !== c || !inst.model.n || HANGS.test(r.id) || HANGS.test(r.path) || r.type === 'ACTI' || r.type === 'LIGH') continue;
      looked++;
      const P = surfacePoints(inst, 80), top = P.reduce((a, p) => Math.max(a, p[2]), -Infinity), low = P[0][2];
      if (H) {
        const under = P.every((p) => { const x = Math.min(63, Math.max(0, Math.floor((p[0] - 8192 * c.x) / 128))), y = Math.min(63, Math.max(0, Math.floor((p[1] - 8192 * c.y) / 128))); return p[2] < Math.min(H[65 * y + x], H[65 * y + x + 1], H[65 * y + 65 + x], H[65 * y + 66 + x]) - 2; });
        if (under) { sunk.push({ cell: c.key, name: c.name, id: r.id, type: r.type, at: r.p.map(Math.round), top: Math.round(top), early: isEarly(c) }); continue; }
      }
      const gap = apart(S, inst, 400);
      if (gap > 4) floating.push({ cell: c.key, name: c.name, id: r.id, type: r.type, path: r.path, at: r.p.map(Math.round), low: Math.round(low), gap: Number.isFinite(gap) ? +gap.toFixed(1) : null, early: isEarly(c) });
    }
  });
  writeFileSync(opt('--json'), JSON.stringify({ looked, floating, sunk }));
  console.error(`${looked} objects, ${floating.length} touch nothing within 4 u, ${sunk.length} under the ground`);
  W.close();
}
