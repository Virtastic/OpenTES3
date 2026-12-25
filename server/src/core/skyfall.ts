// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1230: TARHIEL'S SECOND FALL. Morrowind.esm's fallingScript takes the unseen platform under
// him away two seconds after the player comes within 2,000 units of his journal, once in a game. Here he comes back
// for the next player and the platform did not, so he fell as soon as the simulator had him, too far off to be
// seen. The server puts it back with him and takes it away by the script's own rule. The stored row says which it
// is (true = put back by us), so a restart in between changes nothing; without a row his first fall is the script's.

export const SKYFALL_CELL = '-3,-8';
export const SKYFALL_ACTOR = 'c:474443:1'; // agronian guy
export const SKYFALL_PLATFORM = 'c:476745:1'; // fallguy_collision_unique
export const SKYFALL_JOURNAL = { x: -16751.5, y: -58556.5, z: 667.9 }; // bk_falljournal_unique
export const SKYFALL_NEAR_U = 2_000, SKYFALL_AFTER_MS = 2_000;

export interface SkyFallDeps {
  /** Where the people in the world stand; an interior has a cell name, not "x,y". */
  humans: () => Iterable<{ cellKey?: string | undefined; pose?: { x: number; y: number; z: number } | undefined }>;
  row: () => Promise<{ dead: boolean; platform: boolean | undefined }>;
  setPlatform: (on: boolean) => void;
  now?: () => number;
}

export class SkyFall {
  private nearSince: number | undefined;
  constructor(private readonly deps: SkyFallDeps) {}

  /** The world forgot a death: he stands again. */
  forgotten(cellKey: string, refKey: string): void {
    if (cellKey !== SKYFALL_CELL || refKey !== SKYFALL_ACTOR) return;
    this.nearSince = undefined;
    this.deps.setPlatform(true);
  }

  /** Every sim-peer pass (2 s). */
  async sweep(): Promise<void> {
    const now = (this.deps.now ?? Date.now)();
    let near = false;
    for (const p of this.deps.humans()) {
      if (!p.pose || !/^-?\d+,-?\d+$/.test(p.cellKey ?? '')) continue;
      const j = SKYFALL_JOURNAL;
      if (Math.hypot(p.pose.x - j.x, p.pose.y - j.y, p.pose.z - j.z) <= SKYFALL_NEAR_U) { near = true; break; }
    }
    if (!near) { this.nearSince = undefined; return; }
    this.nearSince ??= now;
    if (now - this.nearSince < SKYFALL_AFTER_MS) return;
    const row = await this.deps.row();
    if (row.platform === true && !row.dead) this.deps.setPlatform(false);
  }
}
