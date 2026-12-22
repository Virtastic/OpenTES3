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
    let left = MAX_TILES - (db.prepare('SELECT count(*) AS n FROM map_tiles WHERE key = ?').get(charId) as { n: number }).n;
    const have = db.prepare('SELECT 1 FROM map_tiles WHERE key = ? AND cell = ?');
    const put = db.prepare('INSERT OR REPLACE INTO map_tiles (key, cell, px) VALUES (?, ?, ?)');
    let n = 0;
    for (const t of tiles) {
      if (have.get(charId, t.cellKey) === undefined && left-- <= 0) continue;
      put.run(charId, t.cellKey, Buffer.from(t.px, 'base64'));
      n++;
    }
    return n;
  });
}

export function mapTilesOf(db: DatabaseSync, charId: string): MapTile[] {
  return (db.prepare('SELECT cell, px FROM map_tiles WHERE key = ?').all(charId) as { cell: string; px: Uint8Array }[])
    .map((r) => ({ cellKey: r.cell, px: Buffer.from(r.px).toString('base64') }));
}

export function eraseMapTiles(db: DatabaseSync, charId: string): void {
  db.prepare('DELETE FROM map_tiles WHERE key = ?').run(charId);
}
