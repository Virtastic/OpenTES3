// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-198: visit a friend's stronghold. Containers and placed items are per character
// (OT3-82 container views, OT3-165 per-character takes), so a stronghold's contents are its
// builder's own copy. A party member who has not built that stronghold and walks into it while
// its owner (a party member with the stronghold quest under way) is online is a GUEST: the
// server shows them the OWNER's copy of the cell (worldstate viewAs: their taken items, their
// chests) and refuses every take and put there with 'guest'. The owner, anyone who has the
// quest themselves, and strangers outside the owner's party are unaffected.
// OT3-350 (DECISIONS-V2 OT3-422: per character): the built stages are the enable/disable of the
// fort's walls by their local scripts (Strong1/2/3, *_Construct, *_Complete), which read the
// character's own Stronghold global. The phase tables list those refs (tools/scan-quests.mjs
// reaches them through the Stronghold quest global: ~405 refs in -5,-5 / -5,9 / 10,1 and the
// manor interiors), so a client's toggle is that character's fact (phase/capture.ts), not the
// shared doc's; the peer's own copy of the scripts is not run ([sharing] peerClientScripts) and
// the peer holds each character's walls as phase-tagged refs. A deleted character's facts go with
// it, which releases the stronghold.
// The guest view is for interiors only, matched by cell name; the exterior stronghold cells have no
// containers of the owner's to protect.
// Finding 1285: whoever has the quest is in their OWN world, in the house and on the site it stands on (`site`): an
// owner who followed a friend saw the leader's bare ground there, no walls, no staff and no door into their own
// house. A guest on the site sees whoever they follow, as anywhere.

import type { Plugin, PluginApi, PluginPlayer } from '../api';
import { msg } from '../../l10n';
import { serverLine } from '../../core/chat';
import { CELL_MEMO_MAX } from '../../core/movement';

// Finding 624: while a stronghold is not a character's own, the rival house's lord holds it, and the other two houses
// each send their members to kill him (`rivals`). The owner's world has him disabled (his script reads the owner's
// rank), so a guest never met him. A visitor with that quest under way is in their OWN world there, also when the
// party follows the owner's; before it and after it they are a guest like any other. The same holds when nobody in the
// party has the stronghold: the lord's script reads the rank, so any leader of that house has him disabled too.

export interface Stronghold { quest: string; name: string; cell: RegExp; site: string; rivals: string[] }

// Vanilla quest ids of the three Great House strongholds and the interior cells they build.
// The quest ids are Morrowind.esm's; the cell names are the least certain part (see the
// commit), so the match is a prefix on the interior name.
export const STRONGHOLDS: Stronghold[] = [
  { quest: 'hh_stronghold', name: 'Rethan Manor', cell: /^rethan manor\b/i, site: '-5,-5', rivals: ['hr_attackrethan', 'ht_attackrethan'] },
  { quest: 'hr_stronghold', name: 'Indarys Manor', cell: /^indarys manor\b/i, site: '-5,9', rivals: ['hh_destroyindarysmanor', 'ht_attackindarys'] },
  { quest: 'ht_stronghold', name: 'Tel Uvirith', cell: /^tel uvirith\b/i, site: '10,1', rivals: ['hh_destroyteluvirith', 'hr_attackuvirith'] },
];

const known = new Map<string, Stronghold | undefined>(); // finding 1022: bounded, a client names cells too
export function strongholdAt(cellKey: string): Stronghold | undefined {
  if (known.has(cellKey)) return known.get(cellKey);
  const s = STRONGHOLDS.find((x) => x.cell.test(cellKey));
  if (known.size >= CELL_MEMO_MAX) known.clear();
  known.set(cellKey, s);
  return s;
}

/** Findings 330, 2360, 2621: a home a quest gives to the player, where what somebody laid down is theirs: the strongholds, the
 *  estate the East Empire Company builds for its factor in Raven Rock, and the house the Skaal give to their blood friend. */
export const ownedHomeAt = (cellKey: string): boolean => strongholdAt(cellKey) !== undefined || givenAt(cellKey) !== undefined;
const GIVEN: { cell: RegExp; quest: string; from: number }[] = [
  { cell: /^raven rock, factor's estate$/i, quest: 'co_estate', from: 50 }, // built
  { cell: /^skaal village, the blodskaal's house$/i, quest: 'bm_skaalattack', from: 100 }, // cured by the shaman (100) or without him (105)
];
const givenAt = (cellKey: string): (typeof GIVEN)[number] | undefined => GIVEN.find((g) => g.cell.test(cellKey));

/** Finding 2363: whose guest `playerId` is in the factor's estate or the blood friend's house: an online member of their party who has it, when they have not. Only
 *  for what is laid down there: the room itself is, as anywhere, the world of whoever leads the party. */
export function estateHost(api: PluginApi, playerId: number, cellKey: string): number | undefined {
  const home = givenAt(cellKey);
  if (!api.config.strongholds.guestView || !home) return undefined;
  const has = (id: number): boolean => Object.entries(api.journalOf?.(id) ?? {}).some(([q, idx]) => idx >= home.from && q.toLowerCase() === home.quest);
  return has(playerId) ? undefined : (api.partyOnline?.(playerId) ?? []).find(has);
}

/** Finding 1285: the stronghold built in this exterior cell. */
export const siteAt = (cellKey: string): Stronghold | undefined => STRONGHOLDS.find((s) => s.site === cellKey);

/** Finding 2381: exteriors a quest builds up house by house. Whoever arrives there other than on foot (a door, Recall, signing in)
 *  may have been put where somebody else's roof or stair stands, and not theirs. */
export const builtUp = (cellKey: string): boolean => siteAt(cellKey) !== undefined || BUILT_UP.has(cellKey);
/** Raven Rock; the walls of Fort Frostmoth, that its towers' upper doors lead out on; the scaffold and the shrine at Khartag Point (finding 2555). */
const BUILT_UP = new Set(['-25,19', '-24,19', '-22,17', '-9,4']);

function owns(api: PluginApi, id: number, s: Stronghold): boolean {
  const j = api.journalOf?.(id);
  if (!j) return false;
  for (const [q, idx] of Object.entries(j)) if (q.toLowerCase() === s.quest && idx > 0) return true;
  return false;
}

/** The online party member whose stronghold this is, when `player` is a guest in it. */
export function hostIn(api: PluginApi, playerId: number, cellKey: string): number | undefined {
  if (!api.config.strongholds.guestView) return undefined;
  const s = strongholdAt(cellKey);
  if (!s || owns(api, playerId, s)) return undefined;
  return (api.partyOnline?.(playerId) ?? []).find((m) => owns(api, m, s));
}

/** Finding 624: is `player` here to kill the lord who holds this place against its owner's house? */
function onRivalBusiness(api: PluginApi, id: number, cellKey: string): boolean {
  const rivals = strongholdAt(cellKey)?.rivals;
  if (!rivals) return false; // finding 1020: asked for every receiver of every NPC frame; the journal only in a stronghold
  return Object.entries(api.journalOf?.(id) ?? {}).some(([q, idx]) => idx > 0 && idx < 100 && rivals.includes(q.toLowerCase()));
}

export const strongholds: Plugin = {
  name: 'strongholds',
  onCellView(api, player, cellKey) {
    const own = siteAt(cellKey) ?? strongholdAt(cellKey);
    if (own && (api.partyOnline?.(player.id) ?? []).length > 0 && owns(api, player.id, own)) return { hostId: player.id, readOnly: false };
    if (onRivalBusiness(api, player.id, cellKey) && (api.partyOnline?.(player.id) ?? []).length > 0) return { hostId: player.id, readOnly: false };
    const host = hostIn(api, player.id, cellKey);
    return host === undefined ? undefined : { hostId: host, readOnly: true };
  },
  onPlayerCellChange(api, player: PluginPlayer, _from, to) {
    const host = hostIn(api, player.id, to);
    if (host === undefined || onRivalBusiness(api, player.id, to)) return;
    const owner = api.players().find((p) => p.id === host)?.name;
    const place = strongholdAt(to)!.name; // the cell's own name
    api.chat(player.id, serverLine(owner !== undefined ? msg('srv.stronghold.guest', { owner, place })
      : msg('srv.stronghold.guest_friend', { place })));
  },
};
