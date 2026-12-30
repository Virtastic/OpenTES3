// OT3-177: player-to-player trade with a double confirm and a server-side swap.
//
// The inventory is client-declared (playerstate.ts handleInventory), so "escrow" here means the
// SERVER decides the swap: both offers are checked against the persisted docs, both docs are
// rewritten in one synchronous step (nothing else can run between the two writes), the swap is
// written to the ledger, and only then are the two clients told what to remove and add
// (TradeApply). While that is in flight their inventory declarations are held (`tradeHoldUntil`),
// so a declaration sent before the apply landed cannot write the pre-trade inventory back.
//
// Flow: TradeRequest{name} -> TradeAsk to them; TradeAccept{name} (or asking back) opens it; TradeOffer{payload:
// JSON [{id,n}]} sets your side and resets BOTH confirms; TradeConfirm twice each (1 = lock,
// 2 = accept, only once both locked); TradeCancel / leaving / a cell change ends it.
// OT3-953: every end is logged (trade.cancelled {id, by, why}), and a connection that DROPS (the
// session may resume: connection.ts parks a resume ticket) does not end the trade: that side is
// away for AWAY_GRACE_MS (suspend), the table is held as it is, and the same character joining
// again takes its side back (rejoin) -- else the trade ends 'left'. s463 lost a locked trade when
// a 14 s stall of the world's event loop (the drop's synchronous FULL commit, persist/atomic.ts;
// gone since OT3-954) made both traders' clients and the peer presume the link lost and reconnect.
// Economy fix 2: the doc no longer trails a put/sale/drop -- each takes its item off the doc at
// its request, in wire order -- and an offered stack cannot leave the pack while the trade is
// open (lockedFor). What can still slip by is a stack CONSUMED (drunk, read, fired) in the lag:
// the giver's apply then reports it short. OT3-1063 finding 392: that shortfall was only logged,
// and the receiver kept every copy the swap gave it, so one was duplicated (offer N potions, drink
// one at accept). The swap's gift is remembered per giver (`given`) until its ack, and the copies
// the giver's engine could not remove are taken back from the receiver (reclaim, a server charge).

import type { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { openDb } from '../persist/sqlite';
import type { Player } from './players';
import type { LValue } from '../proto/lser';
import { log } from '../log';
import { metrics } from '../metrics';
import { countTrade, overPackCap } from './economy';
import { itemSources } from './itemsource';
import { departures } from './departures';
import { moveStolen, type StolenEntry } from './stolen';
import { parseNamedStacks, pickNamed, type ItemMax, type NamedStack } from './containerstates';
import { guardedTimeout } from './beat';
import { AskPatience } from './askpatience';

export type Item = { id: string; n: number };
/** One stack's state (persist/playerstore.ts ItemStateDoc): n, condition, charge, soul. */
export type StackState = { n?: number; condition?: number; charge?: number; soul?: string; own?: true };
export type States = Record<string, StackState[]>;

export interface TradeDeps {
  findByName(name: string): Player | undefined;
  inventoryOf(charId: string): Item[];
  setInventory(charId: string, inv: Item[]): void;
  /** OT3-278: both setInventory writes in one players.db transaction (PlayerStore.batch). */
  atomically?<T>(fn: () => T): T;
  send(p: Player, event: string, body: Record<string, unknown>): void;
  ledger(entry: LedgerEntry): void;
  noteAnomaly?(accountKey: string, kind: string): void;
  /** OT3-178 (binding.ts): absent = everything tradeable. */
  binding?: { mayTrade(from: string, to: string, id: string, n?: number): boolean; handedOver(from: string, to: string, id: string): void };
  now(): number;
  /** OT3-294: a downed player cannot trade or be traded with. */
  downed?(id: number): boolean;
  /** Economy fix 2: fold this player's per-event acquisitions (pendingAcquired, newer than the
   *  doc) into the doc, so the check and the swap see the pack as it is now. */
  foldPending?(p: Player): void;
  /** Economy fix 5 ([economy] containTrade): a quarantined account cannot trade, as it cannot
   *  drop or put (probation no longer contains, OT3-1102). */
  contained?(p: Player): boolean;
  /** Economy fix 3: per-stack item states (doc.itemStates) move with the items. Absent = none. */
  statesOf?(charId: string): States | undefined;
  setStates?(charId: string, states: States): void;
  /** Finding 393: a record's true maximum condition and charge (a stack naming none is fresh). */
  itemMax?(id: string): ItemMax;
  /** OT3-278: request gate. Blocked either way, either side in combat, target busy (a window,
   *  away, loading): the request is refused and nothing reaches the target. */
  blocked?(a: Player, b: Player): boolean;
  /** Finding 2863: `to` is not to be reached by strangers, and `from` is one. */
  shut?(from: Player, to: Player): boolean;
  inCombat?(id: number): boolean;
  busy?(id: number): boolean;
  /** Finding 1836: friends, or in one party or fellowship: their questions are not counted. */
  friends?(a: string, b: string): boolean;
  /** OT3-952: why `busy` holds (busy.ts BusyFlags.why: 'window' | 'hidden' | 'arriving'), for
   *  the trade.refused line only. Absent = 'busy'. */
  busyWhy?(id: number): string;
  /** OT3-505: the stolen marks (doc.stolen) move with the items. Absent = none. */
  stolenOf?(charId: string): StolenEntry[] | undefined;
  setStolen?(charId: string, list: StolenEntry[]): void;
  /** Finding 2514: what the character's page was told to hand over and has not answered, in the record itself, so that it
   *  outlives this process. Written with the pack it left, in one commit. Absent = not kept. */
  handingOf?(charId: string): Handing[] | undefined;
  setHanding?(charId: string, list: Handing[], soon?: boolean): void;
  /** OT3-650 (mail escrow): the doc writes `fn` makes and `rows` (the letter) in ONE players.db
   *  transaction (PlayerStore.batchWith); throws when nothing landed. Absent = fn() then rows(). */
  commitWith?(fn: () => void, rows: () => void): void;
  /** OT3-953: how long a side whose connection dropped keeps its trade. Absent = AWAY_GRACE_MS. */
  awayGraceMs?: number;
  /** OT3-953: a timer (test seam); returns its canceller. Absent = setTimeout, unref'd. */
  later?(ms: number, fn: () => void): () => void;
}

/** OT3-3804: what the sender's engine said of a letter's goods: what it did NOT give up (none = all of it is out of the
 *  pack), or 'gone': its line ended before it said anything. */
export type Heard = (letter: number, kept: Item[] | 'gone') => void;

/** Finding 2514: one TradeApply's goods; `at` is its time and its name (no two of a character are alike). */
export interface Handing { at: number; items: Item[] }

/** OT3-650: what a letter carries out of a pack: the items, their per-stack states and stolen marks. */
export interface EscrowLoad { items: Item[]; states?: States; stolen?: StolenEntry[] }

export interface LedgerEntry {
  id: number; ts: number;
  a: { char: string; name: string; gave: Item[] };
  b: { char: string; name: string; gave: Item[] };
  // OT3-181: a staff restoration (id 0, `a` is the staff member) says why.
  reason?: string;
  // Helper rewards: the dedupe key of the payout, so caps can be rebuilt after a restart.
  key?: string;
}

/** `away` (OT3-953): this side's connection dropped at `at`; `cancel` disarms its expiry. */
interface Side { p: Player; offer: Item[]; stage: 0 | 1 | 2; away?: { at: number; cancel: () => void }; worn?: Worn;
  /** Finding 2860: this offer as both cards were last told it. */
  shown?: Shown[];
  /** Finding 792: an offer of what an unanswered swap handed over, and the lock pressed after it (`lock`). */
  waiting?: { payload: string; lock?: { worn?: Worn }; cancel: () => void } }
/** Finding 2860: a line of an offer or a letter with the stacks that would go: `st` where any is worn, charged or
 *  holds a soul (a unit in none of them is as new), `ch` the most an enchantment holds, where the tables know it. */
export type Shown = Item & { st?: StackState[]; ch?: number };
/** Finding 393: what a giver wears, by record: the stacks its engine gives away last. */
export type Worn = Map<string, NamedStack[]>;
interface Trade { id: number; a: Side; b: Side }
/** One half of a swap: who gave what (`gave`) and whether their engine has answered. */
/** `gaveSt` (finding 1116): the states of the stacks it gave, so an undo finds them again. */
interface Half { p: Player; gave: Item[]; gaveSt: States; answered: boolean }
interface Swap { id: number; at: number; a: Half; b: Half }

/** What a letter's commit writes of a character, and what it was before. */
interface Escrowed { inv: Item[]; states: States; stolen?: StolenEntry[]; handing?: Handing[] }

const HANDING_MAX_AGE_MS = 86_400_000; // ...and in a record no longer than this, however often the server starts anew
const MAX_HANDING = 16;        // finding 2514: unanswered TradeApplys kept in a record
const MAX_LINES = 12;          // distinct stacks per offer
const ASK_TTL_MS = 30_000;
export const ASK_COOLDOWN_MS = 10_000; // OT3-278: one ask per sender per target per 10 s
export const ASK_PER_TARGET = 3; // OT3-278: live asks a target can hold
export const HOLD_MS = 20_000; // longest a declaration waits on an unacked apply
const UNHEARD_MS = 600_000;   // finding 2514: longer than a page on a dead line can come back as it was
const ACK_GRACE_MS = 2_500;    // the apply's adds land a frame late; one more declaration's worth
export const AWAY_GRACE_MS = 30_000; // OT3-953: a dropped side's seat at the table

/** OT3-1063 finding 103: how far apart two players across an exterior cell border may stand
 *  and still trade (about 14 m: an arm's length of the trade window's "standing together"). */
export const BORDER_REACH = 1024;
const EXTERIOR_KEY = /^(-?\d+),(-?\d+)$/;

/** OT3-1063 finding 103: are these two standing together? The same cell, or (Vvardenfell's
 *  exterior is a grid of 8192 u cells, and Seyda Neen, Balmora and Vivec each straddle a border)
 *  neighbouring exterior cells with the two within BORDER_REACH of each other. `aAt` overrides
 *  a's position (a cell change being taken, before its pose is written). */
export function standTogether(a: Player, b: Player, aAt?: { cellKey: string; x: number; y: number }): boolean {
  const ak = aAt?.cellKey ?? a.cellKey, bk = b.cellKey;
  if (ak === undefined || bk === undefined) return false;
  if (ak === bk) return true;
  const am = EXTERIOR_KEY.exec(ak), bm = EXTERIOR_KEY.exec(bk);
  if (!am || !bm) return false;
  if (Math.abs(Number(am[1]) - Number(bm[1])) > 1 || Math.abs(Number(am[2]) - Number(bm[2])) > 1) return false;
  const ap = aAt ?? a.pose, bp = b.pose;
  if (!ap || !bp) return false;
  return (ap.x - bp.x) ** 2 + (ap.y - bp.y) ** 2 <= BORDER_REACH ** 2;
}

export class Trades {
  private seq = 0;
  private readonly byPlayer = new Map<number, Trade>();
  private readonly patience = new AskPatience(); // finding 1836
  private readonly asks = new Map<number, { from: number; at: number }[]>(); // to -> asks
  private readonly refusalSaid = new Map<number, { key: string; at: number }>(); // OT3-952 log throttle
  private readonly awayByChar = new Map<string, Trade>(); // OT3-953: charId -> the trade it left
  private readonly endedAway = new Map<string, { why: string; at: number }>(); // OT3-953: told at the rejoin
  /** Findings 392 and 652: trade id -> a swap one of the two engines has not answered yet
   *  (TradeApplied). Until both did, or HOLD_MS, what it handed over stays in both packs. */
  private readonly swaps = new Map<number, Swap>();

  /** Finding 2514: what a connection that is gone was told to hand over and never answered: charId -> the goods. */
  private readonly unheard = new Map<string, { at: number; items: Item[] }>();

  /** OT3-3804: letters whose goods the sender's engine has not said it gave up yet: letter id -> who is asked. */
  private readonly letters = new Map<number, { p: Player; heard: Heard }>();

  /** Finding 2514: when this process began: what a record names from before it was never answered. */
  private readonly born: number;

  constructor(private readonly d: TradeDeps) { this.born = d.now(); }

  /** A pack is told what left it and what came; the engine answers each with TradeApplied, in order. `seq` counts them in this
   *  session: a pack declared with the newest one in it is taken at once (finding 1118, playerstate.ts). `at`: withHanding. */
  private apply(p: Player, body: Parameters<TradeDeps['send']>[2] & { id: number; remove: Item[] }, at?: number): void {
    (p.appliesSent ??= []).push({ id: body.id, items: body.remove.map((i) => ({ id: i.id.toLowerCase(), n: i.n })), ...(at !== undefined ? { at } : {}), seq: (p.appliesCount ?? 0) + 1 });
    p.appliesCount = (p.appliesCount ?? 0) + 1;
    this.d.send(p, 'TradeApply', { ...body, seq: p.appliesCount });
  }

  private lives(h: Handing): boolean { return this.d.now() - Math.max(h.at, this.born) <= UNHEARD_MS && this.d.now() - h.at <= HANDING_MAX_AGE_MS; }

  /** Finding 2514: what is over is struck off the record now, and the rest when it is: else the next server would go by it again. */
  private strikeHanding(charId: string): void {
    const had = this.d.setHanding && this.d.handingOf?.(charId);
    if (!had?.length) return;
    const left = had.filter((h) => this.lives(h));
    if (left.length < had.length) this.d.setHanding!(charId, left, true);
    if (left.length > 0) this.later(Math.max(1000, Math.max(this.born, ...left.map((h) => h.at)) + UNHEARD_MS + 1000 - this.d.now()), () => this.strikeHanding(charId));
  }

  /** Finding 2514: this character's unanswered goods with `items` added, to be written with the pack they leave. */
  private withHanding(charId: string, items: Item[]): { list: Handing[]; at: number } | undefined {
    if (!this.d.setHanding || items.length === 0) return undefined;
    const list = (this.d.handingOf?.(charId) ?? []).filter((h) => this.lives(h)).slice(1 - MAX_HANDING);
    const at = Math.max(this.d.now(), (list.at(-1)?.at ?? 0) + 1);
    return { list: [...list, { at, items: items.map((i) => ({ id: i.id.toLowerCase(), n: i.n })) }], at };
  }

  /** Finding 2514: how many of `recordId` this character has handed over by the record, on a connection that ended before its
   *  page said so. What that page says it did with them meanwhile is not done. */
  handedOverUnheard(charId: string, recordId: string): number {
    const u = this.unheard.get(charId), id = recordId.toLowerCase();
    if (u && this.d.now() - u.at > UNHEARD_MS) this.unheard.delete(charId);
    const before = (this.d.handingOf?.(charId) ?? []).filter((h) => h.at < this.born && this.lives(h)); // the server was started anew since
    return [...(this.unheard.get(charId)?.items ?? []), ...before.flatMap((h) => h.items)].reduce((n, i) => n + (i.id === id ? i.n : 0), 0);
  }

  handleEvent(p: Player, name: string, value: LValue | undefined): boolean {
    if (!name.startsWith('Trade')) return false;
    const body = value instanceof Map ? value : undefined;
    const str = (k: string): string => { const v = body?.get(k); return typeof v === 'string' ? v : ''; };
    switch (name) {
      case 'TradeRequest': this.request(p, str('name')); return true;
      case 'TradeAccept': this.accept(p, str('name')); return true;
      case 'TradeOffer': this.offer(p, str('payload')); return true;
      case 'TradeConfirm': this.confirm(p, parseWorn(body?.get('worn'))); return true;
      case 'TradeCancel': this.cancel(p, 'cancelled'); return true;
      case 'TradeApplied': this.applied(p, body?.get('id'), body?.get('short'), body?.get('seq')); return true;
      default: return false;
    }
  }

  /** Finding 2290: who sits at the table with them. */
  partnerOf(id: number): Player | undefined {
    const t = this.byPlayer.get(id);
    return t && (t.a.p.id === id ? t.b.p : t.a.p);
  }

  /** OT3-1063 finding 103: p's cell changed to `at`. The trade ends 'moved' only when the two
   *  no longer stand together: a step across an exterior border beside the other keeps it. */
  cellChanged(p: Player, at: { cellKey: string; x: number; y: number }): void {
    const t = this.byPlayer.get(p.id);
    if (!t) return;
    if (standTogether(p, theirs(t, p).p, at)) return;
    this.end(p, 'moved');
  }

  /** Finding 2862: p blocked this account (or the other way round): the trade between the two ends, also one that waits for
   *  a side whose line is down (`suspend`): it is told when it is back. What is on the table never left its pack. */
  blockedNow(p: Player, acct: string): void {
    if (this.partnerOf(p.id)?.accountKey === acct) this.end(p, 'cancelled');
  }

  /** Leaving, dying into a respawn, changing cell: a trade needs both standing there. */
  end(p: Player, why: string): void {
    this.cancel(p, why); this.asks.delete(p.id); this.refusalSaid.delete(p.id);
    if (why === 'left') this.forgetSwaps(p);
  }

  /** OT3-953: p's CONNECTION dropped and the session may resume (connection.ts parked a resume
   *  ticket). The trade is held as it stands for the grace; the other side cannot change or
   *  accept it meanwhile (a TradeApply to a closed socket would be lost). The same character
   *  joining again takes its side back (rejoin); otherwise it ends 'left' when the grace runs out. */
  suspend(p: Player, why: string): void {
    this.asks.delete(p.id); this.refusalSaid.delete(p.id);
    this.forgetSwaps(p);
    const t = this.byPlayer.get(p.id);
    if (!t) return;
    const me = mine(t, p);
    this.stopWaiting(me);
    this.byPlayer.delete(p.id);
    const grace = this.d.awayGraceMs ?? AWAY_GRACE_MS;
    me.away = { at: this.d.now(), cancel: this.later(grace, () => this.awayExpired(t, me)) };
    this.awayByChar.set(p.charId, t);
    log('info', 'trade.suspended', { id: t.id, player: p.name, why, graceMs: grace, with: theirs(t, p).p.name });
  }

  /** OT3-953: p (a new session) joined the world. A trade its character left by a dropped
   *  connection -- or one an older session of it still holds (a reconnect that superseded it
   *  before the old socket closed) -- is p's again, and both cards are told the table. */
  rejoin(p: Player): void {
    if (p.system) return;
    this.strikeHanding(p.charId); // finding 2514
    let t = this.awayByChar.get(p.charId);
    let side = t && [t.a, t.b].find((s) => s.away && s.p.charId === p.charId);
    if (!t || !side) {
      for (const x of new Set(this.byPlayer.values())) {
        const s = [x.a, x.b].find((y) => y.p.charId === p.charId && y.p.id !== p.id);
        if (s) { t = x; side = s; break; }
      }
      if (!t || !side) {
        const ended = this.endedAway.get(p.charId);
        this.endedAway.delete(p.charId);
        // The trade ended while p was away: its card still shows it open (nothing reached it).
        if (ended && this.d.now() - ended.at <= 2 * (this.d.awayGraceMs ?? AWAY_GRACE_MS)) this.d.send(p, 'TradeEnd', { ok: false, why: ended.why });
        return;
      }
      this.byPlayer.delete(side.p.id);
    }
    this.awayByChar.delete(p.charId);
    const awayMs = side.away ? this.d.now() - side.away.at : 0;
    side.away?.cancel();
    delete side.away;
    side.p = p;
    this.byPlayer.set(p.id, t);
    log('info', 'trade.resumed', { id: t.id, player: p.name, awayMs, waitingOn: [t.a, t.b].filter((s) => s.away).map((s) => s.p.name) });
    this.push(t);
  }

  private awayExpired(t: Trade, side: Side): void {
    if (!side.away) return; // came back
    this.finish(t, side.p, 'left');
  }

  private later(ms: number, fn: () => void): () => void {
    if (this.d.later) return this.d.later(ms, fn);
    const h = guardedTimeout('trade', fn, ms);
    h.unref?.();
    return () => clearTimeout(h);
  }

  private request(p: Player, name: string): void {
    const t = this.d.findByName(name);
    if (!t || t.id === p.id || !t.inWorld) return this.fail(p, 'no_such_player');
    if (!standTogether(p, t)) return this.fail(p, 'too_far');
    // OT3-952: every 'busy' says which branch in the server log (trade.refused); the player is
    // told only 'busy'. s463/s461 were refused 'busy' for minutes and no line said why.
    const branch = this.byPlayer.has(t.id) ? 'target_trading' : this.byPlayer.has(p.id) ? 'self_trading'
      : this.d.downed?.(t.id) ? 'target_downed' : this.d.downed?.(p.id) ? 'self_downed' : '';
    if (branch) return this.refuseAsk(p, t, 'busy', branch);
    if (this.d.blocked?.(p, t)) return this.fail(p, 'no_such_player'); // a block is not announced
    if (this.d.inCombat?.(p.id)) return this.refuseAsk(p, t, 'busy', 'self_combat');
    if (this.d.inCombat?.(t.id)) return this.refuseAsk(p, t, 'busy', 'target_combat');
    if (this.d.busy?.(t.id)) return this.refuseAsk(p, t, 'busy', `target_${this.d.busyWhy?.(t.id) || 'busy'}`);
    const now = this.d.now();
    const live = (this.asks.get(t.id) ?? []).filter((a) => now - a.at < ASK_TTL_MS);
    // Finding 1107: they asked p already, so both want it: open it (every refusal above holds for that too).
    if ((this.asks.get(p.id) ?? []).some((a) => a.from === t.id && now - a.at < ASK_TTL_MS)) return this.accept(p, name);
    const mine = live.find((a) => a.from === p.id);
    if (mine && now - mine.at < ASK_COOLDOWN_MS) return this.refuseAsk(p, t, 'cooldown', 'cooldown');
    if (this.d.shut?.(p, t)) return this.fail(p, 'no_such_player'); // finding 2863
    const counted = this.d.friends?.(p.accountKey, t.accountKey) !== true;
    if (counted && this.patience.spent(p.accountKey, t.accountKey, now)) return this.refuseAsk(p, t, 'cooldown', 'unanswered'); // finding 1836
    const list = live.filter((a) => a.from !== p.id);
    if (list.length >= ASK_PER_TARGET) return this.refuseAsk(p, t, 'busy', 'target_asks_full');
    list.push({ from: p.id, at: now });
    this.asks.set(t.id, list);
    if (counted) this.patience.asked(p.accountKey, t.accountKey, now);
    this.d.send(t, 'TradeAsk', { fromName: p.name });
  }

  private accept(p: Player, name: string): void {
    const from = this.d.findByName(name);
    const now = this.d.now();
    const ask = from && (this.asks.get(p.id) ?? []).find((a) => a.from === from.id && now - a.at < ASK_TTL_MS);
    if (!from || !ask) return this.fail(p, 'no_request');
    if (this.d.blocked?.(p, from)) { // finding 1115: blocked since the question: it is gone, as every other invite is
      this.asks.set(p.id, (this.asks.get(p.id) ?? []).filter((a) => a !== ask));
      return this.fail(p, 'no_request');
    }
    if (!standTogether(p, from)) return this.fail(p, 'too_far');
    if (this.byPlayer.has(from.id) || this.byPlayer.has(p.id) || this.d.downed?.(from.id) || this.d.downed?.(p.id)) return this.fail(p, 'busy');
    this.asks.set(p.id, (this.asks.get(p.id) ?? []).filter((a) => a !== ask));
    this.patience.answered(p.accountKey, from.accountKey);
    const t: Trade = { id: ++this.seq, a: { p: from, offer: [], stage: 0 }, b: { p, offer: [], stage: 0 } };
    this.byPlayer.set(from.id, t);
    this.byPlayer.set(p.id, t);
    this.push(t);
  }

  private offer(p: Player, payload: string): void {
    const t = this.byPlayer.get(p.id);
    if (!t) return this.fail(p, 'no_trade');
    this.stopWaiting(mine(t, p));
    if (this.held(t, p, 'TradeOffer')) return;
    const items = parseOffer(payload);
    if (!items) return this.refuseOffer(p, t, 'bad_offer');
    if (items.length > 0 && this.d.contained?.(p)) {
      log('warn', 'contain.trade_refused', { player: p.name, account: p.accountKey });
      return this.refuseOffer(p, t, 'contained');
    }
    this.d.foldPending?.(p);
    // Finding 652: what an unanswered swap handed over is not to be passed on yet.
    // Finding 792: but they do hold it. The answer is a moment away as a rule, and the offer waits for it.
    const inv = this.d.inventoryOf(p.charId);
    const short = shortOf(items, inv);
    if (short) return this.refuseOffer(p, t, `not_held:${short}`);
    const locked = shortOf(items.map((i) => ({ id: i.id, n: i.n + this.unsettled(p, i.id) })), inv);
    if (locked) {
      // The wait ends with the newest swap's lock, however often the offer is looked at again. No answer by then: the
      // ordinary refusal, never silence.
      const last = Math.max(...[...this.swaps.values()].filter((s) => s.a.p.id === p.id || s.b.p.id === p.id).map((s) => s.at));
      mine(t, p).waiting = { payload, cancel: this.later(last + HOLD_MS + 50 - this.d.now(), () => this.offerExpired(p, locked)) };
      log('info', 'trade.offer_waits', { id: t.id, player: p.name });
      // What is on the table is no longer what they offer: nobody's accept of it counts.
      if (t.a.stage !== 0 || t.b.stage !== 0) { t.a.stage = 0; t.b.stage = 0; this.push(t); }
      return;
    }
    const to = theirs(t, p).p.charId;
    const bound = items.find((i) => this.d.binding && !this.d.binding.mayTrade(p.charId, to, i.id, i.n));
    if (bound) return this.refuseOffer(p, t, `bound:${bound.id}`);
    mine(t, p).offer = items;
    // Any change re-opens the deal for both: what you locked is no longer what is on the table.
    t.a.stage = 0; t.b.stage = 0;
    this.push(t);
  }

  private stopWaiting(s: Side): void { s.waiting?.cancel(); delete s.waiting; }

  /** Finding 792: nobody answered for p's waiting offer while the lock lasted. */
  private offerExpired(p: Player, id: string): void {
    const t = this.byPlayer.get(p.id);
    if (!t || !mine(t, p).waiting) return;
    this.stopWaiting(mine(t, p));
    this.refuseOffer(p, t, `not_held:${id}`);
  }

  /** Finding 792: the swap p's waiting offer is about was answered or undone: the offer as if it came
   *  now, and the lock that followed it, unless the offer is refused (that would lock the table without it). */
  private offerAgain(p: Player): void {
    const t = this.byPlayer.get(p.id);
    const w = t && mine(t, p).waiting;
    if (!t || !w) return;
    this.offer(p, w.payload);
    const me = mine(t, p);
    if (!w.lock) return;
    if (me.waiting) me.waiting.lock = w.lock; // another swap is still open
    else if (JSON.stringify(me.offer) === JSON.stringify(parseOffer(w.payload))) this.confirm(p, w.lock.worn);
  }

  /** A swap is settled: whoever waits for one asks again. */
  private settled(): void {
    for (const t of new Set(this.byPlayer.values())) for (const s of [t.a, t.b]) if (s.waiting) this.offerAgain(s.p);
  }

  private confirm(p: Player, worn?: Worn): void {
    const t = this.byPlayer.get(p.id);
    if (!t) return this.fail(p, 'no_trade');
    const me = mine(t, p), them = theirs(t, p);
    if (me.waiting) { me.waiting.lock = { ...(worn ? { worn } : {}) }; return; }
    if (this.held(t, p, 'TradeConfirm')) return;
    me.worn = worn;
    // Finding 2860: accepting is of what the cards show. A gem emptied, a blade worn down or the other copy put
    // on since the lock is another deal: both choose again, with the new figures in front of them.
    if (me.stage === 1 && them.stage >= 1 && [me, them].some((s) => this.lessThanShown(s))) {
      log('info', 'trade.offer_changed', { id: t.id, a: t.a.p.name, b: t.b.p.name });
      t.a.stage = 0; t.b.stage = 0;
      return this.push(t);
    }
    if (me.stage === 0) me.stage = 1;
    else if (me.stage === 1 && them.stage >= 1) me.stage = 2;
    else return; // a second accept before they locked, or a resend
    if (t.a.stage === 2 && t.b.stage === 2) this.execute(t);
    else this.push(t);
  }

  /** OT3-953: the other side is away (its connection dropped): the table stays as it is until it
   *  is back. The asker's card is told the unchanged state again. */
  private held(t: Trade, p: Player, what: string): boolean {
    const away = theirs(t, p);
    if (!away.away) return false;
    log('info', 'trade.held', { id: t.id, player: p.name, what, away: away.p.name });
    this.push(t);
    return true;
  }

  /** Both sides accepted the locked deal: check, swap both docs in one step, ledger, apply. */
  private execute(t: Trade): void {
    this.close(t);
    // Puts, sales and drops already came off the doc at their request (worldstate prePut /
    // the drop debit), and offered stacks could not leave while the trade was open (lockedFor):
    // the doc plus the folded acquisitions is the pack as it stands.
    this.d.foldPending?.(t.a.p);
    this.d.foldPending?.(t.b.p);
    const invA = this.d.inventoryOf(t.a.p.charId), invB = this.d.inventoryOf(t.b.p.charId);
    const caught = [t.a, t.b].find((s) => s.offer.length > 0 && this.d.contained?.(s.p));
    if (caught) {
      log('warn', 'contain.trade_refused', { player: caught.p.name, account: caught.p.accountKey });
      log('info', 'trade.cancelled', { id: t.id, by: caught.p.name, why: 'contained', a: t.a.p.name, b: t.b.p.name });
      for (const s of [t.a, t.b]) this.d.send(s.p, 'TradeEnd', { ok: false, why: 'contained' });
      return;
    }
    const short = shortOf(t.a.offer, invA) ?? shortOf(t.b.offer, invB);
    if (short) {
      log('warn', 'trade.cancelled', { id: t.id, by: shortOf(t.a.offer, invA) ? t.a.p.name : t.b.p.name, why: `not_held:${short}`, a: t.a.p.name, b: t.b.p.name });
      for (const s of [t.a, t.b]) this.d.send(s.p, 'TradeEnd', { ok: false, why: `not_held:${short}` });
      return;
    }
    const nextA = add(sub(invA, t.a.offer), t.b.offer);
    const nextB = add(sub(invB, t.b.offer), t.a.offer);
    // OT3-1063 finding 390: a swap never lifts a stack past what a declaration may carry.
    const overA = overPackCap(nextA), overB = overPackCap(nextB);
    if (overA || overB) {
      const why = `too_much:${overA ?? overB}`;
      log('warn', 'trade.cancelled', { id: t.id, by: overA ? t.a.p.name : t.b.p.name, why, a: t.a.p.name, b: t.b.p.name });
      for (const s of [t.a, t.b]) this.d.send(s.p, 'TradeEnd', { ok: false, why });
      return;
    }
    this.swap(t.id, t.a, t.b);
    for (const s of [t.a, t.b]) this.d.send(s.p, 'TradeEnd', { ok: true });
  }

  /** The two offers change packs: docs, item states, stolen marks, ledger, credits, and each
   *  engine's TradeApply. The caller checked that each side holds what it gives. `undo` (finding
   *  652): the ledger's reason for a swap taken back; its own shortfall is never asked about. */
  private swap(id: number, a: { p: Player; offer: Item[]; worn?: Worn; back?: States }, b: { p: Player; offer: Item[]; worn?: Worn; back?: States }, undo?: string): void {
    const t = { id, a, b };
    const invA = this.d.inventoryOf(a.p.charId), invB = this.d.inventoryOf(b.p.charId);
    const nextA = add(sub(invA, a.offer), b.offer);
    const nextB = add(sub(invB, b.offer), a.offer);
    // ITEM STATE MOVES WITH THE ITEM (economy fix 3): the given stacks' wear, charge and soul
    // leave the giver's buckets (from the head: the client removes the first stacks it finds, what
    // it wears last (wornLast), and buckets are in inventory order) and join the receiver's, so a trade is not a repair,
    // a recharge or an emptied soul gem.
    const statesA = cloneStates(this.d.statesOf?.(t.a.p.charId)), statesB = cloneStates(this.d.statesOf?.(t.b.p.charId));
    // OT3-990: each side's buckets describe the stacks its pack holds, no more: what the given
    // stacks join is the receiver's real stacks, never a leftover entry for a record it held none of.
    fitStates(statesA, invA, t.a.p.name);
    fitStates(statesB, invB, t.b.p.name);
    wornLast(statesA, invA, a.offer, a.worn, this.d.itemMax);
    wornLast(statesB, invB, b.offer, b.worn, this.d.itemMax);
    const nameA = a.back && arrivedFirst(statesA, invA, a.offer, a.back, this.d.itemMax);
    const nameB = b.back && arrivedFirst(statesB, invB, b.offer, b.back, this.d.itemMax);
    const gaveA = moveStates(statesA, statesB, t.a.offer);
    const gaveB = moveStates(statesB, statesA, t.b.offer);
    // STOLEN STATUS MOVES WITH THE ITEM (OT3-505): the giver's marks for the given records
    // become the receiver's, so a fence is not a laundry. Each side whose marks changed is
    // sent its whole new list (TradeApply.stolen) and its engine's registry is replaced.
    const ab = moveStolen(this.d.stolenOf?.(t.a.p.charId) ?? [], this.d.stolenOf?.(t.b.p.charId) ?? [], t.a.offer);
    const ba = moveStolen(ab.to, ab.from, t.b.offer);
    const stolenA = ba.to, stolenB = ba.from, stolenMoved = ab.changed || ba.changed;
    // ATOMIC: two synchronous writes, no await between them. The ledger row goes first so a
    // crash between it and the doc flush leaves a record of what was meant to happen.
    const entry: LedgerEntry = {
      id: t.id, ts: this.d.now(),
      a: { char: t.a.p.charId, name: t.a.p.name, gave: t.a.offer },
      b: { char: t.b.p.charId, name: t.b.p.name, gave: t.b.offer },
      ...(undo !== undefined ? { reason: undo } : {}),
    };
    const handA = this.withHanding(t.a.p.charId, t.a.offer), handB = this.withHanding(t.b.p.charId, t.b.offer); // finding 2514
    this.commitTrade(entry, nextA, nextB, statesA, statesB, stolenMoved ? { a: stolenA, b: stolenB } : undefined, { a: handA?.list, b: handB?.list });
    // OT3-673: THE SWAP IS THE CREDIT. What each side received is in its doc now, and its client
    // reports every count increase 0.25 s after the TradeApply's adds land (PlayerItemAcquired,
    // identity.lua). Taken as a credit, that report was a second copy of the same items: it sat
    // in the session's ledger (the declaration that would clear it arrives inside the hold below
    // and is dropped) and was folded into the doc when the session ended, so a logout, a closed
    // tab or a deploy after a trade stored one more of everything just received (s426). Noted
    // here like a container take (server.ts valueMoved); handleItemAcquired absorbs the report.
    for (const [s, o] of [[t.a, t.b], [t.b, t.a]] as const) {
      for (const i of o.offer) { const sc = (s.p.serverCredited ??= new Map()); sc.set(i.id, (sc.get(i.id) ?? 0) + i.n); }
    }
    countTrade([t.a.offer, t.b.offer]); // OT3-189
    for (const [s, o] of [[t.a, t.b], [t.b, t.a]] as const) {
      for (const i of o.offer) {
        itemSources.credit(s.p, 'trade', i.id, i.n); // OT3-278
        // OT3-1022: in the doc already (commitTrade): the credit explains no later declared gain.
        metrics.itemCreditsApplied.inc({ path: 'trade' }, itemSources.applied(s.p, i.id, i.n));
      }
    }
    // OT3-513: what each side gave left its pack; what it received came back (core/departures.ts).
    for (const [s, o] of [[t.a, t.b], [t.b, t.a]] as const) {
      for (const i of s.offer) departures.depart(s.p, i.id, i.n);
      for (const i of o.offer) departures.arrive(s.p, i.id, i.n);
    }
    for (const [s, o] of [[t.a, t.b], [t.b, t.a]] as const) {
      for (const i of s.offer) this.d.binding?.handedOver(s.p.charId, o.p.charId, i.id);
    }
    log('info', undo === undefined ? 'trade.done' : 'trade.undone', { id: t.id, a: t.a.p.name, b: t.b.p.name, aGave: t.a.offer, bGave: t.b.offer });
    const hold = this.d.now() + HOLD_MS;
    if (undo === undefined) {
      if (this.swaps.size > 1024) this.swaps.clear();
      this.swaps.set(id, { id, at: this.d.now(), a: { p: a.p, gave: a.offer, gaveSt: gaveA, answered: false }, b: { p: b.p, gave: b.offer, gaveSt: gaveB, answered: false } });
    }
    for (const [s, o] of [[t.a, t.b], [t.b, t.a]] as const) {
      s.p.tradeHoldUntil = hold;
      // `states`: the receiver's whole post-trade bucket of each record it gains, applied by
      // the client once the adds land (global.lua MP_TradeApply -> selfStatesTick).
      const mineNow = s === t.a ? statesA : statesB;
      const states: States = {};
      for (const i of o.offer) {
        const b = bucketOf(mineNow, i.id);
        if (b?.some(stateful)) states[i.id] = b;
      }
      this.apply(s.p, { id: undo === undefined ? t.id : 0, remove: named(s.offer, s === t.a ? nameA : nameB), add: o.offer, ...(Object.keys(states).length ? { states } : {}),
        ...(stolenMoved ? { stolen: s === t.a ? stolenA : stolenB } : {}) }, (s === t.a ? handA : handB)?.at);
    }
  }

  /** THE COMMIT OF A TRADE: the ledger row and both sides' docs, in one synchronous step. The
   *  single call site that persists a swap (durability work hooks here). */
  private commitTrade(entry: LedgerEntry, nextA: Item[], nextB: Item[], statesA: States, statesB: States,
    stolen?: { a: StolenEntry[]; b: StolenEntry[] }, handing?: { a?: Handing[]; b?: Handing[] }): void {
    this.d.ledger(entry);
    // OT3-278 (durability): both characters' packs and item states land in one transaction.
    const both = (): void => {
      this.d.setInventory(entry.a.char, nextA);
      this.d.setInventory(entry.b.char, nextB);
      this.d.setStates?.(entry.a.char, statesA);
      this.d.setStates?.(entry.b.char, statesB);
      if (stolen) { this.d.setStolen?.(entry.a.char, stolen.a); this.d.setStolen?.(entry.b.char, stolen.b); }
      if (handing?.a) this.d.setHanding?.(entry.a.char, handing.a);
      if (handing?.b) this.d.setHanding?.(entry.b.char, handing.b);
    };
    if (this.d.atomically) this.d.atomically(both); else both();
  }

  /** OT3-450: A SERVER CHARGE (a fare, a fee): `items` leave this player's pack for the world,
   *  the trade's one-sided twin. The doc is rewritten first, the ledger says where it went
   *  (`server:<reason>`), and the client is told what to remove by the trade's own TradeApply
   *  (id 0, nothing to add), with its declarations held until it acks -- so a client that
   *  ignores the apply declares its old pack into the redeclare check (departures), not back
   *  onto the doc. 'short': the pack (less what an open trade has on the table) cannot cover it;
   *  nothing is taken. */
  charge(p: Player, items: Item[], reason: string, back?: States): 'ok' | 'short' {
    const want = items.filter((i) => i.n > 0).map((i) => ({ id: i.id.toLowerCase(), n: Math.trunc(i.n) }));
    if (want.length === 0) return 'ok';
    this.d.foldPending?.(p);
    const inv = this.d.inventoryOf(p.charId);
    if (shortOf(want.map((i) => ({ id: i.id, n: i.n + this.lockedFor(p, i.id) })), inv)) return 'short';
    const next = sub(inv, want);
    const states = cloneStates(this.d.statesOf?.(p.charId));
    fitStates(states, inv, p.name); // OT3-990
    const names = back && arrivedFirst(states, inv, want, back, this.d.itemMax);
    moveStates(states, {}, want);
    const entry: LedgerEntry = {
      id: 0, ts: this.d.now(), reason: `charge: ${reason}`,
      a: { char: p.charId, name: p.name, gave: want },
      b: { char: `server:${reason}`, name: reason, gave: [] },
    };
    const hand = this.withHanding(p.charId, want); // finding 2514
    const write = (): void => {
      this.d.ledger(entry);
      this.d.setInventory(p.charId, next);
      this.d.setStates?.(p.charId, states);
      if (hand) this.d.setHanding?.(p.charId, hand.list);
    };
    if (this.d.atomically) this.d.atomically(write); else write();
    for (const i of want) departures.depart(p, i.id, i.n);
    p.tradeHoldUntil = this.d.now() + HOLD_MS;
    this.apply(p, { id: 0, remove: named(want, names), add: [] }, hand?.at);
    log('info', 'trade.charged', { player: p.name, reason, items: want });
    return 'ok';
  }

  /** OT3-3807: a charge given back, as a letter's goods come in (escrowIn). false: not written, nothing given. */
  refund(p: Player, items: Item[], reason: string): boolean {
    const give = mergeItems(items), prev = this.snapshot(p.charId);
    if (!this.commitEscrow(p.charId, prev, { inv: add(prev.inv, give), states: prev.states }, () => {})) return false;
    this.d.ledger({ id: 0, ts: this.d.now(), reason: `refund: ${reason}`,
      a: { char: `server:${reason}`, name: reason, gave: give }, b: { char: p.charId, name: p.name, gave: [] } });
    this.landed(p, give, give, 'refund');
    p.tradeHoldUntil = this.d.now() + HOLD_MS;
    this.apply(p, { id: 0, remove: [], add: give });
    log('info', 'trade.refunded', { player: p.name, reason, items: give });
    return true;
  }

  /** The record has `give` again, and the engine is about to be given `land` of it. */
  private landed(p: Player, give: Item[], land: Item[], path: string): void {
    const sc = (p.serverCredited ??= new Map());
    for (const i of give) departures.arrive(p, i.id, i.n);
    for (const i of land) {
      sc.set(i.id, (sc.get(i.id) ?? 0) + i.n);
      itemSources.credit(p, 'trade', i.id, i.n);
      metrics.itemCreditsApplied.inc({ path }, itemSources.applied(p, i.id, i.n)); // OT3-1022: in the doc already
    }
  }

  /** OT3-650 MAIL: `items` leave p's pack INTO A LETTER, the trade's one-sided twin with the
   *  same checks (containment, the pack less what an open trade holds, bound/quest items). The
   *  doc and the letter (`rows`, which returns the letter's id) are ONE players.db commit
   *  (commitWith): a crash leaves the items in the pack or in the letter. The ledger row, the
   *  departure (redeclare check) and the client's TradeApply follow the commit. The letter gets
   *  the stacks' states and stolen marks with the items (`load`). `to`: the recipient's charId,
   *  for the binding check. `heard` (OT3-3804): called once when the engine has answered the apply, which then bears the
   *  letter's number below zero (id 0 is anybody's): until then the letter is not to go out. */
  escrowOut(p: Player, items: Item[], to: string, reason: string, rows: (load: EscrowLoad) => number, worn?: Worn, heard?: Heard):
  { ok: true; id: number; load: EscrowLoad } | { ok: false; why: string } {
    const want = mergeItems(items);
    if (want.length === 0) return { ok: false, why: 'empty' };
    if (this.d.contained?.(p)) {
      log('warn', 'contain.trade_refused', { player: p.name, account: p.accountKey, via: 'mail' });
      return { ok: false, why: 'contained' };
    }
    const bound = want.find((i) => this.d.binding && !this.d.binding.mayTrade(p.charId, to, i.id, i.n));
    if (bound) return { ok: false, why: `bound:${bound.id}` };
    this.d.foldPending?.(p);
    const inv = this.d.inventoryOf(p.charId);
    const short = shortOf(want.map((i) => ({ id: i.id, n: i.n + this.lockedFor(p, i.id) })), inv);
    if (short) return { ok: false, why: `not_held:${short}` };
    const prev = this.snapshot(p.charId);
    const states = cloneStates(prev.states);
    fitStates(states, prev.inv, p.name); // OT3-990
    wornLast(states, prev.inv, want, worn, this.d.itemMax);
    const carried: States = {};
    moveStates(states, carried, want);
    const st = moveStolen(prev.stolen ?? [], [], want);
    const load: EscrowLoad = { items: want,
      ...(Object.values(carried).some((b) => b.some(stateful)) ? { states: carried } : {}),
      ...(st.to.length ? { stolen: st.to } : {}) };
    let id = 0;
    const hand = this.withHanding(p.charId, want); // finding 2514
    const ok = this.commitEscrow(p.charId, prev, { inv: sub(prev.inv, want), states, stolen: st.changed ? st.from : undefined, handing: hand?.list },
      () => { id = rows(load); });
    if (!ok) return { ok: false, why: 'failed' };
    this.d.ledger({ id: 0, ts: this.d.now(), reason: `mail: send ${id}`,
      a: { char: p.charId, name: p.name, gave: want }, b: { char: `mail:${id}`, name: reason, gave: [] } });
    for (const i of want) departures.depart(p, i.id, i.n);
    for (const i of want) this.d.binding?.handedOver(p.charId, to, i.id);
    p.tradeHoldUntil = this.d.now() + HOLD_MS;
    if (heard) this.letters.set(id, { p, heard });
    this.apply(p, { id: heard ? -id : 0, remove: want, add: [], ...(st.changed ? { stolen: st.from } : {}) }, hand?.at);
    log('info', 'mail.escrowed', { player: p.name, mail: id, items: want });
    return { ok: true, id, load };
  }

  /** OT3-650 MAIL: a letter's escrow INTO p's pack. The doc and `rows` (which empties the
   *  letter, and throws when it is already empty) are ONE commit, so a second collect -- another
   *  tab, a replay -- rolls back with nothing credited. What lands is the server's (the client's
   *  acquisition report of it is absorbed, OT3-673), and its client is told by TradeApply.
   *  `kept` (OT3-3804): a letter refused for its own sender, whose engine never gave this much up: the record has it
   *  again, and the engine is not given a second one. */
  escrowIn(p: Player, load: EscrowLoad, mailId: number, fromName: string, rows: () => void, kept: Item[] = []): boolean {
    const give = mergeItems(load.items);
    const land = sub(give, give.map((i) => ({ id: i.id, n: Math.min(i.n, kept.reduce((n, k) => n + (k.id === i.id ? k.n : 0), 0)) })));
    const prev = this.snapshot(p.charId);
    // OT3-1063 finding 390: the letter keeps what the pack could not carry (collect refused).
    const over = kept.length > 0 ? undefined : overPackCap(add(prev.inv, give));
    if (over) { log('warn', 'mail.collect_refused', { player: p.name, mail: mailId, why: `too_much:${over}` }); return false; }
    const states = cloneStates(prev.states);
    fitStates(states, prev.inv, p.name); // OT3-990
    moveStates(cloneStates(load.states), states, give);
    const st = moveStolen(load.stolen ?? [], prev.stolen ?? [], give);
    const ok = this.commitEscrow(p.charId, prev, { inv: add(prev.inv, give), states, stolen: st.changed ? st.to : undefined }, rows);
    if (!ok) return false;
    this.d.ledger({ id: 0, ts: this.d.now(), reason: `mail: collect ${mailId}`,
      a: { char: `mail:${mailId}`, name: fromName, gave: give }, b: { char: p.charId, name: p.name, gave: [] } });
    this.landed(p, give, land, 'mail');
    countTrade([give]);
    const out: States = {};
    for (const i of land) {
      const b = bucketOf(states, i.id);
      if (b?.some(stateful)) out[i.id] = b;
    }
    p.tradeHoldUntil = this.d.now() + HOLD_MS;
    this.apply(p, { id: 0, remove: [], add: land, ...(Object.keys(out).length ? { states: out } : {}),
      ...(st.changed ? { stolen: st.to } : {}) });
    log('info', 'mail.collected', { player: p.name, mail: mailId, items: give });
    return true;
  }

  private snapshot(charId: string): Escrowed {
    const stolen = this.d.stolenOf?.(charId);
    return { inv: this.d.inventoryOf(charId).map((i) => ({ ...i })), states: cloneStates(this.d.statesOf?.(charId)),
      ...(this.d.setHanding ? { handing: [...(this.d.handingOf?.(charId) ?? [])] } : {}),
      ...(stolen ? { stolen: stolen.map((e) => ({ ...e })) } : {}) };
  }

  /** The doc change and the letter in one commit. On a failure the doc is put back as it was
   *  (in memory, and written: what is on disk already is that), and false is returned. */
  private commitEscrow(charId: string, prev: Escrowed, next: Escrowed, rows: () => void): boolean {
    const write = (v: Escrowed) => (): void => {
      this.d.setInventory(charId, v.inv);
      this.d.setStates?.(charId, v.states);
      if (v.stolen) this.d.setStolen?.(charId, v.stolen);
      if (v.handing) this.d.setHanding?.(charId, v.handing);
    };
    try {
      if (this.d.commitWith) this.d.commitWith(write(next), rows);
      else { write(next)(); rows(); }
      return true;
    } catch (err) {
      const back = write({ ...prev, stolen: next.stolen ? (prev.stolen ?? []) : undefined });
      if (this.d.atomically) this.d.atomically(back); else back();
      log('warn', 'mail.commit_failed', { char: charId, error: String(err) });
      return false;
    }
  }

  /** The client applied a TradeApply. `short`: what it was told to remove and did not hold. */
  private applied(p: Player, id: LValue | undefined, short: LValue | undefined, seq?: LValue): void {
    if (seq === 0) return; // stolen marks alone (worldstate.ts takeMarks): nothing left a pack
    const heard = p.appliesSent?.findIndex((a) => (typeof seq === 'number' ? a.seq === seq : a.id === id)) ?? -1; // an older page does not say which
    const at = heard >= 0 ? p.appliesSent!.splice(heard, 1)[0]!.at : undefined;
    if (at !== undefined) this.d.setHanding?.(p.charId, (this.d.handingOf?.(p.charId) ?? []).filter((h) => h.at !== at), true); // finding 2514
    const swap = typeof id === 'number' ? this.swaps.get(id) : undefined;
    const me = swap && (swap.a.p.id === p.id ? swap.a : swap.b.p.id === p.id ? swap.b : undefined);
    const first = me !== undefined && !me.answered;
    if (swap && me) {
      me.answered = true;
      if (swap.a.answered && swap.b.answered) this.swaps.delete(swap.id);
    }
    // OT3-3804: said last, when this answer has had its effect on the hold: a refused letter sends an apply of its own.
    const no = typeof id === 'number' && id < 0 ? -id : 0, asked = this.letters.get(no);
    const letter = asked?.p.id === p.id ? asked : undefined;
    if (letter) this.letters.delete(no);
    if (p.tradeHoldUntil === undefined && !first) { letter?.heard(no, shortItems(short)); return; }
    if (p.tradeHoldUntil !== undefined) p.tradeHoldUntil = Math.min(p.tradeHoldUntil, this.d.now() + ACK_GRACE_MS);
    if (short instanceof Map && short.size > 0) {
      this.d.noteAnomaly?.(p.accountKey, 'trade_short');
      metrics.tradeShort.inc(); // OT3-379
      const late = swap !== undefined && this.d.now() - swap.at > HOLD_MS;
      log('warn', 'trade.short', { player: p.name, short: [...short.values()].length, ...(late ? { late } : {}) });
      if (swap && me && first && !late) this.reclaim(swap, me, short);
    }
    letter?.heard(no, shortItems(short));
    this.settled();
  }

  /** OT3-3804: a letter whose sender's engine is still asked. */
  letterAsked(id: number): boolean { return this.letters.has(id); }

  /** Finding 392: the giver's engine could not remove `short` of what the swap gave (consumed
   *  in the lag), so the receiver got copies that never existed: they are taken back, at most what
   *  that swap gave of each record and what the receiver still holds off the table.
   *  Finding 652: AND A SWAP THAT WAS PAID FOR IS UNDONE. The report is the giver's word alone: kept
   *  the payment, "I had none of it" bought anything for nothing. The rest of the goods goes back to
   *  the giver and the payment to the one who paid it, so a false report gains nothing. The
   *  payment is still there: nothing an unanswered swap handed over can leave a pack (lockedFor). */
  private reclaim(swap: Swap, me: Half, short: Map<unknown, LValue>): void {
    const other = me === swap.a ? swap.b : swap.a;
    const want = new Map(shortItems(short).map((i) => [i.id, i.n]));
    const p = this.live(me.p), to = this.live(other.p);
    this.d.foldPending?.(p);
    this.d.foldPending?.(to);
    // What of `items` this side still has, less what it has on the table of another trade.
    const left = (x: Player, items: Item[]): Item[] => {
      const inv = this.d.inventoryOf(x.charId);
      return items.map((i) => ({ id: i.id, n: Math.min(i.n, inv.reduce((n, e) => n + (e.id.toLowerCase() === i.id ? e.n : 0), 0) - this.onTable(x, i.id)) }))
        .filter((i) => i.n > 0);
    };
    const goods = left(to, me.gave);
    const burn = goods.map((i) => ({ id: i.id, n: Math.min(i.n, want.get(i.id) ?? 0) })).filter((i) => i.n > 0);
    if (burn.length === 0) return;
    const pay = left(p, other.gave);
    const paid = other.gave.length > 0;
    if (paid && shortOf(other.gave, pay)) { // never seen: the lock holds the payment. Then the swap stands.
      log('warn', 'trade.reclaim_refused', { id: swap.id, giver: p.name, receiver: to.name, items: burn, why: 'payment_gone' });
      return;
    }
    log('warn', 'trade.reclaimed', { id: swap.id, giver: p.name, receiver: to.name, items: burn, undone: paid });
    this.swaps.delete(swap.id); // before the charge: these goods are no longer waiting on anybody
    const back = cloneStates(me.gaveSt); // finding 1116: the stacks that swap gave, not the receiver's own of the same record
    this.charge(to, burn, 'trade_short', back);
    if (!paid) return;
    moveStates(back, {}, burn);
    this.swap(swap.id, { p: to, offer: sub(goods, burn), back }, { p, offer: pay, back: other.gaveSt }, `undo: trade ${swap.id} (short)`);
    for (const x of [p, to]) this.fail(x, `not_held:${burn[0]!.id}`);
  }

  /** The player this character is now (a reconnect made a new session), or as it was. */
  private live(p: Player): Player {
    const now = this.d.findByName(p.name);
    return now && now.charId === p.charId ? now : p;
  }

  /** p's connection is gone, and with it any answer its engine still owed: nobody waits for it. The
   *  other side's own answer still counts. */
  private forgetSwaps(p: Player): void {
    const items = (p.appliesSent ?? []).flatMap((a) => a.items);
    delete p.appliesSent;
    if (items.length > 0 && p.charId) {
      const now = this.d.now(), had = this.unheard.get(p.charId);
      for (const [k, u] of this.unheard) if (now - u.at > UNHEARD_MS) this.unheard.delete(k);
      this.unheard.set(p.charId, { at: now, items: [...(had && now - had.at <= UNHEARD_MS ? had.items : []), ...items] });
      this.strikeHanding(p.charId);
    }
    for (const s of this.swaps.values()) {
      const half = s.a.p.id === p.id ? s.a : s.b.p.id === p.id ? s.b : undefined;
      if (!half) continue;
      half.answered = true;
      if (s.a.answered && s.b.answered) this.swaps.delete(s.id);
    }
    for (const [id, l] of this.letters) {
      if (l.p.id !== p.id) continue;
      this.letters.delete(id);
      l.heard(id, 'gone');
    }
    this.settled();
  }

  private cancel(p: Player, why: string): void {
    const t = this.byPlayer.get(p.id);
    if (!t) return;
    this.finish(t, p, why);
  }

  /** OT3-953: THE END OF AN OPEN TRADE, said: trade.cancelled names who ended it and why (the
   *  Cancel button 'cancelled', connection.ts 'left'/'moved', server.ts 'downed', an away side's
   *  grace running out 'left'). s463's trade vanished with no line. Each side still connected is
   *  told (the one who left or moved is not: it has no card to drop); one away is told at its
   *  rejoin. */
  private finish(t: Trade, by: Player, why: string): void {
    const away = new Set([t.a, t.b].filter((s) => s.away));
    this.close(t);
    log('info', 'trade.cancelled', { id: t.id, by: by.name, why, a: t.a.p.name, b: t.b.p.name, stages: [t.a.stage, t.b.stage],
      ...(away.size ? { away: [...away].map((s) => s.p.name) } : {}) });
    for (const s of [t.a, t.b]) {
      if (away.has(s)) { this.noteEndedAway(s.p.charId, why); continue; }
      if (s.p.id !== by.id || why === 'cancelled') this.d.send(s.p, 'TradeEnd', { ok: false, why });
    }
  }

  private noteEndedAway(charId: string, why: string): void {
    if (this.endedAway.size > 1024) this.endedAway.clear();
    this.endedAway.set(charId, { why, at: this.d.now() });
  }

  private close(t: Trade): void {
    for (const s of [t.a, t.b]) {
      this.stopWaiting(s);
      if (this.byPlayer.get(s.p.id) === t) this.byPlayer.delete(s.p.id);
      if (s.away) { s.away.cancel(); delete s.away; }
      if (this.awayByChar.get(s.p.charId) === t) this.awayByChar.delete(s.p.charId);
    }
  }

  /** Finding 2860: the stacks this side would give now, found as the swap finds them. */
  private offerLines(s: Side): Shown[] {
    if (s.offer.length === 0) return [];
    const inv = this.d.inventoryOf(s.p.charId), states = cloneStates(this.d.statesOf?.(s.p.charId));
    fitStates(states, inv);
    wornLast(states, inv, s.offer, s.worn, this.d.itemMax);
    return shownLines(s.offer, moveStates(states, {}, s.offer), this.d.itemMax);
  }

  /** What is gone from the pack altogether is the swap's own to refuse, with its own words (`execute`). */
  private lessThanShown(s: Side): boolean {
    if (!s.shown || shortOf(s.offer, this.d.inventoryOf(s.p.charId))) return false;
    return plainlyLess(s.shown, this.offerLines(s), this.d.itemMax);
  }

  /** Each side still connected is told the table (an away side has no socket to tell). */
  private push(t: Trade): void {
    for (const s of [t.a, t.b]) s.shown = this.offerLines(s);
    for (const [me, them] of [[t.a, t.b], [t.b, t.a]] as const) {
      if (me.away) continue;
      this.d.send(me.p, 'TradeState', {
        id: t.id, with: them.p.name,
        mine: me.shown, theirs: them.shown, myStage: me.stage, theirStage: them.stage,
      });
    }
  }

  /** A refusal of something the player asked for. OT3-952: one who has a trade open keeps it
   *  (an ask to a third player, a stray accept): the refusal says `open`, as OT3-941's refused
   *  offer does, so the client keeps the card -- a plain TradeEnd dropped it (and now would close
   *  the Social panel the trade opened) while the server kept the trade. */
  private fail(p: Player, why: string): void {
    this.d.send(p, 'TradeEnd', this.byPlayer.has(p.id) ? { ok: false, why, open: true } : { ok: false, why });
  }

  /** OT3-952: a refused ask, logged with the branch that refused it (at most once per asker per
   *  branch and target every ASK_COOLDOWN_MS: asks are not rate-limited before these checks). */
  private refuseAsk(p: Player, t: Player, why: string, branch: string): void {
    const now = this.d.now();
    const key = `${t.id}:${branch}`;
    const said = this.refusalSaid.get(p.id);
    if (!said || said.key !== key || now - said.at >= ASK_COOLDOWN_MS) {
      this.refusalSaid.set(p.id, { key, at: now });
      log('info', 'trade.refused', { player: p.name, target: t.name, why, branch });
    }
    this.fail(p, why);
  }

  /** OT3-941: an offer refused inside an open trade. The trade stays open (byPlayer), so the
   *  client must keep its card: the refusal says `open`, and the state the offer did not change
   *  is sent again. A plain TradeEnd here dropped the card (Cancel included) while the server
   *  kept the trade, and the next request was refused as busy. */
  private refuseOffer(p: Player, t: Trade, why: string): void {
    this.d.send(p, 'TradeEnd', { ok: false, why, open: true });
    this.push(t);
  }

  /** Economy fix 2: how many of `id` may not leave this player's pack now: on the table in an open
   *  trade, or (finding 652) handed over by a swap one of the two engines has not answered yet. A
   *  put, a sale, a drop or a letter that would eat into it is refused meanwhile (worldstate). */
  lockedFor(p: Player, id: string): number { return this.onTable(p, id) + this.unsettled(p, id); }

  private onTable(p: Player, id: string): number {
    const t = this.byPlayer.get(p.id);
    if (!t) return 0;
    const k = id.toLowerCase();
    return mine(t, p).offer.find((i) => i.id === k)?.n ?? 0;
  }

  /** Finding 652: how many of `id` this player got from swaps still waiting for an engine's answer. */
  private unsettled(p: Player, id: string): number {
    const k = id.toLowerCase();
    const now = this.d.now();
    let n = 0;
    for (const s of this.swaps.values()) {
      if (now - s.at > HOLD_MS) continue; // kept a while longer: a late "short" is told from an unknown one
      const got = s.a.p.id === p.id ? s.b.gave : s.b.p.id === p.id ? s.a.gave : undefined;
      n += got?.find((i) => i.id === k)?.n ?? 0;
    }
    return n;
  }

  /** Test seam. */
  activeTrades(): number { return new Set([...this.byPlayer.values(), ...this.awayByChar.values()]).size; }
}

const mine = (t: Trade, p: Player): Side => (t.a.p.id === p.id ? t.a : t.b);
const theirs = (t: Trade, p: Player): Side => (t.a.p.id === p.id ? t.b : t.a);

export function parseOffer(payload: string): Item[] | undefined {
  if (payload === '') return [];
  let raw: unknown;
  try { raw = JSON.parse(payload); } catch { return undefined; }
  if (!Array.isArray(raw) || raw.length > MAX_LINES) return undefined;
  const sum = new Map<string, number>();
  for (const e of raw) {
    const id = (e as Item)?.id, n = (e as Item)?.n;
    if (typeof id !== 'string' || id === '' || id.length > 64 || !Number.isInteger(n) || n < 1) return undefined;
    sum.set(id.toLowerCase(), (sum.get(id.toLowerCase()) ?? 0) + n);
  }
  return [...sum].map(([id, n]) => ({ id, n }));
}

/** Lower-cased ids, positive integer counts, one line per id. */
function mergeItems(items: readonly Item[]): Item[] {
  const sum = new Map<string, number>();
  for (const i of items) {
    const n = Math.trunc(i.n);
    if (typeof i.id !== 'string' || i.id === '' || !(n > 0)) continue;
    sum.set(i.id.toLowerCase(), (sum.get(i.id.toLowerCase()) ?? 0) + n);
  }
  return [...sum].map(([id, n]) => ({ id, n }));
}

/** The first offered id the inventory does not cover, or undefined. */
function shortOf(offer: Item[], inv: Item[]): string | undefined {
  const have = new Map<string, number>();
  for (const i of inv) have.set(i.id.toLowerCase(), (have.get(i.id.toLowerCase()) ?? 0) + i.n);
  return offer.find((o) => (have.get(o.id) ?? 0) < o.n)?.id;
}

function sub(inv: Item[], take: Item[]): Item[] {
  const left = new Map(take.map((t) => [t.id, t.n]));
  const out: Item[] = [];
  for (const i of inv) {
    const k = i.id.toLowerCase();
    const cut = Math.min(i.n, left.get(k) ?? 0);
    if (cut > 0) left.set(k, (left.get(k) ?? 0) - cut);
    if (i.n - cut > 0) out.push({ id: i.id, n: i.n - cut });
  }
  return out;
}

function add(inv: Item[], give: Item[]): Item[] {
  const out = inv.map((i) => ({ ...i }));
  for (const g of give) {
    const hit = out.find((i) => i.id.toLowerCase() === g.id);
    if (hit) hit.n += g.n; else out.push({ id: g.id, n: g.n });
  }
  return out;
}

const stateful = (st: StackState) => st.condition !== undefined || st.charge !== undefined || st.soul !== undefined;
/** Finding 2860: `items` with the figures of the stacks in `states` (alike ones as one), for a card to show. */
export function shownLines(items: readonly Item[], states: States | undefined, max?: (id: string) => ItemMax): Shown[] {
  return items.map((i) => {
    const st: StackState[] = [];
    for (const one of bucketOf(states ?? {}, i.id) ?? []) {
      const same = st.find((x) => x.condition === one.condition && x.charge === one.charge && x.soul === one.soul);
      if (same) { same.n = (same.n ?? 1) + (one.n ?? 1); continue; }
      st.push({ n: one.n ?? 1, ...(one.condition !== undefined ? { condition: one.condition } : {}),
        ...(one.charge !== undefined ? { charge: one.charge } : {}), ...(one.soul !== undefined ? { soul: one.soul } : {}) });
    }
    const ch = max?.(i.id)?.ch;
    return { id: i.id, n: i.n, ...(st.some(stateful) ? { st } : {}), ...(ch !== undefined && ch > 0 ? { ch } : {}) };
  });
}

/** Finding 2860: a blade in the hand wears and a ring fills up while two people talk: under a tenth is the same deal. */
const SAME_DEAL = 0.9;
/** Would less go now than the cards show: another soul, or plainly less condition or charge? */
function plainlyLess(shown: readonly Shown[], now: readonly Shown[], max?: (id: string) => ItemMax): boolean {
  return shown.some((was, k) => {
    const is = now[k];
    if (!is || (!was.st && !is.st)) return false;
    const m = max?.(was.id);
    const runs = (l: Shown) => {
      const st = l.st ?? [], rest = l.n - st.reduce((sum, x) => sum + (x.n ?? 1), 0);
      return [...st, ...(rest > 0 ? [{ n: rest } as StackState] : [])]
        .map((x) => ({ n: x.n ?? 1, h: x.condition ?? m?.h ?? Infinity, c: x.charge ?? m?.ch ?? Infinity, soul: x.soul?.toLowerCase() ?? '' }))
        .sort((x, y) => (x.soul < y.soul ? -1 : x.soul > y.soul ? 1 : x.h !== y.h ? (x.h > y.h ? -1 : 1) : x.c !== y.c ? (x.c > y.c ? -1 : 1) : 0));
    };
    const a = runs(was), b = runs(is);
    while (a.length > 0 && b.length > 0) {
      const x = a[0]!, y = b[0]!, n = Math.min(x.n, y.n);
      if (x.soul !== y.soul || y.h < x.h * SAME_DEAL || y.c < x.c * SAME_DEAL) return true;
      if ((x.n -= n) === 0) a.shift();
      if ((y.n -= n) === 0) b.shift();
    }
    return false;
  });
}

function cloneStates(s: States | undefined): States {
  const out: States = {};
  for (const [k, b] of Object.entries(s ?? {})) out[k] = b.map((x) => ({ ...x }));
  return out;
}
/** Doc buckets are keyed by the declared id (any case); offers are lower-cased. */
function keyOf(s: States, id: string): string | undefined {
  return id in s ? id : Object.keys(s).find((k) => k.toLowerCase() === id);
}
function bucketOf(s: States, id: string): StackState[] | undefined {
  const k = keyOf(s, id);
  return k === undefined ? undefined : s[k];
}
/** OT3-990: cut each bucket to the stacks `inv` holds of its record -- entries past the pack's
 *  count go (the last one shrinks), and a record the pack holds none of loses its bucket. A doc
 *  could carry such leftovers (an avatar report of a record just given away), and moveStates
 *  APPENDS to the receiver's bucket: a leftover entry ahead of the stack a trade hands over was
 *  what the receiver's client wrote onto that stack (s463: a worn cuirass arrived at full
 *  condition). Returns whether anything was cut (logged as trade.states_trimmed). */
export function fitStates(states: States, inv: readonly Item[], who?: string): boolean {
  const have = new Map<string, number>();
  for (const i of inv) have.set(i.id.toLowerCase(), (have.get(i.id.toLowerCase()) ?? 0) + i.n);
  const cut: string[] = [];
  for (const [k, b] of Object.entries(states)) {
    let left = have.get(k.toLowerCase()) ?? 0;
    const out: StackState[] = [];
    for (const st of b) {
      if (left <= 0) break;
      const size = st.n ?? 1;
      if (size > left) { out.push({ ...st, n: left }); left = 0; break; }
      out.push(st);
      left -= size;
    }
    if (out.length === b.length && (out.length === 0 || out[out.length - 1] === b[b.length - 1])) continue;
    cut.push(k);
    if (out.length === 0) delete states[k]; else states[k] = out;
  }
  if (cut.length > 0 && who !== undefined) log('info', 'trade.states_trimmed', { player: who, records: cut.slice(0, 8) });
  return cut.length > 0;
}

const MAX_WORN = 32; // more than a body has slots
/** Finding 393: TradeConfirm's and MailSend's `worn`: [{id, n, condition?, charge?, soul?}], what the
 *  giver has on. Absent from an older client: the first stacks go, as before. */
export function parseWorn(raw: LValue | undefined): Worn | undefined {
  if (!(raw instanceof Map)) return undefined;
  const out: Worn = new Map();
  let seen = 0;
  for (const [, v] of raw) {
    if (++seen > MAX_WORN) break;
    const id = v instanceof Map ? v.get('id') : undefined, n = v instanceof Map ? v.get('n') : undefined;
    if (typeof id !== 'string' || id === '' || id.length > 64 || typeof n !== 'number') continue;
    const one = parseNamedStacks(new Map([[1, v]]) as LValue, n);
    if (one) out.set(id.toLowerCase(), [...(out.get(id.toLowerCase()) ?? []), ...one]);
  }
  return out;
}

/** Finding 393: the giver's engine gives the spare copies of a record first and the worn one last
 *  (global.lua MP_TradeApply). The record's buckets do not say which stack is worn, so its state
 *  went to the receiver with the spare copy: a whole spare arrived broken, and a broken one whole.
 *  The worn stacks go behind the others here, before moveStates takes from the head. Only stacks the
 *  record holds are moved, so what a client says it wears can pick among them and make none. */
function wornLast(states: States, inv: readonly Item[], give: readonly Item[], worn: Worn | undefined, max?: (id: string) => ItemMax): void {
  for (const it of give) {
    const named = worn?.get(it.id), k = keyOf(states, it.id);
    if (!named || k === undefined) continue;
    const bucket = states[k]!;
    const listed = bucket.reduce((sum, st) => sum + (st.n ?? 1), 0);
    const held = inv.reduce((sum, i) => sum + (i.id.toLowerCase() === it.id ? i.n : 0), 0);
    // Units the bucket does not list are fresh ones: listed here, so a worn stack goes behind them too.
    states[k] = pickNamed(held > listed ? [...bucket, { n: held - listed }] : bucket, named, max?.(it.id)).bucket;
  }
}

/** Finding 1116: AN UNDONE SWAP TAKES BACK THE STACKS IT GAVE. They joined the tail of the receiver's
 *  buckets and a stack is taken from the head, so with one of their own there already that one went,
 *  and the wear, charge or soul changed hands. `back` = the states that arrived: those go to the
 *  head here (what matches none, a stack used since, from the tail). Returned: the stacks chosen,
 *  for the engine to remove the same ones (TradeApply remove[].st), where the pack holds any state. */
function arrivedFirst(states: States, inv: readonly Item[], give: readonly Item[], back: States, max?: (id: string) => ItemMax): States {
  const names: States = {};
  for (const it of give) {
    const k = keyOf(states, it.id);
    if (k === undefined || !states[k]!.some(stateful)) continue;
    const listed = states[k]!.reduce((sum, st) => sum + (st.n ?? 1), 0);
    const held = inv.reduce((sum, i) => sum + (i.id.toLowerCase() === it.id ? i.n : 0), 0);
    const full = held > listed ? [...states[k]!, { n: held - listed }] : states[k]!;
    const m = max?.(it.id);
    const rest = pickNamed(full, (bucketOf(back, it.id) ?? []).map((st) => ({ ...st, n: st.n ?? 1 })), m).bucket;
    const picked: StackState[] = [];
    for (let left = it.n; left > 0 && rest.length > 0;) {
      const last = rest.pop()!, size = last.n ?? 1;
      picked.unshift({ ...last, n: Math.min(size, left) });
      if (size > left) rest.push({ ...last, n: size - left });
      left -= size;
    }
    states[k] = [...picked, ...rest];
    names[it.id] = picked.map((st) => {
      const condition = st.condition ?? m?.h, charge = st.charge ?? m?.ch;
      return { n: st.n ?? 1, ...(condition !== undefined ? { condition } : {}), ...(charge !== undefined ? { charge } : {}), ...(st.soul !== undefined ? { soul: st.soul } : {}) };
    });
  }
  return names;
}
const named = (items: Item[], names: States | undefined): (Item & { st?: StackState[] })[] =>
  items.map((i) => (names?.[i.id] ? { ...i, st: names[i.id]! } : i));

/** Move the state entries of `items` from the head of `from`'s buckets to the tail of `to`'s,
 *  splitting the last entry when it holds more than is given. Entries the bucket does not cover
 *  arrive as stateless ({n}). Returns a copy of what moved, by item id. */
export function moveStates(from: States, to: States, items: Item[]): States {
  const gone: States = {};
  for (const it of items) {
    const k = keyOf(from, it.id);
    const src = k === undefined ? [] : from[k]!;
    const moved: StackState[] = [];
    let left = it.n;
    while (left > 0 && src.length > 0) {
      const head = src[0]!;
      const size = head.n ?? 1;
      if (size > left) { moved.push({ ...head, n: left }); head.n = size - left; left = 0; break; }
      moved.push(src.shift()!);
      left -= size;
    }
    if (left > 0) moved.push({ n: left });
    if (k !== undefined && src.length === 0) delete from[k];
    const tk = keyOf(to, it.id) ?? it.id;
    (to[tk] ??= []).push(...moved);
    gone[it.id] = moved.map((st) => ({ ...st }));
  }
  return gone;
}

/** TradeApplied.short on the wire ([{id, n}]) as items, each record once. */
function shortItems(short: LValue | Map<unknown, LValue> | undefined): Item[] {
  const want = new Map<string, number>();
  for (const v of short instanceof Map ? short.values() : []) {
    if (!(v instanceof Map)) continue;
    const rid = v.get('id'), n = v.get('n');
    if (typeof rid !== 'string' || typeof n !== 'number' || !(n > 0)) continue;
    want.set(rid.toLowerCase(), (want.get(rid.toLowerCase()) ?? 0) + Math.trunc(n));
  }
  return [...want].map(([id, n]) => ({ id, n }));
}

/** The append-only trade ledger, trades.db next to the player store. */
export class TradeLedger {
  private readonly db: DatabaseSync;
  constructor(dataDir: string) {
    this.db = openDb(join(dataDir, 'trades.db'), [{
      name: '001-trades',
      up: (db: DatabaseSync) => db.exec(
        'CREATE TABLE trades (rowid INTEGER PRIMARY KEY, ts INTEGER NOT NULL, doc TEXT NOT NULL)'),
    }]);
  }
  write(e: LedgerEntry): void {
    this.db.prepare('INSERT INTO trades (ts, doc) VALUES (?, ?)').run(e.ts, JSON.stringify(e));
  }
  /** Rows written at or after `ts` whose `a.char` is `char` (helper caps after a restart). */
  since(ts: number, char: string): LedgerEntry[] {
    return (this.db.prepare('SELECT doc FROM trades WHERE ts >= ? ORDER BY rowid').all(ts) as { doc: string }[])
      .map((r) => JSON.parse(r.doc) as LedgerEntry).filter((e) => e.a.char === char);
  }
  /** OT3-673: every row written at or after `ts`, oldest first (departures.rebuild after a crash). */
  after(ts: number, limit = 20_000): LedgerEntry[] {
    const rows = this.db.prepare('SELECT doc FROM (SELECT rowid, doc FROM trades WHERE ts >= ? ORDER BY rowid DESC LIMIT ?) ORDER BY rowid').all(ts, limit) as { doc: string }[];
    const out: LedgerEntry[] = [];
    for (const r of rows) { try { out.push(JSON.parse(r.doc) as LedgerEntry); } catch { /* one bad row costs that row */ } }
    return out;
  }
  recent(limit = 50): LedgerEntry[] {
    return (this.db.prepare('SELECT doc FROM trades ORDER BY rowid DESC LIMIT ?').all(limit) as { doc: string }[])
      .map((r) => JSON.parse(r.doc) as LedgerEntry);
  }
}
