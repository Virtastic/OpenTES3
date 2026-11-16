// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-503 (peer cluster Stage 4, OFF by default): LAYERS. N copies of the one world, each its
// own world process (and its own sim peer), sharing the store in the shared dir. The gateway
// decides which layer an account plays in; docs/PEER-CLUSTER-STAGE4.md is the design.
//
// DECISIONS-V2 OT3-423: one world process until about 150 concurrent players. So `[gateway.layers]`
// defaults to enabled = false, and with it off nothing here runs: POST /worlds answers the one
// world (WORLD_ID) exactly as before. Layer 0 IS that world, by id, so turning layers on never
// moves anyone who is already playing.
//
// This slice is placement only: which layer, and a lease that keeps an account in one layer
// (persist/leasestore.ts, scope 'account'). What a layer shares and does not (cell docs, trade,
// chat) is the design note's remaining slices.

import { WORLD_ID } from './worlds';
import type { LeaseStore } from '../persist/leasestore';
import { log } from '../log';

export interface LayerSettings {
  enabled: boolean;
  /** Most layers ever running, layer 0 included. */
  maxLayers: number;
  /** A layer at this many players takes no NEW placements unless a party member or a friend
   *  is there (OT3-423's ~150). */
  softCap: number;
  /** Nobody is placed into a layer at this many, not even with their party -- except an account
   *  already held there (it is replacing its own session). */
  hardCap: number;
  /** How long a placement holds an account to its layer after the last placement/renewal. */
  leaseSec: number;
  /** How often a layer takes its cross-layer whisper/party mail (persist/layerrelay.ts). */
  relayPollMs: number;
  /** OT3-503 slice 7: HUB cells (cell keys, case-insensitive: "-3,-2" for an exterior, "vivec,
   *  foreign quarter plaza" for an interior). Each is one doc shared by every layer: the layer
   *  holding its 'cell' lease writes it, others serve read-mostly overflow copies
   *  (core/hubcells.ts). Empty (the default) = no hub overflow at all. */
  hubCells: readonly string[];
  /** A newcomer whose character stands in a hub cell is not packed into a layer with this many
   *  players already in that cell (the next layer serves an overflow copy of it). */
  hubSoftCap: number;
}

export const LAYER_DEFAULTS: LayerSettings = { enabled: false, maxLayers: 2, softCap: 150, hardCap: 200, leaseSec: 900, relayPollMs: 500,
  hubCells: Object.freeze([]) as readonly string[], hubSoftCap: 40 };

export function parseLayerSettings(raw: unknown): LayerSettings {
  if (raw === undefined || raw === null) return { ...LAYER_DEFAULTS };
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('[gateway.layers] must be a table');
  const o = raw as Record<string, unknown>;
  const known = new Set(Object.keys(LAYER_DEFAULTS));
  for (const k of Object.keys(o)) if (!known.has(k)) throw new Error(`[gateway.layers] has no setting "${k}"`);
  const out: LayerSettings = { ...LAYER_DEFAULTS };
  if (o.enabled !== undefined) {
    if (typeof o.enabled !== 'boolean') throw new Error('[gateway.layers] enabled must be true or false');
    out.enabled = o.enabled;
  }
  const int = (k: 'maxLayers' | 'softCap' | 'hardCap' | 'leaseSec' | 'relayPollMs' | 'hubSoftCap', lo: number, hi: number): void => {
    const v = o[k];
    if (v === undefined) return;
    if (!Number.isInteger(v) || (v as number) < lo || (v as number) > hi) throw new Error(`[gateway.layers] ${k} must be an integer ${lo}..${hi}`);
    out[k] = v as number;
  };
  int('maxLayers', 1, 16);
  int('softCap', 1, 10_000);
  int('hardCap', 1, 10_000);
  int('leaseSec', 10, 86_400);
  int('relayPollMs', 50, 10_000);
  int('hubSoftCap', 1, 10_000);
  if (o.hubCells !== undefined) {
    const v = o.hubCells;
    if (!Array.isArray(v) || v.length > 64 || !v.every((c) => typeof c === 'string' && c.trim() !== '' && c.length <= 128)) {
      throw new Error('[gateway.layers] hubCells must be a list of up to 64 cell keys');
    }
    out.hubCells = [...new Set(v.map((c: string) => c.trim().toLowerCase()))];
  }
  if (out.hardCap < out.softCap) throw new Error('[gateway.layers] hardCap must be >= softCap');
  return out;
}

/** Layer n's world id. Layer 0 is the one world itself. */
export const layerId = (n: number): string => (n === 0 ? WORLD_ID : `${WORLD_ID}-l${n}`);

/** The layer index of a world id, or undefined when it is not a layer of the one world. */
export function layerIndex(id: string): number | undefined {
  if (id === WORLD_ID) return 0;
  const m = new RegExp(`^${WORLD_ID}-l([1-9][0-9]?)$`).exec(id);
  return m ? Number(m[1]) : undefined;
}

export type PlaceReason = 'held' | 'party' | 'friends' | 'pack' | 'hub' | 'open' | 'overflow';

export interface PlaceInput {
  /** The layer this account is held in (live lease or live presence), if any. */
  held?: string;
  /** Layers where the account's online party members are. */
  party: readonly string[];
  /** Layers where the account's online friends are. */
  friends: readonly string[];
  /** Players per running layer. A layer absent here is not running. */
  loads: Readonly<Record<string, number>>;
  settings: LayerSettings;
  /** OT3-503 slice 7: the players per layer in the hub cell this account's character stands in
   *  (absent = not in a hub cell, or hub overflow off). */
  hub?: Readonly<Record<string, number>>;
}

/** Most frequent layer in `ids` that passes `ok`, ties to the lower layer index. */
function mostCommon(ids: readonly string[], ok: (id: string) => boolean): string | undefined {
  const n = new Map<string, number>();
  for (const id of ids) if (layerIndex(id) !== undefined && ok(id)) n.set(id, (n.get(id) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || layerIndex(a[0])! - layerIndex(b[0])!)[0]?.[0];
}

/** Where an account plays. Pure: the router feeds it the lease, presence and loads.
 *  Order: already held -> party -> friends -> fill the lowest layer under the soft cap ->
 *  open a new layer -> the least loaded one. Packing low layers first means a quiet evening
 *  runs on layer 0 alone and higher layers drain and stop on their own. */
export function placeLayer(input: PlaceInput): { layer: string; reason: PlaceReason } {
  const s = input.settings;
  const load = (id: string): number => input.loads[id] ?? 0;
  const inRange = (id: string): boolean => { const i = layerIndex(id); return i !== undefined && i < s.maxLayers; };
  // One layer per character: a held account goes back where it is, full or not.
  if (input.held !== undefined && inRange(input.held)) return { layer: input.held, reason: 'held' };
  const party = mostCommon(input.party, (id) => inRange(id) && load(id) < s.hardCap);
  if (party) return { layer: party, reason: 'party' };
  const friends = mostCommon(input.friends, (id) => inRange(id) && load(id) < s.softCap);
  if (friends) return { layer: friends, reason: 'friends' };
  // OT3-503 slice 7: a layer whose copy of the newcomer's hub cell is at hubSoftCap is skipped
  // for packing; the next layer (running or opened) serves an overflow copy of that cell.
  const hubFull = (id: string): boolean => input.hub !== undefined && (input.hub[id] ?? 0) >= s.hubSoftCap;
  let skipped = false;
  for (let i = 0; i < s.maxLayers; i++) {
    const id = layerId(i);
    if (!((i === 0 || id in input.loads) && load(id) < s.softCap)) continue;
    if (hubFull(id)) { skipped = true; continue; }
    return { layer: id, reason: skipped ? 'hub' : 'pack' };
  }
  for (let i = 1; i < s.maxLayers; i++) if (!(layerId(i) in input.loads)) return { layer: layerId(i), reason: skipped ? 'hub' : 'open' };
  let best = WORLD_ID;
  for (let i = 1; i < s.maxLayers; i++) if (load(layerId(i)) < load(best)) best = layerId(i);
  return { layer: best, reason: 'overflow' };
}

export interface LayerRouterDeps {
  settings: LayerSettings;
  leases: LeaseStore;
  /** Players per running world, by id (the supervisor's list()). */
  loads: () => Record<string, number>;
  /** The world the account's live presence row names, if any (shared social.db). */
  presentIn?: (account: string) => string | undefined;
  partyLayers?: (account: string) => string[];
  friendLayers?: (account: string) => string[];
  /** OT3-503 slice 7: the cell the account's most recent character stands in (undefined =
   *  unknown, or a new account). Only read when hubCells is set. */
  startCell?: (account: string) => string | undefined;
  /** OT3-503 slice 7: each layer's players per hub cell (LeaseStore.hubLoads). */
  hubLoads?: () => Record<string, Record<string, number>>;
}

/** The gateway side: place an account and hold it there with an 'account' lease. */
export class LayerRouter {
  constructor(private readonly d: LayerRouterDeps) {}

  isLayer(id: string): boolean {
    const i = layerIndex(id);
    return i !== undefined && i < this.d.settings.maxLayers;
  }

  place(account: string): string {
    const s = this.d.settings;
    const leased = this.d.leases.holder('account', account)?.owner;
    const present = this.d.presentIn?.(account);
    const held = [leased, present].find((id) => id !== undefined && this.isLayer(id));
    const loads = this.d.loads();
    const hub = held === undefined ? this.hubOf(account) : undefined;
    const { layer, reason } = placeLayer({
      ...(held !== undefined ? { held } : {}),
      ...(hub ? { hub: hub.loads } : {}),
      party: this.d.partyLayers?.(account) ?? [],
      friends: this.d.friendLayers?.(account) ?? [],
      loads, settings: s,
    });
    const got = this.d.leases.acquire('account', account, layer, s.leaseSec * 1000);
    if (!got.ok) {
      // Another placer (a second gateway, a world renewing) holds it elsewhere: the lease wins.
      log('info', 'layers.place_lost_race', { account, wanted: layer, held: got.held.owner });
      if (this.isLayer(got.held.owner)) return got.held.owner;
      // Held by a layer this config no longer runs (maxLayers lowered): it expires on its own.
      return layer;
    }
    log('info', 'layers.placed', { account, layer, reason, load: loads[layer] ?? 0, ...(hub ? { hubCell: hub.cell, hubLoad: hub.loads[layer] ?? 0 } : {}) });
    return layer;
  }

  /** The hub cell the account's character stands in and its players per layer; undefined when
   *  hub overflow is off or the character is elsewhere. A read failure is no hub (pack as before). */
  private hubOf(account: string): { cell: string; loads: Record<string, number> } | undefined {
    const s = this.d.settings;
    if (s.hubCells.length === 0 || !this.d.startCell || !this.d.hubLoads) return undefined;
    try {
      const raw = this.d.startCell(account);
      const cell = raw?.trim().toLowerCase();
      if (cell === undefined || !s.hubCells.includes(cell)) return undefined;
      const all = this.d.hubLoads();
      const loads: Record<string, number> = {};
      for (const [layer, cells] of Object.entries(all)) if (cells[cell] !== undefined) loads[layer] = cells[cell]!;
      return { cell, loads };
    } catch (err) {
      log('warn', 'layers.hub_read_failed', { account, error: String(err) });
      return undefined;
    }
  }
}

/** What the router reads from the shared social store (core/socialstore.ts), narrowed so a
 *  test can hand in a fake. */
export interface LayerSocialSource {
  presenceOf(account: string): { world: string; updatedAt: number; offline: boolean } | undefined;
  partyOf(account: string): { members: string[] } | undefined;
  /** The OTHER account of each friendship (SocialStore.friendsOf). */
  friendsOf(account: string): { account: string }[];
}

/** Presence fresher than this names a layer (core/social.ts PRESENCE_TTL_MS). */
const PRESENCE_TTL_MS = 30_000;

/** The production wiring: presence, party and friends from the shared social store, loads
 *  from the supervisor's roster counts. */
export function layerRouterFrom(settings: LayerSettings, leases: LeaseStore, social: LayerSocialSource,
  loads: () => Record<string, number>, now: () => number = Date.now,
  startCell?: (account: string) => string | undefined): LayerRouter {
  const where = (acct: string): string | undefined => {
    const p = social.presenceOf(acct);
    return p && !p.offline && now() - p.updatedAt < PRESENCE_TTL_MS ? p.world : undefined;
  };
  const layersOf = (accts: string[]): string[] => accts.map(where).filter((w): w is string => w !== undefined);
  return new LayerRouter({
    settings, leases, loads,
    presentIn: where,
    partyLayers: (acct) => layersOf((social.partyOf(acct)?.members ?? []).filter((m) => m !== acct)),
    friendLayers: (acct) => layersOf(social.friendsOf(acct).map((f) => f.account)),
    // OT3-503 slice 7: a layer reports its hub counts on its 10 s presence beat.
    ...(settings.hubCells.length > 0 && startCell ? { startCell, hubLoads: () => leases.hubLoads(PRESENCE_TTL_MS) } : {}),
  });
}

/** OT3-503 slice 5: each layer's share of [simPeer] cpuCores, so N layer processes do not pin
 *  their peers to the same cores. Contiguous, as even as the list allows (the first layers
 *  take one extra); with fewer cores than layers each layer gets one, shared round-robin.
 *  Undefined/empty in = no pinning, as before. */
export function layerCores(cores: readonly number[] | undefined, index: number, maxLayers: number): number[] | undefined {
  if (!cores || cores.length === 0) return cores === undefined ? undefined : [];
  if (maxLayers <= 1) return [...cores];
  if (cores.length < maxLayers) return [cores[index % cores.length]!];
  const base = Math.floor(cores.length / maxLayers);
  const extra = cores.length % maxLayers;
  const start = index * base + Math.min(index, extra);
  return cores.slice(start, start + base + (index < extra ? 1 : 0));
}

/** OT3-503 slice 2: a layer process CRASHED. Its sessions are gone and nothing flushed for them
 *  after the last write that landed, so its account leases are released at once instead of
 *  holding those players out of every other layer for up to leaseSec. Release keeps each
 *  row's epoch: were the process somehow still writing, the fence would refuse it. A clean
 *  stop or exit (a deploy, a rolling restart) keeps them, so the players return to the same
 *  layer when it is back. Returns how many were released. */
export function releaseCrashedLayer(leases: LeaseStore, layer: string): number {
  let n = 0;
  for (const l of leases.heldBy('account', layer)) if (leases.release('account', l.key, layer, l.epoch)) n++;
  if (n) log('warn', 'layers.crash_released', { layer, accounts: n });
  return n;
}
