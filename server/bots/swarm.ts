// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2245: what the Node server costs with 50, 100 and 200 players in the world, WITHOUT the engine
// and without Docker, and whether anything is lost while it is that busy.
//
// The soak (bots/soak.ts) standalone has no sim peer, so it never saw the largest stream of a real
// world: the peer sends the poses of every loaded cell 20 times a second and the server hands each
// one to everybody who can see it. Here a third process stands in for the peer: it claims what
// SimAnchors names, streams the actors of every cell it is granted (the retail census per cell),
// splits them by phase tag set as the real one does, reports bars, fights and deaths.
//
//   ../ci/capped.sh 4 -- npx tsx bots/swarm.ts --bots 100 --place towns --seconds 30 --tables <dir>
//
//   --bots N (100)          players
//   --place towns|spread|<groups>   three crowded towns, or the scale profiles' towns + spread25,
//                           or a --groups spec of soak-plan.ts (seyda:40,balmora:35); world = a third in the towns,
//                           four in ten in pairs, the rest alone, each somewhere else (needs --tables)
//   --seconds S (30) --warmup S (20)
//   --tables DIR            phase tables (tools/build-tables.sh); absent = no phases
//   --root DIR              measure another source tree's server (a `git archive` of server/)
//   --prof FILE             a .cpuprofile of the window alone (bots/cpuprof-top.mjs reads it)
//   --no-peer               the old measurement: no peer, no actors
//   --quiet-world 1         no quests, fights, trades, chat, hops: poses only
//   --age 0                 new characters; by default they have 120 quests, 500 topics and 150 cells behind them
//   --check                 afterwards: kill the server mid-play (SIGKILL), start it again on the same data, let everybody
//                           come back at once and play on, then log everybody in once more and compare with what each
//                           bot knows it did (swarm-ledger.ts). A bot that stops reading stands in the crowd meanwhile.
//   --minutes M             play on for M minutes, a line of memory and queues every minute (with --check: before it)
//   --story MIX             every player at a place of their own in the story (storymix.ts): first-night (70 new, 25 middle, 5 far of 100),
//                           mixed (40/40/20) or old-world (20/40/40), instead of the first stage of 120 quests, which changes nothing in
//                           the world. Needs --tables and --plans FILE (plans.json of tools/quest-plans.mjs, best with --endings)
//   --killers P (0) --victims V (3)  with --story: P of 100 have killed up to V of the people who live where the crowd stands
//   --own-fights P (0)               with --story: P of 100 fights are against somebody who lives there, in the attacker's own world
//   --pages N (0)           what a real page sends for the scripts it runs: N script variables that change every second. The
//                           retail census says 1 in Balmora, 0 to 2 in the other towns, 17 to 32 in the worst dungeons
//                           (orders to NPCs are not in it: no recording says how many a page gives). They go through the page's
//                           outbox, numbered and acknowledged, as a real page's do; before 23 December 05:00 UTC they did not
//   --progress S (1)        a page says how far each skill is on its way once a second (identity.lua), whenever it moved: at a run
//                           and in a fight. Until 23 December 08:30 UTC the bots said it every 4 s and never in a fight (finding 1879)
//   --pack N (34)           kinds of things in a player's pack besides what is worn; --spells N (0) spells known
//   --talk S (45)           seconds between two talks of a player; each moves a quest on. 10 = everybody questing hard
//   --classes 0|1           script classes off or on; absent = as the example config has it. The row says which
//   --crowdwrite MS         [limits] crowdWriteMs: frames to one player wait so long for each other (150 or more online,
//                           nobody who has a weapon out: the bots have one out while they fight)
//   --spacing U (260)       how thick the crowd stands: 260 = 80 players in a circle of 33 m, 700 = of 88 m
//   --slow K (1)            run the clock of the whole world K times slower than the wall (slowclock.ts):
//                           the way to measure on a machine that others are using
//   --freeze S              stop the server process for S seconds in the window: does it catch up, and how fast (see "answers")
//   --json FILE             append one line per run
// Reports CPU TIME (process and main thread), not wall time: a loaded machine stretches the wall.
import { fork, type ChildProcess } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { build } from 'esbuild';
import { WebSocket } from 'ws';
import { packEvent, packEnvelope, unpackEnvelope, unpackEvent, MSG_EVENT, MSG_PLAYER_MOVE, MSG_ACTOR_MOVE_BATCH } from '../src/proto/envelope';
import { packInput, packAvatarMoveBatch, MSG_PLAYER_INPUT, MSG_AVATAR_MOVE_BATCH } from '../src/proto/input';
import { lserEncode, lserDecode, jsToL, lToJs, type JsLike } from '../src/proto/lser';
import { packMove, packActorMoveBatch, type ActorEntry } from '../src/proto/movement';
import { GROUP_PRESETS, assignGroups, cellDistance, parseGroups, type PlacementGroup } from './soak-plan';
import { PROFILES, soakConfig } from './soak-profiles';
import { slowClock } from './slowclock';
import { MIXES } from './storymix';
import { FOE_PREFIX, GLOBAL_PREFIX, Ledger, type Held } from './swarm-ledger';

export const PEER_PASS = 'swarm-bench-peer';
export const CONTENT = ['builtin.omwscripts', 'morrowind.esm', 'tribunal.esm', 'bloodmoon.esm', 'mp.omwscripts'];
const HERE = dirname(fileURLToPath(import.meta.url));
const has = (n: string): boolean => process.argv.includes(`--${n}`);
const str = (n: string, d = ''): string => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : d; };
const num = (n: string, d: number): number => Number(str(n, String(d)));
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const CELL = 8192;
const PAGES = num('pages', 0);
const PACK = num('pack', 34);
/** --slow K: everybody's clock runs K times slower (slowclock.ts); every figure is per simulated second. */
const SLOW = num('slow', 1);
slowClock(SLOW);

/** A small seeded generator: a run is the same script every time. */
export function rng(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const TOWNS: Record<number, string> = { 50: 'seyda:20,balmora:18,vivecfq:12', 100: 'seyda:40,balmora:35,vivecfq:25', 200: 'seyda:80,balmora:70,vivecfq:50' };
const SPREAD: Record<number, string> = { 50: 'seyda:12,balmora:11,vivecfq:7,spread25:20', 100: 'seyda:24,balmora:21,vivecfq:15,spread25:40', 200: 'seyda:48,balmora:42,vivecfq:30,spread25:80' };
export function placement(place: string, bots: number): string {
  const t = place === 'towns' ? TOWNS : place === 'spread' ? SPREAD : undefined;
  if (!t) return place;
  if (!t[bots]) throw new Error(`--place ${place} is defined for ${Object.keys(t).join(', ')} bots; give a groups spec`);
  return t[bots]!;
}

/** Every exterior the tables have somebody standing in. */
export function exteriorsWithPeople(tables: string): string[] {
  const f = join(tables, 'actor-homes.json');
  if (!tables || !existsSync(f)) throw new Error('--place world needs --tables');
  return Object.entries(JSON.parse(readFileSync(f, 'utf8')) as Record<string, Record<string, number>>)
    .filter(([k, v]) => /^-?\d+,-?\d+$/.test(k) && Object.keys(v).length > 0).map(([k]) => k);
}

/** --place world: a third of the players in the three towns (as the towns share them: 40, 35 and 25 of 100), four in ten in
 *  pairs, the rest alone; every pair and loner in a place of their own, three cells apart while there is room, then two, then one. */
export function worldGroups(bots: number, exteriors: string[]): PlacementGroup[] {
  const seyda = Math.round(bots * 0.4 / 3), balmora = Math.round(bots * 0.35 / 3), vivecfq = Math.round(bots * 0.25 / 3);
  const pairs = Math.round(bots * 0.2), alone = bots - seyda - balmora - vivecfq - 2 * pairs;
  const r = rng(1063), pool = exteriors.map((k) => ({ k, r: r() })).sort((a, b) => a.r - b.r).map((e) => e.k);
  const taken = Object.values(GROUP_PRESETS).flat().slice(0, 3), places: string[] = [];
  for (const apart of [3, 2, 1]) for (const k of pool) {
    if (places.length >= pairs + alone) break;
    if (taken.some((t) => cellDistance(t, k) < apart)) continue;
    taken.push(k); places.push(k);
  }
  if (places.length < pairs + alone) throw new Error(`--place world: only ${places.length} places for ${pairs + alone} pairs and loners`);
  return [{ name: 'seyda', count: seyda, keys: GROUP_PRESETS['seyda']! }, { name: 'balmora', count: balmora, keys: GROUP_PRESETS['balmora']! },
    { name: 'vivecfq', count: vivecfq, keys: GROUP_PRESETS['vivecfq']! },
    { name: 'pairs', count: 2 * pairs, keys: places.slice(0, pairs) }, { name: 'alone', count: alone, keys: places.slice(pairs) }];
}

// ------------------------------------------------------------------ one connection

export interface Totals { inFrames: number; outFrames: number; outBytes: number; events: Record<string, number>; binary: Record<string, number>; sent: Record<string, number>; bytes: Record<string, number> }
export const newTotals = (): Totals => ({ inFrames: 0, outFrames: 0, outBytes: 0, events: {}, binary: {}, sent: {}, bytes: {} });

export class Link {
  seq = 0;
  id = 0;
  welcome?: Record<string, unknown>;
  closed = false;
  ready = false; // in the world: only now does a client speak
  closeInfo = '';
  on: Record<string, (v: Record<string, unknown>) => void> = {};
  private waits: { name: string; ok: (v: Record<string, unknown>) => boolean; done: (v: Record<string, unknown> | undefined) => void }[] = [];
  constructor(readonly ws: WebSocket, readonly totals: Totals) {
    ws.on('message', (data: Buffer, isBinary: boolean) => {
      totals.outFrames++; totals.outBytes += data.length;
      if (!isBinary) {
        const m = JSON.parse(data.toString('utf8')) as Record<string, unknown>;
        if (m['t'] === 'SessionWelcome') this.welcome = m;
        if (m['t'] === 'SessionDisconnect') this.closeInfo = `${String(m['code'])} ${String(m['reason'] ?? '')}`;
        this.on['json:' + String(m['t'])]?.(m);
        return;
      }
      const type = data.readUInt16LE(0);
      if (type !== MSG_EVENT) { const k = type.toString(16); totals.binary[k] = (totals.binary[k] ?? 0) + 1; totals.bytes[k] = (totals.bytes[k] ?? 0) + data.length; return; }
      const name = data.toString('latin1', 7, 7 + data[6]!);
      totals.events[name] = (totals.events[name] ?? 0) + 1;
      totals.bytes[name] = (totals.bytes[name] ?? 0) + data.length;
      const waiting = this.waits.length > 0 && this.waits.some((w) => w.name === name);
      if (!this.on[name] && !this.on['*'] && !waiting) return;
      const v = (lToJs(lserDecode(unpackEvent(unpackEnvelope(data).payload).body)) ?? {}) as Record<string, unknown>;
      this.on[name]?.(v);
      this.on['*']?.({ name, v });
      if (waiting) for (const w of [...this.waits]) if (w.name === name && w.ok(v)) { this.waits.splice(this.waits.indexOf(w), 1); w.done(v); }
    });
    ws.on('close', (c: number) => { this.closed = true; this.closeInfo ||= `ws ${c}`; for (const w of this.waits.splice(0)) w.done(undefined); });
    ws.on('error', () => { this.closed = true; });
  }
  /** `peer`: the native engine offers no extensions (mwmp/websocket.cpp), so nothing to it is deflated. */
  static open(port: number, totals: Totals, peer = false): Promise<Link> {
    return new Promise((res, rej) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, 'omw-mp.2', peer ? { perMessageDeflate: false } : {});
      const l = new Link(ws, totals);
      ws.once('open', () => res(l)); ws.once('error', rej);
    });
  }
  json(o: Record<string, unknown>): void { this.ws.send(JSON.stringify(o)); }
  raw(kind: string, b: Buffer): void { if (this.closed) return; this.totals.inFrames++; this.totals.sent[kind] = (this.totals.sent[kind] ?? 0) + 1; this.ws.send(b); }
  event(name: string, body: JsLike): void { this.raw(name, packEvent(++this.seq, name, lserEncode(jsToL(body)))); }
  /** The next such event, or undefined after `ms` / on a closed link. */
  next(name: string, ok: (v: Record<string, unknown>) => boolean = () => true, ms = 15_000): Promise<Record<string, unknown> | undefined> {
    return new Promise((done) => {
      const w = { name, ok, done: (v: Record<string, unknown> | undefined) => { clearTimeout(t); done(v); } };
      const t = setTimeout(() => { const i = this.waits.indexOf(w); if (i >= 0) this.waits.splice(i, 1); done(undefined); }, ms);
      this.waits.push(w);
    });
  }
  async join(account: string, o: { system?: boolean; login?: boolean; outbox?: boolean } = {}): Promise<void> {
    this.json({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, simulatesActors: o.system === true,
      manifest: CONTENT.map((name, idx) => ({ name, size: 1000 + idx, idx })), ...(o.system ? { system: true } : {}), ...(o.outbox ? { outbox: 1 } : {}) });
    this.json({ t: o.login ? 'SessionLoginRequest' : 'SessionRegister', account, password: o.system ? PEER_PASS : 'hunter22', ...(o.system ? { serverPassword: PEER_PASS } : {}) });
    for (let i = 0; i < 1200 && !this.welcome && !this.closed; i++) await sleep(50);
    if (!this.welcome) throw new Error(`${account}: no welcome (${this.closeInfo || 'timeout'})`);
    this.id = this.welcome['playerId'] as number;
    this.json({ t: 'SessionReady' });
    this.ready = true;
  }
}

// ------------------------------------------------------------------ the world's shape, from the tables

export interface Census { actors: (cellKey: string) => { index: number; contentFile: number }[]; interiors: (cellKey: string) => string[]; quests: { id: string; stages: number[] }[]; effects: (cellKey: string) => QuestRef[]; items: string[] }
/** A ref one quest stage changes in a way a client reports (bots/isolation.ts sends the same). */
export interface QuestRef { index: number; contentFile: number; id: string; op: 'disable' | 'kill' | 'lock' | 'unlock'; quest: string; stage: number }
export function census(tables: string): Census {
  const read = (f: string): Record<string, unknown> => (tables && existsSync(join(tables, f)) ? JSON.parse(readFileSync(join(tables, f), 'utf8')) as Record<string, unknown> : {});
  const homes = read('actor-homes.json') as Record<string, Record<string, number>>;
  const links = ((read('door-links.json') as { links?: Record<string, string[]> }).links ?? {});
  const pq = read('phase-quests.json') as Record<string, { stages?: number[] }>;
  const quests = Object.entries(pq).map(([id, q]) => ({ id, stages: [...new Set((q.stages ?? []).filter((s) => s > 0))].sort((a, b) => a - b) }))
    .filter((q) => q.stages.length >= 3);
  if (!quests.length) for (let i = 0; i < 40; i++) quests.push({ id: `swarm_quest_${i}`, stages: [10, 20, 30, 40] });
  const refs = read('phase-refs.json') as Record<string, Record<string, { id?: string; ops?: string[]; stages?: string[] }>>;
  const items = ((read('content-table.json') as { items?: string[] }).items ?? []).filter((id) => /^(ingred|misc|iron|steel|chitin|p_|bk_)/.test(id) && !/unique|uniq|skull|artifact/.test(id)).filter((_, k) => k % 4 === 0);
  const towns = new Set(Object.values(GROUP_PRESETS).flat());
  return {
    quests,
    items: items.length ? items : Array.from({ length: 300 }, (_, k) => `swarm_item_${k}`),
    effects: (ck) => Object.entries(refs[ck.toLowerCase()] ?? {}).flatMap(([k, r]) => {
      const op = (r.ops ?? []).find((o): o is QuestRef['op'] => o === 'disable' || o === 'kill' || o === 'lock' || o === 'unlock');
      const stage = r.stages?.[0], [, i, f] = k.split(':');
      return op && stage && r.id ? [{ index: Number(i), contentFile: Number(f) + 1, id: r.id, op, quest: stage.slice(0, stage.lastIndexOf(':')), stage: Number(stage.slice(stage.lastIndexOf(':') + 1)) }] : [];
    }),
    interiors: (ck) => links[ck] ?? [],
    actors: (ck) => {
      const refs = Object.keys(homes[ck.toLowerCase()] ?? {}).map((k) => { const [, i, f] = k.split(':'); return { index: Number(i), contentFile: Number(f) + 1 }; });
      // The census leaves out guards, levelled creatures and what scripts place: top it up.
      const want = towns.has(ck) ? 20 : /^-?\d+,-?\d+$/.test(ck) ? 3 : 5;
      let h = 7; for (const c of ck) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      for (let i = refs.length; i < want; i++) refs.push({ index: 2_000_000 + (h % 100_000) * 32 + i, contentFile: 1 });
      return refs.slice(0, 60);
    },
  };
}

// ------------------------------------------------------------------ the stand-in peer (its own process)

interface FightAsk { bot: number; name: string; cellKey: string; ref: number; own?: boolean }

async function runPeer(): Promise<void> {
  const totals = newTotals();
  const world = census(str('tables'));
  const cells = new Map<string, { epoch: number; actors: { index: number; contentFile: number }[]; sets: Record<string, number>; refs: Record<string, string[]>; x: number; y: number; packed?: Buffer[] }>();
  const fights = new Map<number, FightAsk & { until: number; hp: number; hitters: number[]; deathNo: number }>();
  // PRIVATE FIGHTS (--own-fights): the blow falls on somebody who lives there, so the simulator asks the server for a copy of them in the
  // attacker's own world (ActorForkRequest) and plays the fight there. `vphase`: that world's name, read from the cell state (`variants`).
  // The copy does not walk about by itself here: the simulator's extra poses are not in these numbers.
  interface OwnFight { by: number; ref: { index: number; contentFile: number }; refKey: string; cellKey: string; ms: number; hp: number; until?: number; vphase?: string }
  const own = new Map<number, OwnFight>(), ownWhy: Record<string, number> = {};
  let people: { cellKey: string; refKey: string }[] = [], ownToken = 0, ownMost = 0;
  let link: Link | undefined, again = false;
  let deathNo = 0;
  const avatars = new Set<number>();
  const connect = async (port: number): Promise<void> => {
    cells.clear(); fights.clear(); avatars.clear();
    const l = await Link.open(port, totals, true);
    link = l;
    l.on['ActorAuthorityGrant'] = (v) => {
      const ck = String(v['cellKey']);
      const e = /^(-?\d+),(-?\d+)$/.exec(ck);
      const was = cells.get(ck);
      cells.set(ck, { epoch: Number(v['epoch']), actors: world.actors(ck), sets: was?.sets ?? {}, refs: was?.refs ?? {},
        x: e ? Number(e[1]) * CELL : 0, y: e ? Number(e[2]) * CELL : 0 });
    };
    l.on['ActorAuthorityRevoke'] = (v) => { cells.delete(String(v['cellKey'])); };
    l.on['ActorPhaseSets'] = (v) => {
      const c = cells.get(String(v['cellKey']));
      if (c) { c.sets = (v['sets'] ?? {}) as Record<string, number>; c.packed = undefined; }
      l.event('ActorPhaseSetsApplied', { cellKey: String(v['cellKey']), gen: Number(v['gen']) });
    };
    l.on['ActorForkResult'] = (v) => {
      const why = String(v['why']), f = own.get(Number(v['token']));
      ownWhy[why] = (ownWhy[why] ?? 0) + 1;
      if (f && why !== 'forked' && why !== 'already') own.delete(Number(v['token'])); // the blow lands on the one everybody sees, or nowhere: no fight here
      else if (f) f.until = performance.now() + f.ms;
    };
    l.on['WorldCellState'] = (v) => {
      for (const row of (v['variants'] ?? []) as { ref: string; phase: string; combat?: number }[]) for (const f of own.values()) if (f.cellKey === v['cellKey'] && f.refKey === row.ref && f.by === row.combat) f.vphase = row.phase;
      const c = cells.get(String(v['cellKey'])); if (c) { c.refs = (v['phaseRefs'] ?? {}) as Record<string, string[]>; c.packed = undefined; } };
    l.on['AvatarState'] = (v) => { avatars.add(Number(v['id'])); };
    l.on['PlayerLeft'] = (v) => { avatars.delete(Number(v['id'])); };
    await l.join('simpeer-world', { system: true, login: again });
    again = true;
  };
  let n = 0;
  const t0 = performance.now();
  const tick20 = (): void => {
    const l = link;
    if (!l || l.closed || !l.ready) return;
    n++;
    const t = n;
    for (const c of cells.values()) {
      if (!c.actors.length) continue;
      if (!c.packed) { // one buffer per tag set, packed when the grant or the sets change; a tick only moves x and yaw
        const bySet = new Map<number, ActorEntry[]>();
        c.actors.forEach((ref, k) => {
          const tags = c.refs[`c:${ref.index}:${ref.contentFile}`];
          const id = tags ? c.sets[[...tags].sort().join('+')] ?? 0 : 0;
          const e: ActorEntry = { ref, pose: { x: 0, y: c.y + 1500 + Math.floor(k / 6) * 900, z: 100, yaw: 0, pitch: 128, flags: 0, animVel: 64, counter: 0 } };
          const g = bySet.get(id);
          if (g) g.push(e); else bySet.set(id, [e]);
        });
        c.packed = [...bySet].map(([id, g]) => packEnvelope(MSG_ACTOR_MOVE_BATCH, 0, packActorMoveBatch(((id << 24) | c.epoch) >>> 0, g)));
      }
      for (const b of c.packed) {
        const out = Buffer.from(b);
        out.writeUInt32LE(++l.seq, 2);
        for (let off = 11, k = 0; off < out.length; off += 28, k++) { out.writeFloatLE(c.x + 1500 + (k % 6) * 900 + (t % 40) * 4, off + 8); out.writeUInt16LE((t * 97 + k * 991) & 0xffff, off + 20); }
        l.raw('ActorMoveBatch', out);
      }
    }
    const ids = [...avatars];
    if (ids.length) l.raw('AvatarMoveBatch', packEnvelope(MSG_AVATAR_MOVE_BATCH, ++l.seq, packAvatarMoveBatch(ids.slice(0, 250).map((id) => ({ id, lastInputSeq: t, pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 } })))));
    if (t % 5 === 0 && ids.length) { // bars at 4 Hz: whoever runs, and everyone every 3 s
      const entries = ids.filter((id) => id % 5 < 3 || (t / 5 + id) % 12 < 1).map((id) => ({ id, hp: { c: 50, b: 50, m: 50 }, mp: { c: 40, b: 50, m: 50 }, ft: { c: 100 + ((t + id) % 80), b: 200, m: 200 } }));
      if (entries.length) l.event('AvatarStatsBatch', { entries });
    }
    if (t % 5 === 1) for (const f of fights.values()) {
      const c = cells.get(f.cellKey);
      if (!c) continue;
      const ref = { __refnum: { index: f.ref, contentFile: 1 } };
      f.hp = Math.max(1, f.hp - 2);
      l.event('ActorStatsDynamic', { cellKey: f.cellKey, epoch: c.epoch, ref, hp: { c: f.hp, b: 80 }, mp: { c: 10, b: 10 }, ft: { c: 60, b: 90 } });
      if (t % 20 === 1) for (const by of f.hitters) l.event('ActorHitBy', { ref, cellKey: f.cellKey, by });
      if (performance.now() > f.until) {
        l.event('ActorDeath', { cellKey: f.cellKey, epoch: c.epoch, ref, killerPlayerId: l.id, deathNo: ++deathNo, killedRecordId: `${FOE_PREFIX}${f.ref}`, hitters: f.hitters });
        process.send!({ t: 'death', foe: `${FOE_PREFIX}${f.ref}` });
        fights.delete(f.ref);
      }
    }
    if (t % 5 === 2) for (const [k, f] of own) {
      const c = cells.get(f.cellKey);
      if (!c) { own.delete(k); continue; }
      if (!f.vphase || !f.until) continue;
      const at = { ref: { __refnum: f.ref }, cellKey: f.cellKey, epoch: c.epoch, vphase: f.vphase };
      f.hp = Math.max(1, f.hp - 1);
      l.event('ActorStatsDynamic', { ...at, hp: { c: f.hp, b: 80 }, mp: { c: 10, b: 10 }, ft: { c: 60, b: 90 } });
      if (performance.now() > f.until) { l.event('ActorDeath', { ...at, deathNo: 1, killedRecordId: `townsman_${f.ref.index}`, killerPlayerId: f.by, hitters: [f.by] }); own.delete(k); ownWhy['died'] = (ownWhy['died'] ?? 0) + 1; }
    }
    if (t % 100 === 50) for (const [ck, c] of cells) if (c.actors.length) l.event('ActorSnapshot', { cellKey: ck, epoch: c.epoch,
      actors: c.actors.map((r, k) => ({ ref: { __refnum: r }, x: c.x + 1500 + (k % 6) * 900 + (t % 40) * 4, y: c.y + 1500, z: 100, rotZ: 0, dead: false, hp: 40 })) });
  };
  let due = t0;
  setInterval(() => { const now = performance.now(); if (now < due) return; due = Math.max(due + 50, now - 100); tick20(); }, 5);
  process.on('message', (m: Record<string, unknown>) => {
    if (m['t'] === 'connect') void (async () => { for (let k = 0; ; k++) try { await connect(m['port'] as number); return; } catch (e) { if (k >= 10) throw e; await sleep(2000); } })().then( // the supervisor starts it again too
     () => process.send!({ t: 'peer-in' }), (e) => process.send!({ t: 'peer-in', error: String(e) }));
    if (m['t'] === 'fight') { // a bot attacks: the foe picks the first of them as its target
      const f = m['f'] as FightAsk & { hitters: number[]; ms: number };
      const c = cells.get(f.cellKey);
      if (!c || !link) return;
      const here = f.own ? people.filter((p) => p.cellKey === f.cellKey) : [];
      if (here.length) {
        const refKey = here[f.ref % here.length]!.refKey, [, i, n] = refKey.split(':').map(Number);
        const token = ++ownToken, ref = { index: i!, contentFile: n! };
        own.set(token, { by: f.hitters[0]!, ref, refKey, cellKey: f.cellKey, ms: f.ms, hp: 70 });
        ownMost = Math.max(ownMost, own.size);
        link.event('ActorForkRequest', { cellKey: f.cellKey, epoch: c.epoch, ref: { __refnum: ref }, recordId: `townsman_${i}`, playerId: f.hitters[0]!, hp: { c: 70, b: 80 }, token });
        return;
      }
      link.event('ActorAI', { cellKey: f.cellKey, epoch: c.epoch, ref: { __refnum: { index: f.ref, contentFile: 1 } }, combat: f.hitters[0]! });
      fights.set(f.ref, { ...f, until: performance.now() + f.ms, hp: 80, deathNo: 0 });
    }
    if (m['t'] === 'people') people = m['people'] as typeof people;
    if (m['t'] === 'count') { Object.assign(totals, newTotals()); for (const k of Object.keys(ownWhy)) delete ownWhy[k]; ownMost = own.size; }
    if (m['t'] === 'totals') process.send!({ t: 'totals', own: { ...ownWhy, atOnce: ownMost, open: own.size }, totals, closed: link?.closed ? [`the peer: ${link.closeInfo}`] : [], cells: cells.size, actors: [...cells.values()].reduce((a, c) => a + c.actors.length, 0),
      sets: [...cells.values()].reduce((a, c) => a + Object.keys(c.sets).length, 0) });
    if (m['t'] === 'exit') { link?.ws.terminate(); setTimeout(() => process.exit(0), 50); }
  });
  process.send!({ t: 'child-up' });
}

// ------------------------------------------------------------------ the players (one process per ~50)

const WORN: [number, string][] = [[0, 'iron_helmet'], [1, 'iron_cuirass'], [16, 'iron longsword']];
const DROP = 'misc_com_bottle_01', POTION = 'p_fortify_strength_s';
interface BotPlan { i: number; group: number; keys: readonly string[]; nth: number; total: number }

export class Player {
  link!: Link;
  name: string;
  rand: () => number;
  home: string;
  cellKey: string;
  x = 0; y = 0; hx = 0; hy = 0;
  inputSeq = 0;
  walking = true;
  busy = false; // in a trade, a talk or behind a door: one thing at a time
  party: Player[] = [];
  lead = false;
  gold = 5000;
  dropped = 0;
  quest = 0; stage = 0; moving = 0;
  nextAt: Record<string, number> = {};
  fights = 0;
  // The client's one-shot outbox (scripts/mp/outbox.lua): stamped, kept until acknowledged, said again after a reconnect.
  private oseq = 0;
  private unacked: { seq: number; name: string; body: Record<string, JsLike> }[] = [];
  ledger: Ledger;
  foe = ''; // whom this player fights right now
  trading = false;
  constructor(readonly plan: BotPlan, readonly world: Census, readonly prefix: string) {
    this.name = `${prefix}${plan.i}`;
    this.rand = rng(plan.i + 1);
    this.home = this.cellKey = plan.keys[plan.nth % plan.keys.length]!;
    this.place(this.home);
    this.ledger = new Ledger(this.name, this.gold);
  }
  get waiting(): number { return this.unacked.length; }
  get here(): boolean { return this.link.ready && !this.link.closed; }
  once(name: string, body: Record<string, JsLike>): void {
    const e = { seq: ++this.oseq, name, body };
    this.unacked.push(e);
    if (!this.link.closed && this.link.ready) this.link.event(name, { ...body, oseq: e.seq });
  }
  /** What the server says that concerns the ledger. */
  listen(): void {
    const l = this.link, on = l.on;
    on['json:Ack'] = (m) => { this.unacked = this.unacked.filter((e) => e.seq > Number(m['seq'])); };
    on['JournalEntry'] = (v) => { if (v['regress'] === true) this.ledger.takenBack(String(v['questId']), Number(v['index'])); else this.ledger.heardStage(String(v['questId']), Number(v['index'])); };
    on['AdminGive'] = (v) => { // the client puts it in the pack and says so
      if (String(v['recordId']) !== 'gold_001') return;
      const n = Number(v['count']);
      this.helped += n; this.gold += n; if (this.ledger.gold !== undefined) this.ledger.gold += n;
      this.once('PlayerItemAcquired', { id: 'gold_001', n });
      this.link.event('PlayerInventory', this.inventory());
    };
    on['GlobalVarUpdate'] = (v) => this.ledger.heardGlobal(String(v['name']), Number(v['value']));
    on['WorldKillCount'] = (v) => { if (!this.replaying) this.ledger.heardKill(String(v['refId']), Number(v['count'])); if (String(v['refId']).toLowerCase() === this.foe) { this.foe = ''; this.busy = false; } };
  }
  helped = 0; // gold the server paid for helping a friend's quest along (core/helperrewards.ts): not from anybody's purse
  replaying = false; // a login is given the whole tally
  /** Back after the connection was lost: log in, take the record, say again what was not acknowledged. */
  async rejoin(port: number, totals: Totals): Promise<void> {
    for (let n = 0; ; n++) { // the client tries again until it is in
      try {
        this.link = await Link.open(port, totals);
        this.replaying = true;
        this.listen();
        await this.link.join(this.name, { login: true, outbox: true });
        break;
      } catch (e) { if (n >= 40) throw e; await sleep(500 + this.rand() * 1500); }
    }
    const w = this.link.welcome!, seq = Number((w['flags'] as { oseq?: number }).oseq ?? 0);
    this.unacked = this.unacked.filter((e) => e.seq > seq);
    for (const e of this.unacked) this.link.event(e.name, { ...e.body, oseq: e.seq });
    if (this.trading) { this.gold = this.recordGold() ?? this.gold; this.ledger.gold = undefined; }
    this.busy = this.trading = false; this.foe = '';
    this.place(this.home); this.cellKey = this.home;
    this.goTo(this.home);
    setTimeout(() => { this.replaying = false; }, 3000);
  }
  recordGold(): number | undefined {
    const inv = (this.link.welcome!['playerRecord'] as { inventory?: { id: string; n: number }[] } | null)?.inventory;
    return inv?.filter((i) => i.id.toLowerCase() === 'gold_001').reduce((a, i) => a + i.n, 0);
  }
  /** Members of a party stand together; everyone else is spread over the middle of the cell. */
  place(ck: string): void {
    const e = /^(-?\d+),(-?\d+)$/.exec(ck);
    const g = Math.floor(this.plan.nth / 4), a = g * 2.399963, r = SPACING * Math.sqrt(g + 0.5);
    this.hx = (e ? Number(e[1]) * CELL + CELL / 2 : 0) + Math.min(r, 3400) * Math.cos(a) + (this.plan.nth % 4) * 60;
    this.hy = (e ? Number(e[2]) * CELL + CELL / 2 : 0) + Math.min(r, 3400) * Math.sin(a);
    this.x = this.hx; this.y = this.hy;
  }
  goTo(ck: string): void { this.cellKey = ck; this.place(ck); this.link.event('PlayerCellChange', { cellKey: ck, x: this.x, y: this.y, z: 100 }); }
  inventory(): JsLike {
    const items: { id: string; n: number }[] = [{ id: 'gold_001', n: this.gold }, ...WORN.map(([, id]) => ({ id, n: 1 })), { id: DROP, n: 5 - this.dropped }, { id: POTION, n: 9 }];
    const all = this.world.items, step = all.length % 5 === 0 ? 3 : 5;
    for (let k = 0; k < Math.min(PACK - 1, all.length); k++) items.push({ id: all[(this.plan.i * 7 + k * step) % all.length]!, n: 1 + (k % 3) });
    return { items } as unknown as JsLike;
  }
  seed(): void { // what a real client declares once its record has landed
    this.link.event('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', isMale: true, class: 'acrobat', name: this.name });
    this.link.event('ChargenComplete', {});
    this.link.event('PlayerInventory', this.inventory());
    this.link.event('PlayerEquipment', { slots: new Map<number, string>(WORN) as never });
    this.link.event('PlayerAttributes', { strength: 40, intelligence: 40, willpower: 40, agility: 40, speed: 40, endurance: 40, personality: 40, luck: 40 });
    this.link.event('PlayerSkills', { longblade: 30, block: 30, athletics: 30, sneak: 20, armorer: 20, mercantile: 20 });
    this.link.event('PlayerLevel', { level: 6 });
    this.goTo(this.home);
  }
  every(what: string, s: number, now: number, first = this.rand()): boolean {
    const at = this.nextAt[what];
    if (at === undefined) { this.nextAt[what] = now + first * s * 1000; return false; }
    if (now < at) return false;
    this.nextAt[what] = now + s * (0.7 + 0.6 * this.rand()) * 1000;
    return true;
  }
}

/** Units between one group of four and the next. 260: a town's players in one square of 30 m; 700: over the whole town. */
const SPACING = num('spacing', 260);

/** The mix: what a player does, and how often. Seconds between, per player (see docs/CAPACITY). */
const OWN_FIGHTS = num('own-fights', 0);
export const MIX = { walkFlip: 8, chat: 40, spells: 20, inventory: 15, progress: num('progress', 1), talk: num('talk', 45), hop: 60, fight: 60, trade: 150, item: 25, actives: 10 } as const;

async function runBots(): Promise<void> {
  const totals = newTotals();
  const world = census(str('tables'));
  const plans = JSON.parse(process.env['SWARM_BOTS']!) as BotPlan[];
  const prefix = str('prefix', 'Swarm');
  const players = plans.map((p) => new Player(p, world, prefix));
  const quiet = num('quiet-world', 0) === 1;
  let on = false, resting = false;
  const answers: { at: number; ms: number }[] = [];
  const own = monitorEventLoopDelay({ resolution: 20 }); own.enable(); // this process may be the slow one, not the server
  let ownCpu = process.cpuUsage(), ownAt = process.hrtime.bigint(), wire0 = 0;
  const wire = (): number => players.reduce((n, p) => n + ((p.link.ws as unknown as { _socket?: { bytesRead: number } })._socket?.bytesRead ?? 0), 0); // what came over the line, compressed or not
  let asking: NodeJS.Timeout | undefined;
  const tally: Record<string, number> = {};
  const count = (k: string): void => { tally[k] = (tally[k] ?? 0) + 1; };
  const talkRef = (p: Player): JsLike => ({ __refnum: world.actors(p.cellKey)[p.plan.i % world.actors(p.cellKey).length]! }) as unknown as JsLike;

  /** A conversation that moves a quest on; where a quest changes a thing in this very cell (a person
   *  gone, a door unlocked), that quest and that change, so the cell has worlds of its own to split. */
  const talk = async (p: Player): Promise<void> => {
    p.busy = true;
    try {
      const here = world.effects(p.cellKey), fx = here.length ? here[Math.floor(p.rand() * here.length)] : undefined;
      const ref = talkRef(p), cellKey = p.cellKey;
      p.link.event('DialogueLock', { ref, cellKey, want: true });
      const r = await p.link.next('DialogueLockResult', (v) => v['granted'] !== undefined, 8000);
      if (r?.['granted'] !== true) { count('talk_refused'); return; }
      await sleep(1500 + p.rand() * 2500);
      const q = world.quests[(p.plan.i * 13 + p.quest) % world.quests.length]!;
      if (fx) {
        const what = { ref: { __refnum: { index: fx.index, contentFile: fx.contentFile } }, cellKey, script: `@dialogue:${fx.id}` };
        p.ledger.write(fx.quest, fx.stage); p.once('JournalEntry', { questId: fx.quest, index: fx.stage });
        if (fx.op === 'disable') p.once('ObjectEnabled', { ...what, enabled: false });
        else p.once('ScriptEffect', { ...what, kind: fx.op, args: fx.op === 'lock' ? { level: 1 + (p.plan.i % 90) } : fx.op === 'unlock' ? { level: 0 } : {} });
        count('effects');
      } else {
        p.ledger.write(q.id, q.stages[p.stage]!); p.once('JournalEntry', { questId: q.id, index: q.stages[p.stage]! });
        if (++p.stage >= q.stages.length) { p.stage = 0; p.quest++; }
      }
      p.ledger.global(`${GLOBAL_PREFIX}${p.plan.i}`, p.quest * 100 + p.stage); p.once('GlobalVarUpdate', { name: `${GLOBAL_PREFIX}${p.plan.i}`, value: p.quest * 100 + p.stage });
      p.once('MemberVarUpdate', { ref, name: 'swarmtalk', value: p.stage, cellKey });
      p.link.event('DialogueLock', { ref, cellKey, want: false });
      count('talks');
    } finally { p.busy = false; }
  };
  const hop = async (p: Player): Promise<void> => { // in through a door and out again, or over a border and back
    p.busy = true;
    try {
      const doors = world.interiors(p.home);
      const e = /^(-?\d+),(-?\d+)$/.exec(p.home)!;
      const to = doors.length && p.rand() < 0.6 ? doors[Math.floor(p.rand() * doors.length)]! : `${Number(e[1]) + (p.rand() < 0.5 ? 1 : -1)},${e[2]!}`;
      p.goTo(to); count('hops');
      await sleep(3000 + p.rand() * 5000);
      if (world.effects(to).length) await talk(p); // the people of a town are mostly indoors
      p.busy = true; // the talk let go of them: a fight begun in the seconds before they leave lost its fighter at the door
      await sleep(3000);
      p.goTo(p.home); count('hops');
    } finally { p.busy = false; }
  };
  const fight = (p: Player): void => {
    if (p.rand() * 100 < OWN_FIGHTS) { // against somebody who lives there: a fight in this player's own world, alone (nothing for the ledger, which counts the bench's foes)
      const ms = 8000 + p.rand() * 6000, foe = p.foe = `own ${p.fights}`;
      process.send!({ t: 'fight', f: { bot: p.plan.i, name: p.name, cellKey: p.cellKey, ref: p.plan.i * 1000 + p.fights++, hitters: [p.link.id], ms, own: true } });
      p.busy = true;
      setTimeout(() => { if (p.foe === foe) { p.foe = ''; p.busy = false; } }, ms + 1000);
      count('own_fights');
      return;
    }
    const side = [p, ...p.party.filter((m) => m !== p && !m.busy && m.here && m.cellKey === p.cellKey)], hitters = side.map((m) => m.link.id);
    const ref = 5_000_000 + p.plan.i * 1000 + p.fights++;
    process.send!({ t: 'fight', f: { bot: p.plan.i, name: p.name, cellKey: p.cellKey, ref, hitters, ms: 8000 + p.rand() * 6000 } });
    // They stand and fight until it is dead (or the server that would say so is gone).
    for (const m of side) {
      const foe = m.foe = `${FOE_PREFIX}${ref}`;
      m.busy = true; m.ledger.fight(foe);
      setTimeout(() => { if (m.foe === foe) { m.foe = ''; m.busy = false; } }, 30_000);
    }
    count('fights');
  };
  const trade = async (a: Player, b: Player): Promise<void> => {
    a.busy = b.busy = a.trading = b.trading = true;
    try {
      a.link.event('TradeRequest', { name: b.name });
      if (!await b.link.next('TradeAsk', undefined, 5000)) { count('trade_refused'); return; }
      const open = Promise.all([a, b].map((x) => x.link.next('TradeState', undefined, 5000)));
      b.link.event('TradeAccept', { name: a.name });
      if (!(await open)[0]) { count('trade_refused'); return; }
      const applied = [a, b].map((x) => x.link.next('TradeApply', undefined, 15_000));
      a.link.event('TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 10 }]) });
      b.link.event('TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 7 }]) });
      await sleep(600);
      for (let k = 0; k < 2; k++) { a.link.event('TradeConfirm', {}); await sleep(250); b.link.event('TradeConfirm', {}); await sleep(250); }
      const got = await Promise.all(applied);
      [a, b].forEach((x, k) => { if (got[k]) { x.gold += k === 0 ? -3 : 3; if (x.ledger.gold !== undefined) x.ledger.gold = x.gold; x.link.event('TradeApplied', { id: got[k]!['id'] as number, short: [] }); } });
      count(got[0] && got[1] ? 'trades' : 'trade_incomplete');
      if (!(got[0] && got[1])) for (const x of [a, b]) x.link.event('TradeCancel', {});
    } finally { a.busy = b.busy = a.trading = b.trading = false; }
  };

  const act = (p: Player, now: number): void => { // the slow half, twice a second per player
    if (p.every('walk', MIX.walkFlip, now)) p.walking = p.rand() < 0.6;
    // In a fight the wear of a weapon and of armour changes with the blows, and the page looks every 2 s.
    if (p.every('inventory', MIX.inventory, now) || (p.foe && p.every('wear', 2, now))) p.link.event('PlayerInventory', p.inventory());
    if ((p.walking || p.foe) && p.every('progress', MIX.progress, now)) p.link.event('PlayerLevel', { level: 6, progress: Math.floor(p.rand() * 9), skillProgress: { [p.foe ? 'longblade' : 'athletics']: Math.floor(p.rand() * 999) / 1000 } });
    if (quiet || resting) return;
    if (p.every('chat', MIX.chat, now)) p.link.event('ChatSend', { text: `line ${Math.floor(now)} from ${p.name}, the quick brown guar` });
    if (p.every('spells', MIX.spells, now)) p.link.event('PlayerActiveSpells', { add: [{ key: `k${Math.floor(now / 1000) % 50}`, id: POTION, effects: [0] }], remove: [] });
    if (p.every('actives', MIX.actives, now)) p.link.event('PlayerActivesSave', { list: [{ id: POTION, effects: [0], elapsed: Math.floor(p.rand() * 30) }] });
    if (PAGES > 0 && p.every('page', 1, now)) {
      p.moving++;
      for (let k = 0; k < PAGES; k++) p.once('MemberVarUpdate', { ref: talkRef(p), name: `moving${k}`, value: p.moving, cellKey: p.cellKey });
      count('page_locals');
    }
    if (p.busy) return;
    if (p.every('talk', MIX.talk, now)) { void talk(p); return; }
    if (p.every('hop', MIX.hop, now)) { void hop(p); return; }
    if (p.every('fight', MIX.fight, now)) { fight(p); return; } // a trade in the same tick ended the fight's 'busy', and the fighter walked off
    if (p.party.length && p.every('trade', MIX.trade, now)) { const b = p.party.find((m) => m !== p && !m.busy && m.here && m.cellKey === p.cellKey); if (b) void trade(p, b); }
    if (p.every('item', MIX.item, now)) {
      const tempId = Math.floor(now) % 1_000_000 * 10 + 1, ck = p.cellKey;
      p.link.event('ObjectSpawnRequest', { tempId, recordId: DROP, cellKey: ck, x: p.x, y: p.y, z: 100, rotZ: 0, count: 1 });
      void p.link.next('ObjectSpawnAck', (v) => v['tempId'] === tempId, 5000).then((v) => { if (v?.['netId']) { p.link.event('ObjectTakeRequest', { opId: tempId, net: v['netId'] as number, cellKey: ck }); count('items'); } });
    }
  };

  let step = 0;
  const frame = (p: Player): void => { // 30 Hz: the input always, the pose every other frame while walking
    if (!p.here) return;
    const s = ++p.inputSeq;
    p.link.raw('PlayerInput', packEnvelope(MSG_PLAYER_INPUT, ++p.link.seq, packInput({ seq: s, move: p.walking ? 1 : 0, side: 0, yaw: (s * 200) & 0xffff, pitch: 128, flags: (p.walking ? 1 : 0) | (p.foe ? 16 : 0) })));
    if (p.walking && s % 2 === 0) {
      const a = s / 60;
      p.x = p.hx + Math.cos(a) * 200; p.y = p.hy + Math.sin(a) * 200;
      p.link.raw('PlayerMove', packEnvelope(MSG_PLAYER_MOVE, ++p.link.seq, packMove({ x: p.x, y: p.y, z: 100, yaw: (s * 200) & 0xffff, pitch: 128, flags: 1, animVel: 128, counter: 0 })));
    }
    if ((s + p.plan.i) % 15 === 0) act(p, performance.now());
  };
  // Six slots of 5.55 ms: the players of one process do not all speak in the same millisecond.
  const t0 = performance.now();
  setInterval(() => {
    if (!on) { step = Math.floor((performance.now() - t0) / (1000 / 180)); return; }
    const want = Math.floor((performance.now() - t0) / (1000 / 180));
    if (want - step > 36) step = want - 36; // a starved process does not burst more than 0.2 s
    for (; step < want; step++) for (let k = step % 6; k < players.length; k += 6) frame(players[k]!);
  }, 3);

  process.on('message', (m: Record<string, unknown>) => { void (async () => {
    if (m['t'] === 'join') {
      const port = m['port'] as number;
      for (let s = 0; s < players.length; s += 6) await Promise.all(players.slice(s, s + 6).map(async (p) => {
        p.link = await Link.open(port, totals);
        p.listen();
        await p.link.join(p.name, { outbox: true });
        p.seed();
      }));
      process.send!({ t: 'joined' });
    }
    if (m['t'] === 'past') for (const p of players) { const d = (m['docs'] as Record<string, { journal: Record<string, number>; log: { q: string; i: number }[] }>)[p.name]; if (d) p.ledger.start(d.journal, d.log); }
    if (m['t'] === 'rejoin') { // everybody at once, as after a restart; the client waits 0 to 2 s before it tries
      const t = performance.now(), took: number[] = [];
      await Promise.all(players.map(async (p) => { await sleep(p.rand() * 2000); await p.rejoin(m['port'] as number, totals); took.push(performance.now() - t); }));
      process.send!({ t: 'rejoined', took });
    }
    if (m['t'] === 'rest') { // no new deeds; what is under way is finished and acknowledged
      resting = true;
      for (let n = 0; n < 240 && players.some((p) => p.busy || p.waiting > 0); n++) await sleep(250);
      process.send!({ t: 'resting', waiting: players.filter((p) => p.waiting > 0).map((p) => `${p.name}: ${p.waiting}`), busy: players.filter((p) => p.busy).length });
    }
    if (m['t'] === 'verify') { // one more login each: what does the server hold?
      on = false;
      for (const p of players) p.link.ws.close();
      await sleep(2000);
      const deaths = new Set(m['deaths'] as string[]), late = new Set(m['late'] as string[]);
      const faults: string[] = [];
      let gold = 0, kills = 0, stages = 0;
      const helped = players.reduce((n, p) => n + p.helped, 0);
      for (let s = 0; s < players.length; s += 8) await Promise.all(players.slice(s, s + 8).map(async (p) => {
        const l = await Link.open(m['port'] as number, totals);
        const held: Held = { journal: {}, log: [], globals: {}, kills: {}, gold: undefined };
        const js = l.next('JournalSync');
        l.on['GlobalVarSync'] = (v) => { held.globals = (v['globals'] ?? {}) as Record<string, number>; };
        l.on['WorldKillCount'] = (v) => { held.kills[String(v['refId'])] = Number(v['count']); };
        await l.join(p.name, { login: true, outbox: true });
        const j = await js;
        await sleep(1500);
        held.journal = (j?.['quests'] ?? {}) as Record<string, number>;
        held.log = (j?.['journalLog'] ?? []) as { q: string; i: number }[];
        p.link = l;
        held.gold = p.recordGold();
        gold += held.gold ?? 0; stages += Object.keys(held.journal).length; kills += Object.keys(held.kills).filter((k) => k.startsWith(FOE_PREFIX)).length;
        faults.push(...p.ledger.check(held, deaths, late));
      }));
      process.send!({ t: 'verified', faults, gold, helped, stages, kills });
    }
    if (m['t'] === 'parties') { // two of five groups of four play together
      let made = 0;
      for (let s = 0; s + 3 < players.length; s++) {
        const p = players[s]!;
        if (p.plan.nth % 4 !== 0 || Math.floor(p.plan.nth / 4) % 5 >= 2) continue;
        const mates = players.filter((q) => q.home === p.home && q.plan.group === p.plan.group && Math.floor(q.plan.nth / 4) === Math.floor(p.plan.nth / 4));
        if (mates.length < 2) continue;
        p.lead = true;
        for (const q of mates) {
          q.party = mates; q.ledger.mates = mates.filter((x) => x !== q).map((x) => x.ledger);
          if (q === p) continue;
          const asked = q.link.next('PartyInviteReceived', undefined, 5000);
          p.link.event('PartyInvite', { name: q.name });
          const v = await asked;
          if (v) { q.link.event('PartyAccept', { acct: String(v['fromAcct']) }); made++; }
        }
      }
      process.send!({ t: 'partied', made });
    }
    if (m['t'] === 'go') { on = true; process.send!({ t: 'going' }); }
    if (m['t'] === 'count' && !asking) { // how long the server takes to answer, twice a second, as one player per process feels it (ws hangs up at 60 unanswered pings: 30 s)
      const ws = players[0]!.link.ws;
      ws.on('pong', (d: Buffer) => { const a = answers[Number(d.toString())]; if (a) a.ms = Date.now() - a.at; });
      asking = setInterval(() => { if (ws.readyState === ws.OPEN) ws.ping(String(answers.push({ at: Date.now(), ms: -1 }) - 1)); }, 500);
    }
    if (m['t'] === 'count') { wire0 = wire(); own.reset(); ownCpu = process.cpuUsage(); ownAt = process.hrtime.bigint(); answers.length = 0; Object.assign(totals, newTotals()); for (const k of Object.keys(tally)) delete tally[k]; }
    if (m['t'] === 'totals') process.send!({ t: 'totals', totals, tally, wire: wire() - wire0, lag95: own.percentile(95) / 1e6, busy: ((u) => (u.user + u.system) * 1000 / Number(process.hrtime.bigint() - ownAt))(process.cpuUsage(ownCpu)), answers: answers.map((a) => ({ at: a.at - answers[0]!.at, ms: a.ms < 0 ? Date.now() - a.at : a.ms })), alive: players.filter((p) => !p.link.closed).length,
      closed: players.filter((p) => p.link.closed).slice(0, 5).map((p) => `${p.name}: ${p.link.closeInfo}`) });
    if (m['t'] === 'exit') { on = false; for (const p of players) p.link.ws.terminate(); setTimeout(() => process.exit(0), 50); }
  })().catch((e) => { console.error('[swarm bots]', e); process.exit(1); }); });
  process.send!({ t: 'child-up' });
}

// ------------------------------------------------------------------ the parent

/** Every process of a run is charged to one memory cgroup (ci/capped.sh, and the slice that all test
 *  runs share). When that is full the KERNEL throttles its sockets: receive windows close for seconds and
 *  the server sees peers and players that do not read. Such a run measures the machine, not the server:
 *  it says so and fails. */
export function socketsThrottled(): number {
  try {
    let dir = '/sys/fs/cgroup' + /^0::(.*)$/m.exec(readFileSync('/proc/self/cgroup', 'utf8'))![1]!, n = 0;
    for (; dir.length > '/sys/fs/cgroup'.length; dir = dirname(dir)) {
      try { n = Math.max(n, Number(/^sock_throttled (\d+)$/m.exec(readFileSync(join(dir, 'memory.events'), 'utf8'))?.[1] ?? 0)); } catch { /* not a memory cgroup */ }
    }
    return n;
  } catch { return 0; }
}

export interface Child { p: ChildProcess; ask: (m: Record<string, unknown>, reply: string, ms?: number) => Promise<Record<string, unknown>> }
export function child(p: ChildProcess): Child {
  return { p, ask: (m, reply, ms = 180_000) => new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error(`no ${reply} within ${ms} ms`)), ms);
    const onExit = (c: number | null): void => { clearTimeout(t); rej(new Error(`a child exited (${c}) before ${reply}`)); };
    const on = (r: Record<string, unknown>): void => { if (r['t'] === reply) { clearTimeout(t); p.off('message', on); p.off('exit', onExit); res(r); } };
    p.on('message', on); p.once('exit', onExit);
    if (m['t'] !== '') p.send(m);
  }) };
}

/** Bundles swarm-host.ts against `root` (a server/ directory) and starts it. */
export async function startHost(o: { root: string; work: string; dataDir: string; port: number; tables: string; override: Record<string, unknown> }): Promise<{ host: Child; port: number; pid: number }> {
  const out = join(o.work, 'dist/host.mjs'); // beside config.default.toml, as the image lays it out
  if (!existsSync(out)) await build({ bundle: true, platform: 'node', target: 'node22', format: 'esm', external: ['@node-rs/argon2', 'bufferutil', 'utf-8-validate'], outfile: out, logLevel: 'error',
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);"
      + ` { const __name = (f) => f; (${slowClock.toString()})(${SLOW}); }` }, nodePaths: [resolve(HERE, '../node_modules')],
    // storymix.ts is this bench's own as well (an older tree has none); what it imports of src/ is the measured tree's.
    plugins: [{ name: 'mine', setup: (b) => { b.onResolve({ filter: /^\.\/storymix$/ }, () => ({ path: 'storymix', namespace: 'mine' }));
      b.onLoad({ filter: /.*/, namespace: 'mine' }, () => ({ contents: readFileSync(join(HERE, 'storymix.ts'), 'utf8'), resolveDir: join(o.root, 'bots'), loader: 'ts' })); } }],
    stdin: { contents: readFileSync(join(HERE, 'swarm-host.ts'), 'utf8'), resolveDir: join(o.root, 'bots'), sourcefile: 'swarm-host.ts', loader: 'ts' } });
  if (!existsSync(join(o.work, 'node_modules'))) symlinkSync(realpathSync(resolve(HERE, '../node_modules')), join(o.work, 'node_modules')); // the external addon
  copyFileSync(join(o.root, 'config.default.toml'), join(o.work, 'config.default.toml'));
  const p = fork(out, [], { execArgv: ['--expose-gc'], stdio: ['ignore', 'pipe', 'pipe', 'ipc'], cwd: o.root,
    env: { ...process.env, LOG_LEVEL: process.env['LOG_LEVEL'] ?? 'warn', OMW_NO_PROBATION: '1', ...(o.tables ? { OMW_PHASE_TABLES: resolve(o.tables) } : {}),
      SWARM_HOST: JSON.stringify({ dataDir: o.dataDir, port: o.port, password: PEER_PASS, override: o.override }) } });
  const log = join(o.work, 'server.log');
  for (const s of [p.stdout, p.stderr]) s?.on('data', (d: Buffer) => { appendFileSync(log, d); if (process.env['SWARM_LOG']) appendFileSync(process.env['SWARM_LOG'], d); });
  const host = child(p);
  const up = await host.ask({ t: '' }, 'up', 60_000).catch((e) => { throw new Error(`${String(e)}\n${existsSync(log) ? readFileSync(log, 'utf8').slice(-2000) : ''}`); });
  return { host, port: up['port'] as number, pid: up['pid'] as number };
}

/** A line a minute: memory after a collection, and what waits in the server. */
async function playOn(host: Child, minutes: number): Promise<void> {
  const heap: number[] = [];
  for (let m = 1; m <= minutes; m++) {
    await sleep(60_000);
    const g = await host.ask({ t: 'gc' }, 'gc'), mem = g['mem'] as NodeJS.MemoryUsage;
    heap.push(mem.heapUsed / 1e6);
    console.log(`  minute ${m}: heap ${(mem.heapUsed / 1e6).toFixed(1)} MB, rss ${(mem.rss / 1e6).toFixed(0)} MB, external ${(mem.external / 1e6).toFixed(1)} MB; ${JSON.stringify(g['queues'])}; ${String(g['humans'])} players`);
  }
  const third = Math.max(1, Math.floor(heap.length / 3)), mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
  console.log(`  heap           ${mean(heap.slice(third, 2 * third) .concat(heap.length < 3 ? heap : [])).toFixed(1)} MB in the middle third, ${mean(heap.slice(-third)).toFixed(1)} MB in the last`);
}

interface Check { host: Child; peer: Child; kids: Child[]; deaths: { foe: string; at: number }[]; port: number; cell: string; restart: () => Promise<Child>; bots: number; throttled: number }
/** Is anything lost, doubled or given to a stranger; does one that does not read slow the others; does a crash settle? */
async function soundness(o: Check): Promise<Child> {
  const quant = (a: number[], q: number): number => { const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? NaN); };
  // Two who talk to each other in the crowd: how long does a line take?
  const totals = newTotals();
  const guest = async (name: string): Promise<Link> => { const l = await Link.open(o.port, totals); await l.join(name); const p = new Player({ i: 900, group: 0, keys: [o.cell], nth: 0, total: 1 }, { items: ['x'] } as unknown as Census, name); p.link = l; p.seed(); return l; };
  const [a, b, slow] = [await guest('SwarmTalker'), await guest('SwarmHearer'), await guest('SwarmSleeper')];
  let said = 0;
  const talkFor = async (seconds: number): Promise<number[]> => {
    const took: number[] = [];
    for (let s = 0; s < seconds; s += 2) {
      const text = `probe ${++said}`, t = performance.now();
      const heard = b.next('ChatMessage', (v) => String(v['text']).includes(text), 20_000).then((v) => { took.push(v ? performance.now() - t : 20_000); });
      a.event('ChatSend', { text });
      await Promise.all([heard, sleep(2000)]);
    }
    return took;
  };
  await sleep(3000);
  const probe = num('probe', 20); const before = await talkFor(probe);
  await o.host.ask({ t: 'gc' }, 'gc');
  (slow.ws as unknown as { _socket: { pause(): void } })._socket.pause();
  const during = await talkFor(probe * 3);
  const q = (await o.host.ask({ t: 'gc' }, 'gc'))['queues'] as Record<string, number>;
  console.log(`  a sleeper      one player stops reading for ${probe * 3} s: a line of chat took p50 ${quant(before, 0.5)} p95 ${quant(before, 0.95)} ms before, p50 ${quant(during, 0.5)} p95 ${quant(during, 0.95)} ms meanwhile; ${JSON.stringify(q)}`);
  for (const l of [a, b, slow]) l.ws.terminate();

  // A crash in the middle of everything.
  // What it was told more than 2.5 s before must be on disk (1.5 s, plus the way there), unless it was late itself.
  await o.host.ask({ t: 'mark' }, 'mark');
  await sleep(8000);
  const pause = (await o.host.ask({ t: 'unmark' }, 'unmark'))['max'] as number;
  const at = Date.now();
  o.host.p.kill('SIGKILL');
  await new Promise<void>((r) => { if (o.host.p.exitCode !== null || o.host.p.signalCode !== null) r(); else o.host.p.once('exit', () => r()); });
  const t0 = performance.now();
  const host = await o.restart();
  const up = performance.now() - t0;
  const p = await o.peer.ask({ t: 'connect', port: o.port }, 'peer-in');
  if (p['error']) throw new Error(String(p['error']));
  const peerBack = Date.now();
  await host.ask({ t: 'mark' }, 'mark');
  const back = (await Promise.all(o.kids.map((k) => k.ask({ t: 'rejoin', port: o.port }, 'rejoined', 600_000)))).flatMap((r) => r['took'] as number[]);
  const z = await host.ask({ t: 'unmark' }, 'unmark');
  console.log(`  a crash        killed mid-play; up again after ${Math.round(up)} ms, all ${back.length} players back p50 ${quant(back, 0.5)} max ${quant(back, 1)} ms after that; the loop's longest pause ${(z['max'] as number).toFixed(0)} ms`);
  await host.ask({ t: 'mark' }, 'mark');
  await sleep(20_000);
  const y = await host.ask({ t: 'unmark' }, 'unmark'), g = await host.ask({ t: 'gc' }, 'gc');
  console.log(`  20 s later     loop p50 ${(y['p50'] as number).toFixed(1)} p99 ${(y['p99'] as number).toFixed(1)} ms; ${JSON.stringify(g['queues'])}; ${String(g['humans'])} players`);

  const rest = await Promise.all(o.kids.map((k) => k.ask({ t: 'rest' }, 'resting', 300_000)));
  const waiting = rest.flatMap((r) => r['waiting'] as string[]);
  await sleep(3000);
  // A death told just before the crash may be gone with it ([persist] progressFlushMs, 1.5 s), body and credit (killcrash.test.ts);
  // one the stand-in peer told between the kill and its own return reached nobody.
  const late = o.deaths.filter((d) => d.at > at - 2500 && d.at < peerBack).map((d) => d.foe);
  const seen = await Promise.all(o.kids.map((k) => k.ask({ t: 'verify', port: o.port, deaths: o.deaths.map((d) => d.foe), late }, 'verified', 600_000)));
  const faults = [...waiting.map((w) => `UNACKNOWLEDGED ${w}`), ...seen.flatMap((r) => r['faults'] as string[])];
  const sum = (k: string): number => seen.reduce((n, r) => n + (r[k] as number), 0);
  const gold = sum('gold'), helped = sum('helped');
  if (gold !== o.bots * 5000 + helped) faults.push(`GOLD in all: ${gold}, there were ${o.bots * 5000} and ${helped} for helpers`);
  console.log(`  read back      ${o.bots} characters: ${sum('stages')} journal stages, ${sum('kills')} kill credits of ${o.deaths.length} deaths (${late.length} from 2.5 s before the crash until the peer was back), ${gold} gold (${helped} of it for helpers): ${faults.length === 0 ? 'nothing lost, doubled or given to a stranger' : `${faults.length} FAULTS`}`);
  const when = new Map(o.deaths.map((d) => [d.foe, ((d.at - at) / 1000).toFixed(1)]));
  for (const f of faults.slice(0, 40)) { const foe = /swarm_foe_\d+/.exec(f)?.[0]; console.log(`    ${f}${foe ? `; it died ${when.get(foe) ?? '?'} s from the crash` : ''}`); }
  const thr = socketsThrottled() - o.throttled;
  if (thr > 0 || pause > 1500) { console.log(`  NOT A RESULT   ${thr > 0 ? `the kernel throttled the sockets ${thr} times` : `the server stood still for ${pause.toFixed(0)} ms just before the crash`}: the machine was too busy, run it again`); process.exitCode = 3; }
  else if (faults.length) process.exitCode = 1;
  return host;
}

async function main(): Promise<void> {
  const bots = num('bots', 100), seconds = num('seconds', 30), warmup = num('warmup', 20);
  const root = resolve(str('root', join(HERE, '..')));
  const tables = str('tables');
  const mix = has('story') ? MIXES[str('story')] : undefined;
  if (has('story') && (!mix || !tables || !has('plans'))) throw new Error(`--story needs --tables, --plans and one of ${Object.keys(MIXES).join(', ')}`);
  const place = str('place', 'towns');
  const groups = place === 'world' ? worldGroups(bots, exteriorsWithPeople(tables)) : parseGroups(placement(place, bots));
  const spec = place === 'world' ? groups.map((g) => `${g.name}:${g.count}`).join(',') : placement(place, bots);
  const work = mkdtempSync(join(tmpdir(), 'omw-swarm-'));
  const dataDir = join(work, 'data');
  const children: ChildProcess[] = [];
  const throttled = socketsThrottled();
  try {
    mkdirSync(dataDir);
    const base = resolve(HERE, '../../deploy/config.playtest.example.toml');
    const profile = PROFILES[bots > 100 ? 'scale200' : 'scale100'];
    writeFileSync(join(dataDir, 'config.toml'), soakConfig(existsSync(base) ? readFileSync(base, 'utf8') : null, { token: 'swarm', overrides: profile?.overrides, ...(has('classes') ? { scriptClasses: num('classes', 1) === 1 } : {}) }).toml);
    const hostOpts = { root, work, dataDir, tables, override: { server: { password: PEER_PASS, maxPlayers: 256 }, // The valve is off: it would queue the spread fleet behind one peer's 72 cells, and what one Node
      // process carries is the question here (with a cluster there are cells for all of them).
      ...(has('crowdwrite') ? { limits: { crowdWriteMs: num('crowdwrite', 16) } } : {}),
      simPeer: { binary: process.execPath, admitHeldCellsPerPeer: 100_000, admitMinSimReal: 0 } } };
    const { host, port, pid } = await startHost({ ...hostOpts, port: 0 });
    children.push(host.p);
    const deaths: { foe: string; at: number }[] = [];
    const kid = (mode: string, env: Record<string, string> = {}): ChildProcess => {
      const p = fork(fileURLToPath(import.meta.url), [...process.argv.slice(2), mode], { env: { ...process.env, ...env }, execArgv: ['--import', 'tsx'] });
      children.push(p); return p;
    };
    const peer = has('no-peer') ? undefined : child(kid('--peer-child'));
    if (peer) { await peer.ask({ t: '' }, 'child-up'); const r = await peer.ask({ t: 'connect', port }, 'peer-in'); if (r['error']) throw new Error(String(r['error'])); }
    peer?.p.on('message', (m: { t: string; foe: string }) => { if (m.t === 'death') deaths.push({ foe: m.foe, at: Date.now() }); }); // this process's clock: each slowed one started at its own time
    const seat = assignGroups(groups);
    const plans: BotPlan[] = seat.map((s, i) => ({ i, group: s.group, keys: groups[s.group]!.keys, nth: s.groupIndex, total: groups[s.group]!.count }));
    // Whole groups of four stay in one process (a party and a trade are played by one).
    plans.sort((a, b) => a.group - b.group || a.nth - b.nth);
    const per = num('bots-per-process', 48);
    const kids: Child[] = [];
    for (let s = 0; s < plans.length; s += per) kids.push(child(kid('--bots-child', { SWARM_BOTS: JSON.stringify(plans.slice(s, s + per)) })));
    for (const k of kids) k.p.on('message', (m: Record<string, unknown>) => { if (m['t'] === 'fight') peer?.p.send(m as never); });
    await Promise.all(kids.map((k) => k.ask({ t: '' }, 'child-up')));
    await Promise.all(kids.map((k) => k.ask({ t: 'join', port }, 'joined')));
    if (peer) { const r = await peer.ask({ t: 'totals' }, 'totals'); const t = r['totals'] as Totals;
      console.log(`JOINED ${bots}: the peer got ${t.outFrames} frames, ${Math.round(t.outBytes / 1024)} KiB: ${Object.entries(t.bytes).sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k, v]) => `${k}=${Math.round(v / 1024)}`).join(' ')} ${String((r['closed'] as string[])[0] ?? '')}`); }
    if (tables && num('age', 1) === 1) { const r = await host.ask({ t: 'age', file: resolve(tables, 'phase-quests.json'), spells: num('spells', 0),
      ...(has('story') ? { story: { plans: resolve(str('plans')), tables: resolve(tables), cells: [...new Set(groups.flatMap((g) => g.keys))], shares: { ...mix!, killers: num('killers', 0), victims: num('victims', 3) } } } : {}) }, 'age');
      if (r['stories']) console.log(`STORIES ${str('story')}: ${JSON.stringify(r['stories'])}`);
      peer?.p.send({ t: 'people', people: r['people'] ?? [] } as never);
      for (const k of kids) k.p.send({ t: 'past', docs: r['docs'] } as never); }
    const parties = num('quiet-world', 0) === 1 ? [] : await Promise.all(kids.map((k) => k.ask({ t: 'parties' }, 'partied')));
    await Promise.all(kids.map((k) => k.ask({ t: 'go' }, 'going')));
    await sleep(warmup * 1000);

    for (const k of [...kids, ...(peer ? [peer] : [])]) k.p.send({ t: 'count' });
    const a = await host.ask({ t: 'mark', ...(has('prof') ? { file: resolve(str('prof')) } : {}) }, 'mark');
    const freeze = num('freeze', 0);
    const web: number[] = []; // the same question from this idle process over HTTP: only the server can be slow here
    const askWeb = setInterval(() => { const at = performance.now(), i = web.push(-at) - 1; fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.arrayBuffer()).then(() => { web[i] = performance.now() - at; }, () => undefined); }, 250);
    if (freeze > 0) { // the server does nothing for so long, a third into the window
      await sleep(seconds * 333); process.kill(pid, 'SIGSTOP'); await sleep(freeze * 1000); process.kill(pid, 'SIGCONT'); await sleep(Math.max(0, seconds * 667 - freeze * 1000));
    } else await sleep(seconds * 1000);
    const z = await host.ask({ t: 'unmark', ...(has('prof') ? { file: resolve(str('prof')) } : {}) }, 'unmark');
    clearInterval(askWeb);
    const webMs = web.map((v) => (v < 0 ? performance.now() + v : v)).sort((x, y) => x - y), webAt = (q: number): string => (webMs[Math.min(webMs.length - 1, Math.floor(q * webMs.length))] ?? NaN).toFixed(0);
    const got = await Promise.all(kids.map((k) => k.ask({ t: 'totals' }, 'totals')));
    const pt = peer ? await peer.ask({ t: 'totals' }, 'totals') : undefined;

    const wall = ((z['wall'] as number) - (a['wall'] as number)) / 1000;
    const all = newTotals();
    const add = (into: Record<string, number>, from: Record<string, number>): void => { for (const [k, v] of Object.entries(from)) into[k] = (into[k] ?? 0) + v; };
    const tally: Record<string, number> = {};
    for (const r of [...got, ...(pt ? [pt] : [])]) {
      const t = r['totals'] as Totals;
      all.inFrames += t.inFrames; all.outFrames += t.outFrames; all.outBytes += t.outBytes;
      add(all.sent, t.sent); add(all.events, t.events); add(all.binary, t.binary); add(tally, (r['tally'] ?? {}) as Record<string, number>);
    }
    const alive = got.reduce((s, r) => s + (r['alive'] as number), 0);
    const probed = z['probedMs'] as number, probeUs = z['probeUs'] as number;
    const cpu = ((z['cpuMs'] as number) - (a['cpuMs'] as number) - probed) / wall, thread = ((z['threadMs'] as number) - (a['threadMs'] as number) - probed) / wall;
    const msgs = (all.inFrames + all.outFrames) / wall;
    const top = (o: Record<string, number>, n: number): string => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `${k}=${(v / wall).toFixed(v / wall < 10 ? 1 : 0)}`).join(' ');
    const classes = /^scriptClasses = true$/m.test(readFileSync(join(dataDir, 'config.toml'), 'utf8')) && existsSync(join(resolve(tables || '.'), 'script-classes.json'));
    const ans = got.flatMap((r) => r['answers'] as { at: number; ms: number }[]), byMs = ans.map((a) => a.ms).sort((x, y) => x - y);
    const slowOnes = ans.filter((a) => a.ms > 500), pct = (q: number): number => byMs[Math.min(byMs.length - 1, Math.floor(q * byMs.length))] ?? NaN;
    const early = ans.filter((a) => a.at < seconds * 333).map((a) => a.ms), late = ans.filter((a) => a.at > seconds * 667).map((a) => a.ms), mean = (l: number[]): string => (l.reduce((x, y) => x + y, 0) / Math.max(1, l.length)).toFixed(0);
    const row = { bots, pages: PAGES, scriptClasses: classes, place: str('place', 'towns'), alive, wall: +wall.toFixed(1), cpuMsPerS: +cpu.toFixed(1), threadMsPerS: +thread.toFixed(1), msPerBotS: +(thread / bots).toFixed(3), probeUs: Math.round(probeUs), threadPerProbe: +(thread / probeUs).toFixed(4),
      usPerMsg: +((thread * 1000) / msgs).toFixed(2), inPerS: Math.round(all.inFrames / wall), outPerS: Math.round(all.outFrames / wall), kibOutPerS: Math.round(all.outBytes / wall / 1024),
      loopP50: +(z['p50'] as number).toFixed(1), loopP99: +(z['p99'] as number).toFixed(1), rssMb: Math.round((z['mem'] as NodeJS.MemoryUsage).rss / 1e6), heapMb: Math.round((z['mem'] as NodeJS.MemoryUsage).heapUsed / 1e6),
      answerP95: pct(0.95), answerMax: byMs.at(-1), cells: pt?.['cells'], actors: pt?.['actors'], sets: pt?.['sets'], story: has('story') ? str('story') : 'none', phases: z['phases'], ownFights: pt?.['own'], tally };
    console.log(`SWARM bots=${bots} alive=${alive} place=${spec} pid=${pid} window=${wall.toFixed(1)}s parties=${parties.reduce((s, r) => s + (r['made'] as number), 0)} joins, cells=${String(pt?.['cells'])} actors=${String(pt?.['actors'])} tag sets=${String(pt?.['sets'])}`);
    { const ph = z['phases'] as Record<string, number>; // the crowd says nothing about people at different points of the story when nearly nobody has a world of their own
      console.log(`  own worlds     at most ${ph['wantedPerCell']} asked for in one cell, ${ph['heldPerCell']} held there, ${ph['heldInAll']} in all; ${ph['refused']} refused in the window (${ph['refusedSinceStart']} since the start), at most ${ph['without']} players without${ph['wantedPerCell']! < 5 ? ': HARDLY ANY, this run says nothing about a town full of different stories' : ''}`); }
    if (OWN_FIGHTS) console.log(`  own fights     ${JSON.stringify(pt?.['own'])} (what the server answered to a blow at somebody who lives there)`);
    console.log(`  server cpu     ${cpu.toFixed(0)} ms/s, main thread ${thread.toFixed(0)} ms/s = ${(thread / 10).toFixed(1)} % of a core; ${(thread / bots).toFixed(2)} ms per bot-second, ${((thread * 1000) / msgs).toFixed(1)} us per message; the fixed probe took ${probeUs.toFixed(0)} us, so ${(thread * 1000 / probeUs).toFixed(0)} probes a second`);
    console.log(`  loop           p50 ${row.loopP50} ms p95 ${(z['p95'] as number).toFixed(1)} ms p99 ${row.loopP99} ms max ${(z['max'] as number).toFixed(0)} ms; rss ${row.rssMb} MB heap ${row.heapMb} MB`);
    console.log(`  answers        p50 ${pct(0.5)} ms p95 ${pct(0.95)} ms max ${byMs.at(-1)} ms of game time, ${ans.length} asked; first third ${mean(early)} ms, last third ${mean(late)} ms on average; `
      + (slowOnes.length ? `over 0.5 s: ${slowOnes.length}, asked from second ${(Math.min(...slowOnes.map((a) => a.at)) / 1000).toFixed(1)} to ${(Math.max(...slowOnes.map((a) => a.at)) / 1000).toFixed(1)}` : 'none over 0.5 s'));
    console.log(`  over HTTP      p50 ${webAt(0.5)} ms p95 ${webAt(0.95)} ms max ${webAt(1)} ms, asked from outside the bots, real time`);
    const wireKib = got.reduce((n, r) => n + (r['wire'] as number), 0) / 1024 / wall;
    console.log(`  on the wire    ${wireKib.toFixed(0)} KiB/s to the players, ${(wireKib / Math.max(1, alive)).toFixed(1)} each`);
    const worst = Math.max(...got.map((r) => r['busy'] as number)), lag = Math.max(...got.map((r) => r['lag95'] as number));
    console.log(`  bots           ${got.length} processes, the busiest at ${(worst * 100).toFixed(0)} % of a core, its loop p95 at most ${lag.toFixed(0)} ms${worst > 0.8 || lag > 200 ? ': THE BOTS WERE SLOW, "answers" is not the server\'s time' : ''}`);
    const wr = z['writes'] as { calls: number; bufs: number };
    console.log(`  write calls    ${Math.round(wr.calls / wall)}/s, ${(all.outFrames / wr.calls).toFixed(2)} frames each`);
    console.log(`  in  /s         ${row.inPerS}: ${top(all.sent, 12)}`);
    console.log(`  out /s         ${row.outPerS} (${row.kibOutPerS} KiB/s): ${top({ ...all.binary, ...all.events }, 14)}`);
    const kib = (o: Record<string, number>, n: number): string => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `${k}=${(v / wall / 1024).toFixed(1)}`).join(' ');
    const b = {}; for (const r of got) add(b, (r['totals'] as Totals).bytes);
    console.log(`  KiB/s players  ${kib(b, 12)}`);
    if (pt) { const t = pt['totals'] as Totals; console.log(`  peer gets /s   ${Math.round(t.outFrames / wall)} (${Math.round(t.outBytes / wall / 1024)} KiB/s): ${top({ ...t.binary, ...t.events }, 12)}`); console.log(`  KiB/s peer     ${kib(t.bytes, 12)}`); }
    console.log(`  done           ${Object.entries(tally).map(([k, v]) => `${k}=${v}`).join(' ')}`);
    for (const r of [...got, ...(pt ? [pt] : [])]) for (const c of (r['closed'] ?? []) as string[]) console.log(`  CLOSED         ${c}`);
    const thr = socketsThrottled() - throttled;
    if (thr > 0) { console.log(`  NOT A RESULT   the kernel throttled this run's sockets ${thr} times (the test slice is out of memory): run it again`); process.exitCode = 1; }
    if (has('json') && thr === 0 && alive === bots) appendFileSync(str('json'), JSON.stringify({ root, ...row }) + '\n');
    let last = host;
    if (num('minutes', 0) > 0) await playOn(host, num('minutes', 0));
    if (has('check') && peer) last = await soundness({ host, peer, kids, deaths, port, cell: groups[0]!.keys[0]!, restart: async () => { const h = (await startHost({ ...hostOpts, port })).host; children.push(h.p); return h; }, bots, throttled });
    for (const k of [...kids, ...(peer ? [peer] : [])]) k.p.send({ t: 'exit' });
    await sleep(300);
    last.p.send({ t: 'close' });
    await Promise.race([new Promise<void>((r) => last.p.once('exit', () => r())), sleep(20_000)]);
    if (alive !== bots) process.exitCode = 1;
  } finally {
    for (const c of children) if (c.exitCode === null) c.kill('SIGKILL');
    if (has('keep-log')) writeFileSync(str('keep-log'), existsSync(join(work, 'server.log')) ? readFileSync(join(work, 'server.log')) : '');
    rmSync(work, { recursive: true, force: true });
  }
}

if (has('peer-child')) await runPeer();
else if (has('bots-child')) await runBots();
else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
