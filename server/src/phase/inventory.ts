// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-272 (P10): PER-CHARACTER NPC / CONTAINER INVENTORY AND LOCKS FROM QUESTS.
//
// capture.ts records a quest's AddItem / RemoveItem on a ref as the causer's `invDelta` fact and
// a scripted Lock / Unlock as their `lock` fact. This module is what those facts MEAN on the
// request paths; worldstate.ts only calls it at the container / take / lock / door sites.
//
// HOW A CLIENT LEARNS A CONTAINER'S CONTENTS. Every engine holds its own copy of an NPC's or a
// chest's inventory from the content files. The server's row (CellDoc.containers[ref], OT3-82
// per-character `views`) overrides that copy absolutely (objects.lua setContainerContents ->
// reconcile) whenever it is sent: in WorldCellState / CellSnapshotReplace `containers`, in the
// ContainerState answering a ContainerOpen (chest, corpse, barter), and per item in
// ContainerUpdate. Pickpocketing a LIVE NPC reads the viewer's local copy, which the cell state's
// row (if any) last set; its takes are ContainerOpRequests marked `pick`, whose detection the
// cell's holder rolls (OT3-386, core/pickpocket.ts).
//
// So THE VIEWER'S CONTENTS of ref R = (their own view, else the shared row) + the invDelta that
// the viewer's EFFECTIVE world (worldstate viewerOf: stronghold host > party anchor > own) holds
// for R (withInvDelta). Applied in exactly the places a row reaches one human: cellStateBody
// (facts.ts applyViewerFacts), ContainerOpen's ContainerState, and the take arithmetic below.
// The shared row and the peer never carry anybody's delta; a VARIANT for phase K carries the
// delta K's members agree on (variantInvDelta).
//
// TAKING (planTake). Let V = the count of item X in the taker's base (own view / shared row) and
// D = their world's invDelta[X]. The viewer is shown max(0, V + D).
//   owner (the delta is their own character's):
//     fromDelta = min(n, max(0, D))        -- a quest gift is consumed FIRST, from the fact
//     fromBase  = n - fromDelta            -- must be <= V + min(0, D)
//     the fact goes to D - fromDelta (cleared at 0), the row loses fromBase.
//   anyone else seeing that world (a party follower, a stronghold guest is refused earlier):
//     fromDelta = 0: they may take only what the base holds net of the delta's removals. An item
//     that exists only through the anchor's quest is the anchor's to recover.
// Every unit of a gift therefore leaves the world exactly once: the fact can only go down by what
// the owner takes, the base never gains it, and nobody else's arithmetic includes it. A quest
// item (OT3-165: the base copy never depletes) still consumes the delta part, so a gift can be
// recovered at most once even when it is a quest item.
//
// THE ECHO OF A SCRIPT ITEM OP (InvEcho). Besides the ScriptEffect, an engine that ran AddItem on
// a ref reports the item move itself (objects.lua OT3-72 flushScriptItemOps): a ContainerOpRequest
// put/take when it knows the row, else a once-only ContainerOpen read. From the causer's client
// that op would land in their own view ON TOP of their fact (two copies); from the peer (every
// engine runs every script with [sharing] scriptClasses off) it would land in the SHARED row,
// i.e. in every player's corpse loot and pickpocket copy. So, on a phase-relevant ref:
//   - a human's op that matches their own just-captured effect (same ref, item, direction,
//     within the window) is answered ok and changes nothing;
//   - a peer op is held for the window and dropped if any attributed capture of the same (ref,
//     item, direction) is (or becomes) known; otherwise applied as a world effect, late;
//   - a peer's first-open seed has the amounts the peer itself reported for captured effects
//     taken back out (a gift added, a removal restored);
//   - and when the attributed report arrives only AFTER such a seed (the peer ran the script,
//     reported it unattributed, and seeded the row first), the amounts are taken back out of the
//     seeded row then (lateSeed), within the window and once.
//   - a HUMAN first-open seed (the holder's) has the opener's own world delta taken back out: the
//     opener's client already shows that delta on its local copy (the cell state's `invDeltas`,
//     or the engine ran the AddItem itself), so its declared contents include it.
//
// A GIFT ON A REF WITH NO ROW. The cell state then carries the viewer's delta itself
// (`invDeltas[ref]`, facts.ts applyViewerFacts), and the client adds it to its content-file copy
// once per session per ref (objects.lua applyInvDeltas; a fresh engine starts from the content
// files, so once per session is exactly right). Taking it from there is planTake's "no row"
// path. When a row appears later, the row (base) + delta replaces the local copy and
// `invDeltas` no longer names the ref, so the gift is never shown twice.
//
// LOCKS (effectiveLock). The lock a viewer's requests are judged by = their world's lock fact,
// else the shared doc's level (null = unlocked), else the CONTENT DEFAULT from the build-time
// table phase-locks.json (content-table.ts phaseLock: every phase-relevant ref that is locked in
// the content files), else unknown. HOW LOCK STATE REACHES THE SERVER: only as ObjectLock, which
// a client sends for a CHANGE it saw (objects.lua: the activation watch for a pick / key / Open
// spell, and the 1 s script-lock poll, whose first sighting of a ref is a silent baseline). So a
// ref nobody has changed has no doc row, and without the table the server cannot know that it
// is locked in the content files.
// ENFORCED (lockRefused): a ref their world's FACT locks (level > 0) refuses their ContainerOpen
// state, take/put ('locked') and open swing; and on a ref the table lists, with no fact of
// theirs, the doc row (else the content default) decides the same. So a chest or door that is
// locked in the content files and unlocked only by A's quest (A's lock{0} fact) is refused
// server-side to B, allowed to A. Honest clients never needed this: A's quest unlock is A's fact,
// never written to the doc or relayed (capture.ts), so B's engine keeps the content lock and B's
// own activation fails; this closes the hole for a modified client. A ref NOT in the table keeps
// the old rule (a shared or content lock is the engine's). No table = exactly the old behaviour.
// A hand unlock (lockpick, key, Open spell: capture.ts "hands") stays shared (doc null: opens it
// for everyone), and additionally clears the hand's own lock>0 fact.
// KNOWN GAP: a key-holder's activation unlocks and swings a door in one frame, and objects.lua
// sends the DoorState before the poll's ObjectLock; on a tabled door that first swing is refused
// (not stored or relayed; the holder still walks through, movement is client-authoritative).
// A teleport door's use is never seen by the server at all.
// DOORS: a door's swing is shared state (doc.doors, relayed). A swing by someone whose world has
// a lock fact on that door is PRIVATE: not stored, relayed open only to viewers it could be open
// for (doorOpenRelayed) and to the sim peer, whose avatar of the opener must not be stopped by a
// closed door (#199). The peer keeps ONE door: while it is open there, NPCs of every phase may
// pass it, which a viewer for whom it is locked sees as an NPC walking through a closed door.
import type { CellFacts, Fact } from './facts';

/** facts.ts MAX_INV_DELTA_ITEMS (not imported: facts.ts imports this module). */
const MAX_INV_DELTA_ITEMS = 64;

export type Item = { id: string; n: number };
export type InvDelta = Record<string, number>;

const lc = (s: string): string => s.toLowerCase();

/** The invDelta a fact set holds for one ref (undefined = none). */
export function invDeltaOf(facts: CellFacts | undefined, refKey: string): InvDelta | undefined {
  const f = facts?.[refKey];
  return f?.t === 'invDelta' || f?.t === 'lock' ? f.items : undefined; // OT3-1458: a lock carries its gift
}

/** The count of `id` (case-insensitive) in a list. */
export function countOf(items: readonly Item[], id: string): number {
  const k = lc(id);
  let n = 0;
  for (const i of items) if (lc(i.id) === k) n += i.n;
  return n;
}

/** `items` with `delta` laid over it: a new list (the input is untouched). Positive counts are
 *  added to the first entry of that id (else appended, in delta order), negative ones taken off
 *  and an entry at 0 dropped. No delta: the same contents, copied. */
export function withInvDelta(items: readonly Item[], delta: InvDelta | undefined): Item[] {
  const out = items.map((i) => ({ ...i }));
  if (!delta) return out;
  for (const id of Object.keys(delta).sort()) {
    let d = delta[id]!;
    if (!Number.isInteger(d) || d === 0) continue;
    if (d > 0) {
      const at = out.find((i) => lc(i.id) === lc(id));
      if (at) at.n += d; else out.push({ id, n: d });
      continue;
    }
    for (let i = 0; i < out.length && d < 0; i++) {
      if (lc(out[i]!.id) !== lc(id)) continue;
      const k = Math.min(out[i]!.n, -d);
      out[i]!.n -= k;
      d += k;
    }
  }
  return out.filter((i) => i.n > 0);
}

export type TakePlan = { ok: true; fromDelta: number; fromBase: number } | { ok: false };

/** The take arithmetic (see the header). base = V, delta = D for the item; owner = the delta is
 *  the taker's own character's. */
export function planTake(base: number, delta: number, n: number, owner: boolean): TakePlan {
  if (!Number.isInteger(n) || n <= 0) return { ok: false };
  const fromDelta = owner ? Math.min(n, Math.max(0, delta)) : 0;
  const fromBase = n - fromDelta;
  if (fromBase > base + Math.min(0, delta)) return { ok: false };
  return { ok: true, fromDelta, fromBase };
}

/** The delta after `k` of `id` were recovered from it: the fact to write (undefined = clear). */
export function consumeDelta(delta: InvDelta, id: string, k: number, had?: Fact): Fact | undefined {
  const items: InvDelta = {};
  for (const [key, v] of Object.entries(delta)) {
    const left = lc(key) === lc(id) && v > 0 ? v - Math.min(k, v) : v;
    if (left !== 0) items[key] = left;
  }
  const any = Object.keys(items).length > 0;
  // OT3-1458: the lock the gift rode on stays (`had`, the ref's fact the delta was read from).
  if (had?.t === 'lock') return any ? { t: 'lock', level: had.level, items } : { t: 'lock', level: had.level };
  return any ? { t: 'invDelta', items } : undefined;
}

/** A VARIANT's delta for phase K, from the deltas of K's members in the cell: per item the
 *  LARGEST member delta (a member without the item counts 0). A gift any member gave is on the
 *  copy once (never summed into a duplicate); an item is missing from it only if every member's
 *  quest removed it. Undefined when nothing is left. */
export function variantInvDelta(memberDeltas: readonly (InvDelta | undefined)[]): InvDelta | undefined {
  const ids = new Set<string>();
  for (const d of memberDeltas) for (const k of Object.keys(d ?? {})) ids.add(lc(k));
  const out: InvDelta = {};
  for (const id of [...ids].sort()) {
    let best = -Infinity;
    for (const d of memberDeltas) {
      let v = 0;
      for (const [k, n] of Object.entries(d ?? {})) if (lc(k) === id) v += n;
      best = Math.max(best, v);
    }
    if (best !== 0 && Number.isFinite(best)) out[id] = best;
    if (Object.keys(out).length >= MAX_INV_DELTA_ITEMS) break;
  }
  return Object.keys(out).length ? out : undefined;
}

// ------------------------------------------------------------------------------- locks

/** A ref's lock in the content files (phase-locks.json row). Locked when level > 0 or a key is
 *  named (ESM::CellRef::mIsLocked on load). */
export type ContentLock = { level: number; key?: string; trap?: string };

/** Is a content-lock row a lock? */
export function contentLocked(c: ContentLock | undefined): boolean {
  return c !== undefined && (c.level > 0 || c.key !== undefined);
}

/** A viewer's lock on a ref: level > 0 locked, null unlocked, undefined = unknown to the server.
 *  Their world's lock fact, else the shared doc's row, else the content default (see the header). */
export function effectiveLock(docLock: number | null | undefined, fact: Fact | undefined, content?: ContentLock): number | null | undefined {
  if (fact?.t === 'lock') return fact.level === 0 ? null : fact.level;
  if (docLock !== undefined) return docLock;
  if (content) return contentLocked(content) ? Math.max(1, content.level) : null;
  return undefined;
}

/** Does the server refuse this viewer's open / take / open swing on the ref? A lock fact of
 *  their world decides; else, only on a ref the content table lists, the effective lock. */
export function lockRefused(docLock: number | null | undefined, fact: Fact | undefined, content?: ContentLock): boolean {
  if (fact?.t === 'lock') return fact.level > 0;
  if (!content) return false;
  const l = effectiveLock(docLock, undefined, content);
  return l !== null && l !== undefined && l > 0;
}

/** Is this fact a quest lock (level > 0)? (A hand unlock clears such a fact.) */
export function lockedByFact(fact: Fact | undefined): boolean {
  return fact?.t === 'lock' && fact.level > 0;
}

type Locked = boolean | 'unknown';
function lockedFor(docLock: number | null | undefined, fact: Fact | undefined, content?: ContentLock): Locked {
  const l = effectiveLock(docLock, fact, content);
  return l === undefined ? 'unknown' : l !== null && l > 0;
}

/** Is a door swing by a reporter whose world holds `reporterFact` private (not stored)? */
export function privateSwing(reporterFact: Fact | undefined): boolean {
  return reporterFact?.t === 'lock';
}

/** May viewer V hear an OPEN swing of a door reported by someone whose world holds
 *  `reporterFact` (undefined for the sim peer: it holds the shared lock)? Not when the door is
 *  locked for V, and not when V's lock is unknown while the reporter could only open it through
 *  their own unlock fact (the base is then presumably locked). Closing swings always pass. */
export function doorOpenRelayed(docLock: number | null | undefined, reporterFact: Fact | undefined, viewerFact: Fact | undefined, content?: ContentLock): boolean {
  const v = lockedFor(docLock, viewerFact, content);
  if (v === true) return false;
  if (v === 'unknown' && reporterFact?.t === 'lock' && reporterFact.level === 0) return false;
  return true;
}

// ------------------------------------------------------------------------------- echoes

interface Budget { n: number; at: number }

/** The double-report guard for script item ops (see the header). Bounded: entries live two
 *  windows and the maps are pruned past PRUNE_AT. */
export class InvEcho {
  /** charId|cell|ref|item|sign -> what that character's own engine may still echo. */
  private own = new Map<string, Budget>();
  /** charId|cell|ref|item|sign -> the same for a REFUSED claim (fact:false): its echo is answered
   *  not-ok (OT3-585), and only an op the client marked as a script's report may spend it. */
  private ownRefused = new Map<string, Budget>();
  /** cell|ref|item|sign -> what a peer op / seed may still be dropped for. */
  private peer = new Map<string, Budget>();
  /** cell|ref|item|sign -> the peer itself reported such an effect (its copy ran the script). */
  private peerRan = new Map<string, number>();
  /** char|cell|ref|item|signed -> last reporter (a second reporter of the same effect is a copy). */
  private seen = new Map<string, { at: number; fromId: number }>();
  /** cell|ref -> when the peer seeded that ref's row (first open). */
  private seeded = new Map<string, number>();
  private static PRUNE_AT = 4096;

  constructor(private windowMs: () => number, private now: () => number = Date.now) {}

  private live(b: Budget | undefined): b is Budget { return b !== undefined && b.n > 0 && this.now() - b.at <= 2 * this.windowMs(); }
  private add(m: Map<string, Budget>, k: string, n: number): void {
    const b = m.get(k);
    m.set(k, { n: (this.live(b) ? b.n : 0) + n, at: this.now() });
  }
  private take(m: Map<string, Budget>, k: string, n: number): number {
    const b = m.get(k);
    if (!this.live(b)) { m.delete(k); return 0; }
    const got = Math.min(n, b.n);
    b.n -= got;
    if (b.n === 0) m.delete(k);
    return got;
  }

  /** A ScriptEffect additem/removeitem on a phase-relevant ref was accepted. `charId` set when it
   *  was attributed (captured as that character's fact, or refused: fact false). */
  note(cellKey: string, refKey: string, item: string, signed: number, opts: { charId?: string; system: boolean; fromId: number; fact?: boolean }): void {
    if (!Number.isInteger(signed) || signed === 0) return;
    const at = `${lc(cellKey)}|${refKey}|${lc(item)}|${signed > 0 ? '+' : '-'}`;
    const n = Math.abs(signed);
    if (opts.system) this.peerRan.set(at, this.now());
    if (opts.charId === undefined) return;
    // The same effect from a second reporter (client and peer both naming the causer) is one gift.
    const sk = `${opts.charId}|${at}|${n}`;
    const s = this.seen.get(sk);
    if (s && s.fromId !== opts.fromId && this.now() - s.at <= this.windowMs()) { this.seen.delete(sk); return; }
    this.seen.set(sk, { at: this.now(), fromId: opts.fromId });
    // A refused claim (S7 enforce) is not a fact: only the claimant's own echo is swallowed, and
    // it is answered not-ok (humanEcho 'refused').
    if (opts.fact !== false) {
      this.add(this.own, `${opts.charId}|${at}`, n);
      this.add(this.peer, at, n);
    } else {
      this.add(this.ownRefused, `${opts.charId}|${at}`, n);
    }
    this.prune();
  }

  /** A human's put (+) / take (-) of `n`: is it the echo of their own captured effect ('echo')
   *  or of their own refused claim ('refused')? Consumes. OT3-585: a refused claim's budget is
   *  spent only by an op the client marked `script` (objects.lua flushScriptItemOps): an
   *  unmarked take of that item is a real take from the row, not an echo answered ok without
   *  touching it. A captured fact's echo is still recognised unmarked (an older client). */
  humanEcho(charId: string, cellKey: string, refKey: string, item: string, signed: number, script = false): 'echo' | 'refused' | false {
    const n = Math.abs(signed);
    const k = `${charId}|${lc(cellKey)}|${refKey}|${lc(item)}|${signed > 0 ? '+' : '-'}`;
    const b = this.own.get(k);
    if (this.live(b) && b.n >= n) {
      this.take(this.own, k, n);
      return 'echo';
    }
    const r = this.ownRefused.get(k);
    if (script && this.live(r) && r.n >= n) {
      this.take(this.ownRefused, k, n);
      return 'refused';
    }
    return false;
  }

  /** A peer's put/take of `n`: covered by an attributed capture? Consumes. */
  peerEcho(cellKey: string, refKey: string, item: string, signed: number): boolean {
    const n = Math.abs(signed);
    const k = `${lc(cellKey)}|${refKey}|${lc(item)}|${signed > 0 ? '+' : '-'}`;
    const b = this.peer.get(k);
    if (!this.live(b) || b.n < n) return false;
    this.take(this.peer, k, n);
    return true;
  }

  /** A peer's first-open seed: the amounts its own copy took in from captured effects come back
   *  out (gifts subtracted, removals restored). Returns the corrected list (input untouched). */
  stripSeed(cellKey: string, refKey: string, items: readonly Item[]): Item[] {
    const pre = `${lc(cellKey)}|${refKey}|`;
    const delta: InvDelta = {};
    for (const k of [...this.peer.keys()]) {
      if (!k.startsWith(pre)) continue;
      const ranAt = this.peerRan.get(k);
      if (ranAt === undefined || this.now() - ranAt > 2 * this.windowMs()) continue;
      const rest = k.slice(pre.length);
      const item = rest.slice(0, -2);
      const sign = rest.endsWith('|+') ? 1 : -1;
      const n = this.take(this.peer, k, Number.MAX_SAFE_INTEGER);
      if (n > 0) delta[item] = (delta[item] ?? 0) - sign * n;
    }
    return Object.keys(delta).length ? withInvDelta(items, delta) : items.map((i) => ({ ...i }));
  }

  /** The peer just seeded this ref's row (see lateSeed). */
  noteSeed(cellKey: string, refKey: string): void {
    this.seeded.set(`${lc(cellKey)}|${refKey}`, this.now());
    this.prune();
  }

  /** Called right after an ATTRIBUTED, captured note() of `signed` `item` on the ref: the amount
   *  (signed like the effect) that the peer's recent seed of the row took in from this same
   *  effect and that must come back out of the row. Non-zero only when the peer seeded the row
   *  and itself ran the effect, both within two windows; consumes the peer budget note() just
   *  added (the seed was the peer's echo), so it is corrected once. */
  lateSeed(cellKey: string, refKey: string, item: string, signed: number): number {
    if (!Number.isInteger(signed) || signed === 0) return 0;
    const seededAt = this.seeded.get(`${lc(cellKey)}|${refKey}`);
    if (seededAt === undefined || this.now() - seededAt > 2 * this.windowMs()) return 0;
    const at = `${lc(cellKey)}|${refKey}|${lc(item)}|${signed > 0 ? '+' : '-'}`;
    const ran = this.peerRan.get(at);
    if (ran === undefined || this.now() - ran > 2 * this.windowMs()) return 0;
    const n = this.take(this.peer, at, Math.abs(signed));
    return signed > 0 ? n : -n;
  }

  private prune(): void {
    if (this.own.size + this.ownRefused.size + this.peer.size + this.seen.size + this.peerRan.size + this.seeded.size < InvEcho.PRUNE_AT) return;
    const cut = this.now() - 2 * this.windowMs();
    for (const m of [this.own, this.ownRefused, this.peer]) for (const [k, b] of m) if (b.at < cut) m.delete(k);
    for (const [k, s] of this.seen) if (s.at < cut) this.seen.delete(k);
    for (const [k, at] of this.peerRan) if (at < cut) this.peerRan.delete(k);
    for (const [k, at] of this.seeded) if (at < cut) this.seeded.delete(k);
  }
}

/** Is a content ref hidden in this viewer's world (so a take of it is refused)? Known only from
 *  their fact, else from the shared doc's explicit row (undefined row = the content file's). */
export function refHiddenFor(cellKey: string, docEnabled: boolean | undefined, fact: Fact | undefined): boolean {
  switch (fact?.t) {
    case 'dead': case 'disabled': return true;
    case 'enabled': return false;
    case 'moved': if (fact.cell !== cellKey) return true; break;
    default: break;
  }
  return docEnabled === false;
}

/** A delta with every count negated (what takes it back out). */
export function negateDelta(delta: InvDelta): InvDelta {
  const out: InvDelta = {};
  for (const [k, v] of Object.entries(delta)) if (Number.isInteger(v) && v !== 0) out[k] = -v;
  return out;
}

/** The delta's count for one item (case-insensitive). */
export function deltaCount(delta: InvDelta | undefined, id: string): number {
  let n = 0;
  for (const [k, v] of Object.entries(delta ?? {})) if (lc(k) === lc(id)) n += v;
  return n;
}
