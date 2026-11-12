// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// A plugin's TES3 header -> the masters it declares. Bytes in, names out; no file access.
// Only the header is read and nothing here parses game records, and it must not start to.

/** How far in we are willing to look. */
export const MAX_HEADER = 1 << 20;
/** Bytes of the TES3 record header: name(4) size(4) unused(4) flags(4). */
export const TES3_HEAD = 16;

// Latin-1 byte-for-byte (NOT TextDecoder('latin1'), which is windows-1252 in browsers and maps
// 0x80-0x9F differently from the server's latin1 decoding).
const latin1 = (b: Uint8Array, from: number, to: number): string => {
  let s = '';
  for (let i = from; i < to && i < b.length; i++) s += String.fromCharCode(b[i]!);
  return s;
};
const u32 = (b: Uint8Array, at: number): number =>
  (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0;

/** How many bytes after the 16-byte head the header body claims (capped at MAX_HEADER), or
 *  null when `head` is not a TES3 record head. Lets a caller read exactly what parse needs. */
export function tes3BodySize(head: Uint8Array): number | null {
  if (head.length < TES3_HEAD || latin1(head, 0, 4) !== 'TES3') return null;
  return Math.min(u32(head, 4), MAX_HEADER);
}

/**
 * The masters a plugin declares, in order, from the START of the file (at least the 16-byte
 * head; more is fine). [] for anything truncated or not TES3: unparseable = depends on nothing,
 * the safe direction.
 */
export function parseMasters(bytes: Uint8Array): string[] {
  const size = tes3BodySize(bytes);
  if (size === null) return [];
  const body = bytes.subarray(TES3_HEAD, TES3_HEAD + size);
  const got = body.length;
  const masters: string[] = [];
  let p = 0;
  while (p + 8 <= got) {
    const name = latin1(body, p, p + 4);
    const len = u32(body, p + 4);
    p += 8;
    if (len > got - p) break; // truncated
    if (name === 'MAST') {
      const raw = latin1(body, p, p + len);
      const end = raw.indexOf('\0');
      const file = (end === -1 ? raw : raw.slice(0, end)).trim();
      if (file !== '') masters.push(file);
    }
    p += len;
  }
  return masters;
}
