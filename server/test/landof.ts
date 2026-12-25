// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
/** The ground heights of a plugin's LAND records (VHGT: 65 x 65 deltas of 8 units a cell of 8192); -256 where there is none. */
import { readFileSync } from 'node:fs';

export function landOf(esm: string): { heightAt: (x: number, y: number) => number } {
  const b = readFileSync(esm), cells = new Map<string, number>(), heights = new Map<string, Float32Array>();
  for (let o = 0; o < b.length; o += 16 + b.readUInt32LE(o + 4)) {
    if (b.toString('latin1', o, o + 4) !== 'LAND') continue;
    let key = '', vhgt = 0;
    for (let p = o + 16; p < o + 16 + b.readUInt32LE(o + 4); p += 8 + b.readUInt32LE(p + 4)) {
      const sub = b.toString('latin1', p, p + 4);
      if (sub === 'INTV') key = `${b.readInt32LE(p + 8)},${b.readInt32LE(p + 12)}`;
      else if (sub === 'VHGT') vhgt = p + 8;
    }
    if (vhgt) cells.set(key, vhgt);
  }
  const load = (key: string): Float32Array | null => {
    const at = cells.get(key), had = heights.get(key);
    if (had || !at) return had ?? null;
    const h = new Float32Array(65 * 65);
    let row = b.readFloatLE(at);
    for (let y = 0; y < 65; y++) {
      let v = row += b.readInt8(at + 4 + y * 65);
      h[y * 65] = v * 8;
      for (let x = 1; x < 65; x++) h[y * 65 + x] = (v += b.readInt8(at + 4 + y * 65 + x)) * 8;
    }
    heights.set(key, h);
    return h;
  };
  return { heightAt(x, y) {
    const cx = Math.floor(x / 8192), cy = Math.floor(y / 8192), h = load(`${cx},${cy}`);
    if (!h) return -256;
    return h[Math.round((y / 8192 - cy) * 64) * 65 + Math.round((x / 8192 - cx) * 64)]!;
  } };
}
