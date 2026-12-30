// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 723: THE PAINTED PART OF THE WORLD MAP. The engine paints each exterior cell a
// character enters into the world map's overlay, and a save game keeps that picture. Online there is
// no save game: the record keeps the explored cells' names (PlayerDoc.explored: town markers, cleared
// local fog), and the painted ground was blank again at every login. The client now sends each
// explored cell's picture once (18 x 18 pixels, 16 bits each, base64), and asks for them all after a
// login. A picture is only ever given back to the character who sent it: nobody else sees it.
//
// Rows of players.db (migration 008-map-tiles), not the character's doc: a doc is rewritten whole at
// every flush, and a well-travelled map is a few hundred kB.
import type { DatabaseSync } from 'node:sqlite';
import { tx } from '../persist/sqlite';

/** 18 x 18 pixels x 2 bytes in base64 (globalmap.cpp getTile, MWBase::WorldMapTile). */
export const TILE_CHARS = 864;
/** One WorldMapTiles, either way: about 14 kB up, 28 kB down. */
export const MAX_TILES_PER_MSG = 16;
export const TILES_PER_REPLY = 32;
/** Per character. Retail has about 1,400 exterior cells with land; mainland mods more. */
const MAX_TILES = 4096;
const TILE = new RegExp(`^[A-Za-z0-9+/]{${TILE_CHARS}}$`);
const EXTERIOR = /^-?\d{1,4},-?\d{1,4}$/;

export interface MapTile { cellKey: string; px: string }

/** Finding 2820: how far a room's map was walked (localmap.cpp packWalked: seven floats, then 258 bytes a piece, 64 pieces at most).
 *  Kept beside the pictures: a room's key is a name, a picture's is its place on the grid. */
const ROOM_FRAME = 28, ROOM_PIECE = 258, ROOM_PIECES = 64;
export const MAX_ROOMS_PER_MSG = 4;
/** Per character, in bytes: about 4,000 rooms of four pieces. A row counts among MAX_TILES as well. */
const MAX_ROOM_BYTES = 4 * 1024 * 1024;
/** One message down: so many rooms, or so many characters of them. */
const ROOMS_PER_REPLY = 16, ROOM_CHARS_PER_REPLY = 32 * 1024;
export interface WalkedRoom { cellKey: string; walked: string }

export function parseRooms(raw: unknown, maxKey: number): WalkedRoom[] | string {
  if (!(raw instanceof Map) || raw.size === 0) return 'shape';
  if (raw.size > MAX_ROOMS_PER_MSG) return 'too_many';
  const out: WalkedRoom[] = [];
  for (const [, r] of raw) {
    const cellKey = r instanceof Map ? r.get('cellKey') : undefined;
    const walked = r instanceof Map ? r.get('walked') : undefined;
    if (typeof cellKey !== 'string' || cellKey === '' || cellKey.length > maxKey || EXTERIOR.test(cellKey)) return 'shape';
    if (typeof walked !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(walked)) return 'shape';
    const pieces = (Buffer.from(walked, 'base64').length - ROOM_FRAME) / ROOM_PIECE;
    if (!Number.isInteger(pieces) || pieces < 1 || pieces > ROOM_PIECES) return 'shape';
    out.push({ cellKey, walked });
  }
  return out;
}

/** The tiles of one message, or why it is refused. `explored`: the cells the character has said it entered. */
export function parseTiles(raw: unknown, explored: readonly string[] | undefined): MapTile[] | string {
  if (!(raw instanceof Map) || raw.size === 0) return 'shape';
  if (raw.size > MAX_TILES_PER_MSG) return 'too_many';
  const known = new Set(explored ?? []);
  const out: MapTile[] = [];
  for (const [, t] of raw) {
    const cellKey = t instanceof Map ? t.get('cellKey') : undefined;
    const px = t instanceof Map ? t.get('px') : undefined;
    if (typeof cellKey !== 'string' || typeof px !== 'string' || !EXTERIOR.test(cellKey) || !TILE.test(px)) return 'shape';
    if (!known.has(cellKey)) return 'not_explored';
    out.push({ cellKey, px });
  }
  return out;
}

/** Keeps the pictures (the newer one of a cell wins). Returns how many were written. */
export function putMapTiles(db: DatabaseSync, charId: string, tiles: readonly MapTile[]): number {
  return tx(db, () => {
    return put(db, charId, tiles);
  });
}

function put(db: DatabaseSync, charId: string, rows: readonly MapTile[]): number {
  let left = MAX_TILES - (db.prepare('SELECT count(*) AS n FROM map_tiles WHERE key = ?').get(charId) as { n: number }).n;
  const have = db.prepare('SELECT 1 FROM map_tiles WHERE key = ? AND cell = ?');
  const write = db.prepare('INSERT OR REPLACE INTO map_tiles (key, cell, px) VALUES (?, ?, ?)');
  let n = 0;
  for (const t of rows) {
    if (have.get(charId, t.cellKey) === undefined && left-- <= 0) continue;
    write.run(charId, t.cellKey, Buffer.from(t.px, 'base64'));
    n++;
  }
  return n;
}

export function putRooms(db: DatabaseSync, charId: string, rooms: readonly WalkedRoom[]): number {
  return tx(db, () => {
    const have = db.prepare('SELECT coalesce(sum(length(px)), 0) AS n FROM map_tiles WHERE key = ?').get(charId) as { n: number };
    if (have.n > MAX_ROOM_BYTES) return 0;
    return put(db, charId, rooms.map((r) => ({ cellKey: r.cellKey, px: r.walked })));
  });
}

/** All of them, in messages of a bearable size. Never none: the last one is what the page waits for. */
export function roomsOf(db: DatabaseSync, charId: string): WalkedRoom[][] {
  const parts: WalkedRoom[][] = [[]];
  let chars = 0;
  for (const { cellKey, px } of rowsOf(db, charId)) {
    if (EXTERIOR.test(cellKey)) continue;
    if (parts.at(-1)!.length >= ROOMS_PER_REPLY || (chars > 0 && chars + px.length > ROOM_CHARS_PER_REPLY)) { parts.push([]); chars = 0; }
    parts.at(-1)!.push({ cellKey, walked: px });
    chars += px.length;
  }
  return parts;
}

export function mapTilesOf(db: DatabaseSync, charId: string): MapTile[] {
  return rowsOf(db, charId).filter((r) => EXTERIOR.test(r.cellKey));
}

function rowsOf(db: DatabaseSync, charId: string): MapTile[] {
  return (db.prepare('SELECT cell, px FROM map_tiles WHERE key = ?').all(charId) as { cell: string; px: Uint8Array }[])
    .map((r) => ({ cellKey: r.cell, px: Buffer.from(r.px).toString('base64') }));
}

export function eraseMapTiles(db: DatabaseSync, charId: string): void {
  db.prepare('DELETE FROM map_tiles WHERE key = ?').run(charId);
}
