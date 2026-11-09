// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// The picture behind the admin dashboard's live map: Vvardenfell (and Solstheim) drawn from the
// game's own land records, so a player dot lands on a coastline rather than on a blank box.
//
// Every exterior LAND record carries WNAM, a 9x9 grid of signed heights the engine itself paints
// its world map from (mwrender/globalmap.cpp). One pixel per WNAM sample, coloured by height:
// below zero is water. Only LAND records are read; built once, on first request, then cached.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

export interface WorldMap {
  png: Buffer;
  /** Cell bounds the image covers, inclusive (x0,y0 = south-west cell). */
  x0: number; y0: number; x1: number; y1: number;
  /** Pixels per cell edge. */
  px: number;
}

const PX = 9; // WNAM is 9x9 per cell

/** Every exterior cell's WNAM from these content files, later files overriding earlier ones. */
export function readLandHeights(paths: string[]): Map<string, Int8Array> {
  const cells = new Map<string, Int8Array>();
  for (const path of paths) {
    let b: Buffer;
    try { b = readFileSync(path); } catch { continue; }
    if (b.length < 16 || b.toString('latin1', 0, 4) !== 'TES3') continue;
    for (let p = 0; p + 16 <= b.length;) {
      const end = p + 16 + b.readUInt32LE(p + 4);
      if (end > b.length) break;
      if (b.toString('latin1', p, p + 4) === 'LAND') {
        let x: number | undefined, y: number | undefined, wnam: Int8Array | undefined;
        for (let q = p + 16; q + 8 <= end;) {
          const name = b.toString('latin1', q, q + 4), len = b.readUInt32LE(q + 4);
          if (name === 'INTV' && len >= 8) { x = b.readInt32LE(q + 8); y = b.readInt32LE(q + 12); }
          else if (name === 'WNAM' && len >= 81) wnam = new Int8Array(b.buffer.slice(b.byteOffset + q + 8, b.byteOffset + q + 8 + 81));
          q += 8 + len;
        }
        if (x !== undefined && y !== undefined && wnam) cells.set(`${x},${y}`, wnam);
      }
      p = end;
    }
  }
  return cells;
}

function colour(h: number): [number, number, number] {
  if (h < 0) { // water: deeper is darker
    const t = Math.min(1, -h / 60);
    return [Math.round(150 - 90 * t), Math.round(190 - 90 * t), Math.round(215 - 60 * t)];
  }
  const t = Math.min(1, h / 110);
  if (t < 0.5) { // lowland sand to green-brown
    const u = t / 0.5;
    return [Math.round(196 - 60 * u), Math.round(184 - 40 * u), Math.round(140 - 50 * u)];
  }
  const u = (t - 0.5) / 0.5; // highland brown to pale grey
  return [Math.round(136 + 80 * u), Math.round(144 + 70 * u), Math.round(90 + 120 * u)];
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePng(w: number, h: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function renderWorldMap(cells: Map<string, Int8Array>): WorldMap | undefined {
  if (cells.size === 0) return undefined;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const key of cells.keys()) {
    const [x, y] = key.split(',').map(Number) as [number, number];
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const w = (x1 - x0 + 1) * PX, h = (y1 - y0 + 1) * PX;
  const rgb = new Uint8Array(w * h * 3);
  const sea = colour(-40);
  for (let i = 0; i < w * h; i++) rgb.set(sea, i * 3);
  for (const [key, wnam] of cells) {
    const [cx, cy] = key.split(',').map(Number) as [number, number];
    for (let vy = 0; vy < PX; vy++) {
      for (let vx = 0; vx < PX; vx++) {
        const ix = (cx - x0) * PX + vx;
        const iy = h - 1 - ((cy - y0) * PX + vy); // WNAM row 0 is the south edge; PNG row 0 is north
        rgb.set(colour(wnam[vy * PX + vx]!), (iy * w + ix) * 3);
      }
    }
  }
  return { png: encodePng(w, h, rgb), x0, y0, x1, y1, px: PX };
}

const cache = new Map<string, WorldMap | null>();
/** The map for the official masters in this game-data dir, built once. */
export function worldMapFor(dir: string, contentFiles: string[]): WorldMap | undefined {
  const key = `${dir}|${contentFiles.join('|')}`;
  if (!cache.has(key)) {
    const paths = contentFiles.filter((f) => /\.(esm|esp|omwaddon)$/i.test(f)).map((f) => join(dir, f));
    cache.set(key, renderWorldMap(readLandHeights(paths)) ?? null);
  }
  return cache.get(key) ?? undefined;
}
