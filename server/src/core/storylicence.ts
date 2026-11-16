// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-164 / OT3-525: the StoryLicense the peers get, kept between pushes. The full licence (every
// human's row from their journal, content-table.ts storyLicence) is built on the 2 s peer pass and
// a peer's hello. A human's cell change re-derives the MOVER's row only -- a journal does not move
// with its owner, and a journal change reaches the peer by the next full pass, as it always has --
// and the whole licence is still sent, because the peer maps player id -> avatar body on receipt
// (combat.lua MP_StoryLicense) and the mover's body may be new.

export interface LicenceHuman { id: number; journal: Record<string, number> }
export type StoryLicenceBody = { actors: string[]; players: Record<number, string[]> };

export class StoryLicenceRows {
  private rows = new Map<number, string[]>();
  constructor(private readonly deps: {
    /** content-table.ts storyLicence. */
    licence: (humans: LicenceHuman[]) => StoryLicenceBody;
    /** Still a licensed human in the world (not a bot, not a peer)? */
    live: (id: number) => boolean;
  }) {}

  /** Every human's row, rebuilt and kept. */
  full(humans: LicenceHuman[]): StoryLicenceBody {
    const body = this.deps.licence(humans);
    this.rows = new Map(Object.entries(body.players).map(([id, row]) => [Number(id), row]));
    return body;
  }

  /** The mover's row re-derived (undefined: a body that is not licensed, e.g. a bot), the rest kept;
   *  anyone who left since the last full licence is dropped. */
  moved(mover: LicenceHuman | undefined): StoryLicenceBody {
    let actors: string[] | undefined;
    if (mover) {
      const one = this.deps.licence([mover]);
      actors = one.actors;
      this.rows.set(mover.id, one.players[mover.id] ?? []);
    }
    const players: Record<number, string[]> = {};
    for (const [id, row] of this.rows) if (this.deps.live(id)) players[id] = row;
    return { actors: actors ?? this.deps.licence([]).actors, players };
  }
}
