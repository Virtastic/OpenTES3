// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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
//   condition  the record's: wear is the peer's. A lower claim stands for an `own` record (#233:
//              a lockpick wears on the client) or a stack with no recorded wear; all clamped to
//              the record's maximum like a declaration (OT3-322). A claim ABOVE the record (a
//              repair) stands only on a cause the server sees at the drop (OT3-973): an NPC
//              smith's repair window open with gold gone; else the record's, counted.
//   charge     a lower claim stands (casting from an item is the client's); a higher one up to
//              the natural recharge since the dropper's last declaration (OT3-973), else clipped
//              to it and counted. Clamped to the maximum.
// A hammer's repair or a soul-gem recharge the dropper has not declared yet (the drop came
// within the 2 s diff) has no cause the server can see here: the placement holds the record's
// figure (a fidelity loss on that one fast drop, never an item).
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
  /** OT3-973: what explains a raise at this drop (playerstate.ts dropRaiseCauses): repairs > 0 a
   *  smith's service, naturalCharge the charge points regained since the last declaration.
   *  Absent: none (a raise keeps the record's). */
  causes?: { repairs: number; naturalCharge: number };
}

export interface DropStateResult {
  state: PlacedItemState;
  /** Index in `bucket` of the stack the drop came out of (the caller debits that one). */
  stack?: number;
  /** 'record': the record spoke; 'picked': a picked-up soul; 'claim': no record to judge by. */
  source: 'record' | 'picked' | 'claim';
  /** A soul the client claimed that the record does not hold (dropped from the placement). */
  forgedSoul?: string;
  /** OT3-973: raises with no cause: the record's figure was placed instead. */
  unbelieved?: { field: 'condition' | 'charge'; claimed: number; kept: number }[];
}

const sameSoul = (a: string | undefined, b: string): boolean => a !== undefined && a.toLowerCase() === b.toLowerCase();

function clamp(v: number | undefined, max: number | undefined): number | undefined {
  if (v === undefined) return undefined;
  return max !== undefined && max > 0 ? Math.min(v, max) : v;
}

/** The stack among those `ok` accepts whose wear and charge are nearest the claim; ties go to the
 *  later stack (a drop's debit takes stacks from the tail, server.ts debitInventory). Finding 2773: a stack without a figure is as
 *  new, so it is as far from the claim as the full one is (`max`; not known: just behind an exact match): it was as near as the
 *  worn one itself, and the worn sword on the floor was the new one off the record. */
function nearest(bucket: readonly ItemStateDoc[], claim: PlacedItemState, ok: (st: ItemStateDoc) => boolean, max?: DropStateArgs['max']): number | undefined {
  const off = (said: number | undefined, has: number | undefined, full: number | undefined): number =>
    said === undefined ? 0 : has !== undefined ? Math.abs(said - has) : full !== undefined && full > 0 ? Math.abs(said - full) : 0.5;
  let best: number | undefined;
  let bestD = Infinity;
  bucket.forEach((st, i) => {
    if (!ok(st)) return;
    const d = off(claim.condition, st.condition, max?.h) + off(claim.charge, st.charge, max?.ch);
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
    stack = nearest(bucket, claim, (st) => sameSoul(st.soul, want), a.max);
    if (stack !== undefined) soul = bucket[stack]!.soul;
    else if (a.pickedSoul?.(want)) { soul = want; source = 'picked'; }
    else forgedSoul = want;
  }
  // No soul claimed, or one the record does not hold: the drop came out of a stack holding none
  // (a claim never empties a recorded soul into the world, and never fills one).
  if (stack === undefined && source !== 'picked') stack = nearest(bucket, claim, (st) => st.soul === undefined, a.max);

  const theirs: ItemStateDoc = stack !== undefined ? bucket[stack]! : {};
  const state: PlacedItemState = {};
  const repairs = a.causes?.repairs ?? 0, natural = Math.max(0, a.causes?.naturalCharge ?? 0);
  const unbelieved: NonNullable<DropStateResult['unbelieved']> = [];
  let condition = theirs.condition;
  if (claim.condition !== undefined) {
    if (theirs.condition === undefined) condition = claim.condition; // no recorded wear: pristine
    else if (claim.condition > theirs.condition + 0.5) {
      if (repairs > 0) condition = claim.condition;
      else unbelieved.push({ field: 'condition', claimed: claim.condition, kept: theirs.condition });
    } else if (theirs.own) condition = claim.condition;
  }
  if (condition !== undefined) state.condition = condition;
  let charge = theirs.charge;
  if (claim.charge !== undefined) {
    const mx = a.max?.ch;
    if (theirs.charge === undefined || claim.charge <= theirs.charge + natural + 0.5
      || (mx !== undefined && mx > 0 && theirs.charge + natural >= mx)) charge = claim.charge;
    else {
      charge = clamp(theirs.charge + natural, mx)!;
      unbelieved.push({ field: 'charge', claimed: claim.charge, kept: charge });
    }
  }
  if (charge !== undefined) state.charge = charge;
  if (soul !== undefined) state.soul = soul;
  return { state, ...(stack !== undefined ? { stack } : {}), source, ...(forgedSoul !== undefined ? { forgedSoul } : {}),
    ...(unbelieved.length > 0 ? { unbelieved } : {}) };
}
