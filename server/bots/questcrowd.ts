// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// DO THE QUESTS STILL COMPLETE IN A CROWD? The quest model (questmodel.ts) plays plans of every faction and of the main quest
// against the real server: first alone, then again while the bots of the crowd bench (swarm.ts) stand, walk, talk, trade and fight
// in the three towns and in the very places those plans lead to, script classes on.
//
//   ../ci/capped.sh 6 -- npx tsx bots/questcrowd.ts --data-dir ../play/mwdata --tables <build-tables.sh output> --out <dir>
//     [--bots 100,200] [--per 2] [--plans <regex>] [--all] [--rivals 4] [--modes "solo pair"] [--seats 6] [--minutes 30] [--built plans.json] [--foot foot.json]
//
//   --bots     the sizes of the crowd, one world each; the run alone always comes first
//   --per      plans of each faction (the longest that has a kill in it, then the longest), besides the first ten of the main quest
//   --all      every plan that can be played, as far as --minutes goes
//   --part     3/8 = the third of eight pieces of the plans chosen, each with its own run alone, for a small memory budget
//   --steal    the rivals rob chests, pick pockets, buy out and kill for loot too (questthieves.ts): one act each, so at least 7 rivals
//   --rivals   (4; several numbers: a world for each, 0 = the crowd alone) strangers who go wherever a plan is being played and work against it: each writes the same quest to its last stage
//              for itself, and one holds the same speaker in talk, one has them gone from its own world, one kills them
//   --modes    solo: one player a plan; pair: two strangers take the same quest and play it side by side, step for step;
//              party: two friends in one party, together at every step: what the server credits to the friend is theirs
//   --rules    '{"partyTarget":"story","partyHoldSteps":true}': the server's [rules], for the run alone too
//
// In short pieces, one after another, with one table of results: crowd-pieces.sh.
//
// THE LINE THAT COUNTS is QUESTCROWD, one for each size and mode. It says FAIL (exit code 1) if a plan that ends alone does not end in the
// crowd, a stage, global, rank or kill of one character shows up at another, a new login gives a character something else than it played
// (players and rivals), or a bot of the crowd fell out or holds anything but what it did (swarm-ledger.ts). NOT A RESULT: the machine
// was too full (its sockets were throttled); play it again.
//
// WHAT IT PROVES: the server takes, keeps and gives back every stage of these plans for whoever played them, under this load and against
// these rivals. WHAT IT DOES NOT: the simulator is a stand-in. It streams the people of every cell somebody can see and reports fights
// and deaths, but a blow kills, nobody walks, no escort follows, and a stage a script of the game writes is written as the plan says.
import { fork, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import { MSG_ACTOR_MOVE_BATCH, packEnvelope } from '../src/proto/envelope';
import { packActorMoveBatch, type ActorEntry } from '../src/proto/movement';
import { census, child, socketsThrottled, type Child } from './swarm';
import { GROUP_PRESETS } from './soak-plan';
import { FOE_PREFIX } from './swarm-ledger';
import { loadLibs, ModelClient, openWorld, playMode, relogDiff, type Plan, type Step, type World } from './questmodel';

type Row = Record<string, unknown>;
type FullPlan = Plan & { line: string; class: string; exp?: string };
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const OUTDOOR = /^(-?\d+),(-?\d+)$/;

/** The main quest from Caius Cosades to the Sixth House base, in the order the game gives it. */
export const MAIN = ['a1_1_findspymaster', 'a1_2_antabolisinformant', 'a1_4_muzgobinformant', 'a1_v_vivecinformants', 'a1_6_addhiranirrinformant', 'a1_7huleeyainformant', 'a1_10_mehramilo', 'a1_11_zainsubaniinformant', 'a2_1_meetsulmatuul', 'a2_2_6thhouse'];

/** The first ten of the main quest and `per` plans of every faction, of Tribunal and of Bloodmoon: the longest with a kill, then the longest. */
export function choose(plans: FullPlan[], per: number): FullPlan[] {
  const can = plans.filter((p) => p.class !== 'unplayable' && p.steps.length > 0), out = MAIN.flatMap((id) => can.filter((p) => lc(p.id) === id));
  for (const line of [...[...new Set(can.map((p) => p.line))].filter((l) => l !== 'main' && l !== 'side').sort(), 'tribunal', 'bloodmoon']) {
    const mine = can.filter((p) => (p.line === line || p.exp === line) && !out.includes(p)).sort((a, b) => b.steps.length - a.steps.length || (a.id < b.id ? -1 : 1));
    const fight = mine.find((p) => p.steps.some((s) => s.act === 'kill'));
    out.push(...[...new Set([...(fight ? [fight] : []), ...mine])].slice(0, per));
  }
  return out;
}

/** Where the crowd stands: half in the three towns, half in the outdoor cells the plans lead to (or whose doors do). */
export function homes(plans: Plan[], bots: number, links: Record<string, string[]>): string[] {
  const outside = new Map(Object.entries(links).filter(([k]) => OUTDOOR.test(k)).flatMap(([k, v]) => v.map((c) => [lc(c), k] as const)));
  const cells = [...new Set(plans.flatMap((p) => p.steps.map((s) => (s.cell && OUTDOOR.test(s.cell) ? s.cell : outside.get(lc(s.cell)))).filter((c): c is string => !!c)))];
  const towns = ['seyda', 'balmora', 'vivecfq'].flatMap((g) => [...GROUP_PRESETS[g]!]), all = cells.length ? cells : towns;
  return Array.from({ length: bots }, (_, i) => { const g = Math.floor(i / 4); return g % 2 ? all[(g >> 1) % all.length]! : towns[(g >> 1) % towns.length]!; }); // fours stay together: they are the parties
}

/** What a simulator adds to the model's own stand-in: every cell somebody can see is held, its people are streamed 20 times a second
 *  in the sets the server asks for, and the fights the crowd picks are reported to their end. */
class Stage {
  readonly deaths: string[] = [];
  private cells = new Map<string, { epoch: number; refs: Record<string, string[]>; sets: Record<string, number>; packed?: Buffer[] }>();
  private seen = new Set<string>();
  private timers: NodeJS.Timeout[] = [];
  private seq = 1_000_000;
  private deathNo = 1_000_000;
  constructor(private readonly w: World, private readonly people: ReturnType<typeof census>['actors']) {
    const inbox = w.peer.tc.inbox.events, was = inbox.push;
    inbox.push = (...evs): number => { for (const e of evs) this.on(e.name, e.value as Row); return was.apply(inbox, evs); };
    this.timers.push(setInterval(() => this.hold(), 500), setInterval(() => this.stream(), 50));
  }
  private on(name: string, v: Row): void {
    const k = String(v['cellKey']), c = this.cells.get(k);
    if (name === 'ActorAuthorityGrant') this.cells.set(k, { refs: {}, sets: {}, ...c, epoch: Number(v['epoch']), packed: undefined });
    else if (name === 'ActorAuthorityRevoke') this.cells.delete(k);
    else if (name === 'ActorPhaseSets' && c) { c.sets = (v['sets'] ?? {}) as Record<string, number>; c.packed = undefined; }
    else if (name === 'WorldCellState' && c) { c.refs = (v['phaseRefs'] ?? {}) as Record<string, string[]>; c.packed = undefined; }
  }
  private hold(): void {
    const now = new Set<string>();
    for (const p of this.w.server.roster.inWorld()) {
      if (p.system === true || !p.cellKey) continue;
      const m = OUTDOOR.exec(p.cellKey);
      if (!m) now.add(p.cellKey); else for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) now.add(`${Number(m[1]) + x},${Number(m[2]) + y}`);
    }
    for (const k of now) this.w.peer.claim(k);
    this.seen = now;
  }
  private stream(): void {
    for (const k of this.seen) {
      const c = this.cells.get(k);
      if (!c) continue;
      if (!c.packed) {
        const m = OUTDOOR.exec(k), x = m ? Number(m[1]) * 8192 : 0, y = m ? Number(m[2]) * 8192 : 0, sets = new Map<number, ActorEntry[]>();
        this.people(k).forEach((ref, i) => {
          const tags = c.refs[`c:${ref.index}:${ref.contentFile}`], id = tags ? c.sets[[...tags].sort().join('+')] ?? 0 : 0;
          const e: ActorEntry = { ref, pose: { x: x + 1500 + (i % 6) * 900, y: y + 1500 + Math.floor(i / 6) * 900, z: 100, yaw: 0, pitch: 128, flags: 0, animVel: 64, counter: 0 } };
          (sets.get(id) ?? sets.set(id, []).get(id)!).push(e);
        });
        c.packed = [...sets].map(([id, es]) => packEnvelope(MSG_ACTOR_MOVE_BATCH, 0, packActorMoveBatch(((id << 24) | c.epoch) >>> 0, es)));
      }
      for (const b of c.packed) { const out = Buffer.from(b); out.writeUInt32LE(++this.seq, 2); this.w.peer.tc.sendRawBinary(out); }
    }
  }
  /** A bot of the crowd attacks something of its own (swarm.ts): struck once a second, dead after `ms`. */
  fight(f: { cellKey: string; ref: number; hitters: number[]; ms: number }): void {
    const tc = this.w.peer.tc, ref = { __refnum: { index: f.ref, contentFile: 1 } }, epoch = (): number | undefined => this.cells.get(f.cellKey)?.epoch;
    if (epoch() === undefined) return;
    tc.sendEvent('ActorAI', { cellKey: f.cellKey, epoch: epoch()!, ref, combat: f.hitters[0]! });
    const blows = setInterval(() => { for (const by of f.hitters) tc.sendEvent('ActorHitBy', { ref, cellKey: f.cellKey, by }); }, 1000);
    this.timers.push(blows);
    setTimeout(() => {
      clearInterval(blows);
      if (epoch() === undefined || tc.isClosed) return;
      tc.sendEvent('ActorDeath', { cellKey: f.cellKey, epoch: epoch()!, ref, killerPlayerId: tc.playerId, deathNo: ++this.deathNo, killedRecordId: `${FOE_PREFIX}${f.ref}`, hitters: f.hitters });
      this.deaths.push(`${FOE_PREFIX}${f.ref}`);
    }, f.ms).unref();
  }
  stop(): void { for (const t of this.timers) clearInterval(t); }
}

/** The step of a plan somebody plays right now: where, with whom, and by whom. */
export interface Now { cell: string; pos: number[]; npc: string; plan: Plan; step: Step; by: ModelClient }
/** What a rival does at such a step: it stands there already, its own journal at the last stage of that quest. False: it came to nothing. */
export type Act = (rival: ModelClient, now: Now, w: World) => Promise<boolean | void>;
export const ACTS: Record<string, Act> = {
  talk: async (c, x) => { await c.cmd(`bot:talk:${x.npc}`); const ok = JSON.parse(String(await c.eval('window.omw.state.bot || "{}"'))).ok === true; await nap(1500); await c.cmd('bot:bye'); return ok; },
  gone: (c, x) => c.cmd(`mwscript:${x.npc}:"${x.npc}"->disable`),
  kill: async (c, x) => { const n = c.me.dead[x.npc] ?? 0; await c.cmd(`hitn:${x.npc}:1`); return (c.me.dead[x.npc] ?? 0) > n; },
};

/** Strangers who take the quest that is being played right now, and play it against whoever plays it. */
class Rivals {
  readonly did: Record<string, number> = {};
  private at: Now[][] = []; // for each rival, the steps begun since it last looked: it takes the newest
  private on = true;
  private busy: Promise<void>[] = [];
  readonly all: ModelClient[] = [];
  constructor(private readonly w: World, private readonly acts: Record<string, Act>) { this.names = Object.keys(acts); }
  private readonly names: string[];
  see(by: ModelClient, plan: Plan, step: Step): void { if (step.npc && step.cell && step.pos) for (const [i, at] of this.at.entries()) {
    // Whoever is there for the things (questthieves.ts) comes to a step that wants one.
    if (!(this.names[i % this.names.length]! in ACTS) && !step.seams?.some((x) => x['k'] === 'item')) continue;
    at.push({ cell: step.cell, pos: step.pos, npc: lc(step.npc), plan, step, by }); if (at.length > 6) at.shift(); } }
  async start(n: number): Promise<void> {
    for (let i = 0; i < n; i++) { const c = await ModelClient.join(this.w, `Rival${i}`); this.all.push(c); this.at.push([]); this.busy.push(this.live(c, i)); }
  }
  private async live(c: ModelClient, i: number): Promise<void> {
    const what = this.names[i % this.names.length]!; // each has one way: whoever had the speaker gone could not strike them next
    while (this.on) {
      const x = this.at[i]!.pop();
      if (!x) { await nap(50); continue; }
      const stages = x.plan.steps.map((s) => s.stage ?? 0);
      try {
        await c.go(x.cell, x.pos);
        await c.cmd(`quest:${x.plan.quest ?? x.plan.id}:${Math.max(...stages)}`); // their own journal is at the end of it
        const key = (await this.acts[what]!(c, x, this.w)) === false ? `${what} in vain` : what;
        this.did[key] = (this.did[key] ?? 0) + 1;
      } catch (e) { this.did['failed'] = (this.did['failed'] ?? 0) + 1; if (c.closed || c.tc.isClosed) throw e; }
    }
  }
  /** They leave, and come back once: what does the server hold for each? */
  async stop(): Promise<string[]> {
    this.on = false;
    const fell = (await Promise.allSettled(this.busy)).flatMap((r) => (r.status === 'rejected' ? [`a rival fell out: ${String(r.reason)}`] : []));
    const out = await Promise.all(this.all.map(async (c) => { await nap(500); c.close(); return (await relogDiff(this.w, c)).map((d) => `${c.name}: ${d}`); }));
    return [...fell, ...out.flat()];
  }
}

export interface Result { bots: number; rivals: number; mode: string; done: Map<string, number>; stopped: Map<string, string>; faults: string[]; loop: { p50: number; p99: number }; did: string; throttled: number;
  /** How long the players waited for the server, by what for (ms), and the seconds of the plans by kind of step; `between` is the crew's own waiting. */
  waits: Record<string, number[]>; kinds: Record<string, number>;
  /** What the server answered the crowd's pings in (ms), the seconds this mode took, and those of them spent on the model's own thinking. */
  pings: number[]; seconds: number; thought: number;
  /** The stand-in simulator's connection, asked four times a second (ms), and the longest the server's own loop was held up. When the first is long and
   *  the second is not, the machine held the bytes back (a full test budget shrinks the receive buffers): the seconds of that run compare nothing. */
  link: number[]; stall: number;
  /** The bots' own processes: the slowest one's loop (95 of 100) and the busiest one's share of a core. */
  own: { lag: number; busy: number };
  /** The most memory this run has held so far, all its processes together (MB): the scope's own count. */
  memory: number;
  /** Mode party: the stages the server credited to the friend. */
  credited?: number }
/** One world: the plans in every mode, with `bots` around them and `rivals` against them (0 and 0: alone). */
export async function play(o: { libs: Any; dataDir: string; tables: string; all: Plan[]; plans: Plan[]; cells: Row; foot: Row; bots: number; rivals: number; modes: string[]; seats: number; minutes: number; least?: number; out: string; rules?: Row; acts?: Record<string, Act>; prepare?: (w: World) => Promise<Record<string, Act>> }): Promise<Result[]> {
  const { libs, plans, bots } = o, w = await openWorld(o.all, o.dataDir, o.tables, { libs, scriptClasses: true, rules: o.rules ?? {} }), kids: ChildProcess[] = [], results: Result[] = [];
  const throttled = socketsThrottled(), c = census(o.tables), stage = new Stage(w, c.actors), rivals = new Rivals(w, (await o.prepare?.(w)) ?? o.acts ?? ACTS);
  try {
    const links = (fs.existsSync(join(o.tables, 'door-links.json')) ? JSON.parse(fs.readFileSync(join(o.tables, 'door-links.json'), 'utf8')) as { links?: Record<string, string[]> } : {}).links ?? {};
    const seats = homes(plans, bots, links).map((home, i) => ({ i, group: Math.floor(i / 4), keys: [home], nth: i % 4, total: 4 })), crowd: Child[] = [];
    for (let s = 0; s < seats.length; s += 48) {
      const p = fork(fileURLToPath(new URL('./swarm.ts', import.meta.url)), ['--tables', o.tables, '--prefix', 'Crowd', '--bots-child'], { env: { ...process.env, SWARM_BOTS: JSON.stringify(seats.slice(s, s + 48)) }, execArgv: ['--import', 'tsx'] });
      kids.push(p);
      p.on('message', (m: Row) => { if (m['t'] === 'fight') stage.fight(m['f'] as never); });
      crowd.push(child(p));
    }
    await Promise.all(crowd.map((k) => k.ask({ t: '' }, 'child-up')));
    await Promise.all(crowd.map((k) => k.ask({ t: 'join', port: w.server.port }, 'joined', 600_000)));
    await Promise.all(crowd.map((k) => k.ask({ t: 'parties' }, 'partied')));
    await Promise.all(crowd.map((k) => k.ask({ t: 'go' }, 'going')));
    if (bots) { for (const k of crowd) k.p.send({ t: 'count' }); await nap(10_000); }
    await rivals.start(o.rivals);
    const tally: Record<string, number> = {};
    for (const mode of o.modes) {
      const dir = join(o.out, `${bots}-${o.rivals}`), loop = monitorEventLoopDelay({ resolution: 5 });
      loop.enable();
      const link: number[] = [], beat = setInterval(() => { const at = Date.now(); w.peer.tc.ws.ping(String(at)); }, 250), heard = (b: Buffer): void => { link.push(Date.now() - Number(b.toString())); };
      w.peer.tc.ws.on('pong', heard);
      const waits: Record<string, number[]> = w.waits = {}, kinds: Record<string, number> = {}, from = Date.now(), thought = w.data.thoughtMs;
      for (const k of crowd) k.p.send({ t: 'count' });
      const r = await playMode(w, libs, { plans, cells: o.cells, foot: o.foot, mode, dir, seats: mode === 'solo' ? o.seats : o.seats * 2, size: 6, minutes: o.minutes, log: () => {}, label: `${mode === 'party' ? 'f' : mode[0]}${bots}`, onStep: (c2, plan, step) => rivals.see(c2, plan, step) });
      if (o.least) await nap(o.least * 1000 - (Date.now() - from)); // so many seconds at least for the crowd: a few short plans are over before anybody has spoken
      loop.disable();
      clearInterval(beat);
      w.peer.tc.ws.off('pong', heard);
      const seconds = (Date.now() - from) / 1000, told = await Promise.all(crowd.map((k) => k.ask({ t: 'totals' }, 'totals')));
      for (const x of told) for (const [k, n] of Object.entries(x['tally'] as Record<string, number>)) tally[k] = (tally[k] ?? 0) + n;
      const done = new Map<string, number>(), stopped = new Map<string, string>();
      let credited = 0;
      for (const p of plans) {
        const f = join(dir, mode, libs.fast.fileOf(p.id));
        if (!fs.existsSync(f)) { stopped.set(p.id, 'not reached in the time'); continue; }
        const all = JSON.parse(fs.readFileSync(f, 'utf8')).attempts as { seconds: number; credits?: number; stepSeconds: [string, string, number][]; row: Row }[], last = all.at(-1)!, b = last.row['b'] as Row | undefined, bad = last.row['blocked'] ? last.row : b?.['blocked'] ? b : null;
        let steps = 0;
        credited += last.credits ?? 0;
        for (const [, kind, s] of last.stepSeconds) { kinds[kind] = (kinds[kind] ?? 0) + s; steps += s; }
        kinds['between'] = (kinds['between'] ?? 0) + Math.max(0, last.seconds - steps);
        if (bad) stopped.set(p.id, `at ${String(bad['blockedAt'])}: ${String(bad['why'] ?? '').replace(/\s+/g, ' ').slice(0, 260)}`); else done.set(p.id, last.seconds);
      }
      results.push({ bots, rivals: o.rivals, mode, ...(mode === 'party' ? { credited } : {}), done, stopped, faults: [...r.crew.leaks.map((l: string) => `LEAK ${l}`), ...r.relogs.map((l) => `RELOG ${l}`), ...r.crew.failed.map((l: string) => `RUNNER ${l}`)],
        loop: { p50: Math.round(loop.percentile(50) / 1e6), p99: Math.round(loop.percentile(99) / 1e6) }, did: '', throttled: 0, waits, kinds, pings: told.flatMap((x) => (x['answers'] as { ms: number }[]).map((a) => a.ms)), seconds, thought: (w.data.thoughtMs - thought) / 1000, link, stall: Math.round(loop.max / 1e6), own: { lag: Math.round(Math.max(0, ...told.map((x) => Number(x['lag95'])))), busy: Math.max(0, ...told.map((x) => Number(x['busy']))) }, memory: memoryPeak() });
    }
    const last = results.at(-1)!;
    last.faults.push(...(await rivals.stop()).map((l) => `RIVAL ${l}`));
    if (bots) {
      const t = await Promise.all(crowd.map((k) => k.ask({ t: 'totals' }, 'totals')));
      const alive = t.reduce((n, r) => n + Number(r['alive']), 0);
      if (alive !== bots) last.faults.push(`CROWD ${bots - alive} bots fell out: ${t.flatMap((r) => r['closed'] as string[]).join('; ')}`);
      const rest = await Promise.all(crowd.map((k) => k.ask({ t: 'rest' }, 'resting', 300_000)));
      last.faults.push(...rest.flatMap((r) => r['waiting'] as string[]).map((x) => `CROWD never acknowledged ${x}`));
      await nap(3000);
      const seen = await Promise.all(crowd.map((k) => k.ask({ t: 'verify', port: w.server.port, deaths: stage.deaths, late: [] }, 'verified', 600_000)));
      last.faults.push(...seen.flatMap((r) => r['faults'] as string[]).map((x) => `CROWD ${x}`));
      last.did = `the crowd: ${Object.entries(tally).map(([k, n]) => `${k} ${n}`).join(', ')}; ${stage.deaths.length} deaths`;
    }
    last.did += `; the rivals: ${Object.entries(rivals.did).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}; the simulator: ${JSON.stringify(w.peer.did)}`;
    for (const r of results) r.throttled = socketsThrottled() - throttled;
    return results;
  } finally { stage.stop(); for (const p of kids) if (p.exitCode === null) p.kill('SIGKILL'); await w.close(); }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
/** The peak of the scope ci/capped.sh put this run into; without one, what this process alone holds. */
function memoryPeak(): number {
  try { return Math.round(Number(fs.readFileSync(`/sys/fs/cgroup${/^0::(.*)$/m.exec(fs.readFileSync('/proc/self/cgroup', 'utf8'))![1]!}/memory.peak`, 'utf8')) / 2 ** 20); } catch { return Math.round(process.memoryUsage().rss / 2 ** 20); }
}
/** The simulator's connection lost for the size of a message or for what waits to be read. */
const QUEUE = /"code":1009[,}]|"code":"BACKLOG"|"NODES"|simpeer\.(?:message_near_limit|reading_behind)/;
const at = (a: number[], q: number): number => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(q * a.length))] ?? NaN;
/** Where the time went, alone and in the crowd. */
export function where(alone: Result, r: Result): string[] {
  const of = (x: Result, k: string): string => { const a = x.waits[k]; return a?.length ? `${a.length} times, half within ${at(a, 0.5)} ms, 95 of 100 within ${at(a, 0.95)}, the longest ${at(a, 1)}` : 'never'; };
  const p = r.pings.length ? `the server answered the crowd's ${r.pings.length} pings within ${at(r.pings, 0.5)} ms (half), ${at(r.pings, 0.95)} ms (95 of 100), ${at(r.pings, 0.99)} ms (99 of 100), ${at(r.pings, 1)} ms (all)` : 'no crowd to ping it';
  return [`  SERVER ${p}; it shared its process with the model, whose own thinking took ${Math.round(r.thought)} of ${Math.round(r.seconds)} s (alone ${Math.round(alone.thought)} of ${Math.round(alone.seconds)}); the bots' own processes: the slowest ran ${r.own.lag} ms late (95 of 100), the busiest took ${Math.round(r.own.busy * 100)} % of a core`,
    `  LINK the simulator's connection answered within ${at(r.link, 0.5)} ms (half), ${at(r.link, 0.99)} ms (99 of 100), ${at(r.link, 1)} ms (all); the server's loop was never held up for more than ${r.stall} ms${!r.link.length || at(r.link, 1) > 1000 + r.stall ? ': IT LAGGED BEHIND THE SERVER, the kills and the seconds of this run prove nothing' : ''}`,
    `  MEMORY ${r.memory} MB at most so far, all processes of the run (the run alone before it ${alone.memory})`,
    `  SECONDS by step: ${[...new Set([...Object.keys(alone.kinds), ...Object.keys(r.kinds)])].map((k) => `${k} ${Math.round(r.kinds[k] ?? 0)} (alone ${Math.round(alone.kinds[k] ?? 0)})`).join(', ')}`,
    ...[...new Set([...Object.keys(alone.waits), ...Object.keys(r.waits)])].sort().map((k) => `  WAITED ${k}: ${of(r, k)}; alone ${of(alone, k)}`)];
}
/** The line that counts, and what stands behind it. */
export function verdict(alone: Result, r: Result, plans: FullPlan[]): { ok: boolean; lines: string[] } {
  const both = [...alone.done.keys()].filter((p) => r.done.has(p)), only = [...alone.done.keys()].filter((p) => !r.done.has(p)), sum = (x: Result): number => both.reduce((n, p) => n + x.done.get(p)!, 0);
  const lines = [...new Set(plans.map((p) => p.line))].sort(), whole = lines.filter((l) => both.some((id) => plans.find((p) => p.id === id)!.line === l));
  const ok = alone.done.size > 0 && whole.length === lines.length && only.length === 0 && r.faults.length === 0;
  return { ok, lines: [
    `QUESTCROWD ${r.throttled ? 'NOT A RESULT' : ok ? 'PASS' : 'FAIL'} bots=${r.bots} rivals=${r.rivals} mode=${r.mode}: ${both.length} of the ${alone.done.size} plans that end alone end in the crowd, from ${whole.length} of ${lines.length} lines; ${r.faults.length} faults; ${r.credited !== undefined ? `${r.credited} stages credited to the friend (alone ${alone.credited ?? 0}); ` : ''}`
      + `${sum(r)} s against ${sum(alone)} s alone; loop p50 ${r.loop.p50} p99 ${r.loop.p99} ms (alone ${alone.loop.p50} and ${alone.loop.p99})`,
    ...only.map((p) => `  ONLY ALONE ${p}: ${r.stopped.get(p)}`), ...lines.filter((l) => !whole.includes(l)).map((l) => `  NO PLAN of ${l} ended in both`), ...r.faults.slice(0, 60).map((f) => `  ${f}`),
    `  LINES ended in the crowd of those that end alone: ${lines.map((l) => { const of = [...alone.done.keys()].filter((id) => plans.find((p) => p.id === id)!.line === l); return `${l} ${of.filter((id) => r.done.has(id)).length}/${of.length}`; }).join(', ')}`,
    ...where(alone, r), ...(r.did ? [`  ${r.did.replace(/^; /, '')}`] : [])] };
}

async function main(): Promise<void> {
  const { values: v } = parseArgs({ options: { 'data-dir': { type: 'string' }, tables: { type: 'string' }, out: { type: 'string' }, bots: { type: 'string', default: '100,200' }, per: { type: 'string', default: '2' }, plans: { type: 'string' }, part: { type: 'string' }, steal: { type: 'boolean' }, all: { type: 'boolean' },
    rivals: { type: 'string', default: '4' }, modes: { type: 'string', default: 'solo pair' }, seats: { type: 'string', default: '6' }, minutes: { type: 'string', default: '30' }, built: { type: 'string' }, foot: { type: 'string' }, rules: { type: 'string', default: '{}' } } });
  if (!v['data-dir'] || !v.tables || !v.out) throw new Error('questcrowd: --data-dir <Data Files> --tables <build-tables.sh output> --out <dir>');
  const write = process.stdout.write.bind(process.stdout), say = (s: string): void => { write(s + '\n'); };
  fs.rmSync(v.out, { recursive: true, force: true });
  fs.mkdirSync(v.out, { recursive: true });
  // The server's log goes to <out>/server.log: the warnings, the closes for size and backlog (findings 1875 to 1877), and what QC_LOG (a pattern) asks for.
  const log = fs.createWriteStream(join(v.out, 'server.log')), more = new RegExp(`${QUEUE.source}|fork_not_holder|journal_corrected${process.env.QC_LOG ? `|${process.env.QC_LOG}` : ''}`), queue: string[] = [];
  process.stdout.write = ((s: string, ...r: never[]) => { if (typeof s !== 'string' || !s.startsWith('{"ts"')) return write(s, ...r); if (/"level":"(?:warn|error)"/.test(s) || more.test(s)) log.write(s); if (QUEUE.test(s)) queue.push(s); return true; }) as typeof process.stdout.write;
  const libs = await loadLibs(), files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(v['data-dir']!, f)).filter((f) => fs.existsSync(f));
  const built = v.built ? JSON.parse(fs.readFileSync(v.built, 'utf8')) : libs.plans.buildPlans(files, {}), foot = v.foot ? JSON.parse(fs.readFileSync(v.foot, 'utf8')) : libs.foot.footprints(built.plans, files);
  const every = built.plans as FullPlan[], re = v.plans ? new RegExp(v.plans, 'i') : null;
  const [piece, of] = (v.part ?? '1/1').split('/').map(Number) as [number, number];
  const plans = (re ? every.filter((p) => re.test(p.id)) : v.all ? every.filter((p) => p.class !== 'unplayable') : choose(every, Number(v.per))).filter((_p, i) => i % of === piece - 1);
  say(`PLANS ${plans.length}: ${[...new Set(plans.map((p) => p.line))].map((l) => `${l}: ${plans.filter((p) => p.line === l).map((p) => p.id).join(' ')}`).join('; ')}`);
  const prepare = v.steal ? async (w: World): Promise<Record<string, Act>> => {
    const t = await import(new URL('./questthieves.ts', import.meta.url).href), esm = await import(new URL('../tools/esm-reader.mjs', import.meta.url).href);
    const things = new t.Things(esm, files, w.data.db.placed, v.tables, (rec: string) => w.data.db.npcs.has(rec) || w.data.db.creatures.has(rec));
    t.keepShop(w, things);
    return { ...ACTS, ...t.stealing(things) };
  } : undefined;
  const common = { rules: JSON.parse(v.rules!) as Row, prepare, libs, dataDir: v['data-dir'], tables: v.tables, all: every, plans, cells: built.cells as Row, foot: foot as Row, modes: v.modes!.split(/\s+/), seats: Number(v.seats), minutes: Number(v.minutes), out: v.out };
  const alone = await play({ ...common, bots: 0, rivals: 0 });
  for (const r of alone) { say(`ALONE mode=${r.mode}: ${r.done.size} of ${plans.length} end`); for (const [p, why] of r.stopped) say(`  STOPS ALONE ${p}: ${why}`); for (const f of r.faults) say(`  ${f}`); }
  for (const bots of v.bots!.split(',').map(Number)) for (const rivals of v.rivals!.split(',').map(Number)) if (bots || rivals) for (const [i, r] of (await play({ ...common, bots, rivals })).entries()) {
    const said = verdict(alone[i]!, r, plans);
    for (const l of said.lines) say(l);
    if (!said.ok || r.throttled) process.exitCode = 1;
  }
  say(queue.length ? `SIMULATOR QUEUE ${queue.length} lines, the first: ${queue[0]!.trim().replace(/"(ip|player)":"[^"]*"/g, '"$1":"-"').slice(0, 300)}` : 'SIMULATOR QUEUE clean: no close 1009, NODES, BACKLOG, message_near_limit or reading_behind in the server\'s log (the simulator is a stand-in)');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(), (e) => { process.stderr.write(`${String((e as Error).stack ?? e)}\n`); process.exit(1); });
