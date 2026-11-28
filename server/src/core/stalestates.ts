// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-968: WHILE THE PEER'S AVATAR REPORT IS STALE, THE RECORD STILL SPEAKS FOR EACH STACK.
// The peer reports a player's avatar item states (wear, charge, soul) only while that player is
// "driving" (lastInputAt, set by the client's own input frames). With no fresh report the
// declaration merge (playerstate.ts handleInventory) used to take the client's states
// WHOLESALE, so a modified client that withheld input frames for 5 s became the record's writer:
// it declared any soul into any gem, every item at full condition, every charge refilled.
//
// The rule, per stack (a claimed stack is paired with the record stack it describes, by state,
// not by position: stacks shift and reorder between declarations):
//   worse      a claim that makes the item WORSE (lower condition, spent charge, a soul gone) is
//              the client's: that is how items change while nobody else is watching.
//   condition  a raise needs a repair the server saw in this declaration: a repair tool (an
//              `own` stack) wore or was used up -- one raised stack per use -- or an NPC smith's
//              repair window was open while gold fell (any number). Otherwise the record's.
//   charge     a raise up to the natural recharge since the record's last word on it (time and
//              rests/waits the server saw, at a generous rate) always stands; past that it needs
//              a filled soul gem the record held to have been used (one raised stack per gem).
//              Otherwise clipped to the record's charge plus the natural recharge.
//   soul       the record's. A different or new soul only when it is one this player picked up
//              from the world (pickedsouls.ts credit, spent). Removing one is "worse".
//   stale      a stack the peer changed after the client took its snapshot (OT3-278 statesSeen)
//              keeps the record's state outright, as on the fresh path.
// A claimed stack the record has no stack for is a new item (bought, looted, picked up) when the
// record count grew by it: judged against a pristine item, so any wear and charge stand (a soul
// still needs a credit). Past that growth it is judged against the record's worst stack.
// Every claim not believed is counted (opentes3_item_state_stale_total{result}) and noted as an
// anomaly once per distinct claim, observe only: nothing is refused, no message is sent.
// HONEST LATENESS LOSES NOTHING: a peer report that arrives late still merges as before (it is
// not gated on freshness), and every way an honest client raises a state has a cause above.
//
// OT3-973: THE SAME CAUSES WHILE THE REPORT IS FRESH (mode 'fresh'). The fresh-report merge took
// the client's charge in both directions and any condition rise, so a modified client that kept
// driving refilled and repaired for free -- the fresh path had become the weaker of the two. In
// 'fresh' mode the record (the peer's last word, merged) is the base each claimed stack is judged
// against, and only where the claim differs from it: a raise of condition or charge needs the
// same server-seen cause as above (else the record's, charge clipped to record + natural, counted
// once per distinct claim); spending charge stands (a cast is the client's); the rest stays the
// one-writer rule's -- wear on a non-`own` stack and the soul are the peer's (a lower claimed
// condition, a soul the claim swaps or drops, keep the record's, uncounted: the client's engine
// trails the peer), a soul fills an empty gem only on a pickup credit, and a field the claim
// leaves out keeps the record's. The peer's own report never passes through here: it merges in
// handleAvatarItemStatesBatch as the engine's truth.
import type { ItemStateDoc } from '../persist/playerstore';
import type { Player } from './players';

/** A time skip the server saw (rest, wait, jail, travel): natural recharge on the engine
 *  (World::advanceTime), so a stale-report charge rise it explains stands. */
export function noteTimeSkip(p: Player, hours: unknown): void {
  if (typeof hours === 'number' && Number.isFinite(hours) && hours > 0) p.restHoursTotal = (p.restHoursTotal ?? 0) + hours;
}

/** Charge points per second of natural recharge allowed. Vanilla fMagicItemRechargePerSecond is
 *  0.05; this is 20x that (mods raise the GMST), the same figure the OT3-322 observer uses. */
export const STALE_RECHARGE_PER_S = 1;
/** Real seconds per rested game hour at the vanilla time scale (30): World::advanceTime
 *  recharges hours x 3600 / timeScale seconds' worth. */
export const REAL_S_PER_REST_HOUR = 120;

export interface StaleCauses {
  /** Raised stacks a repair explains (tool uses spent; Infinity for a smith's service). */
  repairs: number;
  /** Raised stacks a soul-gem recharge explains (filled gems used up or emptied). */
  recharges: number;
  /** Charge points any stack may have regained naturally since the record's last word. */
  naturalCharge: number;
}

export interface StaleJudgeArgs {
  /** The client's parsed claim (record id -> positional bucket). */
  claim: Record<string, ItemStateDoc[]>;
  /** The record's states before this declaration (doc.itemStates). */
  record: Record<string, ItemStateDoc[]>;
  /** How many of each record the declaration says the pack holds now. */
  countNow: ReadonlyMap<string, number>;
  causes: StaleCauses;
  /** The record's maximum condition (h) and charge (ch), when known. */
  max?: (recId: string) => { h?: number; ch?: number } | undefined;
  /** Spends a soul this player picked up lately (pickedsouls.ts takePickedSoul). */
  pickedSoul?: (recId: string, soul: string) => boolean;
  /** The peer changed record stack `i` after the client's snapshot (OT3-278 statesSeen). */
  stalePeer?: (recId: string, i: number) => boolean;
  /** OT3-973: 'fresh' while the peer reports the avatar (wear and the soul are the peer's, see
   *  the header); 'stale' (the default) otherwise. */
  mode?: 'stale' | 'fresh';
}

export type StaleUnbelieved = { recId: string; field: 'soul' | 'condition' | 'charge'; claimed: string | number | null; kept: string | number | null };

export interface StaleJudgeResult {
  states: Record<string, ItemStateDoc[]>;
  /** Claims not believed (the record's value kept). */
  unbelieved: StaleUnbelieved[];
  /** Raises taken on a server-seen cause, by cause. */
  explained: { repair: number; recharge: number; natural: number; picked: number };
}

const nSize = (st: ItemStateDoc | undefined): number => Math.max(1, st?.n ?? 1);
const soulEq = (a: string | undefined, b: string | undefined): boolean =>
  a === undefined ? b === undefined : b !== undefined && a.toLowerCase() === b.toLowerCase();
const sameState = (a: ItemStateDoc, b: ItemStateDoc): boolean =>
  a.condition === b.condition && a.charge === b.charge && soulEq(a.soul, b.soul);
// An absent condition/charge is a pristine item (the engine's -1: full).
const val = (v: number | undefined): number => (v === undefined ? Infinity : v);
function dist(a: ItemStateDoc, b: ItemStateDoc): number {
  let d = 0;
  for (const f of ['condition', 'charge'] as const) {
    const x = a[f], y = b[f];
    if (x === undefined && y === undefined) continue;
    d += x === undefined || y === undefined ? 1e6 : Math.abs(x - y);
  }
  return d;
}

/** Pairs each claimed stack with the record stack it most plausibly is (index into `rec`). */
function pairStacks(claim: readonly ItemStateDoc[], rec: readonly ItemStateDoc[]): (number | undefined)[] {
  const pair: (number | undefined)[] = claim.map(() => undefined);
  const used = new Set<number>();
  const pass = (want: (c: ItemStateDoc) => boolean, ok: (c: ItemStateDoc, r: ItemStateDoc) => boolean): void => {
    claim.forEach((c, i) => {
      if (pair[i] !== undefined || !want(c)) return;
      let best: number | undefined, bestD = Infinity;
      rec.forEach((r, j) => {
        if (used.has(j) || !ok(c, r)) return;
        const d = dist(c, r);
        if (d < bestD) { best = j; bestD = d; }
      });
      if (best !== undefined) { pair[i] = best; used.add(best); }
    });
  };
  pass(() => true, (c, r) => sameState(c, r)); // unchanged stacks first, wherever they moved
  pass((c) => c.soul !== undefined, (c, r) => soulEq(c.soul, r.soul)); // a gem keeps its soul
  pass((c) => c.soul === undefined, (_c, r) => r.soul === undefined);
  pass(() => true, () => true);
  return pair;
}

export function judgeStaleStates(a: StaleJudgeArgs): StaleJudgeResult {
  const unbelieved: StaleUnbelieved[] = [];
  const explained = { repair: 0, recharge: 0, natural: 0, picked: 0 };
  let repairs = a.causes.repairs, recharges = a.causes.recharges;
  const natural = Math.max(0, a.causes.naturalCharge);
  const states: Record<string, ItemStateDoc[]> = {};

  const fresh = a.mode === 'fresh';
  const judge = (recId: string, mine: ItemStateDoc, base: ItemStateDoc): ItemStateDoc => {
    const max = a.max?.(recId);
    const out: ItemStateDoc = {};
    if (mine.n !== undefined) out.n = mine.n;
    if (mine.own) out.own = true;
    // condition
    if (fresh && mine.condition === undefined) {
      if (base.condition !== undefined) out.condition = base.condition; // left out: the record's
    } else if (fresh && !mine.own && val(mine.condition) <= val(base.condition)) {
      // Wear is the peer's (it swings the weapon); a stack it has no figure for takes the claim.
      const c = base.condition ?? mine.condition;
      if (c !== undefined) out.condition = c;
    } else if (val(mine.condition) <= val(base.condition)) {
      if (mine.condition !== undefined) out.condition = mine.condition;
    } else if (repairs > 0) {
      repairs--; explained.repair++;
      if (mine.condition !== undefined) out.condition = mine.condition;
    } else {
      if (base.condition !== undefined) out.condition = base.condition;
      unbelieved.push({ recId, field: 'condition', claimed: mine.condition ?? null, kept: base.condition ?? null });
    }
    // charge
    if (fresh && mine.charge === undefined) {
      if (base.charge !== undefined) out.charge = base.charge; // left out: the record's
    } else if (val(mine.charge) <= val(base.charge)) {
      if (mine.charge !== undefined) out.charge = mine.charge;
    } else if (val(mine.charge) <= base.charge! + natural + 0.5 || (max?.ch !== undefined && max.ch > 0 && base.charge! + natural >= max.ch)) {
      explained.natural++;
      if (mine.charge !== undefined) out.charge = mine.charge;
    } else if (recharges > 0) {
      recharges--; explained.recharge++;
      if (mine.charge !== undefined) out.charge = mine.charge;
    } else {
      const kept = base.charge! + natural; // base.charge is defined: val(mine) > val(base) above
      out.charge = kept;
      unbelieved.push({ recId, field: 'charge', claimed: mine.charge ?? null, kept });
    }
    // soul
    if (fresh) {
      // The peer's outright (the trap resolves in the avatar's gem); the one soul a client may
      // name is one the server handed it in a placement it picked up, on a stack holding none.
      if (base.soul !== undefined) out.soul = base.soul;
      else if (mine.soul !== undefined && a.pickedSoul?.(recId, mine.soul)) { explained.picked++; out.soul = mine.soul; }
    } else if (mine.soul === undefined || soulEq(mine.soul, base.soul)) {
      if (mine.soul !== undefined) out.soul = base.soul!; // the record's spelling
    } else if (a.pickedSoul?.(recId, mine.soul)) {
      explained.picked++;
      out.soul = mine.soul;
    } else {
      if (base.soul !== undefined) out.soul = base.soul;
      unbelieved.push({ recId, field: 'soul', claimed: mine.soul, kept: base.soul ?? null });
    }
    return out;
  };

  for (const [recId, bucket] of Object.entries(a.claim)) {
    const rec = a.record[recId] ?? [];
    const pair = pairStacks(bucket, rec);
    const recN = rec.reduce((s, st) => s + nSize(st), 0);
    let gained = Math.max(0, (a.countNow.get(recId) ?? 0) - recN);
    // The record's worst stack: what an unaccounted stack is judged against (never an upgrade).
    const worst: ItemStateDoc = {};
    for (const st of rec) {
      if (st.condition !== undefined) worst.condition = Math.min(worst.condition ?? Infinity, st.condition);
      if (st.charge !== undefined) worst.charge = Math.min(worst.charge ?? Infinity, st.charge);
    }
    states[recId] = bucket.map((mine, i) => {
      const j = pair[i];
      if (j !== undefined) {
        if (a.stalePeer?.(recId, j)) return { ...rec[j]!, ...(mine.n !== undefined ? { n: mine.n } : {}) };
        return judge(recId, mine, rec[j]!);
      }
      if (gained >= nSize(mine)) { gained -= nSize(mine); return judge(recId, mine, {}); }
      gained = 0;
      return judge(recId, mine, worst);
    });
  }
  // A record the pack still holds but the claim left out keeps its states (an absent bucket
  // would read as pristine: a free repair and refill).
  for (const [recId, bucket] of Object.entries(a.record)) {
    if (!(recId in states) && (a.countNow.get(recId) ?? 0) > 0) states[recId] = bucket.map((st) => ({ ...st }));
  }
  return { states, unbelieved, explained };
}
