// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 707: A LONG ANSWER GOES OUT IN PARTS. A much-travelled map is over 1 MB, and a client with 1 MB unread is
// dropped (and asks again): one part at a time, the next when the line has taken the last ones.
import { guardedTimeout } from './beat';
import type { Player, Roster } from './players';

const LINE_BYTES = 64 * 1024; // what may wait on the line before the next part
const pumps = new WeakMap<Player, Map<string, ReturnType<typeof setTimeout>>>();

/** Sends `parts` (at least one) as `event`, the last with `last: true`. A second call for the same event starts over. */
export function sendInParts(roster: Pick<Roster, 'get'>, player: Player, event: string, parts: readonly object[]): void {
  const mine = pumps.get(player) ?? new Map<string, ReturnType<typeof setTimeout>>();
  pumps.set(player, mine);
  clearTimeout(mine.get(event));
  const part = (i: number): void => {
    if (i > 0 && roster.get(player.id) !== player) return;
    const behind = i > 0 && (player.peer.bufferedBytes ?? 0) > LINE_BYTES;
    if (!behind) {
      const last = i + 1 >= parts.length;
      player.peer.sendEvent(event, { ...parts[i], ...(last ? { last: true } : {}) } as never);
      if (last) { mine.delete(event); return; }
    }
    const t = guardedTimeout('in_parts', () => part(behind ? i : i + 1), behind ? 100 : 15);
    t.unref?.();
    mine.set(event, t);
  };
  part(0);
}
