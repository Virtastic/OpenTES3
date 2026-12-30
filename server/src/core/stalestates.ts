// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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
// still needs a credit). Past that growth it is a PIECE of a record stack with units to spare, at
// that stack's state (OT3-1063 finding 542: the engine splits one off a stack when it is used),
// and only with no such units left is it judged against the record's worst stack.
// OT3-991: unless a stack of that record LEFT the pack lately (core/leftstates.ts): a grown stack
// is then judged against the parked state it most plausibly is (`parked`; paired by state), not
// as new -- declaring a worn sword away and back is no repair. The record stacks this declaration
// takes off the pack are returned (`left`) for the caller to park.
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
  /** Finding 1697: the claim says which of the peer's changes its client had applied (statesSeen). */
  sawPeer?: boolean;
  /** OT3-991: the states of stacks of this record that left the pack lately (leftstates.ts
   *  parkedStates): what a stack the count grew by is judged against instead of a pristine item.
   *  Absent or empty: a new item (a barter buy, the caller decides). */
  parked?: (recId: string) => readonly ItemStateDoc[] | undefined;
  /** OT3-3843: this parked state (the very object `parked` gave) is back in the pack with its soul (pickedsouls.ts: the note of it is spent). */
  soulBack?: (recId: string, st: ItemStateDoc) => void;
  /** OT3-991: how many of each record the pack held before this declaration (the doc's counts).
   *  A bucket lists stateful stacks, not every unit, so the growth the parked states may explain
   *  is measured against this: a stack the server credited first (a take) is no growth. Absent:
   *  the record's stacks. */
  countBefore?: ReadonlyMap<string, number>;
}

export type StaleUnbelieved = { recId: string; field: 'soul' | 'condition' | 'charge'; claimed: string | number | null; kept: string | number | null };

export interface StaleJudgeResult {
  states: Record<string, ItemStateDoc[]>;
  /** Claims not believed (the record's value kept). */
  unbelieved: StaleUnbelieved[];
  /** Raises taken on a server-seen cause, by cause. */
  explained: { repair: number; recharge: number; natural: number; picked: number; parked: number };
  /** OT3-991: per record, the stateful stacks of the record this declaration took off the pack. */
  left: Record<string, ItemStateDoc[]>;
  /** OT3-991: per record, the grown stacks judged against a parked state (an index into
   *  parked(recId)) and what was stored for each. */
  fromParked: Record<string, { parked: number; stored: ItemStateDoc }[]>;
}

const nSize = (st: ItemStateDoc | undefined): number => Math.max(1, st?.n ?? 1);
/** OT3-1475: A SOUL NEVER LEAVES A GEM THAT STAYS IN THE PACK. Recharging or enchanting with a
 *  soul gem consumes the gem (the count falls and the stack leaves the record); only Azura's
 *  Star is emptied in place. So a report or a claim that holds as many gems but one soul fewer
 *  describes a body or an engine that lost track of which gem is which (the peer's avatar
 *  reconciling a pack that changed under it, a client snapshot taken while a container op
 *  landed), never something a player did: the record's soul stays on that gem. Nothing is
 *  gained by it either way, so it is not counted as an unbelieved claim. */
export function soulStaysInPack(recId: string): boolean {
  return recId.toLowerCase() !== 'misc_soulgem_azura';
}
const soulEq = (a: string | undefined, b: string | undefined): boolean =>
  a === undefined ? b === undefined : b !== undefined && a.toLowerCase() === b.toLowerCase();
const stateful = (st: ItemStateDoc): boolean => st.condition !== undefined || st.charge !== undefined || st.soul !== undefined;
/** Worse stacks first: lower condition, then lower charge (an absent figure is full). */
function worse(x: ItemStateDoc, y: ItemStateDoc): number {
  const cmp = (p: number, q: number): number => (p < q ? -1 : p > q ? 1 : 0);
  return cmp(val(x.condition), val(y.condition)) || cmp(val(x.charge), val(y.charge));
}
/** Finding 1700: the page and the body recharge an item each on its own, a twentieth of a point a second, and are a little
 *  apart. A cast costs at least a point: less than this between them is no cast. */
export const CHARGE_DRIFT = 0.5;
/** Finding 2502: from here on a body is told the record's figure: four seconds behind, and still well short of a cast. */
export const CHARGE_LAG = 0.2;
/** Finding 1700: THE PAGE'S LAST DECLARATION ALREADY SAYS WHAT THIS BUCKET SAYS (every unit with a state; a charge to
 *  within CHARGE_DRIFT). Told again it writes nothing, or it undoes what the page did since and
 *  has not declared yet: a sword a smith was just paid for was worn again, a ring filled with a soul gem was empty, Azura's
 *  Star had its soul back (finding 1697). */
export function pageHas(claim: readonly ItemStateDoc[] | undefined, bucket: readonly ItemStateDoc[]): boolean {
  const near = (a: number | undefined, b: number | undefined, d: number): boolean =>
    a === b || (a !== undefined && b !== undefined && Math.abs(a - b) < d);
  const left = (claim ?? []).map(nSize);
  return bucket.every((st) => {
    let need = stateful(st) ? nSize(st) : 0;
    (claim ?? []).forEach((c, i) => {
      if (need <= 0 || !soulEq(c.soul, st.soul) || !near(c.condition, st.condition, 0.5) || !near(c.charge, st.charge, CHARGE_DRIFT)) return;
      const k = Math.min(need, left[i]!);
      left[i]! -= k; need -= k;
    });
    return need <= 0;
  });
}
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

/** Pairs each claimed stack with the record stack it most plausibly is (index into `rec`).
 *  `nearest` (OT3-1024): of equally plausible record stacks, the one nearest the claim's own
 *  position (else the first): units the record cannot tell apart keep the claim's order. */
function pairStacks(claim: readonly ItemStateDoc[], rec: readonly ItemStateDoc[], nearest = false): (number | undefined)[] {
  const pair: (number | undefined)[] = claim.map(() => undefined);
  const used = new Set<number>();
  const pass = (want: (c: ItemStateDoc) => boolean, ok: (c: ItemStateDoc, r: ItemStateDoc) => boolean): void => {
    claim.forEach((c, i) => {
      if (pair[i] !== undefined || !want(c)) return;
      let best: number | undefined, bestD = Infinity;
      rec.forEach((r, j) => {
        if (used.has(j) || !ok(c, r)) return;
        const d = dist(c, r);
        if (d < bestD || (nearest && d === bestD && Math.abs(j - i) < Math.abs(best! - i))) { best = j; bestD = d; }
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

/** OT3-1024: THE PEER'S REPORT OF A RECORD, LAID ON THE RECORD'S OWN ORDER. A bucket is
 *  positional (one entry per stack, in the OWNER'S inventory order: its declarations set it, a
 *  credit appends, a drop or put takes the tail), but the avatar's body holds its own stacks in
 *  its own order: two gems re-added after a relog, a stack split there by a state write. The
 *  report was merged index by index and replaced the record's order with the body's, and the
 *  owner's client, handed that bucket (SelfItemStates), wrote it onto its own stacks by position
 *  -- a write that never clears a soul -- so a filled and an empty petty gem the two engines held
 *  in opposite orders became two filled gems on the owner's engine (s1030 leg 2 retry, 88b3e8a1:
 *  the empty gem dropped and picked up went to the back of the owner's pack only).
 *  The report is now taken unit by unit and each unit is paired with the record unit it most
 *  plausibly is (pairStacks: same state, then same soul, then soulless to soulless, then any);
 *  `merge(theirs, mine, i)` decides each unit's state (`i`: the record stack it is, -1 a unit the
 *  record lists no state for), and the result keeps the record's stacks, in the record's order.
 *  `count` is how many the record holds (the units past the bucket's are plain). */
export function alignToRecord(theirs: readonly ItemStateDoc[], mine: readonly ItemStateDoc[], count: number,
  merge: (theirs: ItemStateDoc, mine: ItemStateDoc, i: number) => ItemStateDoc): ItemStateDoc[] {
  const bare = (st: ItemStateDoc): ItemStateDoc => {
    const o: ItemStateDoc = {};
    if (st.condition !== undefined) o.condition = st.condition;
    if (st.charge !== undefined) o.charge = st.charge;
    if (st.soul !== undefined) o.soul = st.soul;
    if (st.own) o.own = true;
    return o;
  };
  // OT3-1444: A RECORD WITH NO STATE ON EITHER SIDE (gold, arrows, ingredients) IS ITS SIZES.
  // The unit-by-unit pairing below is quadratic in the units: a 25,000-gold purse (s431's
  // setup on 2cdbf4ea) blocked the server's event loop for 18-29 s on each avatar report, and
  // the sim peer, hearing nothing for 12 s, reconnected. Every unit here is plain, so every
  // pairing gives the same answer: the record's stacks at their sizes, then the plain units
  // past them as one run.
  const plain = (st: ItemStateDoc): boolean => !stateful(st) && !st.own;
  if (theirs.every(plain) && mine.every(plain)) {
    const res: ItemStateDoc[] = mine.map((st) => ({ n: nSize(st) }));
    const listed = res.reduce((s, st) => s + (st.n as number), 0);
    if (count > listed) res.push({ n: count - listed });
    return res;
  }
  const recUnits: { st: ItemStateDoc; i: number }[] = [];
  mine.forEach((st, i) => { for (let k = 0; k < nSize(st); k++) recUnits.push({ st: bare(st), i }); });
  while (recUnits.length < count) recUnits.push({ st: {}, i: -1 });
  const theirUnits: ItemStateDoc[] = [];
  for (const st of theirs) for (let k = 0; k < nSize(st); k++) theirUnits.push(bare(st));
  const pair = pairStacks(theirUnits, recUnits.map((u) => u.st), true);
  const out: (ItemStateDoc | undefined)[] = recUnits.map(() => undefined);
  pair.forEach((r, t) => { if (r !== undefined) out[r] = bare(merge(theirUnits[t]!, recUnits[r]!.st, recUnits[r]!.i)); });
  // Back to stacks: each record stack keeps its size where its units agree (runs otherwise); the
  // plain units the bucket did not list follow as their own runs.
  const res: ItemStateDoc[] = [];
  const key = (st: ItemStateDoc): string => JSON.stringify([st.condition ?? null, st.charge ?? null, st.soul?.toLowerCase() ?? null, st.own ?? false]);
  let u = 0;
  const plainFrom = recUnits.findIndex((x) => x.i === -1);
  const end = plainFrom < 0 ? recUnits.length : plainFrom;
  while (u < end) {
    const i = recUnits[u]!.i;
    let v = u;
    while (v < end && recUnits[v]!.i === i) v++;
    for (let a = u; a < v;) {
      const st = out[a] ?? recUnits[a]!.st;
      let b = a + 1;
      while (b < v && key(out[b] ?? recUnits[b]!.st) === key(st)) b++;
      res.push({ n: b - a, ...st });
      a = b;
    }
    u = v;
  }
  if (plainFrom >= 0) {
    // Listed, as the body's report lists every unit (the debit takes a put's units off the
    // bucket's tail: a fresh gem the bucket leaves unlisted would cost the filled one its soul).
    const last = recUnits.length - 1;
    for (let a = plainFrom; a <= last;) {
      const st = out[a] ?? {};
      let b = a + 1;
      while (b <= last && key(out[b] ?? {}) === key(st)) b++;
      res.push({ n: b - a, ...st });
      a = b;
    }
  }
  return res;
}

export function judgeStaleStates(a: StaleJudgeArgs): StaleJudgeResult {
  const unbelieved: StaleUnbelieved[] = [];
  const explained = { repair: 0, recharge: 0, natural: 0, picked: 0, parked: 0 };
  const left: Record<string, ItemStateDoc[]> = {};
  const fromParked: Record<string, { parked: number; stored: ItemStateDoc }[]> = {};
  let repairs = a.causes.repairs, recharges = a.causes.recharges;
  const natural = Math.max(0, a.causes.naturalCharge);
  const states: Record<string, ItemStateDoc[]> = {};

  // `fresh`: the one-writer rule for a stack the peer reports (wear and the soul are its own). A
  // parked state (OT3-991) is judged by the stale rule on both paths: the peer's avatar no longer
  // holds that stack, so only a raise past it needs a cause; wear and an emptied gem stand.
  // `held`: `base` is the record stack this claimed stack IS (paired with the record), not a
  // parked or a worst-case guess: only then is a soul it lacks one the pack kept (OT3-1475).
  const judge = (recId: string, mine: ItemStateDoc, base: ItemStateDoc, fresh = a.mode === 'fresh', held = false): ItemStateDoc => {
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
      // Finding 1697: but Azura's Star is emptied in place by the owner's enchanting or recharging, which the avatar never does.
      const starUsed = held && a.sawPeer === true && mine.soul === undefined && !soulStaysInPack(recId);
      if (base.soul !== undefined) { if (!starUsed) out.soul = base.soul; }
      else if (mine.soul !== undefined && a.pickedSoul?.(recId, mine.soul)) { explained.picked++; out.soul = mine.soul; }
    } else if (held && mine.soul === undefined && base.soul !== undefined && soulStaysInPack(recId)) {
      out.soul = base.soul; // OT3-1475: a gem kept in the pack is not emptied (soulStaysInPack)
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
    // Which claimed stacks the count grew by (new items, or ones back from the parked states).
    const countNow = a.countNow.get(recId) ?? 0;
    const had = a.countBefore ? a.countBefore.get(recId) ?? 0 : recN;
    const grown: number[] = [];
    bucket.forEach((mine, i) => {
      if (pair[i] !== undefined) return;
      if (gained >= nSize(mine)) { gained -= nSize(mine); grown.push(i); } else gained = 0;
    });
    // Finding 542: one used out of a stack of new ones is a claimed stack more with no growth. It
    // was judged against the worst stack: a fresh pick took over the old one's wear. The units its
    // record stack has over (its size less what already pairs with it) say whose piece it is.
    const spare = rec.map((st) => nSize(st));
    pair.forEach((j, i) => { if (j !== undefined) spare[j] = Math.max(0, spare[j]! - nSize(bucket[i])); });
    const pieceOf = new Map<number, number>();
    bucket.forEach((mine, i) => {
      if (pair[i] !== undefined || grown.includes(i)) return;
      let best: number | undefined;
      rec.forEach((r, j) => {
        if (spare[j]! < nSize(mine) || (mine.soul !== undefined && !soulEq(mine.soul, r.soul))) return;
        if (best === undefined || dist(mine, r) < dist(mine, rec[best]!)) best = j;
      });
      if (best !== undefined) { pieceOf.set(i, best); spare[best]! -= nSize(mine); }
    });
    // Only as far as the pack's count grew: stacks the server credited first are their own.
    let growth = Math.max(0, countNow - had);
    const parkedFor: number[] = [];
    for (let g = grown.length - 1; g >= 0 && growth > 0; g--) { parkedFor.unshift(grown[g]!); growth -= nSize(bucket[grown[g]!]); }
    const parked = parkedFor.length > 0 ? a.parked?.(recId) ?? [] : [];
    const back = parked.length > 0 ? pairStacks(parkedFor.map((i) => bucket[i]!), parked) : [];
    const backOf = new Map<number, number>();
    parkedFor.forEach((i, g) => { if (back[g] !== undefined) backOf.set(i, back[g]!); });
    states[recId] = bucket.map((mine, i) => {
      const j = pair[i] ?? pieceOf.get(i);
      if (j !== undefined) {
        if (a.stalePeer?.(recId, j)) return { ...rec[j]!, ...(mine.n !== undefined ? { n: mine.n } : {}) };
        return judge(recId, mine, rec[j]!, a.mode === 'fresh', true);
      }
      const k = backOf.get(i);
      if (k !== undefined) {
        // OT3-991: back from the pack's recent past: judged as the stack it left as.
        const { n: _n, ...base } = parked[k]!;
        const stored = judge(recId, mine, base, false);
        explained.parked++;
        if (stored.soul !== undefined && soulEq(stored.soul, base.soul)) a.soulBack?.(recId, parked[k]!);
        (fromParked[recId] ??= []).push({ parked: k, stored });
        return stored;
      }
      if (grown.includes(i)) return judge(recId, mine, {});
      return judge(recId, mine, worst);
    });
    // OT3-991: the record stacks no claimed stack is, as far as the count fell (worst first).
    let fell = had - countNow;
    if (fell > 0) {
      const used = new Set(pair.filter((j): j is number => j !== undefined));
      const gone = rec.filter((st, j) => !used.has(j) && stateful(st)).sort(worse);
      for (const st of gone) {
        if (fell <= 0) break;
        (left[recId] ??= []).push({ ...st });
        fell -= nSize(st);
      }
    }
  }
  // A record the pack still holds but the claim left out keeps its states (an absent bucket
  // would read as pristine: a free repair and refill).
  for (const [recId, bucket] of Object.entries(a.record)) {
    if (recId in states) continue;
    if ((a.countNow.get(recId) ?? 0) > 0) states[recId] = bucket.map((st) => ({ ...st }));
    else if (bucket.some(stateful)) left[recId] = bucket.filter(stateful).map((st) => ({ ...st })); // OT3-991: it left
  }
  return { states, unbelieved, explained, left, fromParked };
}
