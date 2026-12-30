// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 1930: the table OMW_START_BYTES in play/index.html: which bytes of the archives a start reads before its first picture.
// Record: start the game with ?startrec=1 (retail files, an empty profile, the asset pack that ships), and once the first picture is
// there save JSON.stringify(StreamFS.startReads()) to a file. Kinds: new (online, new character), room (online, a character that exists),
// menu (single player, hosted files, to the title menu). s1683's own file (OMW_BOOTSET_OUT) serves as a `new` one. Several files of a kind are put together; an old table is replaced per kind.
//   node wasm-build/start-bytes.mjs <data dir with mwdata/ and moddata/> new=a.json new=b.json room=c.json ... [--write]
import { closeSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bsaFiles, bsaHead } from './mp-scenarios/_bootset.mjs';

export const UNIT = 4096;
/** The reads in a recording: StreamFS.startReads() as it is, or s1683's file, which holds them among others. */
export function readsOf(recording) {
  const reads = Array.isArray(recording) ? recording : recording?.startReads;
  if (!reads?.length) throw new Error('no start reads in this recording: was the game started with ?startrec=1?');
  return reads;
}
/** Two ranges closer than this are asked for as one: on 25 Mbit/s 128 KB take as long as one more request. */
export const GAP = 128 * 1024;
const FILES = { '/mwdata/Morrowind.bsa': 'mwdata/Morrowind.bsa', '/mwdata/Tribunal.bsa': 'mwdata/Tribunal.bsa', '/mwdata/Bloodmoon.bsa': 'mwdata/Bloodmoon.bsa', '/mods/openmw-web-assets.bsa': 'moddata/openmw-web-assets.bsa' };

/** [[from, to]] of any order -> whole units, sorted, close ones joined. */
export function join1(ranges, gap = GAP) {
  const out = [];
  for (const [a, b] of ranges.map(([x, y]) => [Math.floor(x / UNIT) * UNIT, Math.ceil(y / UNIT) * UNIT]).sort((x, y) => x[0] - y[0])) {
    const l = out[out.length - 1];
    if (l && a - l[1] <= gap) l[1] = Math.max(l[1], b); else out.push([a, b]);
  }
  return out;
}
export function encode(ranges) {
  let at = 0;
  return ranges.map(([a, b]) => { const s = `${((a - at) / UNIT).toString(36)}.${((b - a) / UNIT).toString(36)}`; at = b; return s; }).join(' ');
}
/** reads: [[path, position, length]] -> { path: [size, code] } */
export function table(reads, dataDir) {
  const by = new Map();
  for (const [p, pos, len] of reads) if (FILES[p]) { if (!by.has(p)) by.set(p, []); by.get(p).push([pos, pos + len]); }
  const out = {};
  for (const [p, rel] of Object.entries(FILES)) if (by.has(p)) out[p] = [statSync(join(dataDir, rel)).size, encode(join1([[0, bsaHead(join(dataDir, rel)).length], ...by.get(p)]))];
  return out;
}
export function decode(code) {
  let at = 0;
  return code ? code.split(' ').map((x) => { const [g, n] = x.split('.').map((v) => parseInt(v, 36) * UNIT); const a = at + g; at = a + n; return [a, at]; }) : [];
}
/** What of `ranges` (sorted, apart from each other) is not in `have`. */
export function without(ranges, have) {
  return ranges.flatMap(([a, b]) => {
    const out = [];
    for (const [x, y] of have) { if (y <= a || x >= b) continue; if (x > a) out.push([a, x]); a = Math.max(a, y); if (a >= b) return out; }
    return a < b ? [...out, [a, b]] : out;
  });
}
const PACK = '/mods/openmw-web-assets.bsa', NAMED = /[\w \-.\\/]+\.(?:tga|dds|bmp)/gi;
/** Finding 2134: A START WITHOUT THE ASSET PACK (it did not load) reads the files the pack stands in for, and their textures. Per archive the third
 *  column: what of them the recorded ranges do not hold. */
export function bare(t, dataDir) {
  const fds = {}, files = {}, at = (p) => join(dataDir, FILES[p]);
  for (const p of Object.keys(FILES)) { fds[p] = openSync(at(p), 'r'); files[p] = bsaFiles(bsaHead(at(p))); }
  const original = (n) => { for (const p of ['/mwdata/Bloodmoon.bsa', '/mwdata/Tribunal.bsa', '/mwdata/Morrowind.bsa']) if (files[p].has(n)) return { p, ...files[p].get(n) }; return null; };
  const bytes = (f) => { const b = Buffer.alloc(f.size); readSync(fds[f.p], b, 0, f.size, f.off); return b; };
  try {
    for (const row of Object.values(t)) {
      const have = Object.fromEntries(Object.entries(row).map(([p, r]) => [p, decode(r[1])])), need = {};
      if (!row[PACK]) continue;
      const add = (f) => (need[f.p] ??= []).push([f.off, f.off + f.size]);
      for (const [n, f] of files[PACK]) {
        if (!have[PACK].some(([a, b]) => a < f.off + f.size && f.off < b)) continue;
        const o = original(n) ?? (n.endsWith('.dds') ? original(n.slice(0, -3) + 'tga') ?? original(n.slice(0, -3) + 'bmp') : null);
        if (!o) continue;
        add(o);
        if (n.endsWith('.nif')) for (const x of bytes(o).toString('latin1').match(NAMED) ?? []) {
          const base = x.toLowerCase().replace(/\//g, '\\').replace(/^\\+/, '').replace(/^textures\\/, ''), stem = 'textures\\' + base.slice(0, base.lastIndexOf('.'));
          const tex = original(stem + '.dds') ?? original('textures\\' + base);
          if (tex) add(tex);
        }
      }
      for (const [p, r] of Object.entries(row)) { r.length = 2; const x = need[p] ? without(join1(need[p]), have[p]) : []; if (x.length) r[2] = encode(x); }
    }
  } finally { for (const fd of Object.values(fds)) closeSync(fd); }
  return t;
}
export const print = (t) => 'var OMW_START_BYTES = {\n' + Object.entries(t).map(([k, v]) => `   '${k}': {\n` + Object.entries(v).map(([p, [n, c, x]]) => `     '${p}': [${n}, '${c}'${x ? `,\n       '${x}'` : ''}]`).join(',\n') + ' }').join(',\n') + ' };';
export const TABLE = /var OMW_START_BYTES = \{[\s\S]*?\};/;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [, , dir, ...rest] = process.argv, page = join(import.meta.dirname, '..', 'play', 'index.html'), html = readFileSync(page, 'utf8'), kinds = {};
  for (const a of rest.filter((x) => x.includes('='))) { const [k, f] = a.split('='); (kinds[k] ??= []).push(...readsOf(JSON.parse(readFileSync(f, 'utf8')))); }
  const t = /\/\*TABLE\*\//.test(html) ? {} : new Function(`${TABLE.exec(html)[0]} return OMW_START_BYTES;`)();
  for (const [k, r] of Object.entries(kinds)) t[k] = table(r, dir);
  bare(t, dir);
  for (const [k, v] of Object.entries(t)) console.log(k, Object.entries(v).map(([p, [, c]]) => `${basename(p)} ${c.split(' ').length} ranges ${(c.split(' ').reduce((n, x) => n + parseInt(x.split('.')[1], 36), 0) * UNIT / 1e6).toFixed(1)} MB`).join(', '));
  if (rest.includes('--write')) writeFileSync(page, html.replace(TABLE, () => print(t)));
}
