// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1064: WHERE A WALK WITH A PLAYER ENDS. AiEscort has a destination, and AiFollow can have one too
// ("AiFollow player 0 x y z", AiFollowCell): the hermit who is brought to a shrine, the slave who is brought to a house. The
// simulator was told "follow" and nothing else, so nobody ever arrived, and a script that waits for that waited for good.
// Both travel as one table, `escort`; `follow` marks the second kind (they walk behind, nobody is led).
export type EscortOrder = { x: number; y: number; z: number; duration: number;
  /** An AiFollow with an end, not an AiEscort. */
  follow?: true;
  /** ... which is in this room (AiFollowCell); outdoors when unset. */
  cell?: string };

export const MAX_ROOM_NAME = 128;

/** How a record keeps it: a Follow's end under a name of its own. A server from before finding 1064 takes whatever has an `x` under the old name
 *  (`escortTo` in PlayerDoc.escortWaits, `escort` in CellDoc.follows) for an AiEscort, and after a rollback the NPC would walk ahead of the player, to
 *  a place that for a room is no place outdoors. So it finds a plain follow there. The simulator's messages keep the one table (`escort`). */
export interface StoredEnd { escortTo?: EscortOrder; followTo?: EscortOrder }
export const storedEnd = (to: EscortOrder | undefined): StoredEnd => (to === undefined ? {} : to.follow === true ? { followTo: to } : { escortTo: to });
export const readEnd = (row: { escortTo?: EscortOrder; escort?: EscortOrder; followTo?: EscortOrder }): EscortOrder | undefined => row.escortTo ?? row.escort ?? row.followTo;

/** What a page's or a script's words come to; undefined: no destination, or none that can be one. */
export function escortOrder(raw: { x?: unknown; y?: unknown; z?: unknown; duration?: unknown; follow?: unknown; cell?: unknown }, maxCoord: number): EscortOrder | undefined {
  const { x, y, z, duration, cell } = raw;
  const n = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!n(x) || !n(y) || !n(z) || !n(duration) || duration < 0 || [x, y, z].some((v) => Math.abs(v) > maxCoord)) return undefined;
  if (raw.follow !== true) return { x, y, z, duration };
  if (cell !== undefined && (typeof cell !== 'string' || cell === '' || cell.length > MAX_ROOM_NAME)) return undefined;
  // "0 0 0" without a room is how the game's files say "for good": the engine page says none then (aifollow.hpp getEnd).
  if (cell === undefined && x === 0 && y === 0 && z === 0) return undefined;
  return { x, y, z, duration, follow: true, ...(cell !== undefined ? { cell } : {}) };
}

/** The destination in a script's `ai` order (ScriptEffect args). */
export function orderedWalkEnd(args: Record<string, unknown>, maxCoord: number): EscortOrder | undefined {
  const at = { x: Number(args['x'] ?? 0), y: Number(args['y'] ?? 0), z: Number(args['z'] ?? 0), duration: Number(args['duration'] ?? 0) };
  if (args['package'] === 'escort') return at;
  return args['package'] === 'follow' ? escortOrder({ ...at, follow: true, ...(args['destCellKey'] ? { cell: args['destCellKey'] } : {}) }, maxCoord) : undefined;
}
