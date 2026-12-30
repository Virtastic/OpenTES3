// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2688 (OT3-3658): what it costs the server that nobody misses a bite over a cell border, with a crowd in one town.
// No sockets and no clock: the real WorldState and MoveBroadcaster with players whose peers count what they are sent. The people and
// creatures of the town and of the cells round it stand where the three game files put them. Players go about in the town; some
// fight, one creature each, across the border nearest to the town's middle. The count is the same at each run and on each machine; the CPU
// time is not (it is of the actor relay alone).
//   OMW_MWDATA=<Data Files> ../ci/capped.sh 3 -- npx tsx bots/borderbites-bench.ts [--root DIR] [--seconds 20]
// --root DIR: another tree's server/, for the numbers before.
import { join, resolve } from 'node:path';
import { packActorMoveBatch, type ActorEntry } from '../src/proto/movement';
import { MSG_ACTOR_MOVE_BATCH, MSG_PLAYER_MOVE_BATCH } from '../src/proto/envelope';
import { rng } from './swarm';
import type { Peer, Player } from '../src/core/players';
import { tmpDataDir } from '../test/helpers';

const arg = (n: string, d: string): string => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : d; };
const ROOT = resolve(arg('root', '.')), SECONDS = Number(arg('seconds', '20')), MW = process.env['OMW_MWDATA']!;
const CELL = 8192, HZ = 20, BITE = 8 | (2 << 6);
const TOWNS = { 'Seyda Neen': [-11_000, -71_000], Balmora: [-22_500, -13_500] } as const;
const key = (x: number, y: number): string => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;

interface Body { index: number; x: number; y: number; hx: number; hy: number; walks: boolean; bites?: number; person?: boolean }

/** Who stands outdoors, by the game files: [x, y, is a person]. */
async function living(): Promise<[number, number, boolean][]> {
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as { readRecords(p: string): Iterable<{ type: string; subs: [string, Buffer][] }>; sub(r: unknown, k: string): Buffer | undefined; zstr(b?: Buffer): string };
  const kind = new Map<string, string>(), out: [number, number, boolean][] = [];
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW, f));
  for (const f of files) for (const r of readRecords(f)) if (['CREA', 'LEVC', 'NPC_'].includes(r.type)) kind.set(zstr(sub(r, 'NAME')).toLowerCase(), r.type);
  for (const f of files) for (const r of readRecords(f)) {
    if (r.type !== 'CELL' || (sub(r, 'DATA')!.readUInt32LE(0) & 1)) continue;
    let id: string | undefined, inRef = false;
    for (const [k, d] of r.subs) {
      if (k === 'FRMR') { inRef = true; id = undefined; }
      else if (inRef && k === 'NAME') id = zstr(d).toLowerCase();
      else if (inRef && k === 'DATA' && d.length >= 24 && id !== undefined && kind.has(id)) out.push([d.readFloatLE(0), d.readFloatLE(4), kind.get(id) === 'NPC_']);
    }
  }
  return out;
}

async function run(town: keyof typeof TOWNS, n: number, walking: number, all: [number, number, boolean][]) {
  const mod = async <T>(p: string): Promise<T> => await import(join(ROOT, 'src', p)) as T;
  const { WorldState } = await mod<typeof import('../src/core/worldstate')>('core/worldstate.ts');
  const { Roster } = await mod<typeof import('../src/core/players')>('core/players.ts');
  const { CellStore } = await mod<typeof import('../src/persist/cellstore')>('persist/cellstore.ts');
  const { MoveBroadcaster, interestFromLimits, BATCH_INTERVAL_MS } = await mod<typeof import('../src/core/movement')>('core/movement.ts');
  const { loadConfig } = await mod<typeof import('../src/config')>('config.ts');
  const r = rng(2688 + n), [tx, ty] = TOWNS[town], dir = tmpDataDir(), limits = interestFromLimits(loadConfig(dir).limits);
  const cells = new CellStore(dir);
  await cells.ready();
  const roster = new Roster();
  const world = new WorldState(roster, cells) as unknown as Record<string, unknown> & { handleActorMoveBatch(p: Player, b: Buffer): void };
  world['interest'] = limits;
  const sum = { actor: { messages: 0, bytes: 0 }, player: { messages: 0, bytes: 0 } };
  const seat = (name: string, count: boolean): Player => {
    const p = roster.addAuthed(name, name, 0, { sendEvent: () => undefined, sendBinary: () => true, disconnect: () => undefined, sendBinaryFrame: (t: number, f: Buffer) => {
      const s = !count ? undefined : t === MSG_ACTOR_MOVE_BATCH ? sum.actor : t === MSG_PLAYER_MOVE_BATCH ? sum.player : undefined;
      if (s) { s.messages++; s.bytes += f.length + (f.length > 125 ? 4 : 2); } // with the WebSocket's own head
      return true;
    } } as unknown as Peer);
    roster.joinWorld(p);
    return p;
  };
  // The border nearest to the middle of the town: the fights stand along it, the creature 60 to 300 units behind it.
  const edges = [[0, Math.round(tx / CELL) * CELL], [1, Math.round(ty / CELL) * CELL]] as [0 | 1, number][];
  const [axis, line] = edges.sort((a, b) => Math.abs(a[1] - [tx, ty][a[0]]!) - Math.abs(b[1] - [tx, ty][b[0]]!))[0]!;
  const side = [tx, ty][axis]! < line ? 1 : -1; // the creature's side, away from the town
  const at = (along: number, over: number): [number, number] => (axis === 0 ? [line + side * over, ty + along] : [tx + along, line + side * over]);

  const bodies: Body[] = [];
  for (const [x, y, person] of all) if (Math.abs(x - tx) < 2.5 * CELL && Math.abs(y - ty) < 2.5 * CELL) bodies.push({ index: bodies.length + 1, x, y, hx: x, hy: y, walks: r() < walking, person });
  const fights = Math.max(3, Math.round(n / 8));
  const crowd: { p: Player; x: number; y: number; vx: number; vy: number; busy: boolean }[] = [];
  for (let i = 0; i < n; i++) {
    let x: number, y: number;
    if (i < fights) {
      const along = (i - fights / 2) * 260 + 80 * r();
      [x, y] = at(along, -(40 + 200 * r()));
      const [bx, by] = at(along, 60 + 240 * r());
      bodies.push({ index: bodies.length + 1, x: bx, y: by, hx: bx, hy: by, walks: true, bites: Math.floor(r() * HZ) });
    } else { const a = 2 * Math.PI * r(), d = 3200 * Math.sqrt(r()); x = tx + d * Math.cos(a); y = ty + d * Math.sin(a); }
    const p = seat(`P${i}`, true);
    p.pose = { x, y, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 };
    p.cellKey = key(x, y);
    crowd.push({ p, x, y, vx: 0, vy: 0, busy: i < fights });
  }
  const sim = seat('sim', false);
  sim.system = true;
  const epochs = new Map<string, number>(), names: string[] = [''];
  const epochOf = (k: string): number => { let e = epochs.get(k); if (!e) { e = names.length; names.push(k); epochs.set(k, e); } return e; };
  world['authority'] = { cellOfEpoch: (e: number) => names[e], holderOf: () => sim.id, currentEpoch: (k: string) => epochOf(k), noteActorFrame: () => undefined };
  const moves = new MoveBroadcaster(roster, BATCH_INTERVAL_MS, limits);
  let bites = 0, cpu = 0;
  for (let t = 1; t <= SECONDS * HZ; t++) {
    if (t === HZ + 1) { for (const s of Object.values(sum)) s.messages = s.bytes = 0; cpu = bites = 0; } // the first second is everybody's first sight
    for (const c of crowd) {
      if (c.busy ? r() < 0.4 : r() < 0.6) { // on the way, six of ten; who fights steps about
        if (r() < 0.05) { const a = 2 * Math.PI * r(); c.vx = Math.cos(a) * (c.busy ? 3 : 12); c.vy = Math.sin(a) * (c.busy ? 3 : 12); }
        c.x += c.vx; c.y += c.vy;
        if (!c.busy && Math.hypot(c.x - tx, c.y - ty) > 3300) { c.vx = -c.vx; c.vy = -c.vy; }
        c.p.pose = { ...c.p.pose!, x: c.x, y: c.y };
        c.p.poseVersion++;
        c.p.cellKey = key(c.x, c.y);
      }
    }
    if (t % 4 !== 0) moves.tick(); // 15 a second
    const by = new Map<string, ActorEntry[]>();
    for (const b of bodies) {
      let flags = 0;
      if (b.bites !== undefined && (t + b.bites) % 24 === 0) { flags = BITE; bites++; }
      if (b.walks) { b.x = b.hx + 90 * Math.sin((t + b.index) / 20); b.y = b.hy + 90 * Math.cos((t + b.index) / 20); }
      else if ((t + b.index) % HZ !== 0) continue; // who stands is told once a second at most
      const k = key(b.hx, b.hy), list = by.get(k) ?? [];
      list.push({ ref: { index: b.index, contentFile: 0 }, pose: { x: b.x, y: b.y, z: 0, yaw: 0, pitch: 0, flags, animVel: 0, counter: 0 } });
      by.set(k, list);
    }
    const packed = [...by].map(([k, list]) => packActorMoveBatch(epochOf(k), list.slice(0, 250)));
    const t0 = process.cpuUsage();
    for (const b of packed) world.handleActorMoveBatch(sim, b);
    const d = process.cpuUsage(t0);
    cpu += (d.user + d.system) / 1000;
  }
  const per = (v: number): number => Math.round(v / n / (SECONDS - 1) * 10) / 10;
  return { town, players: n, walking, bodies: bodies.length, fights, bites, actor: { messages: per(sum.actor.messages), bytes: per(sum.actor.bytes) },
    player: { messages: per(sum.player.messages), bytes: per(sum.player.bytes) }, bytes: per(sum.actor.bytes + sum.player.bytes), cpuMsPerSecond: Math.round(cpu / (SECONDS - 1) * 100) / 100 };
}

process.env['LOG_LEVEL'] ??= 'error';
const all = await living();
for (const town of Object.keys(TOWNS) as (keyof typeof TOWNS)[]) for (const n of [30, 128]) for (const walking of [0.3, 1]) console.log(JSON.stringify(await run(town, n, walking, all)));
process.exit(0);
