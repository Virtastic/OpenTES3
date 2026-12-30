// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The TES3 record walk shared by gen-content-table.mjs and scan-quests.mjs.
//
// Record: type(4) size(4) unused(4) flags(4), then `size` bytes of subrecords name(4) len(4) data.

import { readFileSync } from 'node:fs';

// OT3-278 (tables): text is decoded with the code page the ENGINE uses (its `encoding=` setting,
// components/to_utf8: win1252 by default, win1250 Central European, win1251 Cyrillic). latin1
// differs from win1252 in 0x80-0x9F: one vanilla SPEL id carries 0x92 (cp1252 U+2019, latin1
// U+0092), so its key never matched the id the engine sends. Record types and subrecord names
// stay latin1 (pure ASCII by format).
// Lower-casing: the engine's Misc::StringUtils::lowerCase is ASCII-only, but the server lowers
// every id and cell key it looks up with JS toLowerCase(), so the generators keep toLowerCase()
// too: keys and lookups then agree on both sides of the server for any code page.
export const ENCODINGS = { win1252: 'windows-1252', win1250: 'windows-1250', win1251: 'windows-1251' };
let decoder = new TextDecoder('windows-1252');
let encodingName = 'win1252';
/** Select the code page (win1252 | win1250 | win1251). Throws on anything else. */
export function setEncoding(name) {
  const label = ENCODINGS[String(name).toLowerCase()];
  if (!label) throw new Error(`unknown encoding ${name}: use ${Object.keys(ENCODINGS).join(', ')}`);
  decoder = new TextDecoder(label);
  encodingName = String(name).toLowerCase();
}
export const currentEncoding = () => encodingName;
/** Decode a byte buffer with the selected code page. */
export const decode = (buf) => decoder.decode(buf);

/** Yields { type, flags, subs: [[name, Buffer]] } for every record of a TES3 file. */
export function* readRecords(path) {
  const b = readFileSync(path);
  if (b.toString('latin1', 0, 4) !== 'TES3') throw new Error(`${path}: not a TES3 file`);
  for (let p = 0; p + 16 <= b.length;) {
    const type = b.toString('latin1', p, p + 4);
    const end = p + 16 + b.readUInt32LE(p + 4);
    if (end > b.length) throw new Error(`${path}: ${type} record at ${p} runs past the end of the file`);
    const flags = b.readUInt32LE(p + 12);
    const subs = [];
    for (let q = p + 16; q + 8 <= end;) {
      const name = b.toString('latin1', q, q + 4), len = b.readUInt32LE(q + 4);
      subs.push([name, b.subarray(q + 8, q + 8 + len)]);
      q += 8 + len;
    }
    yield { type, flags, subs };
    p = end;
  }
}

/** A NUL-terminated (or not) string subrecord, in the selected code page. */
export const zstr = (buf) => (buf ? decode(buf).replace(/\0.*$/s, '') : '');

/** The first subrecord of that name, or undefined. */
export const sub = (rec, name) => rec.subs.find(([k]) => k === name)?.[1];

// Where each item record keeps its base value (int32; CTDT's is a u16): [subrecord, offset, u16?].
const VALUE_AT = { WEAP: ['WPDT', 4], ARMO: ['AODT', 8], CLOT: ['CTDT', 8, true], MISC: ['MCDT', 4], BOOK: ['BKDT', 4],
  ALCH: ['ALDT', 4], INGR: ['IRDT', 4], APPA: ['AADT', 12], LOCK: ['LKDT', 4], PROB: ['PBDT', 4], REPA: ['RIDT', 4], LIGH: ['LHDT', 4] };
/** An item record's base value; undefined = no item, or a record without its data. */
export function recordValue(type, rec) {
  const [name, at, u16] = VALUE_AT[type] ?? [];
  const d = name ? sub(rec, name) : undefined;
  return d && d.length >= at + (u16 ? 2 : 4) ? Math.max(0, u16 ? d.readUInt16LE(at) : d.readInt32LE(at)) : undefined;
}
