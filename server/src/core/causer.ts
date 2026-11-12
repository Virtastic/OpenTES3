// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-283: WHO CAUSED A SCRIPT EFFECT. Quest state is per character, and so (soon) is what a
// quest script does to the world, so every quest/object event the server hears gets one shape:
// `causerCharId`, the character whose action ran the script.
//
//   - A HUMAN sender is always its own causer. Its engine runs the client-class scripts and the
//     dialogue results its player triggered; a `by` it sends is ignored (it cannot speak for
//     anyone else).
//   - The SIM PEER runs everybody's world scripts. Its engine keeps the causing player through a
//     script run (mwmp/puppets.hpp ScriptRunScope: a forwarded activation, a started global, an
//     avatar's kill or hit) and stamps that player's id as `by`. The server maps it to that
//     player's character. A peer event with no `by` (or a legacy `charId`) is unattributed: still
//     accepted, and counted so the gap is visible.

import { finite, str, type LTable } from '../proto/lser';
import { metrics } from '../metrics';
import type { Player, Roster } from './players';

export interface Causer {
  /** The causing character, when known. */
  causerCharId?: string;
  /** That character's session id. */
  causerId?: number;
  /** human: the sender | peer: from the peer's `by` | peer_charid: a legacy charId field |
   *  unattributed: the peer named nobody | unknown: it named a player id not (or no longer) here. */
  source: 'human' | 'peer' | 'peer_charid' | 'unattributed' | 'unknown';
}

export function causerOf(player: Player, body: LTable, roster: Pick<Roster, 'get'>): Causer {
  if (player.system !== true) return { causerCharId: player.charId, causerId: player.id, source: 'human' };
  const by = finite(body.get('by'));
  if (by !== undefined) {
    const h = Number.isInteger(by) ? roster.get(by) : undefined;
    if (h && h.system !== true && h.bot !== true && h.charId) return { causerCharId: h.charId, causerId: h.id, source: 'peer' };
    return { source: 'unknown' };
  }
  const named = str(body.get('charId'));
  if (named !== undefined) return { causerCharId: named, source: 'peer_charid' };
  return { source: 'unattributed' };
}

/** causerOf, counted (omwmp_event_causers_total{event,source}). */
export function countedCauserOf(player: Player, body: LTable, roster: Pick<Roster, 'get'>, event: string): Causer {
  const c = causerOf(player, body, roster);
  metrics.eventCausers.inc({ event, source: c.source });
  return c;
}
