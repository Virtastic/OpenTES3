// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-265 (P3): A QUEST EFFECT ON A PHASE-RELEVANT REF IS THE CAUSER'S FACT, NOT THE WORLD'S.
//
// Every object event and ScriptEffect the server accepts passes through `capture` first:
//
//   not phase-relevant (phase-refs.json does not list the ref, or there is no table)
//       -> 'world': exactly today's shared path, untouched.
//          Except (finding 651) a HUMAN's enable/disable where no simulator holds the cell: with
//          the tables loaded it is that character's fact (captureOwn), never the shared row.
//   phase-relevant, a causer known (core/causer.ts)
//       -> written as that character's fact (facts.ts, through phaseFacts / changeFact); the
//          shared cell doc is not touched and nothing is relayed to anyone else. The causer's
//          own screen follows the fact delta changeFact pushes -- except the session that
//          REPORTED it, which already applied the effect locally (no echo, no contradiction);
//          OT3-993: unless the server sent that session a whole frame of the cell just before,
//          which may land on its engine after its script ran (worldstate.ts reporterMayBeStale).
//   phase-relevant, nobody known
//       -> stays a world effect, but see DOUBLE REPORTING below.
//
// Mapping (event -> fact):
//   ObjectEnabled false, ScriptEffect setdelete -> disabled. SetDelete is a disable that can
//       never be undone on the client (a deleted ref is removed); as a fact it must stay
//       clearable (a later stage, a quest reset), and to the viewer and the peer a deleted
//       ref and a disabled one look the same. So no new kind.
//   ObjectEnabled true                          -> enabled
//       A visibility fact that flips back to its opposite is taken off instead (the ref is back
//       to what the world says), and one that equals the shared doc's explicit row is not
//       written at all (a fact records how this character's world differs from the base).
//   ScriptEffect kill                           -> dead (and the peer's ActorDeath for it is
//       not recorded in the shared doc while that capture is fresh)
//   ScriptEffect move                           -> moved{cell: destCellKey ?? cellKey, pos, rot}
//   ScriptEffect lock / unlock, peer ObjectLock -> lock{level} (0 = unlocked)
//   ScriptEffect additem / removeitem           -> invDelta, accumulated per record id
//   ScriptEffect ai / combat                    -> no fact (transient behaviour; OT3-291
//                                                  forwards them to the peer). Counted only.
// Effects on one ref STACK (finding 760, layers.ts): each changes its own layer of the character's fact
// and leaves the others (an NPC given a sword, then moved to the arena, stands there with it). Only
// `dead` ends them all; a write on a dead ref is counted `conflict`.
//
// DOUBLE REPORTING. With [sharing] scriptClasses off every engine runs every script, so one
// quest effect can arrive twice: from the causing client (attributed) and from the peer, often
// unattributed. If the peer's copy went to the shared world it would hide the NPC for
// everyone. So an UNATTRIBUTED peer report on a phase-relevant ref that the world would apply
// (ObjectEnabled, ObjectLock) is:
//   - dropped when an attributed report of the same (cell, ref, slot) was captured within
//     WINDOW_MS before it;
//   - otherwise held for WINDOW_MS and dropped if an attributed report lands meanwhile;
//   - otherwise applied to the world exactly as before, counted `world_unattributed` and logged.
// A genuinely world-caused effect (no player involved) thus still lands, WINDOW_MS late.
// OT3-278: unless [sharing] peerUnattributedPhase = "drop" (the default): then such a peer copy
// is dropped at once (counted `peer_dropped`, the peer's copy corrected), except one a
// world-class script made. The peer's dummy has journal 0, so its copy of thirskrubble /
// detritusscript / barassscript toggled quest refs for the whole cell. With
// the switch on the peer simply stops sending the copies; nothing here changes.
// When a dropped (or captured) copy came from the peer, the peer had already applied it to its
// single copy of the ref: `correctPeer` puts that copy back to the base (server.ts).
//
// Attributed reports from two sources (the client and the peer naming the same character) are
// the same fact twice: idempotent for every kind but invDelta, where a second report from a
// DIFFERENT reporter of the same (item, count) within WINDOW_MS is ignored.
import { log } from '../log';
import { PROTO_KEYS } from '../proto/lser';
import { census, metrics } from '../metrics';
import { canonical, MAX_INV_DELTA_ITEMS, type CellFacts, type Fact } from './facts';
import { itemsOf, layer, put, withItems, without, withLock } from './layers';
import { guardedTimeout } from '../core/beat';

export type CaptureKind = 'enable' | 'disable' | 'setdelete' | 'kill' | 'death' | 'move' | 'lock' | 'unlock'
  | 'additem' | 'removeitem' | 'ai' | 'combat' | 'resurrect';

export interface CaptureEvent {
  kind: CaptureKind;
  /** effect: a ScriptEffect (script-caused by construction). object: ObjectEnabled /
   *  ObjectLock / ObjectMove / ActorDeath, which a human also sends for its own hands. */
  origin: 'effect' | 'object';
  cellKey: string;
  refKey: string;
  args: { level?: number | null; item?: string; count?: number; x?: number; y?: number; z?: number; rotZ?: number;
    destCellKey?: string; deleted?: boolean };
  causerCharId?: string;
  fromId: number;
  system: boolean;
  /** The shared doc's explicit enabled row for the ref (undefined = content default). For a
   *  `resurrect`: false = the shared world does not show the ref (only a quest enabled it). */
  baseOn?: boolean;
  script?: string;
  /** OT3-676: the server's own derivation (phase/stageenable.ts: the stage this character's
   *  journal just reached lists the enable), not a client's claim. Never effect-checked, and no
   *  session is skipped by the fact delta: the client may not show it (see stageenable.ts). */
  derived?: boolean;
  /** Finding 2543: said by the page after the one it happened on: this session's engine does not show it yet. */
  stored?: boolean;
  /** Finding 812: the reporter's engine did NOT show it: the ref stands as the server said (ObjectEnabled
   *  `own`), and this is only what the character's own script makes of it. */
  held?: boolean;
}

/** world: take today's shared path. captured: written as a fact (or already true). held: parked
 *  WINDOW_MS, applyWorld runs later unless an attributed copy arrives. dropped: a duplicate of
 *  an attributed capture. ignored: no fact for this kind. refused: S7 enforcement. */
export type Verdict = 'world' | 'captured' | 'held' | 'dropped' | 'ignored' | 'refused';

export interface CaptureDeps {
  isPhaseRef(cellKey: string, refKey: string): boolean;
  /** Finding 651: are the quest tables loaded at all? Absent = no. */
  tabled?(): boolean;
  facts(charId: string, cellKey: string): CellFacts | undefined;
  /** Writes (fact) or clears (undefined) one ref's fact for EVERY listed character. P11 passes
   *  the party here (causer first; its result is the causer's). skipPlayerId: the reporting session,
   *  which already shows the effect and must not be sent the delta. */
  writeFacts(charIds: string[], cellKey: string, refKey: string, fact: Fact | undefined, skipPlayerId?: number): boolean;
  /** The reporting session's screen against the world it sees, once every write is done: `fact` is what the
   *  effect left the causer with, `charIds` who it was written for with them (finding 812: capture.ts `held`). */
  settle?(ev: CaptureEvent, charIds: string[], fact: Fact | undefined): void;
  /** The characters a capture by `charId` is written for (P11: the party). Default: just them. */
  sharers?(charId: string, ev?: CaptureEvent): string[];
  /** Finding 1491: where the character's own copy of this ref (in a fight or on a walk) was last seen, in the ref's own cell. */
  copyAt?(ev: CaptureEvent, forkId: string): { x: number; y: number; z: number; rotZ: number } | undefined;
  /** Finding 1140: a script cleared the body of this dead ref away for these characters. */
  clearBody?(charIds: string[], cellKey: string, refKey: string): void;
  /** The peer applied an enable/disable we did not take into the world: put its copy back. */
  correctPeer?(peerId: number, cellKey: string, refKey: string, on: boolean, baseOn: boolean | undefined): void;
  /** OT3-287 (S7): may this HUMAN's effect be written? 'refuse' = enforce mode said no. */
  check?(ev: CaptureEvent, charId: string): 'ok' | 'refuse';
  /** Finding 763: does an actor placed within its own cell get a copy of its own there (an actor, and not
   *  the one a shared fight goes on with)? Absent = no. */
  placedApart?(charId: string, cellKey: string, refKey: string): boolean;
  /** Finding 763: is this `forked` id a private fight (not an escort's walk)? */
  fightId?(id: string): boolean;
  /** Finding 886: has this character opened, for good, the way this Disable would close (a script that begins again
   *  on a new page)? Absent = no. */
  opened?(ev: CaptureEvent, charId: string): boolean;
  /** A refused effect: correct the client from what it claims (`claimed`) back to its view. */
  refused?(ev: CaptureEvent, charId: string, claimed: Fact | undefined): void;
  now?(): number;
  windowMs?: number;
  /** OT3-278: an UNATTRIBUTED peer enable/disable/lock on a phase-relevant ref. 'drop' (the
   *  server default, [sharing] peerUnattributedPhase): never the shared world's -- with script
   *  classes off the peer runs every client quest script against its dummy (journal 0), and the
   *  owning client's own copy reports the effect for its character. 'hold': the WINDOW_MS hold
   *  and then the world, as before. Absent = 'hold'. */
  peerUnattributed?(ev: CaptureEvent): 'hold' | 'drop';
}

export const WINDOW_MS = 3000;
const MAX_INV_COUNT = 65535;
const LEDGER_PRUNE_AT = 4096;

type Slot = 'disabled' | 'enabled' | 'dead' | 'moved' | 'lock' | 'inv' | 'risen';
const SLOT: Record<CaptureKind, Slot | undefined> = {
  enable: 'enabled', disable: 'disabled', setdelete: 'disabled', kill: 'dead', death: 'dead', move: 'moved',
  lock: 'lock', unlock: 'lock', additem: 'inv', removeitem: 'inv', ai: undefined, combat: undefined, resurrect: 'risen',
};
const NONPHASE_CENSUS: ReadonlySet<CaptureKind> = new Set<CaptureKind>(['enable', 'disable', 'lock', 'unlock']);

/** Finding 760: a script Enables the ref. A hide comes off and shows what it covered; a ref the world
 *  does not show is theirs as `enabled`. `baseOn`: the shared row (undefined: the content's default). */
function shown(cur: Fact | undefined, baseOn: boolean | undefined): Fact | undefined | 'noop' {
  // Their own copy of it stands here. Finding 762: one lent for a friend's walk is theirs from now on.
  // Finding 3857: a fight a script began while the ref was still hidden: the world has it off, so its copy stands only with an `enabled` under it.
  if (cur?.t === 'forked') { const on = layer(cur, 'enabled'); return on?.lent || (!on && baseOn === false) ? put(cur, { t: 'enabled' }) : 'noop'; }
  if (cur?.t === 'disabled') {
    const f = without(cur, 'disabled');
    return baseOn === false && !layer(f, 'enabled') ? put(f, { t: 'enabled' }) : f;
  }
  if (baseOn === true) return layer(cur, 'enabled') ? without(cur, 'enabled') : 'noop';
  return put(cur, { t: 'enabled' });
}

/** Finding 760: a script Disables the ref. What it carries and where it stood stay under the hide; a
 *  ref only this character's quest had brought in goes back to the world, which does not show it. */
function hidden(cur: Fact | undefined, baseOn: boolean | undefined): Fact | undefined | 'noop' {
  const own = layer(cur, 'enabled') !== undefined;
  const rest = without(cur, 'forked', 'enabled', 'disabled');
  const off = baseOn === false || (baseOn === undefined && own);
  if (off && rest?.t !== 'moved') return cur === rest || canonical(cur ?? null) === canonical(rest ?? null) ? 'noop' : rest;
  const at = layer(rest, 'moved');
  const still = at?.id !== undefined ? put(rest, { t: 'moved', cell: at.cell, pos: at.pos, rot: at.rot }) : rest; // the walk is over
  const was = own ? put(still, { t: 'enabled' }) : still;
  return put(was, { t: 'disabled' });
}

export class PhaseCapture {
  /** cell|ref|slot -> when an attributed report of it was last captured, and for whom. */
  // Who took it, and when (finding 1645: two who own one death are written one after the other, and both are asked for).
  private ledger = new Map<string, Map<string, number>>();
  /** char|cell|ref|item|count -> { at, fromId } (invDelta double-report guard). */
  private invSeen = new Map<string, { at: number; fromId: number }>();
  private held = new Map<string, { timer: ReturnType<typeof setTimeout>; ev: CaptureEvent }>();
  /** Public so a test can shorten it. */
  windowMs: number;

  constructor(private deps: CaptureDeps) {
    this.windowMs = deps.windowMs ?? WINDOW_MS;
  }

  private now(): number { return this.deps.now?.() ?? Date.now(); }

  /** Is this ref one some quest can change? (the other paths are never touched otherwise) */
  relevant(cellKey: string, refKey: string): boolean { return this.deps.isPhaseRef(cellKey, refKey); }

  /** Was an attributed report of this (cell, ref, slot) captured within the window? */
  fresh(cellKey: string, refKey: string, kind: CaptureKind, charId?: string): boolean {
    const slot = SLOT[kind];
    if (!slot) return false;
    const e = this.ledger.get(`${cellKey.toLowerCase()}|${refKey}|${slot}`), cut = this.now() - this.windowMs;
    if (e === undefined) return false;
    return charId === undefined ? [...e.values()].some((at) => at >= cut) : (e.get(charId) ?? -Infinity) >= cut;
  }
  private note(key: string, charIds: readonly string[]): void {
    let e = this.ledger.get(key);
    if (!e) this.ledger.set(key, (e = new Map()));
    const now = this.now();
    for (const [c, at] of e) if (at < now - this.windowMs) e.delete(c);
    for (const c of charIds) e.set(c, now);
  }

  /** Finding 781: the holder says the actor stands again: its next death is a new one, however soon.
   *  Two characters who each killed their own copy of it within the window: the second death read as
   *  the echo of the first, and its killer took neither the death nor the body. */
  risen(cellKey: string, refKey: string): void { this.ledger.delete(`${cellKey.toLowerCase()}|${refKey}|dead`); }

  /** OT3-1063 finding 651: a human's enable/disable of a ref no quest table lists, taken as THEIR fact
   *  (worldstate.enabled asks this only where it would otherwise become the shared row). With no
   *  quest tables loaded nothing says whose a toggle is: 'world', as before. */
  captureOwn(ev: CaptureEvent): Verdict {
    if (this.deps.tabled?.() !== true || ev.system || ev.causerCharId === undefined) return 'world';
    return this.capture(ev, undefined, true);
  }

  capture(ev: CaptureEvent, applyWorld?: () => void, own = false): Verdict {
    if (!own && !this.deps.isPhaseRef(ev.cellKey, ev.refKey)) {
      // OT3-440: the peer's causer-less toggle of a ref no quest table lists goes to the shared
      // world at once. Counted only (the scanner's blind spots, OT3-359, show up here).
      if (ev.system && ev.causerCharId === undefined && ev.origin === 'object' && NONPHASE_CENSUS.has(ev.kind)) this.census('peer_nonphase', ev);
      return 'world';
    }
    const count = (result: string) => metrics.phaseCaptures.inc({ kind: ev.kind, result });
    if (ev.kind === 'ai' || ev.kind === 'combat') { count('transient'); return 'ignored'; }
    const slot = SLOT[ev.kind]!;
    const key = `${ev.cellKey.toLowerCase()}|${ev.refKey}|${slot}`;

    // A human's own hands (a lockpick, a drag) and every ActorDeath are not script effects:
    // they stay shared unless they are the state change of an effect just captured.
    const handsOrDeath = ev.origin === 'object' && ev.kind !== 'enable' && ev.kind !== 'disable'
      && (!ev.system || ev.kind === 'death' || ev.kind === 'move');
    if (handsOrDeath) {
      // A human's poll report of its own script's lock is dropped; another player's lockpick is not.
      if (this.fresh(ev.cellKey, ev.refKey, ev.kind, ev.system ? undefined : ev.causerCharId ?? '')) { count('deduped'); return 'dropped'; }
      // OT3-631: a human's lock report that only repeats the lock fact its own character holds
      // (a rented room's poll report arriving after the window, on a slow browser) shows nothing
      // new to anyone: shared, it would open that character's room for everyone. Dropped however
      // late. Any other unflagged human unlock goes on to worldstate.lock(), which keeps it as
      // the sender's own unlock (OT3-576, OT3-535 decision 2): it never reaches the shared row.
      if (!ev.system && ev.causerCharId !== undefined && (ev.kind === 'lock' || ev.kind === 'unlock')) {
        const cur = this.deps.facts(ev.causerCharId, ev.cellKey)?.[ev.refKey];
        const next = this.nextFact(ev, ev.causerCharId, cur);
        if (layer(cur, 'lock') && typeof next === 'object' && layer(next, 'lock')?.level === layer(cur, 'lock')!.level) { count('echo'); return 'dropped'; }
      }
      return 'world';
    }

    if (ev.causerCharId !== undefined) {
      // S7: a client's claim the stage tables do not know is refused in enforce mode. It does
      // not enter the ledger, so a genuine peer copy of it still reaches the world.
      if (!ev.system && !ev.derived && this.deps.check?.(ev, ev.causerCharId) === 'refuse') {
        count('refused');
        const cur = this.deps.facts(ev.causerCharId, ev.cellKey)?.[ev.refKey];
        const claimed = ev.kind === 'additem' || ev.kind === 'removeitem' ? undefined : this.nextFact(ev, ev.causerCharId, undefined);
        this.deps.refused?.(ev, ev.causerCharId, typeof claimed === 'object' ? claimed : cur);
        return 'refused';
      }
      const ok = this.write(ev, ev.causerCharId);
      // Finding 886: their page hid what they have opened: it is shown there again.
      if (ev.kind === 'disable' && !ev.system && !ev.held && this.deps.opened?.(ev, ev.causerCharId)) {
        count('refused');
        log('info', 'phase.way_kept', { cellKey: ev.cellKey, refKey: ev.refKey, charId: ev.causerCharId, script: ev.script ?? null, result: ok });
        this.deps.settle?.(ev, [], { t: 'disabled' });
        return 'refused';
      }
      if (ok === 'conflict') { count('conflict'); return 'captured'; }
      this.note(key, [ev.causerCharId]);
      this.prune();
      const h = this.held.get(key);
      if (h) { clearTimeout(h.timer); this.held.delete(key); count('deduped'); this.correct(h.ev); }
      if (ev.system) this.correct(ev);
      count(ok === 'noop' ? 'noop' : 'captured');
      log(ev.kind === 'move' ? 'debug' : 'info', 'phase.capture', {
        kind: ev.kind, cellKey: ev.cellKey, refKey: ev.refKey, charId: ev.causerCharId, script: ev.script ?? null,
        from: ev.derived ? 'stage' : ev.system ? 'peer' : 'human', result: ok,
      });
      return 'captured';
    }

    // Nobody known.
    if (this.fresh(ev.cellKey, ev.refKey, ev.kind)) {
      count('deduped');
      if (ev.system) this.correct(ev);
      return 'dropped';
    }
    if (applyWorld && ev.system && this.deps.peerUnattributed?.(ev) === 'drop') {
      count('peer_dropped');
      this.census('peer_dropped', ev);
      log('info', 'phase.peer_unattributed_dropped', { kind: ev.kind, cellKey: ev.cellKey, refKey: ev.refKey, script: ev.script ?? null });
      this.correct(ev);
      return 'dropped';
    }
    if (!applyWorld || !ev.system) {
      // A ScriptEffect is not applied anywhere today; the world copy of its state travels on
      // the object events. Counted so the gap is visible.
      count('unattributed');
      this.census('effect_unattributed', ev);
      log('info', 'phase.capture_unattributed', { kind: ev.kind, cellKey: ev.cellKey, refKey: ev.refKey, script: ev.script ?? null });
      return 'world';
    }
    const prev = this.held.get(key);
    if (prev) clearTimeout(prev.timer); // the newer report of the same slot supersedes
    const timer = guardedTimeout('capture_held', () => {
      if (this.held.get(key)?.timer !== timer) return;
      this.held.delete(key);
      if (this.fresh(ev.cellKey, ev.refKey, ev.kind)) { count('deduped'); this.correct(ev); return; }
      count('world_unattributed');
      this.census('peer_world', ev);
      log('info', 'phase.world_unattributed', { kind: ev.kind, cellKey: ev.cellKey, refKey: ev.refKey, script: ev.script ?? null });
      applyWorld();
    }, this.windowMs);
    (timer as { unref?: () => void }).unref?.();
    this.held.set(key, { timer, ev });
    count('held');
    return 'held';
  }

  /** OT3-440: by script id and by cell (metrics.ts `census`). */
  private census(event: string, ev: CaptureEvent): void {
    census(event, { script: ev.script, cell: ev.cellKey });
  }

  /** Server shutdown: held world effects are dropped (they were unattributed and unapplied). */
  close(): void {
    for (const h of this.held.values()) clearTimeout(h.timer);
    this.held.clear();
  }

  private correct(ev: CaptureEvent): void {
    if (!ev.system || (ev.kind !== 'enable' && ev.kind !== 'disable')) return;
    this.deps.correctPeer?.(ev.fromId, ev.cellKey, ev.refKey, ev.kind === 'enable', ev.baseOn);
  }

  private prune(): void {
    if (this.ledger.size < LEDGER_PRUNE_AT && this.invSeen.size < LEDGER_PRUNE_AT) return;
    const cut = this.now() - this.windowMs;
    for (const [k, e] of this.ledger) if ([...e.values()].every((at) => at < cut)) this.ledger.delete(k);
    for (const [k, v] of this.invSeen) if (v.at < cut) this.invSeen.delete(k);
  }

  /** Finding 2543: a late report from a dead line is nobody's but its character's: a friend beside them has gone on since, and it would undo what
   *  they did. What the friend was owed of it comes with the stages (1560). */
  private sharersOf(ev: CaptureEvent, charId: string): string[] { return (ev.stored ? undefined : this.deps.sharers?.(charId, ev)) ?? [charId]; }

  /** The fact this event leaves `charId` with, and each who shares it with theirs. */
  private write(ev: CaptureEvent, charId: string): 'written' | 'noop' | 'conflict' {
    const cur = this.deps.facts(charId, ev.cellKey)?.[ev.refKey];
    const next = this.nextFact(ev, charId, cur);
    if (cur?.t === 'dead' && (ev.kind === 'disable' || (ev.kind === 'setdelete' && ev.args.deleted !== false))) {
      this.deps.clearBody?.(this.sharersOf(ev, charId), ev.cellKey, ev.refKey);
    }
    if (next === 'conflict') return next;
    if (next === 'noop' || (next === undefined && cur === undefined)) {
      if (ev.held) this.deps.settle?.(ev, [charId], cur); // their own world has it so already
      return 'noop';
    }
    const rises = ev.kind === 'resurrect'; // finding 630: the one effect a `dead` fact gives way to
    // OT3-273, finding 760: a sharer keeps what their own quests left on the ref; the effect is laid
    // over (or taken off) theirs.
    const groups = new Map<string, { fact: Fact | undefined; chars: string[] }>();
    for (const c of this.sharersOf(ev, charId)) {
      if (c === charId) continue;
      const theirs = this.deps.facts(c, ev.cellKey)?.[ev.refKey];
      if (rises && theirs?.t !== 'dead') continue;
      const n = this.nextFact(ev, c, theirs);
      if (n === 'conflict' || n === 'noop') continue;
      const k = canonical(n ?? null);
      const g = groups.get(k);
      if (g) g.chars.push(c); else groups.set(k, { fact: n, chars: [c] });
    }
    // The causer first in their own group, and that group last: its write settles the reporter's screen.
    const mine = canonical(next ?? null);
    const with_ = [charId, ...(groups.get(mine)?.chars ?? [])];
    groups.delete(mine);
    // A Resurrect is withheld on the reporter's client (it is an order): their screen needs the delta.
    const skip = ev.system || ev.derived || ev.stored || rises ? undefined : ev.fromId;
    for (const g of groups.values()) this.deps.writeFacts(g.chars, ev.cellKey, ev.refKey, g.fact, skip);
    const slot = SLOT[ev.kind];
    if (slot && !rises) this.note(`${ev.cellKey.toLowerCase()}|${ev.refKey}|${slot}`, [...groups.values()].flatMap((g) => g.chars).concat(with_.slice(1)));
    const ok = this.deps.writeFacts(with_, ev.cellKey, ev.refKey, next, skip);
    if (skip !== undefined) this.deps.settle?.(ev, with_, next);
    // Its next death is a new one, however soon: not the echo of the one just taken back.
    if (ok && rises) this.ledger.delete(`${ev.cellKey.toLowerCase()}|${ev.refKey}|dead`);
    return ok ? 'written' : 'conflict';
  }

  /** What `cur` becomes (finding 760: only its own layer changes, layers.ts). undefined = no fact left. */
  private nextFact(ev: CaptureEvent, charId: string, cur: Fact | undefined): Fact | undefined | 'noop' | 'conflict' {
    const a = ev.args;
    switch (ev.kind) {
      case 'disable': case 'setdelete': case 'enable': {
        if (ev.kind === 'setdelete' && a.deleted === false) return 'noop'; // SetDelete 0 undoes nothing on the client
        if (cur?.t === 'dead') return ev.kind === 'enable' ? 'conflict' : cur.lies ? { t: 'dead' } : 'noop';
        if (ev.kind === 'enable') return shown(cur, ev.baseOn);
        if (ev.kind === 'disable' && this.deps.opened?.(ev, charId)) return cur?.t === 'disabled' || ev.baseOn === false ? shown(cur, ev.baseOn) : 'noop';
        return hidden(cur, ev.baseOn);
      }
      case 'kill': case 'death': {
        // Finding 1490: a script's kill leaves a body, where the character's quest had the actor. Not of one who is hidden
        // from them, nor of a companion: that one's body is the copy's (finding 1142).
        if (cur?.t === 'dead') return cur;
        const at = layer(cur, 'moved'), items = itemsOf(cur), copy = layer(cur, 'forked');
        const lies = ev.kind === 'kill' && ev.origin === 'effect' && !layer(cur, 'disabled') && at?.id === undefined
          && !(ev.baseOn === false && !layer(cur, 'enabled'));
        if (!lies) return { t: 'dead' };
        // Finding 1491: one whom the same script had sent off first (Sattir, BM_BearHunt1) lies where the walk had got to.
        const seen = copy && this.deps.copyAt?.(ev, copy.id);
        const place = seen ? { cell: ev.cellKey, pos: [seen.x, seen.y, seen.z] as [number, number, number], rot: [0, 0, seen.rotZ] as [number, number, number] }
          : at ? { cell: at.cell, pos: at.pos, rot: at.rot } : {};
        return { t: 'dead', lies: { ...place, ...(items ? { items } : {}) } };
      }
      // Finding 630: a script stands its actor up again (Bloodmoon's spriggans die three times, the
      // Rite's innocent twice). Only a `dead` fact is taken back: to the world's state of the ref, or
      // to `enabled` where only this character's quest shows it.
      case 'resurrect': return cur?.t !== 'dead' ? 'noop' : ev.baseOn === false ? { t: 'enabled' } : undefined;
      case 'move': {
        if (a.x === undefined || a.y === undefined || a.z === undefined) return 'noop';
        if (cur?.t === 'dead') return 'conflict';
        const cell = a.destCellKey || ev.cellKey, inCell = cell === ev.cellKey;
        // A placing ends the walk it interrupts, and a fight when it takes the NPC to another cell; within
        // the cell the fight goes on at the new place (finding 763). A hidden one is placed out of sight.
        const fights = inCell && cur?.t === 'forked' && this.deps.fightId?.(cur.id) === true;
        const here = inCell && (fights || this.deps.placedApart?.(charId, ev.cellKey, ev.refKey) === true);
        const at = put(fights ? cur : without(cur, 'forked'), { t: 'moved', cell, pos: [a.x, a.y, a.z], rot: [0, 0, a.rotZ ?? 0], ...(here ? { here: true as const } : {}) });
        return ev.baseOn === false && !layer(cur, 'enabled') ? put(at, { t: 'disabled' }) : at;
      }
      case 'lock': case 'unlock': {
        if (cur?.t === 'dead') return 'conflict';
        return withLock(cur, ev.kind === 'unlock' || a.level === null ? 0 : Math.max(1, Math.min(1000, Math.round(Math.abs(a.level ?? 1)))));
      }
      case 'additem': case 'removeitem': {
        const item = a.item?.toLowerCase();
        const n = a.count;
        if (!item || n === undefined || !Number.isInteger(n) || n <= 0) return 'noop';
        const signed = ev.kind === 'additem' ? n : -n;
        const seenKey = `${charId}|${ev.cellKey.toLowerCase()}|${ev.refKey}|${item}|${signed}`;
        const seen = this.invSeen.get(seenKey);
        const now = this.now();
        if (seen && seen.fromId !== ev.fromId && now - seen.at <= this.windowMs) { this.invSeen.delete(seenKey); return 'noop'; }
        this.invSeen.set(seenKey, { at: now, fromId: ev.fromId });
        if (cur?.t === 'dead' && !cur.lies) return 'conflict';
        // OT3-322 (L7): `item` is a client string ("constructor" read Object.prototype's): a
        // null-prototype working copy and own-property tests only; the stored shape stays plain.
        if (PROTO_KEYS.has(item)) return 'noop';
        const items: Record<string, number> = Object.assign(Object.create(null), (cur?.t === 'dead' ? cur.lies?.items : itemsOf(cur)) ?? {});
        if (!Object.hasOwn(items, item) && Object.keys(items).length >= MAX_INV_DELTA_ITEMS) return 'conflict';
        const v = Math.max(-MAX_INV_COUNT, Math.min(MAX_INV_COUNT, (Object.hasOwn(items, item) ? items[item]! : 0) + signed));
        if (v === 0) delete items[item]; else items[item] = v;
        if (cur?.t === 'dead') return { t: 'dead', lies: { ...cur.lies, items: { ...items } } }; // finding 1490: the note put on Jeleen's body
        return withItems(cur, items);
      }
      default: return 'noop';
    }
  }
}
