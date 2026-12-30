// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1245: how much of a picture each lit window's glass takes, traced through the player's own files (s2467 and its test). Reads only.
import { ANY, DRAWN, SOLID, openWorld } from './mesh-scene.mjs';
import { PANES } from './window-glow.mjs';

const GLASS = new Set(PANES.filter((p) => p.glow).map((p) => p.texture)), RAD = Math.PI / 180;
const EYE = 125, HALF = Math.tan(30 * RAD); // the camera above the feet; 60 degrees from top to bottom

/** views: [{ x, y, z (the drop to the ground begins there), yaw, pitch }]
 *  -> for each { ground, seen: Map(window of window-glow.mjs -> share of the picture), solid, panes }, two grids { width, height, cells }.
 *  solid: 1 where something solid stands, 0 for sky, seen through leaves too, and two cells round it. panes: 1 on that glass and one cell round it, never sky. `wide`: the picture's width over its height. */
export function seenFrom(dataDir, cell, windows, views, wide = 16 / 9, height = 270) {
  const width = Math.round(height * wide), grid = (cells) => ({ width, height, cells });
  const wider = (from, by) => { // every cell within `by` of a 1
    const to = new Uint8Array(width * height);
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      if (!from[j * width + i]) continue;
      for (let y = Math.max(0, j - by); y <= Math.min(height - 1, j + by); y++) to.fill(1, y * width + Math.max(0, i - by), y * width + Math.min(width - 1, i + by) + 1);
    }
    return to;
  };
  const world = openWorld(dataDir);
  try {
    const scene = world.scene(cell.toLowerCase()), of = new Map();
    for (const it of scene.list) {
      const w = it.ref && windows.find((q) => Math.hypot(q.pos[0] - it.p[0], q.pos[1] - it.p[1], q.pos[2] - it.p[2]) < 1);
      if (w) of.set(it, w);
    }
    return views.map((v) => {
      const drop = scene.trace([v.x, v.y, v.z], [0, 0, -1], ANY, 1e-3, 4000), seen = new Map(), sky = new Uint8Array(width * height), glass = new Uint8Array(width * height);
      if (!drop) return { ground: null, seen, solid: grid(sky), panes: grid(glass) };
      const ground = v.z - drop.t, eye = [v.x, v.y, ground + EYE];
      const [sy, cy, sp, cp] = [Math.sin(v.yaw * RAD), Math.cos(v.yaw * RAD), Math.sin(v.pitch * RAD), Math.cos(v.pitch * RAD)]; // pitch > 0 looks down
      const ahead = [sy * cp, cy * cp, -sp], right = [cy, -sy, 0], up = [sy * sp, cy * sp, cp];
      for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
        const a = ((2 * (i + 0.5)) / width - 1) * HALF * wide, b = (1 - (2 * (j + 0.5)) / height) * HALF;
        const d = [0, 1, 2].map((k) => ahead[k] + a * right[k] + b * up[k]), l = Math.hypot(...d);
        const ray = d.map((c) => c / l);
        if (!scene.trace(eye, ray, SOLID, 4)) sky[j * width + i] = 1;
        const h = scene.trace(eye, ray, DRAWN, 4), w = h && of.get(h.inst);
        if (!w || !GLASS.has(String(h.inst.model.shapes[h.inst.model.shape[h.tri]].tex ?? '').toLowerCase().replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, ''))) continue;
        glass[j * width + i] = 1;
        seen.set(w, (seen.get(w) ?? 0) + 1 / (width * height));
      }
      const solid = wider(sky, 2).map((c) => 1 - c);
      return { ground, seen, solid: grid(solid), panes: grid(wider(glass, 1).map((c, q) => c & solid[q])) };
    });
  } finally { world.close(); }
}

/** The share of the picture that burns at `hour`, and how many windows do. */
export function burning(seen, hour, litAt) {
  const on = [...seen].filter(([w]) => litAt(w.lit, hour) > 0);
  return { lit: on.length, glass: on.reduce((n, [, share]) => n + share, 0) };
}
