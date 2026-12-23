// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 692: THE TWO PLACES A CHARACTER IS SENT INTO ONCE.
//
// Tribunal's Clockwork City and Hircine's hunting ground in the Mortrag Glacier have no door from
// outside. One script puts the character there, once: Almalexia's SothaSilTeleport (her line asks
// TR_SothaSil 10 and sets 20) and wildhuntStartScript (or a werewolf's dream, BM_WildHunt 25). The
// single-player game never needs a second trip, because dying there loads a save, and it turns
// teleporting off inside (TribunalMain, BloodmoonMain). Here a dead player respawns, so until the
// quest is done they come back at the place's own arrival spot, and /stuck and a party teleport do
// not take them out. Once it is done (100: the Mazed Band, the way out of the glacier) and for a
// visitor who was never sent, everything is as anywhere else.
//
// Lord Dregas Volar's Magas Volar is the third such place and is NOT listed: he stands beside its
// arrival spot, so coming back there would only be killed again.

import { log } from '../log';
import type { Player } from './players';

export interface QuestPoint { cellKey: string; x: number; y: number; z: number }
/** `sent`: the steps that are written only by going in. */
export interface QuestPlace { prefix: string; quest: string; from: number; done: number; entry: QuestPoint; sent: readonly number[];
  /** What its gates ask for. `by`: from this step on it can only be in the pack (its bearer is dead); none: a chest keeps it for who never took it. */
  keys?: readonly { item: string; by?: number }[] }

export const QUEST_PLACES: readonly QuestPlace[] = [
  { prefix: 'sotha sil, ', quest: 'tr_sothasil', from: 20, done: 100, sent: [20],
    entry: { cellKey: 'Sotha Sil, Outer Flooded Halls', x: -50, y: -124, z: -37 } },
  { prefix: 'solstheim, mortrag glacier: ', quest: 'bm_wildhunt', from: 20, done: 100, sent: [20, 25],
    keys: [{ item: 'key_hircine1' }, { item: 'key_hircine2', by: 70 }, { item: 'key_hircine3', by: 92 }],
    entry: { cellKey: 'Solstheim, Mortrag Glacier: Entry', x: -11.328, y: -134.609, z: -107.016 } },
];

/** Where a character standing (or dead) in `cellKey` belongs, when it is one of these places and
 *  their own journal says they were sent there and are not done; undefined everywhere else. */
export function questPlaceEntry(cellKey: string | undefined, journal: Record<string, number> | undefined): QuestPoint | undefined {
  if (cellKey === undefined || !journal) return undefined;
  const cell = cellKey.toLowerCase();
  const place = QUEST_PLACES.find((q) => cell.startsWith(q.prefix));
  if (!place) return undefined;
  let at = 0;
  for (const [q, i] of Object.entries(journal)) if (q.toLowerCase() === place.quest && i > at) at = i;
  return at >= place.from && at < place.done ? { ...place.entry } : undefined;
}

/** OT3-1063 finding 814: these two and Magas Volar: only a script leads in, and no door leads out. */
const SEALED: readonly string[] = [...QUEST_PLACES.map((q) => q.prefix), 'magas volar'];
const sealedIn = (cellKey: string | undefined): string | undefined => {
  const cell = cellKey?.toLowerCase();
  return cell === undefined ? undefined : SEALED.find((p) => cell.startsWith(p));
};

/** The move takes the player into one of them. Whoever follows the player stays where they stand, as in the
 *  original: an escort brought along could die in there, or be out of reach for good. */
export function entersSealedPlace(from: string | undefined, to: string): boolean {
  const place = sealedIn(to);
  return place !== undefined && sealedIn(from) !== place;
}

/** OT3-1063 finding 1557: SENT IN, NOT DONE, AND OUTSIDE. The page keeps the step it could not send (TR_SothaSil 20) for the next
 *  page; where the player stood is what the server last heard: outside, and nothing leads in a second time. Whoever died in there
 *  before finding 692 was mended is outside in the same way. The arrival spot, or undefined when all is well.
 *  Only who has the step of going in: a later one can be a friend's credit (finding 066), and the maze has no way out for them. */
export function sentButOutside(cellKey: string | undefined, doc: JournalDoc | undefined): QuestPoint | undefined {
  const journal = doc?.journal;
  if (cellKey === undefined || sealedIn(cellKey) !== undefined) return undefined;
  const has = (quest: string, i: number) => Object.entries(journal ?? {}).some(([q, at]) => at === i && q.toLowerCase() === quest)
    || doc?.journalLog?.some((e) => e.i === i && e.q.toLowerCase() === quest) === true;
  return QUEST_PLACES.filter((q) => q.sent.some((i) => has(q.quest, i))).map((q) => questPlaceEntry(q.prefix, journal)).find((at) => at !== undefined);
}

interface JournalDoc { journal?: Record<string, number>; journalLog?: readonly { q: string; i: number }[];
  inventory?: readonly { id: string; n: number }[]; questLoot?: readonly string[]; questLootOwed?: readonly { items: readonly string[] }[] }

/** From the arrival spot on they need every gate again. Who took a key and has it no more (sold, put away at home after a Recall out of
 *  there) could neither finish nor leave: the key that is missing, or undefined. */
export function missingKey(cellKey: string, doc: JournalDoc | undefined): string | undefined {
  const place = QUEST_PLACES.find((q) => q.entry.cellKey === cellKey);
  const at = Math.max(0, ...Object.entries(doc?.journal ?? {}).filter(([q]) => q.toLowerCase() === place?.quest).map(([, i]) => i));
  return place?.keys?.find(({ item, by }) => !doc?.inventory?.some((i) => i.n > 0 && i.id.toLowerCase() === item)
    && !doc?.questLootOwed?.some((o) => o.items.some((i) => i.toLowerCase() === item))
    && ((by !== undefined && at >= by) || doc?.questLoot?.some((k) => k.toLowerCase().endsWith(`|${item}`)) === true))?.item;
}

export interface QuestPlaceReturnDeps {
  /** Still in the world, and the same session. */
  same(p: Player): boolean;
  doc(p: Player): JournalDoc | undefined;
  /** Talking, down or dead: look again later. */
  busy(p: Player): boolean;
  move(p: Player, at: QuestPoint): void;
  after(fn: () => void): void;
}

/** One look some seconds after a login, or after a step an earlier page left: by then the page has said where it stands, a kept
 *  script (SothaSilTeleport) has done its own, and the rest of the closed page's steps are in the journal. */
export class QuestPlaceReturn {
  private readonly due = new Set<Player>();
  constructor(private readonly d: QuestPlaceReturnDeps) {}
  watch(p: Player): void {
    if (this.due.has(p) || p.system === true) return;
    this.due.add(p);
    this.d.after(() => {
      this.due.delete(p);
      if (!this.d.same(p)) return;
      const at = sentButOutside(p.cellKey, this.d.doc(p));
      if (!at && p.cellKey !== undefined) return;
      if (!at || this.d.busy(p)) { this.watch(p); return; }
      const key = missingKey(at.cellKey, this.d.doc(p));
      if (key !== undefined) { log('warn', 'quest.place_return_no_key', { charId: p.charId, from: p.cellKey, key }); return; }
      log('info', 'quest.place_return', { charId: p.charId, from: p.cellKey, to: at.cellKey });
      this.d.move(p, at);
    });
  }
}
