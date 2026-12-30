// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1683: the new-game boot set (the archive chunks play/index.html preloads for a new
// character, inside the blocking start). Shared by s1683-record-bootset.mjs, which records it, and
// server/test/bootsetstale.test.ts, which flags it stale. Pure node, no engine.
//
// The STAMP names what the list was recorded against: a hash of each archive's DIRECTORY (header,
// file records, names, hashes: everything before the data). A new asset pack or a different
// archive moves files between 2 MB chunks and changes its directory hash, so a list whose stamp
// differs from the archives in play/ points at the wrong chunks.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readSync, fstatSync } from 'node:fs';
import { join } from 'node:path';

export const CHUNK = 2 * 1024 * 1024; // play/streamfs.js CHUNK
// The archives in the engine's load order (later wins a name), with where play/ keeps them.
export const ARCHIVES = [
  ['/mwdata/Morrowind.bsa', 'play/mwdata/Morrowind.bsa'],
  ['/mwdata/Tribunal.bsa', 'play/mwdata/Tribunal.bsa'],
  ['/mwdata/Bloodmoon.bsa', 'play/mwdata/Bloodmoon.bsa'],
  ['/mods/openmw-web-assets.bsa', 'play/moddata/openmw-web-assets.bsa'],
];
export const STAMP_RE = /\/\/ OT3-1683 bootset-stamp: recorded=(\S+) dirs=(\S+)/;

/** The directory block of a TES3 BSA (bytes 0 .. 12 + hashOffset + 8*count). */
export function bsaHead(path) {
  const fd = openSync(path, 'r');
  try {
    const h = Buffer.alloc(12);
    readSync(fd, h, 0, 12, 0);
    if (h.readUInt32LE(0) !== 0x100) throw new Error(`${path}: not a TES3 BSA`);
    const end = 12 + h.readUInt32LE(4) + 8 * h.readUInt32LE(8);
    if (end > fstatSync(fd).size) throw new Error(`${path}: directory runs past the end`);
    const b = Buffer.alloc(end);
    readSync(fd, b, 0, end, 0);
    return b;
  } finally { closeSync(fd); }
}

/** name (lower case, backslashes) -> { off, size } with off absolute in the file. */
export function bsaFiles(head) {
  const hashOffset = head.readUInt32LE(4), count = head.readUInt32LE(8);
  const dataBase = 12 + hashOffset + 8 * count;
  const names = head.subarray(12 + 12 * count, 12 + hashOffset);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    const size = head.readUInt32LE(12 + 8 * i), off = head.readUInt32LE(16 + 8 * i);
    const no = head.readUInt32LE(12 + 8 * count + 4 * i), e = names.indexOf(0, no);
    files.set(names.toString('latin1', no, e < 0 ? names.length : e).toLowerCase().replace(/\//g, '\\'), { off: dataBase + off, size });
  }
  return files;
}

export const dirHash = (head) => createHash('sha256').update(head).digest('hex').slice(0, 12);

/** Where the archive `rel` of ARCHIVES is: under OMW_MWDATA (the asset pack beside it, in moddata/) when that is set, else under `root`. */
export function archiveAt(root, rel) {
  const data = process.env.OMW_MWDATA;
  if (!data) return join(root, rel);
  return rel.startsWith('play/mwdata/') ? join(data, rel.slice(12)) : join(data, '..', rel.slice(5));
}

/** The stamp of the archives under `root` ("Morrowind.bsa:ab12...,..."), or null when one is absent. */
export function currentStamp(root) {
  const parts = [];
  for (const [, rel] of ARCHIVES) {
    const p = archiveAt(root, rel);
    if (!existsSync(p)) return null;
    parts.push(`${rel.slice(rel.lastIndexOf('/') + 1)}:${dirHash(bsaHead(p))}`);
  }
  return parts.join(',');
}

/** The list in play/index.html: { recorded, dirs, entries: [[path, [chunk...]]] } or null. */
export function parseBootList(html) {
  const s = STAMP_RE.exec(html);
  const at = html.indexOf('var NEW_GAME_SET = [', s ? s.index : 0);
  if (!s || at < 0) return null;
  const end = html.indexOf('].map(', at);
  const entries = [];
  for (const m of html.slice(at, end).matchAll(/\['([^']+)',\s*\[([\d,\s]*)\]\]/g))
    entries.push([m[1], m[2].split(',').map((x) => x.trim()).filter(Boolean).map(Number)]);
  return { recorded: s[1], dirs: s[2], entries };
}

/** Merge StreamFS.bootSet() results ([{path, offs}], byte offsets) into [[path, [chunk...]]]. */
export function mergeSets(...sets) {
  const m = new Map();
  for (const set of sets) for (const { path, offs } of set || []) {
    if (!m.has(path)) m.set(path, new Set());
    for (const o of offs) m.get(path).add(Math.floor(o / CHUNK));
  }
  return [...m].map(([p, s]) => [p, [...s].sort((a, b) => a - b)]);
}

/** The lines to paste into play/index.html in place of the old stamp + list. */
export function formatList(entries, recorded, dirs) {
  return [`// OT3-1683 bootset-stamp: recorded=${recorded} dirs=${dirs}`,
    'var NEW_GAME_SET = [',
    entries.map(([p, c]) => `  ['${p}', [${c.join(',')}]]`).join(',\n'),
    ']'].join('\n');
}
