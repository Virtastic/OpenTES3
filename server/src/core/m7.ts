// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M7 world-state family (PROTOCOL.md §M7): the server-owned clock, per-region weather
// authority, server-issued custom records, operator cell resets, shared map exploration
// and server-pushed GUI. This module is the router + the two pieces that have nowhere
// better to live (records and the cell-reset scheduler); the clock, the weather
// authority and the GUI queue are their own modules.
//
// Everything inbound is validated and warn+dropped — a malformed frame costs the sender
// its message budget, never the shared world.

import { coded, msg, type Msg, type MsgCode } from '../l10n';
import type { LTable, LValue, JsLike } from '../proto/lser';
import { lToJs, str } from '../proto/lser';
import { fanOut } from '../proto/fanout';
import type { Player, Roster } from './players';
import { itemSources, MINT_CREDIT_N } from './itemsource';
import { WorldClock } from './worldtime';
import { WeatherRegions } from './weather';
import type { RegionTable } from './regiontable';
import { serverWhisper, sanitizeChatText } from './chat';
import type { CellStore, CellDoc } from '../persist/cellstore';
import type { PlayerStore } from '../persist/playerstore';
import { RecordStore, RECORD_KINDS, type RecordKind, type CustomRecord } from '../persist/recordstore';
import { log } from '../log';
import { cureCheck } from './curecheck';
import { metrics } from '../metrics';
import { validateRecord, enchantPoints, MAX_NAME, type MagicCosts } from './recordschema';
import { brewLimits } from './brewlimit';
import { noteTimeSkip } from './stalestates';
import { mapTilesOf, parseTiles, putMapTiles, TILES_PER_REPLY } from './maptiles';
import { addShown, parseShown } from './mapshown';
import { beat, guardedInterval, guardedTimeout } from './beat';

const MAX_CELL_KEY = 128;
// A DoS bound, not a gameplay bound. 1024 is inside what a thorough player explores across
// Vvardenfell and Solstheim, and exceeding it dropped the whole map sync while reporting
// 'invalid shape' -- which is not what happened and sends anyone debugging it the wrong way.
const MAX_MAP_CELLS = 8192;
// Exterior keys kept on a character doc (backlog 260), FIFO. 8192 (backlog 388): 1024 was
// inside one Vvardenfell + mainland campaign, and the oldest -- Seyda Neen -- went first.
// ~64 KB per doc at the cap; the welcome record stays well under maxMsgBytes.
const MAX_EXPLORED = 8192;
// Finding 723: a cell is entered every few seconds at most; a reconnect sends what it could not.
const MAX_TILE_MSGS_PER_MIN = 60;
const MAX_TILE_ASKS_PER_MIN = 4;
const TILE_LINE_BYTES = 64 * 1024; // finding 707: what may wait on the line before the next part
const MAX_RECORD_FIELDS = 128;
// A DEPLOYMENT-WIDE CEILING ON CUSTOM RECORDS (the store is shared by every world since backlog
// 315), for the same reason regions have one and for a worse consequence. Every RecordCreate is appended to the store, INSERTed into SQLite, and -- this is
// the part that compounds -- replayed in full to every player who joins from then on, because a
// peer must be able to resolve an id before an item bearing it arrives. Nothing bounded the
// count: a client spending its ordinary message budget adds records for as long as it likes, and
// each one makes every future join larger, permanently. Fifty thousand across a deployment's
// worlds is far past any honest campaign of enchanting and alchemy (~400 frames of 128 on a
// join) and still below the point where a join becomes a problem.
const MAX_CUSTOM_RECORDS = 50_000;
// OT3-377: past this share of the ceiling an unreferenced record is evicted (oldest first) to
// make room, down to EVICT_TO; at most once per EVICT_COOLDOWN_MS (the scan reads every stored
// document), or once a minute when the ceiling itself is hit.
const EVICT_AT = Math.floor(MAX_CUSTOM_RECORDS * 0.9);
const EVICT_TO = Math.floor(MAX_CUSTOM_RECORDS * 0.8);
const EVICT_COOLDOWN_MS = 10 * 60_000;
const EVICT_CEILING_COOLDOWN_MS = 60_000;
// THE JOIN REPLAY MUST BE CHUNKED, and this is a correctness bound, not a politeness one. LSER
// refuses to decode a value with more than 65,536 nodes, and a record costs up to ~263 of them
// (the row, three keys and their values, and two per data field up to MAX_RECORD_FIELDS). Sent
// as one frame, a world with a few hundred enchanted items produced a RecordsSync the client
// could not decode AT ALL -- `lser: more than 65536 nodes` -- so the world stopped being
// joinable, permanently, and nothing about the failure names records.
//
// 128 x 263 is ~33k nodes, half the ceiling with every field used. Chunking is safe without any
// client change because MP_RecordsSync MERGES: world.lua iterates the batch and applies each
// record, and the post-creation path already sends a one-record RecordsSync, so a partial batch
// is the shape it has always handled.
const RECORDS_PER_SYNC = 128;
// OT3-81: one account may author this many custom records. The deployment ceiling above bounds the
// store; this bounds any single player's share of it, so one client cannot spend all 50,000.
const MAX_RECORDS_PER_ACCOUNT = 1_000;
// OT3-1063 finding 041: the quota counted every record the account had EVER authored that the
// store still held, and the store frees records only near its own ceiling (EVICT_AT, 45,000). A
// crafter's thousandth distinct potion, enchantment or spell was refused for good: an alchemist
// levelling the skill brews a new record at nearly every point (the magnitudes follow the skill),
// so a long career of brewing, drinking and selling reached it with almost none of those records
// held by anyone. The refused potion stayed only in the client (never declared) and was gone at the
// next login. An account at its quota now frees its own records nothing references, oldest first,
// down to ACCOUNT_EVICT_TO, its newest ACCOUNT_PROTECT_NEWEST kept (an item still on its way to a
// document), at most once per ACCOUNT_EVICT_COOLDOWN_MS (the scan reads every stored document).
const ACCOUNT_EVICT_TO = Math.floor(MAX_RECORDS_PER_ACCOUNT * 0.8);
const ACCOUNT_PROTECT_NEWEST = 50;
const ACCOUNT_EVICT_COOLDOWN_MS = 10 * 60_000;
const RECORD_REF = /mp_(?:spell|potion|enchantment|armor|weapon|clothing|book|misc)_\d+/g;
// An outbound body is scanned once however many recipients a broadcast has.
const refsCache = new WeakMap<object, string[]>();

/** Every custom record id mentioned anywhere in an outbound body (string values and map keys). */
export function recordRefsIn(body: JsLike): string[] {
  if (body === null || typeof body !== 'object') {
    return typeof body === 'string' && body.includes('mp_') ? (body.match(RECORD_REF) ?? []) : [];
  }
  const hit = refsCache.get(body);
  if (hit) return hit;
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      if (v.includes('mp_')) for (const m of v.match(RECORD_REF) ?? []) out.add(m);
    } else if (Array.isArray(v)) {
      for (const x of v) walk(x);
    } else if (v instanceof Map) {
      for (const [k, x] of v) { walk(k); walk(x); }
    } else if (v !== null && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) { walk(k); walk(x); }
    }
  };
  walk(body);
  const list = [...out];
  refsCache.set(body, list);
  return list;
}
const RESET_TICK_MS = 1_000;
// RECORD BODIES ARE CLIENT-AUTHORED AND REPLAYED TO THE PEER, whose avatar then fights with them.
// Nothing bounded the numbers: chopMaxDamage=9999 or Fortify Health 10000 for 10^6 s were stored
// and handed to everyone. #360: capped at the VANILLA maxima now, not 4x -- the spellmaker and
// enchanter sliders stop at magnitude 100 per effect and duration 1440 s with at most eight
// effects, the strongest retail weapons (Daedric claymore, Chrysamere) top out near 50 per swing
// type; armor rating, enchant charge, speed and reach get the same treatment. A record over the
// line is a cheat, not a mod.
// The bounds themselves live with the field schema (recordschema.ts, OT3-278 wire F1).
// ECONOMY FIX 4: a player-made item's `value` (its price at every merchant) was uncapped. It is
// CLAMPED rather than refused -- the author's own engine already made the item, and refusing
// the record loses it -- to the retail ceilings: a potion is worth at most MAX_POTION_VALUE
// (vanilla's best brews are a few hundred), anything else at most MAX_ITEM_VALUE (above the
// dearest retail enchanted artifacts). Weight may not go negative either.
const MAX_POTION_VALUE = 2000;
const MAX_ITEM_VALUE = 100_000;
// OT3-721: a custom record's kind as the player reads it (src/l10n/en.json).
const RECORD_KIND_CODE: Record<RecordKind, MsgCode> = {
  spell: 'srv.records.kind.spell', potion: 'srv.records.kind.potion', enchantment: 'srv.records.kind.enchantment',
  armor: 'srv.records.kind.armor', weapon: 'srv.records.kind.weapon', clothing: 'srv.records.kind.clothing',
  book: 'srv.records.kind.book', misc: 'srv.records.kind.misc',
};

export function clampRecordValue(data: unknown, kind?: string): void {
  if (!data || typeof data !== 'object') return;
  const d = data as Record<string, unknown>;
  const cap = kind === 'potion' ? MAX_POTION_VALUE : MAX_ITEM_VALUE;
  if (typeof d['value'] === 'number') d['value'] = Math.max(0, Math.min(cap, Math.floor(d['value'])));
  if (typeof d['weight'] === 'number' && d['weight'] < 0) d['weight'] = 0;
  // Finding 1695: the name boxes take up to 2,048 characters. A longer name is cut, not refused: with the record went the
  // item, the gem and the gold. Never through the middle of a character.
  if (typeof d['name'] === 'string' && d['name'].length > MAX_NAME) d['name'] = d['name'].slice(0, MAX_NAME).replace(/[\ud800-\udbff]$/, '');
}
// (recordWithinCaps moved to recordschema.ts validateRecord; the value clamp above runs before it.)

// OT3-108: one personal rest/wait; the engine's own wait dialog tops out at 24 h, travel ~a day.
const MAX_PERSONAL_HOURS = 30 * 24;
// OT3-658: THE ENGINE RESTS IN WHOLE HOURS; THE CLIENT ONLY MEASURES THEM. The wait dialog,
// travel, training and jail all advance the engine clock by whole hours, but the hours on the
// wire are world.lua tickClock's measurement: the clock's jump minus the free-run it expected
// over the same real time. That estimate is never exact, so a 24 h rest arrives as 23.99998
// (release sweep, s175) and an 8 h one as 7.98-7.999, always a hair short. Under the shared sky
// only whole days of the offset reach the rester's clock (offsetBody), so a whole-day wait moved
// the calendar by nothing, and three 8 h rests never added up to a day. A request within the
// detector's own noise floor (world.lua LOCAL_JUMP_HOURS) of a whole hour is that whole hour;
// anything else (a script that set the clock to a fraction) is taken as measured.
const REST_SNAP_HOURS = 0.05;
export function wholeRestHours<T>(hours: T): T | number {
  if (typeof hours !== 'number' || !Number.isFinite(hours)) return hours;
  const whole = Math.round(hours);
  return whole >= 1 && Math.abs(hours - whole) <= REST_SNAP_HOURS ? whole : hours;
}
const M7_EVENTS = new Set([
  'WorldTimeRequest',
  'WorldRegionChange',
  'WorldWeather',
  'WorldWeatherScript',
  'WorldModRegion',
  'RecordCreate',
  'WorldMapExplored',
  'WorldMapTiles',
  'WorldMapTilesGet',
  'MapShown',
]);

interface M7Ctx {
  roster: Roster;
  cells: CellStore;
  records: RecordStore;
  // M6 sharing policy, asked per relay (the `sharing` plugin answers from [sharing]).
  isMapShared(): boolean;
  // Backlog 260: exploration persists to the explorer's own doc.
  players?: PlayerStore;
  // Phase 3.7: set after construction (WorldState and WorldM7 are mutually referential).
  // Used to push the restored cell truth to occupants right after a reset.
  world?: { sendCellSnapshot(cellKey: string, doc: CellDoc): void };
  // Phase 2.5 time-skip policy. Absent = unrestricted (M7 behaviour).
  maySkipTime?(player: Player): { may: true } | { may: false; why: Msg }; // OT3-721: a coded reason
  /** OT3-108: rest/wait move a personal clock offset instead of asking for the world's. */
  restsPersonal?(): boolean;
  /** Finding 591: the peer that simulates a cell (it heals a sleeper's followers). */
  peerFor?(cellKey?: string): Player | undefined;
  /** OT3-278: [rules] restSky: 'shared' (absent: only whole days of a rest offset reach the
   *  client's clock) or 'personal' (the OT3-108 rule: the whole offset). */
  restSky?(): 'shared' | 'personal';
  /** OT3-1096: [rules] restClock: 'character' (absent: the rester's clock takes the whole offset,
   *  its sky only restSky's part) or 'sky' (the clock is the sky, OT3-278). */
  restClock?(): 'character' | 'sky';
  /** OT3-278: [sharing] weatherOverrides (absent = 'shared'). */
  weatherMode?(): 'character' | 'shared';
  /** OT3-582: the content's weather regions (weather-regions.json); absent = judged by the bounds only. */
  regionTable?(): RegionTable | undefined;
  /** OT3-582: [limits] regionWeatherCheck (absent = 'observe'). */
  regionWeatherCheck?(): 'enforce' | 'observe' | 'off';
  /** OT3-273: whose world a player sees (the party anchor's character while following). */
  viewCharOf?(p: Player): string | undefined;
  /** OT3-377: free records nothing references (recordevict.ts) down to `target` records.
   *  OT3-1063 finding 041: `account` = only that account's records, down to `target` of them,
   *  its newest `protectNewest` kept. */
  evictRecords?(target: number, account?: { key: string; protectNewest: number }): Promise<{ evicted: number; ok: boolean }>;
  /** OT3-581: what magic costs in this content (content-table.json `magic`); absent = unchecked. */
  magicCosts?(): MagicCosts | undefined;
  /** OT3-719: the public-channel chat filter (chat.ts makeChatFilter); absent = names unfiltered. */
  textFilter?: (line: string) => string;
  /** OT3-719: keep a minted record's texts as typed for staff (moderation.db record_texts). */
  noteRecordTexts?(player: Player, kind: string, recordNetId: string, texts: readonly RecordText[]): void;
}

/** OT3-719: a player-typed field of a custom record, as typed, and whether others see it masked. */
export interface RecordText { field: 'name' | 'text'; raw: string; masked: boolean }

// OT3-719: THE TEXT FIELDS OTHER PLAYERS ARE SHOWN. A custom record's name (a spell, a potion, an
// enchanted item) appears in every inventory, tooltip and spell list it reaches, and a book's
// text on every screen that opens it: chat by another route. Names lose control and bidi
// characters (sanitizeChatText, as a chat line does); both go through the public-channel word
// filter. MASKED, NOT REFUSED: the author's engine has already made the item (and charged for
// it), so a refusal would lose it -- as the value clamp above, the stored copy is corrected and
// the author is told. Returns what was typed, field by field, for the moderation log.
export function screenRecordTexts(data: JsLike, filter?: (line: string) => string): RecordText[] {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  const d = data as Record<string, unknown>;
  const out: RecordText[] = [];
  for (const field of ['name', 'text'] as const) {
    const raw = d[field];
    if (typeof raw !== 'string' || raw === '') continue;
    const clean = field === 'name' ? sanitizeChatText(raw) : raw;
    const shown = filter ? filter(clean) : clean;
    if (shown !== raw) d[field] = shown;
    out.push({ field, raw, masked: shown !== clean });
  }
  return out;
}

/** OT3-581: the book text one account's custom records may hold in all (an honest player
 *  enchants a scroll or two; each copies its base's text). */
export const BOOK_TEXT_BUDGET = 256 * 1024;

export class WorldM7 {
  readonly clock: WorldClock;
  readonly weather: WeatherRegions;
  private recordQueue: Promise<void> = Promise.resolve();
  private recordFloodLogged = false; // said once, not once per refusal
  private resetTimer?: NodeJS.Timeout;
  // The sweep awaits each reset and runs on a 1 s interval, but lastResetMs is only written
  // AFTER the awaited wipe -- so a reset slower than a tick let the next tick see the old
  // stamp and reset the same cell again: two wipes, two WorldCellReset broadcasts, two
  // snapshots. One flag makes a tick that arrives mid-sweep a no-op.
  private sweeping = false;

  constructor(private readonly ctx: M7Ctx) {
    const m7 = ctx.cells.worldM7();
    this.clock = new WorldClock({
      state: m7.time,
      save: () => ctx.cells.saveShared(),
      broadcast: (body) => this.broadcast('WorldTime', body),
    });
    this.weather = new WeatherRegions({
      roster: ctx.roster,
      weather: m7.weather,
      modRegions: (m7.modRegions ??= {}),
      save: () => ctx.cells.saveShared(),
      mode: () => ctx.weatherMode?.() ?? 'shared',
      ...(ctx.players ? { docs: ctx.players } : {}),
      viewCharOf: (p) => ctx.viewCharOf?.(p),
      regionTable: () => ctx.regionTable?.(),
      weatherCheck: () => ctx.regionWeatherCheck?.() ?? 'observe',
    });
  }

  start(): void {
    this.clock.start();
    if (!this.resetTimer) {
      this.resetTimer = guardedInterval('m7', beat({ weather: () => this.weather.sweepSilent(), cellResets: () => this.sweepResets() }), RESET_TICK_MS);
      this.resetTimer.unref();
    }
  }

  async stop(): Promise<void> {
    this.clock.stop();
    clearInterval(this.resetTimer);
    this.resetTimer = undefined;
    await this.drain();
  }

  drain(): Promise<void> {
    return this.recordQueue.then(() => this.weather.drain());
  }

  private broadcast(name: string, body: JsLike): void {
    fanOut(body, (b) => { for (const p of this.ctx.roster.inWorld()) p.peer.sendEvent(name, b); });
  }

  // OT3-112's server jail timer (jail()/isJailed) is gone (finding 127): no client ever sent
  // reason = 'jail'. Jail is instant in the engine and its days arrive as a rest from the
  // client's jump detector (world.lua), onto the prisoner's own offset. A hand-made 'jail'
  // request is now an unknown reason: worldtime.ts drops it.

  // Router, mirroring Quests/WorldState: returns true when `name` belongs to M7.
  handleEvent(player: Player, name: string, value: LValue | undefined): boolean {
    if (!M7_EVENTS.has(name)) return false;
    const body = value instanceof Map ? value : undefined;
    if (!body) {
      log('warn', 'm7.invalid_body', { from: player.name, name });
      return true;
    }
    switch (name) {
      case 'WorldTimeRequest': {
        // Phase 2.5: who may move the shared clock is a world rule ([rules] timeSkip; the one
        // world has no owning player). Refusals are TOLD to the player — a Rest that silently
        // does nothing gets pressed again and then reported as a bug.
        // OT3-108: REST AND WAIT ARE PERSONAL. 200 resting players skipped months of restocks,
        // respawns and schedules for everyone. A rest now heals and levels on the resting
        // client and moves only that character's clock offset; the shared sky never skips.
        // timeSkip="off" still refuses outright (restsPersonal false: no rest in that world).
        const reason = body.get('reason');
        // OT3-322: a rest of an hour or more heals attribute damage on the engine: a cure cause.
        // OT3-658: as the engine rested them (a 1 h rest measured 0.9999 is still an hour's rest).
        const hrs = wholeRestHours(body.get('advanceHours'));
        if (reason === 'rest' && typeof hrs === 'number' && hrs >= 1) cureCheck.noteCause(player, 'rest');
        if ((reason === 'rest' || reason === 'wait') && this.ctx.restsPersonal?.()) {
          if (this.personalRest(player, hrs)) this.followersRest(player, body.get('slept'), hrs as number);
          break;
        }
        const verdict = this.ctx.maySkipTime?.(player) ?? { may: true };
        if (!verdict.may) {
          log('info', 'time.skip_refused', { from: player.name, why: verdict.why.text });
          player.restRefusedAt = Date.now();
          player.peer.sendEvent('WorldTimeRefused', coded('reason', verdict.why));
          break;
        }
        noteTimeSkip(player, wholeRestHours(body.get('advanceHours'))); // OT3-968
        this.clock.request(player.name, body);
        break;
      }
      case 'WorldRegionChange': this.weather.changeRegion(player, body); break;
      case 'WorldWeather': this.weather.handleWeather(player, body); break;
      case 'WorldWeatherScript': this.weather.handleScriptWeather(player, body); break;
      case 'WorldModRegion': this.weather.handleModRegion(player, body); break;
      case 'RecordCreate': this.recordCreate(player, body); break;
      case 'WorldMapExplored': this.mapExplored(player, body); break;
      case 'WorldMapTiles': this.mapTiles(player, body); break;
      case 'WorldMapTilesGet': this.mapTilesGet(player); break;
      case 'MapShown': this.mapShown(player, body); break;
    }
    return true;
  }

  // Join: clock + every known region's weather + the full custom-record set, before the
  // player can be handed any object referencing a custom record.
  onJoinWorld(player: Player): void {
    // Offset first, so the arrival adoption of the clock already includes it (OT3-108).
    const offset = this.ctx.players?.getCached(player.charId)?.timeOffsetHours;
    if (offset) player.peer.sendEvent('TimeOffset', this.offsetBody(offset));
    this.clock.sendTo((name, body) => player.peer.sendEvent(name, body));
    this.weather.sendSyncTo(player);
    // OT3-81: NOT the whole set. A joiner gets the records it authored; every other one arrives the
    // first time an event carrying it is sent (deliverRecords, from Connection.sendEvent), so the
    // join payload no longer grows with the records the world has ever made. An empty batch still
    // goes out: a client waiting on RecordsSync to know the set has arrived must not wait forever.
    player.knownRecords ??= new Set(); // (chat history may already have named some)
    this.sendRecordsSync(player, this.ctx.records.authoredBy(player.accountKey).filter((r) => !r.quarantined));
    // Finding 609: and those the join record names, whoever made them. The Welcome is no event, so
    // nothing shipped them: a friend's potion or sword in the pack was an unknown id to the page that
    // restored it, was not created, and the next declaration of the pack dropped it.
    const doc = this.ctx.players?.getCached(player.charId);
    if (doc) {
      const { inventory, equipment, spells, quickKeys, selection, actives } = doc;
      this.deliverRecords(player, { inventory, equipment, spells, quickKeys, selection, actives } as unknown as JsLike);
    }
  }

  /** OT3-81: lazy delivery. Called before any event body goes to `player`: ships (ahead of that
   *  event) each custom record it mentions that this client has not been given yet. */
  deliverRecords(player: Player, body: JsLike): void {
    const refs = recordRefsIn(body); // pure string work: no store read unless a record is named
    if (refs.length === 0) return;
    const known = (player.knownRecords ??= new Set());
    let missing: CustomRecord[] | undefined;
    const want = (id: string): void => {
      if (known.has(id) || missing?.some((m) => m.recordNetId === id)) return;
      const rec = this.ctx.records.get(id);
      if (!rec || rec.quarantined) return; // not a record, or one no engine may build (OT3-278)
      // An enchanted item's enchantment goes FIRST: the receiver resolves `enchant` against the
      // records it has already built and drops one it has not (world.lua applyRecord).
      const dep = (rec.data as { enchant?: unknown } | null)?.enchant;
      if (typeof dep === 'string' && dep.startsWith('mp_enchantment_') && dep !== id) want(dep);
      (missing ??= []).push(rec);
    };
    for (const id of refs) want(id);
    if (missing) this.sendRecordsSync(player, missing);
  }

  /** OT3-278: `sky` = the part of the offset the client's clock shows. Under the shared sky
   *  (default) only whole days: the sun the vampire sees is the sun the peer burns them by
   *  (spelleffects.cpp SunDamage on the peer's clock), and a rest never turns noon into night on
   *  one screen. The calendar (days) still runs ahead, so day-counting quest timers move.
   *  OT3-1096: `clock` = the part the client's CLOCK applies, what its scripts and dialogue read
   *  (GameHour, Day, Month, Year, DaysPassed): all of it under [rules] restClock = 'character'
   *  (default), so a rest brings the night or the next day for the rester's quests as in single
   *  player; the engine draws its sky clock - sky hours behind (DateTimeManager::getSkyTimeStamp),
   *  on the shared sun. `split` = the two differ by rule (the client holds its sky back from its
   *  own next rest on, before this answer). Under 'sky' the clock is the sky (OT3-278). */
  private offsetBody(hours: number): { hours: number; sky: number; clock: number; split?: true } {
    const personalSky = this.ctx.restSky?.() === 'personal';
    const sky = personalSky ? hours : Math.floor(hours / 24) * 24;
    const split = !personalSky && (this.ctx.restClock?.() ?? 'character') === 'character';
    // clockOffsetHours (worldtime.ts) is the same rule: the journal's stamps follow it (finding 100).
    return split ? { hours, sky, clock: hours, split: true } : { hours, sky, clock: sky };
  }

  /** OT3-108: a rest/wait moves this character's clock offset, never the world's. */
  private personalRest(player: Player, measured: unknown): boolean {
    const hours = wholeRestHours(measured); // OT3-658 (a jail sentence comes straight here)
    if (typeof hours !== 'number' || !Number.isFinite(hours) || hours <= 0 || hours > MAX_PERSONAL_HOURS) {
      log('warn', 'time.request_dropped', { from: player.name, hours: String(hours) });
      return false;
    }
    let total = 0;
    this.ctx.players?.update(player.charId, (doc) => {
      // OT3-278: UNBOUNDED. It was kept modulo one MW year, so after 8760 rested hours the
      // client (world.lua MP_TimeOffset moves its target by the offset's DELTA) fell back a
      // year: Year and DaysPassed (a pure function of the calendar) went back 365 days and
      // every day-stamped timer stalled. Growth is bounded by MAX_PERSONAL_HOURS per request,
      // and a double holds whole hours exactly far past any character's lifetime.
      total = (doc.timeOffsetHours ?? 0) + hours;
      doc.timeOffsetHours = total;
    });
    noteTimeSkip(player, hours); // OT3-968: items recharge over the skipped hours
    log('info', 'time.personal', { from: player.name, hours, total });
    player.peer.sendEvent('TimeOffset', this.offsetBody(total));
    return true;
  }

  /** OT3-1063 finding 591: the slept hours of an accepted rest (a bed, a trip, jail; the client's
   *  word, never more than it skipped) go to the peer, which heals this player's followers. */
  private followersRest(player: Player, slept: unknown, rested: number): void {
    if (typeof slept !== 'number' || !Number.isFinite(slept) || slept <= 0) return;
    this.ctx.peerFor?.(player.cellKey)?.peer.sendEvent('FollowersRest', { id: player.id, hours: Math.min(slept, rested) });
  }

  onDisconnect(playerId: number): void {
    this.weather.onDisconnect(playerId);
  }

  // ------------------------------------------------------------- records

  private sendRecordsSync(player: Player, records: CustomRecord[] = this.ctx.records.all()): void {
    // An EMPTY world still sends one empty batch. Chunking with a bare loop skipped the send
    // entirely when there was nothing to send, which is a different statement on the wire: a
    // client waiting for RecordsSync to know the record set has arrived waits forever, and a
    // brand new world is exactly where that happens. Caught by the existing join test.
    if (records.length === 0) {
      player.peer.sendEvent('RecordsSync', { records: [] });
      return;
    }
    const known = (player.knownRecords ??= new Set());
    for (const r of records) known.add(r.recordNetId);
    for (let i = 0; i < records.length; i += RECORDS_PER_SYNC) {
      player.peer.sendEvent('RecordsSync', {
        records: records.slice(i, i + RECORDS_PER_SYNC)
          .map((r) => ({ recordNetId: r.recordNetId, kind: r.kind, data: r.data })),
      });
    }
  }

  // C->S RecordCreate {tempId, kind, data} -> RecordCreateAck {tempId, recordNetId}.
  // Serialized: acks must come back in the order the client sent them, and the store
  // mints ids and awaits durability inside the same turn.
  private recordCreate(player: Player, body: LTable): void {
    const tempId = body.get('tempId');
    const kind = body.get('kind');
    const data = body.get('data');
    if (
      typeof tempId !== 'number' || !Number.isFinite(tempId) ||
      typeof kind !== 'string' || !RECORD_KINDS.has(kind) ||
      !(data instanceof Map) || data.size > MAX_RECORD_FIELDS
    ) {
      log('warn', 'records.dropped', { from: player.name, why: 'invalid shape' });
      return;
    }
    const playerId = player.id;
    const accountKey = player.accountKey;
    const jsData = lToJs(data) as JsLike;
    clampRecordValue(jsData, kind); // economy fix 4: a 1e6-gold potion sells for any purse Before the schema check: a clamped value is inside its bounds.
    // OT3-278 (wire F1): the body is checked against the fields an honest client sends for this
    // kind (recordschema.ts): no `mwscript`, `enchant` only a custom enchantment this player made
    // or was given, finite numbers inside the vanilla caps, mesh/icon paths only.
    const magic = this.ctx.magicCosts?.();
    const verdict = validateRecord(kind, jsData, (id) => {
      const rec = this.ctx.records.get(id);
      return !!rec && rec.kind === 'enchantment' && !rec.quarantined
        && (rec.byAccount === accountKey || !!player.knownRecords?.has(id));
    }, {
      // OT3-2158: the potion is judged by its brewer's Alchemy, Intelligence, Luck and running potions.
      ...(kind === 'potion' ? { brew: brewLimits(this.ctx.players?.getCached(player.charId)?.stats, player, (id) => this.ctx.records.get(id)) } : {}),
      ...(magic ? {
      magic,
      // OT3-581: the enchantment an item names must fit the item's capacity.
      enchantPoints: (id) => {
        const rec = this.ctx.records.get(id);
        const d = rec?.kind === 'enchantment' ? rec.data as Record<string, unknown> : undefined;
        return d ? enchantPoints(d['effects'], d['type'], magic) : undefined;
      },
      } : {}),
    }) ?? this.bookTextOverBudget(kind, jsData, accountKey);
    if (verdict) {
      metrics.recordsRefused.inc();
      log('warn', 'records.dropped', { from: player.name, account: accountKey, kind, why: verdict.why });
      player.peer.sendEvent('RecordCreateRefused', { tempId, reason: verdict.beyondCaps ? 'beyond caps' : 'invalid field' });
      return;
    }
    // OT3-719: after the schema (it refuses a non-string name; a mask keeps the length).
    const texts = screenRecordTexts(jsData, this.ctx.textFilter);
    const masked = texts.filter((t) => t.masked);
    if (masked.length > 0) {
      log('info', 'records.filtered', { from: player.name, account: accountKey, kind, fields: masked.map((t) => t.field).join(',') });
      const fields = new Set(masked.map((t) => (t.field === 'name' ? 'name' : 'text')));
      const what = msg(fields.size > 1 ? 'srv.records.field.both' : fields.has('name') ? 'srv.records.field.name' : 'srv.records.field.text');
      const shownName = (jsData as { name?: unknown }).name;
      const kindMsg = msg(RECORD_KIND_CODE[kind as RecordKind] ?? 'srv.records.kind.misc');
      serverWhisper(player, typeof shownName === 'string' && fields.has('name')
        ? msg('srv.records.masked_as', { what, kind: kindMsg, name: shownName })
        : msg('srv.records.masked', { what, kind: kindMsg }));
    }
    const json = JSON.stringify(jsData);
    this.recordQueue = this.recordQueue
      .then(async () => {
        // #60/#323: an identical body (same kind, same data) is the SAME record -- two players
        // brewing the same potion share one id instead of bloating the doc (a spell or an enchantment is its maker's: findings 1691, 1696). Looked up inside
        // the queue so two identical creates in flight cannot both mint.
        // OT3-81: a hash lookup (RecordStore.byContent), not a scan of every record.
        const existing = this.ctx.records.findByContent(kind, json, accountKey);
        if (existing) {
          log('info', 'records.deduped', { recordNetId: existing.recordNetId, kind, by: accountKey });
          const asker = this.ctx.roster.get(playerId);
          asker?.peer.sendEvent('RecordCreateAck', { tempId, recordNetId: existing.recordNetId });
          if (asker) (asker.knownRecords ??= new Set()).add(existing.recordNetId); // it can build it from its own body
          // Finding 399: the brew made under the local id arrives in the pack as this id.
          if (asker) itemSources.credit(asker, 'minted', existing.recordNetId, MINT_CREDIT_N, asker.cellKey, Date.now(), true);
          // A masked attempt is still evidence, though it minted nothing new.
          if (masked.length > 0) this.ctx.noteRecordTexts?.(player, kind, existing.recordNetId, texts);
          return;
        }
        if (this.ctx.records.countBy(accountKey) >= MAX_RECORDS_PER_ACCOUNT) await this.evictAccountIfDue(accountKey); // finding 041
        if (this.ctx.records.countBy(accountKey) >= MAX_RECORDS_PER_ACCOUNT) {
          metrics.recordsRefused.inc();
          log('warn', 'records.dropped', { from: player.name, account: accountKey, why: 'per-player quota', cap: MAX_RECORDS_PER_ACCOUNT });
          this.ctx.roster.get(playerId)?.peer.sendEvent('RecordCreateRefused', { tempId, reason: 'record quota reached' });
          return;
        }
        if (this.ctx.records.count() >= EVICT_AT) await this.evictIfDue();
        if (this.ctx.records.count() >= MAX_CUSTOM_RECORDS) {
          // Refused after the dedupe: a duplicate mints nothing, so it is never the record
          // that hits the ceiling. #323: the client is told, so it can fail loudly instead of
          // waiting on an ack that never comes (OpenMW drops an event with no handler).
          if (!this.recordFloodLogged) {
            this.recordFloodLogged = true;
            log('error', 'records.dropped', {
              from: player.name, why: 'record ceiling reached', cap: MAX_CUSTOM_RECORDS,
              note: 'no further custom records are stored in this world; every join replays them all',
            });
          }
          this.ctx.roster.get(playerId)?.peer.sendEvent('RecordCreateRefused', { tempId, reason: 'record ceiling reached' });
          return;
        }
        const record = await this.ctx.records.create(kind as RecordKind, jsData, accountKey);
        log('info', 'records.created', { recordNetId: record.recordNetId, kind, by: accountKey });
        this.ctx.noteRecordTexts?.(player, kind, record.recordNetId, texts); // OT3-719
        // Ack the creator first (per-connection FIFO maps tempId -> recordNetId before
        // anything referencing the record arrives), then push the single new record to
        // every OTHER in-world client as a one-entry RecordsSync — peers must be able to
        // resolve the id immediately, not only after their next join.
        const creator = this.ctx.roster.get(playerId);
        creator?.peer.sendEvent('RecordCreateAck', { tempId, recordNetId: record.recordNetId });
        if (creator) (creator.knownRecords ??= new Set()).add(record.recordNetId);
        if (creator) itemSources.credit(creator, 'minted', record.recordNetId, MINT_CREDIT_N, creator.cellKey, Date.now(), true); // finding 399
        // OT3-81: no push to the rest of the world. Whoever is shown an item bearing this id is sent
        // the record first (deliverRecords), which is when it can matter to them.
      })
      .catch((err) => log('error', 'records.create_failed', { error: String(err) }));
  }

  /** OT3-581: a book whose text would take its author past BOOK_TEXT_BUDGET. */
  private bookTextOverBudget(kind: string, data: JsLike, accountKey: string): { why: string; beyondCaps: boolean } | undefined {
    const text = kind === 'book' ? (data as { text?: unknown })?.text : undefined;
    if (typeof text !== 'string' || text.length === 0) return undefined;
    let used = 0;
    for (const r of this.ctx.records.authoredBy(accountKey)) {
      const t = r.kind === 'book' ? (r.data as { text?: unknown })?.text : undefined;
      if (typeof t === 'string') used += t.length;
    }
    return used + text.length > BOOK_TEXT_BUDGET ? { why: 'book text budget reached', beyondCaps: true } : undefined;
  }

  private lastEvictAt = 0;
  private readonly accountEvictAt = new Map<string, number>(); // OT3-1063 finding 041

  /** OT3-1063 finding 041: free this account's unreferenced records, at most once per cooldown. */
  async evictAccountIfDue(accountKey: string, now = Date.now()): Promise<void> {
    if (!this.ctx.evictRecords) return;
    const at = this.accountEvictAt.get(accountKey);
    if (at !== undefined && now - at < ACCOUNT_EVICT_COOLDOWN_MS) return;
    if (this.accountEvictAt.size >= 1_000) {
      for (const [k, t] of this.accountEvictAt) if (now - t >= ACCOUNT_EVICT_COOLDOWN_MS) this.accountEvictAt.delete(k);
    }
    this.accountEvictAt.set(accountKey, now);
    try {
      const r = await this.ctx.evictRecords(ACCOUNT_EVICT_TO, { key: accountKey, protectNewest: ACCOUNT_PROTECT_NEWEST });
      log('info', 'records.account_evicted', { account: accountKey, evicted: r.evicted, ok: r.ok, left: this.ctx.records.countBy(accountKey) });
    } catch (err) { log('error', 'records.evict_failed', { account: accountKey, error: String(err) }); }
  }
  /** OT3-377: make room by evicting unreferenced records, when the cooldown allows. */
  async evictIfDue(now = Date.now()): Promise<void> {
    if (!this.ctx.evictRecords) return;
    const full = this.ctx.records.count() >= MAX_CUSTOM_RECORDS;
    if (now - this.lastEvictAt < (full ? EVICT_CEILING_COOLDOWN_MS : EVICT_COOLDOWN_MS)) return;
    this.lastEvictAt = now;
    try { await this.ctx.evictRecords(EVICT_TO); } catch (err) { log('error', 'records.evict_failed', { error: String(err) }); }
  }

  // ---------------------------------------------------------- cell resets

  // Operator/plugin schedule, persisted so it survives a restart. intervalSec = 0 means
  // "registered but manual only".
  scheduleCellReset(cellKey: string, intervalSec: number): boolean {
    if (!str(cellKey, MAX_CELL_KEY) || !Number.isFinite(intervalSec) || intervalSec < 0) return false;
    const resets = this.ctx.cells.worldM7().resets;
    const existing = resets[cellKey];
    resets[cellKey] = {
      cellKey,
      intervalSec,
      // Keep the elapsed clock on a reschedule: an operator editing the interval must not
      // silently postpone a reset that was already due.
      lastResetMs: existing?.lastResetMs ?? Date.now(),
    };
    this.ctx.cells.saveShared();
    return true;
  }

  unscheduleCellReset(cellKey: string): void {
    delete this.ctx.cells.worldM7().resets[cellKey];
    this.ctx.cells.saveShared();
  }

  scheduledResets(): string[] {
    return Object.keys(this.ctx.cells.worldM7().resets);
  }

  // Wipes the cell doc and tells every client to drop its local deltas and reload.
  async resetCellNow(cellKey: string): Promise<void> {
    if (!str(cellKey, MAX_CELL_KEY)) return;
    const restored = await this.ctx.cells.resetCell(cellKey);
    const entry = this.ctx.cells.worldM7().resets[cellKey];
    if (entry) {
      entry.lastResetMs = Date.now();
      this.ctx.cells.saveShared();
    }
    log('info', 'world.cell_reset', { cellKey });
    this.broadcast('WorldCellReset', { cellKey });
    // ...and immediately hand anyone standing there the restored truth, so a reset is
    // transparent instead of a kick (TES3MP #698). Order matters: WorldCellReset tells the
    // client to drop its local view, the snapshot then refills it in the same tick.
    this.ctx.world?.sendCellSnapshot(cellKey, restored);
  }

  private async sweepResets(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try { await this.sweepResetsOnce(); } finally { this.sweeping = false; }
  }

  private async sweepResetsOnce(): Promise<void> {
    const now = Date.now();
    for (const entry of Object.values(this.ctx.cells.worldM7().resets)) {
      if (entry.intervalSec > 0 && now - entry.lastResetMs >= entry.intervalSec * 1000) {
        await this.resetCellNow(entry.cellKey);
      }
    }
  }

  // ------------------------------------------------------------ map share

  // C->S WorldMapExplored {cellKeys}; relayed to everyone else under [sharing] map.
  private mapExplored(player: Player, body: LTable): void {
    const raw = body.get('cellKeys');
    if (!(raw instanceof Map) || raw.size === 0) {
      log('warn', 'map.dropped', { from: player.name, why: 'invalid shape' });
      return;
    }
    if (raw.size > MAX_MAP_CELLS) {
      log('error', 'map.dropped', {
        from: player.name, why: 'too many cells', size: raw.size, cap: MAX_MAP_CELLS,
        note: 'map exploration stops syncing for this player until it shrinks',
      });
      return;
    }
    const cellKeys: string[] = [];
    for (const [, v] of raw) {
      const key = str(v, MAX_CELL_KEY);
      if (!key) {
        log('warn', 'map.dropped', { from: player.name, why: 'bad cellKey' });
        return;
      }
      cellKeys.push(key);
    }
    // Persist BEFORE the sharing gate: an individual map is still this character's map
    // (backlog 260: nothing was kept, and a returning host had a blank world map).
    // Interiors too (OT3): the client replays every key to clear that cell's map fog; only
    // the exterior ones also become world-map markers.
    if (!player.system) {
      this.ctx.players?.update(player.charId, (doc) => {
        const set = new Set(doc.explored ?? []);
        for (const k of cellKeys) set.add(k);
        doc.explored = [...set].slice(-MAX_EXPLORED);
      });
    }
    // OT3-59: the map is the character's own. It is kept above and replayed to them at join
    // (exploredFor); no other player is told what they have explored.
  }

  // Finding 723: C->S WorldMapTiles {tiles={{cellKey, px}}}, the painted map of cells it explored.
  private mapTiles(player: Player, body: LTable): void {
    if (player.system || !this.ctx.players) return;
    const w = this.mapTileWindow(player);
    const tiles = ++w.n > MAX_TILE_MSGS_PER_MIN ? 'rate'
      : parseTiles(body.get('tiles'), this.ctx.players.getCached(player.charId)?.explored);
    if (typeof tiles === 'string') { log('warn', 'map.tiles_dropped', { from: player.name, why: tiles }); return; }
    try { putMapTiles(this.ctx.players.database, player.charId, tiles); }
    catch (err) { log('warn', 'map.tiles_failed', { from: player.name, error: String(err) }); } // a picture, never the session
  }

  private mapTileWindow(player: Player): { at: number; n: number; asks: number } {
    const now = Date.now();
    const w = player.mapTileWindow;
    return w && now - w.at < 60_000 ? w : (player.mapTileWindow = { at: now, n: 0, asks: 0 });
  }

  // C->S WorldMapTilesGet {}: once after a login; answered in parts, the last one marked.
  private mapTilesGet(player: Player): void {
    if (player.system || !this.ctx.players) return;
    if (++this.mapTileWindow(player).asks > MAX_TILE_ASKS_PER_MIN) return;
    const all = mapTilesOf(this.ctx.players.database, player.charId);
    // Finding 707: a much-travelled map is over 1 MB, and a client with 1 MB unread is dropped (and asks
    // again): one part at a time, the next when the line has taken the last ones.
    clearTimeout(this.mapPumps.get(player));
    const part = (i: number): void => {
      if (i > 0 && this.ctx.roster.get(player.id) !== player) return;
      const behind = i > 0 && (player.peer.bufferedBytes ?? 0) > TILE_LINE_BYTES;
      if (!behind) {
        const last = i + TILES_PER_REPLY >= all.length;
        player.peer.sendEvent('WorldMapTiles', { tiles: all.slice(i, i + TILES_PER_REPLY) as never, ...(last ? { last: true } : {}) });
        if (last) { this.mapPumps.delete(player); return; }
      }
      const t = guardedTimeout('map_tiles', () => part(behind ? i : i + TILES_PER_REPLY), behind ? 100 : 15);
      t.unref?.();
      this.mapPumps.set(player, t);
    };
    part(0);
  }
  private readonly mapPumps = new WeakMap<Player, ReturnType<typeof setTimeout>>();

  // Finding 558: C->S MapShown {names}: the places ShowMap marked on this character's world map.
  private mapShown(player: Player, body: LTable): void {
    if (player.system) return;
    const names = parseShown(body.get('names'));
    if (!names) { log('warn', 'map.dropped', { from: player.name, why: 'bad shown names' }); return; }
    this.ctx.players?.update(player.charId, (doc) => addShown(doc, names));
  }

  // The keys a joining client replays through MP_WorldMapExplored: the campaign's when the
  // map is shared and this is a guest, else the character's own (backlog 260).
  exploredFor(player: Player): string[] | undefined {
    return this.ctx.players?.getCached(player.charId)?.explored;
  }
}
