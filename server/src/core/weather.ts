// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// M7 per-region weather authority (PROTOCOL.md §M7). Exactly the M4 cell-authority
// problem with the key swapped from cellKey to region, so it REUSES core/authority.ts
// unchanged rather than cloning the state machine: one holder per region simulates the
// weather sim, the longest-present occupant inherits on handoff, an empty region folds
// its last state and goes dormant, and the next claimant is handed that state back so
// weather CONTINUES across a dormancy instead of rerolling.
//
// Two deliberate differences from cells, both invisible to authority.ts:
//   * the wire message is the single `WorldWeatherAuthority {region, holderId}` §M7
//     specifies — grant/info both emit it, and a revoke emits holderId=0 ("nobody");
//     the epoch stays server-internal (weather has no per-object addressing to guard).
//   * the "snapshot" is the region's last WorldWeather body, folded to global.json.
//
// The client declares its region with `WorldRegionChange {region}`. OT3-582: with the content's
// region table (weather-regions.json) the server checks the declaration: the region must exist and
// be the region of the cell (an exterior, or an interior with a sky) the server has the player in
// (a declaration that arrives before its cell change waits for it, PENDING_REGION_MS).

import type { LTable, LValue, JsLike } from '../proto/lser';
import { Authority } from './authority';
import type { Player, Roster } from './players';
import type { WeatherState } from '../persist/cellstore';
import { log } from '../log';
import { metrics } from '../metrics';
import type { PlayerDoc } from '../persist/playerstore';
import type { RegionTable } from './regiontable';

const MAX_REGION = 64;
const MAX_WEATHER_ID = 255;
// Without the region table (OT3-582, weather-regions.json: an image built without game data)
// regions cannot be validated, so a client is free to declare regions that do not exist -- the same hole the
// per-session cell bound closes in net/connection.ts. It is WORSE here. A cell key costs a
// session an authority entry; a region costs the WORLD a row in global.json that is written
// to disk and replayed to every future joiner, one WorldWeather event each. So the bound is
// global rather than per-session. Vanilla plus both expansions is a dozen or so regions and
// the largest landmass mods add tens: 256 is far above honest play and far below harm.
const MAX_REGIONS = 256;
// OT3-582: without a region table one account could fill MAX_REGIONS alone with invented names.
// Vanilla plus both expansions has ~22 regions; this many NEW regions (ones nobody declared before) per account
// and server run, then refused.
export const MAX_NEW_REGIONS_PER_ACCOUNT = 32;
// OT3-582: a declaration whose cell change has not arrived yet waits this long for it.
export const PENDING_REGION_MS = 10_000;
// #53: the holder re-says its weather every ~60 s (world.lua tickWeather). A holder that has
// said nothing for three of those is indoors (the engine stops the outdoor weather sim in an
// interior, and the client only declares REGION changes, never cell ones here), so the region
// would otherwise freeze for everyone outside. Release it and let the longest-present
// occupant inherit -- the same handoff a region change makes.
export const HOLDER_SILENCE_MS = 3 * 60_000;

interface WeatherCtx {
  roster: Roster;
  weather: Record<string, WeatherState>; // lives in the CellStore global doc
  modRegions?: Record<string, number[]>; // OT3-83: ModRegion chances, same doc
  save(): void;
  now?: () => number; // tests drive the clock
  // OT3-278: [sharing] weatherOverrides. 'character' (the server default): a quest script's
  // ModRegion / ChangeWeather is the running character's own sky (its doc, its engine, its party
  // followers'), the shared sky is the region holders' roll plus staff force(). 'shared' (absent
  // = the old OT3-83 rule): saved world-wide, relayed and replayed to everyone.
  mode?: () => 'character' | 'shared';
  docs?: { getCached(charId: string): PlayerDoc | undefined; update(charId: string, fn: (doc: PlayerDoc) => void): void };
  // OT3-273: whose world this player sees (the party anchor's character while following).
  viewCharOf?: (p: Player) => string | undefined;
  // OT3-582: the content's regions (weather-regions.json); absent = judged by the bounds only.
  regionTable?: () => RegionTable | undefined;
  // OT3-582: [limits] regionWeatherCheck (absent = 'observe').
  weatherCheck?: () => 'enforce' | 'observe' | 'off';
}

/** Finding 1000: a region's sky as a stage's script gives it (effectcheck.ts StageSky). */
export interface SkyRow { readonly region: string; readonly chances?: readonly number[]; readonly current?: number }

/** The key `name` already has in `map` under any spelling (a script writes "Red Mountain Region", the tables lowercase). */
function sameKey(map: Record<string, unknown>, name: string): string {
  const low = name.toLowerCase();
  return Object.keys(map).find((k) => k.toLowerCase() === low) ?? name;
}

// OT3-278: a character's own sky overrides. Bounded per character (the shared MAX_REGIONS bound
// is world-wide; this one only costs that character's doc).
export const MAX_PERSONAL_REGIONS = 32;
// A personal ChangeWeather lasts about as long as a vanilla one before the region rolls again.
export const WEATHER_OVERRIDE_MS = 60 * 60_000;

function region(v: LValue | undefined): string | undefined {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_REGION ? v : undefined;
}

// ModRegion takes up to ten chances (one per vanilla weather), each clamped 0..100 by the opcode.
const MAX_CHANCES = 10;
function chances(v: LValue | undefined): number[] | undefined {
  if (!(v instanceof Map)) return undefined;
  const list: LValue[] = [];
  for (let i = 1; i <= v.size; i++) {
    if (!v.has(i)) return undefined; // a Lua array, nothing else
    list.push(v.get(i) as LValue);
  }
  if (list.length === 0 || list.length > MAX_CHANCES) return undefined;
  const out: number[] = [];
  for (const c of list) {
    if (typeof c !== 'number' || !Number.isInteger(c) || c < 0 || c > 100) return undefined;
    out.push(c);
  }
  return out;
}

function weatherId(v: LValue | undefined): number | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_WEATHER_ID ? v : undefined;
}

export class WeatherRegions {
  private readonly authority: Authority;
  private queue: Promise<void> = Promise.resolve();
  // playerId -> region they last declared (needed to leave on change/disconnect).
  private playerRegion = new Map<number, string>();
  // Every region this world has ever admitted, seeded from what is already persisted so a
  // restart cannot be used to reset the bound.
  private readonly known: Set<string>;
  private floodLogged = false;
  // region -> when its holder last sent WorldWeather (or was granted); #53 silence clock.
  private lastSaidAt = new Map<string, number>();
  private readonly now: () => number;
  // OT3-582: accountKey -> regions this account was first to declare (MAX_NEW_REGIONS_PER_ACCOUNT).
  private newBy = new Map<string, number>();
  // OT3-582: playerId -> a declaration waiting for the cell change that puts the player there.
  private pending = new Map<number, { region: string; at: number }>();

  constructor(private readonly ctx: WeatherCtx) {
    this.now = ctx.now ?? Date.now;
    this.known = new Set([...Object.keys(ctx.weather), ...Object.keys(ctx.modRegions ?? {})]);
    this.authority = new Authority({
      grant: (playerId, key, _epoch, snapshot) => {
        this.lastSaidAt.set(key, this.now());
        this.send(playerId, 'WorldWeatherAuthority', { region: key, holderId: playerId });
        // Continuity: hand the new holder the region's last known weather.
        //
        // MARKED `restore`, and it has to be. The client drops any WorldWeather for a region it
        // holds — correctly, so a holder never applies its own echo back onto itself — and this
        // message arrives just AFTER the grant that made it the holder. Unmarked it is
        // indistinguishable from an echo and is thrown away by the one client it was meant for,
        // so the region keeps whatever weather that client happened to roll at boot. For a solo
        // player that is a fresh roll every session, which is exactly the "weather is randomised
        // on each load" report.
        const state = snapshot as WeatherState | undefined;
        if (state && typeof state.current === 'number') {
          this.send(playerId, 'WorldWeather', { region: key, ...stateBody(state), restore: true });
        }
      },
      // holderId 0 is never a valid playerId (the roster allocates from 1) and reads as
      // "this region currently has no authority".
      revoke: (playerId, key) => this.send(playerId, 'WorldWeatherAuthority', { region: key, holderId: 0 }),
      info: (playerId, key, holderId) => this.send(playerId, 'WorldWeatherAuthority', { region: key, holderId }),
      loadOverrides: async (key) => (this.ctx.weather[key] ?? null) as unknown as JsLike,
      foldOverrides: async (key, snapshot) => {
        const state = snapshot as WeatherState | undefined;
        if (state && typeof state.current === 'number') {
          this.ctx.weather[key] = state;
          this.ctx.save();
        }
      },
    },
    // No fitness sweep for regions: the weather holder only forwards its own weather
    // packet, so it costs nothing to be a slow one — and every handoff re-broadcasts
    // WorldWeatherAuthority to a whole region for no gain.
    { review: false });
  }

  private send(playerId: number, name: string, body: JsLike): void {
    this.ctx.roster.get(playerId)?.peer.sendEvent(name, body);
  }

  private enqueue(fn: () => Promise<void> | void): void {
    this.queue = this.queue.then(fn).catch((err) => log('error', 'weather.op_failed', { error: String(err) }));
  }

  drain(): Promise<void> {
    return this.queue;
  }

  holderOf(regionName: string): number | undefined {
    return this.authority.holderOf(regionName);
  }

  regionOf(playerId: number): string | undefined {
    return this.playerRegion.get(playerId);
  }

  currentWeather(regionName: string): WeatherState | undefined {
    return this.ctx.weather[regionName];
  }

  // C->S WorldRegionChange {region}: occupancy move, serialized so contested entry
  // resolves first-processed-wins exactly like cells.
  changeRegion(player: Player, body: LTable): void {
    const to = region(body.get('region'));
    if (!to) {
      log('warn', 'weather.bad_region_change', { from: player.name });
      return;
    }
    const playerId = player.id;
    const from = this.playerRegion.get(playerId);
    this.pending.delete(playerId);
    if (from === to) return;
    // OT3-582: a region the content does not have is nobody's; one that is not where the server
    // has the player waits for the cell change (an honest declaration can overtake it).
    const table = this.ctx.regionTable?.();
    if (table && !table.has(to)) {
      metrics.protocolErrors.inc({ kind: 'region_unknown' });
      log('warn', 'weather.region_unknown', { from: player.name, region: to });
      return;
    }
    if (table && player.system !== true && table.regionOfCell(player.cellKey) !== to.toLowerCase()) {
      this.pending.set(playerId, { region: to, at: this.now() });
      return;
    }
    // Refuse the move outright rather than leaving the region on entry: the player stays
    // where they were and keeps whatever authority they held, which is a consistent state.
    if (!this.admit(to, player)) return;
    this.enterRegion(player, to);
  }

  private enterRegion(player: Player, to: string): void {
    const playerId = player.id;
    const from = this.playerRegion.get(playerId);
    if (from === to) return;
    this.playerRegion.set(playerId, to);
    this.enqueue(async () => {
      if (from) await this.authority.onLeave(playerId, from, true);
      await this.authority.onEnter(playerId, to);
    });
  }

  // Disconnect teardown (no Revoke — the socket is gone).
  onDisconnect(playerId: number): void {
    const from = this.playerRegion.get(playerId);
    this.playerRegion.delete(playerId);
    this.pending.delete(playerId);
    if (from) this.enqueue(() => this.authority.onLeave(playerId, from, false));
  }

  // C->S WorldWeather from the region holder; S->C broadcast to everyone else.
  handleWeather(player: Player, body: LTable): void {
    const name = region(body.get('region'));
    const current = weatherId(body.get('current'));
    const rawNext = body.get('next');
    const next = rawNext === undefined ? undefined : weatherId(rawNext);
    const rawTransition = body.get('transition');
    const transition = rawTransition === undefined ? undefined
      : typeof rawTransition === 'number' && Number.isFinite(rawTransition) && rawTransition >= 0 && rawTransition <= 1
        ? rawTransition : undefined;
    if (
      !name || current === undefined ||
      (rawNext !== undefined && next === undefined) ||
      (rawTransition !== undefined && transition === undefined)
    ) {
      log('warn', 'weather.dropped', { from: player.name, why: 'invalid shape' });
      return;
    }
    const heardAt = this.now();
    this.enqueue(() => {
      if (this.authority.holderOf(name) !== player.id) {
        log('warn', 'weather.dropped', { from: player.name, region: name, why: 'not the region authority' });
        return;
      }
      if (player.system !== true && !this.plausible(name, current, next)) {
        // OT3-582: a holder saying a weather its region never rolls (a blight storm over the
        // Ascadian Isles) for everyone there.
        metrics.protocolErrors.inc({ kind: 'region_weather_implausible' });
        const enforce = this.ctx.weatherCheck?.() === 'enforce';
        log('warn', 'weather.implausible', { from: player.name, region: name, current, next: next ?? null, refused: enforce });
        if (enforce) return;
      }
      const state: WeatherState = {
        current,
        ...(next !== undefined ? { next } : {}),
        ...(transition !== undefined ? { transition } : {}),
      };
      this.keepMoved(name, state);
      this.ownSkyOver(player, name, heardAt);
      this.ctx.weather[name] = state;
      this.lastSaidAt.set(name, this.now());
      this.authority.setSnapshot(name, state as unknown as JsLike);
      this.ctx.save();
      const out = { region: name, ...stateBody(state) };
      for (const p of this.ctx.roster.inWorld()) if (p.id !== player.id) p.peer.sendEvent('WorldWeather', out);
    });
  }

  /** Finding 2952: when this region last began to turn to another weather, kept with it. */
  private keepMoved(name: string, state: WeatherState): void {
    const was = this.ctx.weather[name];
    if (was && (was.next ?? was.current) !== (state.next ?? state.current)) state.movedAt = this.now();
    else if (was?.movedAt !== undefined) state.movedAt = was.movedAt;
  }

  /** Finding 2951: a page with a sky of its own over a region says none for it. One that says it has seen its own end (the region
   *  rolled), so the character's ends here too, or the next join would bring it back. */
  private ownSkyOver(player: Player, name: string, heardAt: number): void {
    if (!this.personal() || player.system === true || !player.charId) return;
    const own = this.ctx.docs?.getCached(player.charId)?.weatherOverrides?.weather;
    const key = own && sameKey(own, name);
    if (!own || !key || !own[key] || own[key]!.at >= heardAt) return;
    this.ctx.docs!.update(player.charId, (doc) => { delete doc.weatherOverrides?.weather?.[key]; });
  }

  // #53: a holder silent for HOLDER_SILENCE_MS with someone else in the region hands the
  // region over: leave-and-re-enter puts the holder at the back of the occupant order, so the
  // longest-present OTHER occupant inherits (authority.onLeave). A lone silent holder keeps
  // the seat -- nobody else is looking at the sky, and a release would only churn. Driven
  // from m7's 1 s tick.
  sweepSilent(): void {
    const now = this.now();
    this.sweepPending(now);
    for (const [name, at] of this.lastSaidAt) {
      if (now - at < HOLDER_SILENCE_MS) continue;
      const holder = this.authority.holderOf(name);
      if (holder === undefined || this.authority.occupants(name).length < 2) continue;
      this.lastSaidAt.set(name, now); // one handoff per silence, not one per tick
      log('info', 'weather.silent_holder', { region: name, holderId: holder });
      this.enqueue(async () => {
        if (this.playerRegion.get(holder) !== name) return; // moved on meanwhile
        await this.authority.onLeave(holder, name, true);
        await this.authority.onEnter(holder, name);
      });
    }
  }

  // OT3-582: a waiting declaration lands once the server has the player in that region, and is
  // dropped (counted) when the cell change never comes.
  private sweepPending(now: number): void {
    const table = this.ctx.regionTable?.();
    for (const [id, w] of this.pending) {
      const p = this.ctx.roster.get(id);
      if (!p) { this.pending.delete(id); continue; }
      if (table && table.regionOfCell(p.cellKey) === w.region.toLowerCase()) {
        this.pending.delete(id);
        if (this.admit(w.region, p)) this.enterRegion(p, w.region);
      } else if (!table || now - w.at >= PENDING_REGION_MS) {
        this.pending.delete(id);
        metrics.protocolErrors.inc({ kind: 'region_not_here' });
        log('warn', 'weather.region_not_here', { from: p.name, region: w.region, cellKey: p.cellKey ?? null });
      }
    }
  }

  // OT3-582: a holder's weather is plausible when its region can roll it (the table's chances,
  // or a shared ModRegion's), or it is the region's stored weather (a staff event, the previous
  // holder's sky carrying on). No table, or the check off: everything is.
  private plausible(name: string, current: number, next: number | undefined): boolean {
    const table = this.ctx.regionTable?.();
    if (!table || this.ctx.weatherCheck?.() === 'off') return true;
    const stored = this.ctx.weather[name];
    const mod = this.personal() ? undefined : this.ctx.modRegions?.[name];
    const ok = (id: number) => table.chance(name, id) > 0 || (mod?.[id] ?? 0) > 0 || stored?.current === id || stored?.next === id;
    return ok(current) && (next === undefined || ok(next));
  }

  // Admit a region. With the region table: one the content has (the table is the bound).
  // Without: the world-wide bound (MAX_REGIONS) and, for a player, the per-account one. False = refuse.
  private admit(name: string, from: Player | 'event'): boolean {
    const who = from === 'event' ? 'event' : from.name;
    const table = this.ctx.regionTable?.();
    if (table) {
      if (table.has(name)) { this.known.add(name); return true; }
      metrics.protocolErrors.inc({ kind: 'region_unknown' });
      log('warn', 'weather.region_unknown', { from: who, region: name });
      return false;
    }
    if (this.known.has(name)) return true;
    if (this.known.size >= MAX_REGIONS) {
      if (!this.floodLogged) {
        this.floodLogged = true;
        log('warn', 'weather.region_flood', { from: who, region: name, cap: MAX_REGIONS,
          note: 'refusing new regions for this world; weather elsewhere is unaffected' });
      }
      return false;
    }
    if (from !== 'event' && from.system !== true) {
      const n = this.newBy.get(from.accountKey) ?? 0;
      if (n >= MAX_NEW_REGIONS_PER_ACCOUNT) {
        metrics.protocolErrors.inc({ kind: 'region_new_capped' });
        log('warn', 'weather.region_new_capped', { from: who, region: name, cap: MAX_NEW_REGIONS_PER_ACCOUNT });
        return false;
      }
      this.newBy.set(from.accountKey, n + 1);
    }
    this.known.add(name);
    return true;
  }

  // OT3-83: C->S WorldWeatherScript {region, current} -- a script's ChangeWeather ran on an engine
  // that does not hold the region. Forwarded to the holder (it applies and says it as usual), or,
  // with nobody holding the region, made the region's saved weather and broadcast directly.
  // The holder itself never needs this: its own tick already says the change.
  handleScriptWeather(player: Player, body: LTable): void {
    const name = region(body.get('region'));
    const current = weatherId(body.get('current'));
    if (!name || current === undefined) {
      log('warn', 'weather.script_dropped', { from: player.name, why: 'invalid shape' });
      return;
    }
    if (this.personal()) {
      this.weatherOn(player, name, current);
      return;
    }
    this.enqueue(() => {
      const holder = this.authority.holderOf(name);
      if (holder === player.id) return;
      if (holder !== undefined) {
        this.send(holder, 'WorldWeatherScript', { region: name, current });
        log('info', 'weather.script_forwarded', { from: player.name, region: name, current, holderId: holder });
        return;
      }
      if (!this.admit(name, player)) return;
      const state: WeatherState = { current };
      this.ctx.weather[name] = state;
      this.ctx.save();
      for (const p of this.ctx.roster.inWorld()) {
        if (p.id !== player.id) p.peer.sendEvent('WorldWeather', { region: name, ...stateBody(state) });
      }
    });
  }

  // OT3-83: C->S WorldModRegion {region, chances} -- endgame blight, Mournhold ash. Since OT3-278
  // (mode 'character') it is the running character's fact: kept on their doc, sent to their
  // party followers, replayed to them at join; the sim peer's copy of the quest script is
  // dropped and counted. Mode 'shared': a world fact, saved, relayed and replayed to everyone.
  handleModRegion(player: Player, body: LTable): void {
    const name = region(body.get('region'));
    const list = chances(body.get('chances'));
    if (!name || !list) {
      log('warn', 'weather.modregion_dropped', { from: player.name, why: 'invalid shape' });
      return;
    }
    if (this.personal()) {
      this.modRegionOn(player, name, list);
      return;
    }
    const store = (this.ctx.modRegions ??= {});
    const prev = store[name];
    if (prev && prev.length === list.length && prev.every((c, i) => c === list[i])) return; // a repeat
    if (!this.admit(name, player)) return;
    store[name] = list;
    this.ctx.save();
    log('info', 'weather.modregion', { from: player.name, region: name, chances: list.join(',') });
    for (const p of this.ctx.roster.inWorld()) {
      if (p.id !== player.id) p.peer.sendEvent('WorldModRegion', { region: name, chances: list });
    }
  }

  private personal(): boolean {
    return this.ctx.mode?.() === 'character';
  }

  // OT3-278: file one script weather change on the character. Any region and weather is accepted
  // (bounded): it reaches only this character's engine and those viewing its world.
  private personalOverride(player: Player, kind: 'modregion' | 'weather', name: string,
    write: (o: NonNullable<PlayerDoc['weatherOverrides']>) => boolean): void {
    if (player.system === true || player.bot === true || !player.charId) {
      // The peer runs client-class quest scripts too (scriptClasses off) against its dummy: its
      // copy is nobody's sky. The holder's own sim is the shared weather.
      metrics.weatherOverride.inc({ kind, result: 'peer_dropped' });
      log('debug', 'weather.script_peer_dropped', { kind, region: name });
      return;
    }
    const docs = this.ctx.docs;
    if (!docs) return;
    const cur = this.ownOverrides(player.charId);
    const held = new Set([...Object.keys(cur.modRegions ?? {}), ...Object.keys(cur.weather ?? {})]);
    if (!held.has(name) && held.size >= MAX_PERSONAL_REGIONS) {
      metrics.weatherOverride.inc({ kind, result: 'capped' });
      log('warn', 'weather.override_capped', { from: player.name, region: name });
      return;
    }
    let changed = false;
    docs.update(player.charId, (doc) => {
      const o = (doc.weatherOverrides ??= {});
      changed = write(o);
    });
    if (!changed) return;
    metrics.weatherOverride.inc({ kind, result: 'stored' });
    log('info', 'weather.override', { from: player.name, kind, region: name });
    // The writer's engine already applied it (the opcode ran there). Followers see its world.
    for (const p of this.ctx.roster.inWorld()) {
      if (p.id !== player.id && p.system !== true && this.ctx.viewCharOf?.(p) === player.charId) this.sendOverridesTo(p);
    }
  }

  /** Finding 1000: party credit gives `player` the sky a stage's script gave its writer. Their own engine never ran the
   *  script, so they are told as well as whoever sees their world. One sky for the world: the script's own report did it. */
  creditSky(player: Player, rows: readonly SkyRow[]): void {
    if (!this.personal()) return;
    for (const r of rows) {
      if (r.chances) this.modRegionOn(player, r.region, [...r.chances]);
      if (r.current !== undefined) this.weatherOn(player, r.region, r.current);
    }
    if ((this.ctx.viewCharOf?.(player) ?? player.charId) === player.charId) this.sendOverridesTo(player);
  }

  private modRegionOn(player: Player, name: string, list: number[]): void {
    this.personalOverride(player, 'modregion', name, (o) => {
      const mods = (o.modRegions ??= {}), key = sameKey(mods, name), prev = mods[key];
      if (prev && prev.length === list.length && prev.every((c, i) => c === list[i])) return false;
      mods[key] = list;
      return true;
    });
  }

  private weatherOn(player: Player, name: string, current: number): void {
    this.personalOverride(player, 'weather', name, (o) => {
      const w = (o.weather ??= {});
      w[sameKey(w, name)] = { current, at: this.now() };
      return true;
    });
  }

  private ownOverrides(charId: string): { modRegions?: Record<string, number[]>; weather?: Record<string, { current: number; at: number }> } {
    const o = this.ctx.docs?.getCached(charId)?.weatherOverrides ?? {};
    const now = this.now();
    const weather: Record<string, { current: number; at: number }> = {};
    // Finding 2952: the page lets a ChangeWeather go when the shared weather moves on (world.lua MP_WorldWeather). Said again at a
    // later join, or as a party began or ended, it came back over that weather: rain for one, sun for the friend. A region whose
    // chances the character's quest changed keeps it: there the page follows no shared weather.
    const over = (k: string, at: number): boolean =>
      !(o.modRegions && sameKey(o.modRegions, k) in o.modRegions) && (this.ctx.weather[sameKey(this.ctx.weather, k)]?.movedAt ?? 0) > at;
    for (const [k, w] of Object.entries(o.weather ?? {})) if (now - w.at < WEATHER_OVERRIDE_MS && !over(k, w.at)) weather[k] = w;
    return { ...(o.modRegions ? { modRegions: o.modRegions } : {}), weather };
  }

  /** OT3-278: S->C WeatherOverrides {modRegions, weather}: the FULL set of sky overrides of the
   *  world this player sees (its own character's, or the party anchor's while following). The
   *  client applies them over the shared sky and drops any it held that the set lacks. */
  sendOverridesTo(player: Player): void {
    if (!this.personal()) return;
    if (player.system === true || !player.charId) {
      // The peer holds no character's sky; the empty set tells it the rule (it reverts its own
      // copy of a client script's ChangeWeather instead of saying it as the shared weather).
      player.peer.sendEvent('WeatherOverrides', { modRegions: {}, weather: {} });
      return;
    }
    const charId = this.ctx.viewCharOf?.(player) ?? player.charId;
    const o = this.ownOverrides(charId);
    const weather: Record<string, number> = {};
    for (const [k, w] of Object.entries(o.weather ?? {})) weather[k] = w.current;
    player.peer.sendEvent('WeatherOverrides', { modRegions: { ...(o.modRegions ?? {}) }, weather } as unknown as JsLike);
  }

  modRegionOf(regionName: string): number[] | undefined {
    return this.ctx.modRegions?.[regionName];
  }

  /** OT3-200: the server sets a region's sky (an open-world event). Sent as a `restore` so the
   *  region's holder applies it too (world.lua MP_WorldWeather), then persisted like a holder's
   *  report; the holder's own sim carries on from it. */
  force(name: string, current: number): void {
    if (!region(name) || weatherId(current) === undefined) return;
    if (!this.admit(name, 'event')) return;
    this.enqueue(() => {
      const state: WeatherState = { current };
      this.keepMoved(name, state);
      this.ctx.weather[name] = state;
      this.lastSaidAt.set(name, this.now());
      this.authority.setSnapshot(name, state as unknown as JsLike);
      this.ctx.save();
      for (const p of this.ctx.roster.inWorld()) p.peer.sendEvent('WorldWeather', { region: name, current, restore: true });
      log('info', 'weather.forced', { region: name, current });
    });
  }

  // Join: replay every known region's weather so a fresh client isn't blank until the
  // holder's next transition (which can be many minutes out). ModRegion chances first: they
  // decide what the region rolls next, so a joiner who inherits a region rolls the blight.
  sendSyncTo(player: Player): void {
    if (this.personal()) {
      // OT3-278: a world-wide ModRegion saved before the rule was one character's quest; it is
      // no longer replayed to everyone (kept on disk for mode 'shared').
      this.sendOverridesTo(player);
    } else {
      const table = this.ctx.regionTable?.();
      for (const [name, list] of Object.entries(this.ctx.modRegions ?? {})) {
        if (table && !table.has(name)) continue; // OT3-582
        player.peer.sendEvent('WorldModRegion', { region: name, chances: list });
      }
    }
    const table = this.ctx.regionTable?.();
    for (const [name, state] of Object.entries(this.ctx.weather)) {
      if (table && !table.has(name)) continue; // OT3-582: a name saved before the table: nobody's region
      player.peer.sendEvent('WorldWeather', { region: name, ...stateBody(state) });
    }
  }
}

function stateBody(state: WeatherState): Record<string, JsLike> {
  return {
    current: state.current,
    ...(state.next !== undefined ? { next: state.next } : {}),
    ...(state.transition !== undefined ? { transition: state.transition } : {}),
  };
}
