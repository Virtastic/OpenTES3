// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1865: every baked WGSL module and .reflect sidecar in one file that keeps each different line once: 7 MB in
// the page's memory instead of 49. wgsl-bake.mjs writes wgsl/pack with it (what link-openmw.sh puts into
// openmw.data); the bridge reads it with wg_shaderpack.hpp, where the layout is described. Host only.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const PACK_FILE = 'modules.pack';
const MAGIC = 'omw-wgsl-pack 1\n', HEADER = MAGIC.length + 5 * 4;
const BESIDE = ['fallback.idx', 'content.hash']; // read by the bridge as files of their own; content.hash last

const sums = (...parts) => {
  let a = 0x811c9dc5, b = 0x9e3779b9 | 0;
  for (const p of parts) for (let i = 0; i < p.length; i++) {
    a = Math.imul(a ^ p[i], 0x01000193);
    b = Math.imul(b + p[i] | 0, 0x85ebca6b);
    b ^= b >>> 15;
  }
  return [a >>> 0, b >>> 0];
};
const nameSums = (name, text) => sums(Buffer.from(`${name}\0`, 'latin1'), text);
const varint = (n) => { const v = []; while (n > 127) { v.push(n % 128 | 128); n = Math.floor(n / 128); } v.push(n); return v; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };

/** [[name, bytes]] as one Buffer. Bytes are bytes: nothing is decoded, trimmed or joined. */
export function packModules(files) {
  const sorted = [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const numbers = new Map(), lines = [], records = [];
  for (const [i, [name, bytes]] of sorted.entries()) {
    if (!/^[\x21-\x7e]+$/.test(name)) throw new Error(`a module cannot be called ${JSON.stringify(name)}`);
    if (i && sorted[i - 1][0] === name) throw new Error(`two modules are called ${name}`);
    const refs = [];
    let next = 0;
    for (const line of Buffer.from(bytes).toString('latin1').split('\n')) {
      let n = numbers.get(line);
      if (n === undefined) { n = lines.length; numbers.set(line, n); lines.push(line); }
      const d = n - next;
      for (const c of varint(d >= 0 ? d * 2 : -d * 2 - 1)) refs.push(c);
      next = n + 1;
    }
    const [a, b] = nameSums(name, bytes);
    records.push(Buffer.from(varint(bytes.length)), u32(a), u32(b), Buffer.from(varint(refs.length)), Buffer.from(refs));
  }
  const names = Buffer.from('\n' + sorted.map(([n]) => `${n}\n`).join(''), 'latin1');
  const text = Buffer.from(lines.map((l) => `${l}\n`).join(''), 'latin1');
  const body = Buffer.concat(records);
  return Buffer.concat([Buffer.from(MAGIC, 'latin1'), ...[sorted.length, lines.length, names.length, text.length, body.length].map(u32), names, text, body]);
}

/** A pack read back the way the bridge does, by code of its own: Map name -> bytes, or null for a damaged module.
 *  Throws when the pack as a whole does not add up. */
export function unpackModules(pack) {
  const bad = (why) => { throw new Error(`shader pack: ${why}`); };
  if (pack.length < HEADER || pack.toString('latin1', 0, MAGIC.length) !== MAGIC) bad('not a shader pack of this format');
  const [modules, count, nameBytes, textBytes, bodyBytes] = [0, 1, 2, 3, 4].map((i) => pack.readUInt32LE(MAGIC.length + 4 * i));
  const text = HEADER + nameBytes, body = text + textBytes;
  if (body + bodyBytes !== pack.length) bad(`it has ${pack.length} bytes, not ${body + bodyBytes}`);
  const list = (from, to) => { const l = pack.toString('latin1', from, to).split('\n'); return l.pop() === '' ? l : bad('its parts do not add up'); };
  const names = list(HEADER, text), lines = textBytes ? list(text, body) : [];
  if (names.shift() !== '' || names.length !== modules || lines.length !== count) bad('its lists do not add up');
  for (let i = 1; i < names.length; i++) if (!(names[i - 1] < names[i])) bad('its names are out of order');
  let at = body;
  const num = (end) => { let v = 0, m = 1, c; do { if (at >= end || m > 2 ** 28) bad('its records do not add up'); c = pack[at++]; v += (c & 127) * m; m *= 128; } while (c & 128); return v; };
  const out = new Map();
  for (const name of names) {
    const size = num(pack.length);
    if (at + 8 > pack.length) bad('its records do not add up');
    const a = pack.readUInt32LE(at), b = pack.readUInt32LE(at + 4);
    at += 8;
    const refs = num(pack.length), end = at + refs, got = [];
    if (end > pack.length) bad('its records do not add up');
    let next = 0, whole = true;
    try {
      while (at < end) { const z = num(end), n = next + (z % 2 ? -(z + 1) / 2 : z / 2); whole &&= n >= 0 && n < count; got.push(lines[n]); next = n + 1; }
    } catch { whole = false; }
    at = end;
    const bytes = whole ? Buffer.from(got.join('\n'), 'latin1') : null, s = bytes && nameSums(name, bytes);
    out.set(name, bytes && bytes.length === size && s[0] === a && s[1] === b ? bytes : null);
  }
  if (at !== pack.length) bad('its records do not add up');
  return out;
}

export function clearPack(packDir) {
  for (const f of [PACK_FILE, ...BESIDE]) rmSync(join(packDir, f), { force: true });
}

/** wgsl/out -> wgsl/pack: the modules in one file, and the two small files the bridge reads beside them. The pack is
 *  read back and compared with every file before it is kept. content.hash is written last: with it, the pack is whole. */
export function writePack(outDir, packDir) {
  const files = readdirSync(outDir).filter((f) => /\.wgsl(\.reflect)?$/.test(f)).sort().map((f) => [f, readFileSync(join(outDir, f))]);
  const pack = packModules(files), back = unpackModules(pack);
  for (const [name, bytes] of files) if (!back.get(name)?.equals(bytes)) throw new Error(`shader pack: ${name} does not come back as it went in`);
  mkdirSync(packDir, { recursive: true });
  clearPack(packDir);
  writeFileSync(join(packDir, PACK_FILE), pack);
  for (const f of BESIDE) writeFileSync(join(packDir, f), readFileSync(join(outDir, f)));
  return { modules: files.length, lines: pack.readUInt32LE(MAGIC.length + 4), raw: files.reduce((n, [, b]) => n + b.length, 0), bytes: pack.length };
}
