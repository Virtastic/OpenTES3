// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-965: A DROPPED ITEM'S STATE IS THE SERVER'S RECORD OF THAT STACK, NOT THE DROPPER'S WORD.
// A drop (ObjectSpawnRequest) names the item's state -- wear, charge, soul -- and the world
// object took it as claimed, bounded only by "a number is a number, a soul is a record id". The
// placement then hands that state to whoever picks the object up, and since OT3-961 the picker's
// record takes the placement's soul (core/pickedsouls.ts). So a modified client dropped an
// empty gem claiming a Golden Saint, picked it up, and the soul was on its record: laundered
// through the world, though its own declaration of that soul is never taken.
//
// The rule: the placement gets what the dropper's RECORD would hold for that stack had the
// claim arrived as a declaration (playerstate.ts handleInventory, the one-writer merge) -- so a
// drop can never put into the world a state the server would not have stored for its owner.
//   soul       the record's. While the peer reports the avatar the soul is the peer's outright
//              (the trap resolves where the kill happens), so a soul reaches the world only when
//              a stack of that record holds it, or it is one this player just picked up (its
//              pickedSouls credit, spent here). Any other claimed soul is dropped and counted.
//   condition  the record's: wear is the peer's. A claim ABOVE it stands (a repair is the
//              client's), as does any claim for an `own` record (#233) or a stack with no
//              recorded wear; all clamped to the record's maximum like a declaration (OT3-322).
//   charge     the claim's when it names one (casting from an item and recharging it are the
//              client's, in both directions), else the record's; clamped to the maximum.
// When the server has no record for this player (no doc), the bounded claim stands, as before --
// clamped to the record's maximum. (Until OT3-968 the claim also stood while the peer's avatar
// report was stale, when the declaration was taken wholesale; it is judged per stack now,
// core/stalestates.ts, so the record speaks then too.)
import type { ItemStateDoc } from '../persist/playerstore';

export type PlacedItemState = { condition?: number; charge?: number; soul?: string };

export interface DropStateArgs {
  /** What the dropping client says the object holds (already parsed: numbers >= 0, a record id). */
  claim: PlacedItemState;
  /** The dropper's stored stacks of this record (doc.itemStates[recordId]), in inventory order. */
  bucket: readonly ItemStateDoc[] | undefined;
  /** True when the server's record speaks for the dropper's item states: there is a doc (OT3-968:
   *  whether or not the peer's avatar reports are fresh). */
  recorded: boolean;
  /** Spends a soul this player picked up from the world lately (pickedsouls.ts takePickedSoul). */
  pickedSoul?: (soul: string) => boolean;
  /** The record's true maximum condition (h) and charge (ch), when the content table has it. */
  max?: { h?: number; ch?: number };
}

export interface DropStateResult {
  state: PlacedItemState;
  /** Index in `bucket` of the stack the drop came out of (the caller debits that one). */
  stack?: number;
  /** 'record': the record spoke; 'picked': a picked-up soul; 'claim': no record to judge by. */
  source: 'record' | 'picked' | 'claim';
  /** A soul the client claimed that the record does not hold (dropped from the placement). */
  forgedSoul?: string;
}

const sameSoul = (a: string | undefined, b: string): boolean => a !== undefined && a.toLowerCase() === b.toLowerCase();

function clamp(v: number | undefined, max: number | undefined): number | undefined {
  if (v === undefined) return undefined;
  return max !== undefined && max > 0 ? Math.min(v, max) : v;
}

/** The stack among those `ok` accepts whose wear and charge are nearest the claim; ties go to the
 *  later stack (a drop's debit takes stacks from the tail, server.ts debitInventory). */
function nearest(bucket: readonly ItemStateDoc[], claim: PlacedItemState, ok: (st: ItemStateDoc) => boolean): number | undefined {
  let best: number | undefined;
  let bestD = Infinity;
  bucket.forEach((st, i) => {
    if (!ok(st)) return;
    let d = 0;
    if (claim.condition !== undefined && st.condition !== undefined) d += Math.abs(claim.condition - st.condition);
    if (claim.charge !== undefined && st.charge !== undefined) d += Math.abs(claim.charge - st.charge);
    if (d <= bestD) { best = i; bestD = d; }
  });
  return best;
}

export function dropStateOf(a: DropStateArgs): DropStateResult {
  const claim: PlacedItemState = {};
  const c0 = clamp(a.claim.condition, a.max?.h), ch0 = clamp(a.claim.charge, a.max?.ch);
  if (c0 !== undefined) claim.condition = c0;
  if (ch0 !== undefined) claim.charge = ch0;
  if (a.claim.soul) claim.soul = a.claim.soul;
  if (!a.recorded) return { state: claim, source: 'claim' };

  const bucket = a.bucket ?? [];
  let stack: number | undefined;
  let soul: string | undefined;
  let source: DropStateResult['source'] = 'record';
  let forgedSoul: string | undefined;
  if (claim.soul !== undefined) {
    const want = claim.soul;
    stack = nearest(bucket, claim, (st) => sameSoul(st.soul, want));
    if (stack !== undefined) soul = bucket[stack]!.soul;
    else if (a.pickedSoul?.(want)) { soul = want; source = 'picked'; }
    else forgedSoul = want;
  }
  // No soul claimed, or one the record does not hold: the drop came out of a stack holding none
  // (a claim never empties a recorded soul into the world, and never fills one).
  if (stack === undefined && source !== 'picked') stack = nearest(bucket, claim, (st) => st.soul === undefined);

  const theirs: ItemStateDoc = stack !== undefined ? bucket[stack]! : {};
  const state: PlacedItemState = {};
  let condition = theirs.condition;
  if (claim.condition !== undefined && (theirs.own || theirs.condition === undefined || claim.condition > theirs.condition)) {
    condition = claim.condition;
  }
  if (condition !== undefined) state.condition = condition;
  const charge = claim.charge ?? theirs.charge;
  if (charge !== undefined) state.charge = charge;
  if (soul !== undefined) state.soul = soul;
  return { state, ...(stack !== undefined ? { stack } : {}), source, ...(forgedSoul !== undefined ? { forgedSoul } : {}) };
}
