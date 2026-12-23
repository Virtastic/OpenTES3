// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1877): what the server does when the simulator (re)starts into a full world. The crowd and the stand-in
// simulator are those of bots/swarm.ts; here the simulator's connection is cut in the middle of play and made again, and the
// server says what it wrote to the new one in the first ten seconds, how long its loop stood still, how much was unread at
// once, and when each player's cell had a simulator again. No engine: how long the real one takes to load is not in it.
//
//   --steady S = before the cut, S seconds of ordinary play by kind of message, both ways; --cut 0 = no more than that
//
//   TMPDIR=<disk> ../ci/capped.sh 5 -- npx tsx bots/simstart.ts --bots 200 --place world --tables <dir> [--root <server/ of another tree>] [--pack 300]
//
// Each character gets before the cut: --pack N kinds of things (300), four in ten of them worn or charged; 110 spells; 35 things
// and spells of their own making; every fourth a companion. Quests come from the bots (120 begun each, and what they do).
import { EventEmitter } from 'node:events';
import { fork, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assignGroups, parseGroups } from './soak-plan';
import { PROFILES, soakConfig } from './soak-profiles';
import { PEER_PASS, census, child, exteriorsWithPeople, placement, worldGroups, type Child } from './swarm';

const HERE = dirname(fileURLToPath(import.meta.url));
const str = (n: string, d = ''): string => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : d; };
const num = (n: string, d: number): number => Number(str(n, String(d)));
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
type Kinds = Record<string, { n: number; bytes: number }>;
const kib = (n: number): string => (n / 1024).toFixed(0);

/* eslint-disable @typescript-eslint/no-explicit-any -- the bench looks inside the server of any tree */
async function runHost(): Promise<void> {
  const o = JSON.parse(process.env['SIMSTART_HOST']!) as { root: string; dataDir: string; tables: string; override: Record<string, unknown> };
  const from = async (f: string): Promise<any> => import(pathToFileURL(join(o.root, 'src', f)).href);
  const { startServer } = await from('server.ts');
  const { Connection } = await from('net/connection.ts');
  const stub = (): ChildProcess => Object.assign(new EventEmitter(), { pid: process.pid, stdout: null, stderr: null, killed: false, kill: () => true }) as unknown as ChildProcess;
  const server = await startServer({ requireGameData: false, dataDir: o.dataDir, port: 0, host: '127.0.0.1', configOverride: o.override, simPeerSpawner: stub });
  server.config.simPeer.enabled = true;

  // What leaves for the simulator, and how much of it is unread right after.
  let at = 0, frames: { ms: number; name: string; n: number }[] = [], unread = 0, waiting = 0, joinMs = 0, joined = 0, closed = '';
  let stops: { ms: number; long: number }[] = [], was = performance.now();
  setInterval(() => { const now = performance.now(); if (now - was > 40) stops.push({ ms: Math.round(was - at), long: Math.round(now - was) }); was = now; }, 5);
  const proto = Connection.prototype, send = proto.wsSend, lossy = proto.sendLossy, ready = proto.handleReady, heard = proto.onMessage;
  const kindOf = (f: string | Buffer): string => { if (typeof f === 'string') return 'json'; const type = f.readUInt16LE(0); return type === 2 ? f.toString('latin1', 7, 7 + f[6]!) : `0x${type.toString(16).padStart(4, '0')}`; };
  let steady: { out: Kinds; back: Kinds } | undefined;
  const add = (k: Kinds, f: string | Buffer): void => { const e = (k[kindOf(f)] ??= { n: 0, bytes: 0 }); e.n++; e.bytes += f.length; };
  const note = (c: any, frame: string | Buffer): void => {
    if (c.player?.system !== true) return;
    if (steady) add(steady.out, frame);
    if (at === 0) return;
    frames.push({ ms: performance.now() - at, name: kindOf(frame), n: frame.length });
    unread = Math.max(unread, c.bufferedBytes as number); waiting = Math.max(waiting, (c.ws._socket?.writableLength as number | undefined) ?? 0);
  };
  proto.wsSend = function (this: any, frame: string | Buffer, ...rest: unknown[]) { send.call(this, frame, ...rest); note(this, frame); };
  proto.sendLossy = function (this: any, frame: Buffer, ...rest: unknown[]) { lossy.call(this, frame, ...rest); note(this, frame); };
  proto.onMessage = function (this: any, data: Buffer, isBinary: boolean) { if (steady && this.player?.system === true) add(steady.back, isBinary ? data : 'json'); heard.call(this, data, isBinary); };
  proto.handleReady = function (this: any) {
    const t = performance.now(); ready.call(this);
    if (this.isSystem) { joined = t - at; joinMs = performance.now() - t; const mine = at; this.ws.on('close', (c: number) => { if (mine > 0) closed ||= `${c} ${String(this.serverCloseCode ?? '')} after ${Math.round(performance.now() - at)} ms`; }); }
  };
  const system = (): any => server.roster.inWorld().find((p: any) => p.system === true);

  process.on('message', (m: any) => { void (async () => {
    if (m.t === 'age') { // as swarm-host.ts has it: some thirty hours of quests
      const quests = Object.entries(JSON.parse(readFileSync(m.file, 'utf8')) as Record<string, { stages?: number[] }>).filter(([, q]) => (q.stages ?? []).some((s) => s > 0));
      const docs: Record<string, unknown> = {};
      for (const p of server.roster.inWorld()) if (!p.system) server.playerStore.update(p.charId, (doc: any) => {
        for (let k = 0; k < 120; k++) { const [q, v] = quests[(p.id * 17 + k * 5) % quests.length]!, i = v.stages!.find((s) => s > 0)!; (doc.journal ??= {})[q] ??= i; for (let r = 0; r < 3; r++) (doc.journalLog ??= []).push({ q, i, d: r, m: 7, dm: 16 }); }
        docs[p.name] = { journal: { ...doc.journal }, log: (doc.journalLog ?? []).map((e: any) => ({ q: e.q, i: e.i })) };
      });
      process.send!({ t: 'aged', docs });
    }
    if (m.t === 'records') { // what everybody has made for themselves
      const store = (system().peer as any).ctx.m7.ctx.records;
      for (const p of server.roster.inWorld()) if (!p.system) { const mine: string[] = [];
        for (let k = 0; k < 35; k++) mine.push((await store.create(k < 20 ? 'potion' : 'spell', { name: `${k < 20 ? 'Potion' : 'Spell'} ${k} of ${p.name}`, ...(k < 20 ? { weight: 0.5, value: 40, icon: 'm\\tx_potion_standard_01.dds', model: 'm\\misc_potion_standard_01.nif' } : { cost: 20 + k }),
          effects: [1, 2, 3].map((e) => ({ id: 'restorehealth', range: 0, area: 0, duration: 5 + k, magnitudeMin: e, magnitudeMax: 10 + e })) }, p.accountKey)).recordNetId);
        own.set(p.id, mine); }
      process.send!({ t: 'recorded' });
    }
    if (m.t === 'steady') { steady = { out: {}, back: {} }; await sleep(m.seconds * 1000); process.send!({ t: 'steadied', ...steady, walking: server.roster.humanCount }); steady = undefined; }
    if (m.t === 'fill' || m.t === 'cut') { // the fifty hours (again just before the cut: a bot has said its own pack since)
      const world = census(o.tables), items = world.items; let k4 = 0;
      for (const p of server.roster.inWorld()) if (!p.system) {
        const mine = own.get(p.id) ?? [], potions = mine.slice(0, 20), spells = mine.slice(20);
        server.playerStore.update(p.charId, (doc: any) => {
          const inv = [{ id: 'gold_001', n: 5000 }, ...potions.map((id) => ({ id, n: 3 }))], states: Record<string, unknown> = {};
          for (let k = 0; inv.length < m.pack; k++) { const id = items[(p.id * 7 + k) % items.length]!; if (inv.some((i) => i.id === id)) { inv.push({ id: `${id}_${k}`, n: 1 }); continue; } inv.push({ id, n: 1 + (k % 3) }); if (k % 10 < 4) states[id] = [{ n: 1, condition: 100 + k, ...(k % 3 === 0 ? { charge: 40 + k } : {}) }]; }
          doc.inventory = inv; doc.itemStates = states;
          doc.spells = [...spells, ...Array.from({ length: 95 }, (_, k) => `a spell of the guild ${k}`)];
        });
        if (k4++ % 4 === 0 && p.cellKey) { const a = world.actors(p.cellKey)[(k4 >> 2) % 20]; if (a) { const key = `c:${a.index}:${a.contentFile}`;
          (server.world as any).followedBy.set(key, { ref: { kind: 'ref', index: a.index, contentFile: a.contentFile, key }, cellKey: p.cellKey, follow: p.id, charId: p.charId, at: Date.now() }); } }
      }
      if (m.t === 'fill') { process.send!({ t: 'filled' }); return; }
      frames = []; unread = waiting = 0; closed = ''; stops = []; at = performance.now(); was = at;
      const humans = (): any[] => server.roster.humansInWorld().filter((p: any) => p.cellKey);
      const held: { ms: number; n: number; of: number }[] = [];
      const poll = setInterval(() => { const all = humans(), n = all.filter((p) => { const h = server.world.holderOf(p.cellKey); return h !== undefined && server.roster.get(h)?.system === true; }).length;
        if (held.at(-1)?.n !== n) held.push({ ms: Math.round(performance.now() - at), n, of: all.length }); }, 10);
      (system().peer as any).ws.terminate();
      process.send!({ t: 'gone' });
      await sleep(m.seconds * 1000);
      clearInterval(poll);
      process.send!({ t: 'seen', frames, unread, waiting, joinMs, joined, closed, held, stops, behind: humans().length });
    }
    if (m.t === 'close') { await server.close(); process.exit(0); }
  })().catch((e) => { console.error(e); process.exit(1); }); });
  const own = new Map<number, string[]>();
  process.send!({ t: 'up', port: server.port });
}

async function main(): Promise<void> {
  const bots = num('bots', 100), seconds = num('seconds', 12), tables = resolve(str('tables')), root = resolve(str('root', join(HERE, '..'))), place = str('place', 'world');
  const groups = place === 'world' ? worldGroups(bots, exteriorsWithPeople(tables)) : parseGroups(placement(place, bots));
  const work = mkdtempSync(join(tmpdir(), 'omw-simstart-')), dataDir = join(work, 'data'), kids: ChildProcess[] = [];
  const start = (file: string, args: string[], env: Record<string, string> = {}): Child => {
    const p = fork(join(HERE, file), args, { env: { ...process.env, LOG_LEVEL: process.env['LOG_LEVEL'] ?? 'error', OMW_NO_PROBATION: '1', OMW_PHASE_TABLES: tables, ...env }, execArgv: ['--import', 'tsx'] });
    kids.push(p); return child(p);
  };
  try {
    mkdirSync(dataDir);
    const base = resolve(HERE, '../../deploy/config.playtest.example.toml');
    writeFileSync(join(dataDir, 'config.toml'), soakConfig(existsSync(base) ? readFileSync(base, 'utf8') : null, { token: 'swarm', overrides: PROFILES[bots > 100 ? 'scale200' : 'scale100']?.overrides, scriptClasses: true }).toml);
    const host = start('simstart.ts', ['--host'], { SIMSTART_HOST: JSON.stringify({ root, dataDir, tables, override: { server: { password: PEER_PASS, maxPlayers: 256 },
      simPeer: { binary: process.execPath, admitHeldCellsPerPeer: 100_000, admitMinSimReal: 0 } } }) });
    const port = (await host.ask({ t: '' }, 'up'))['port'];
    const peer = start('swarm.ts', ['--tables', tables, '--peer-child']);
    await peer.ask({ t: '' }, 'child-up');
    const connect = async (): Promise<void> => { const r = await peer.ask({ t: 'connect', port }, 'peer-in'); if (r['error']) throw new Error(String(r['error'])); };
    await connect();
    const seat = assignGroups(groups), plans = seat.map((s, i) => ({ i, group: s.group, keys: groups[s.group]!.keys, nth: s.groupIndex, total: groups[s.group]!.count })).sort((a, b) => a.group - b.group || a.nth - b.nth);
    const crowd: Child[] = [];
    for (let s = 0; s < plans.length; s += 48) crowd.push(start('swarm.ts', ['--tables', tables, '--bots-child', '--pack', String(num('pack', 300)), '--progress', str('progress', '1')], { SWARM_BOTS: JSON.stringify(plans.slice(s, s + 48)) }));
    for (const k of crowd) k.p.on('message', (m: Record<string, unknown>) => { if (m['t'] === 'fight') peer.p.send(m as never); });
    await Promise.all(crowd.map((k) => k.ask({ t: '' }, 'child-up')));
    await Promise.all(crowd.map((k) => k.ask({ t: 'join', port }, 'joined')));
    const { docs } = await host.ask({ t: 'age', file: join(tables, 'phase-quests.json') }, 'aged');
    for (const k of crowd) k.p.send({ t: 'past', docs } as never);
    await host.ask({ t: 'records' }, 'recorded');
    await host.ask({ t: 'fill', pack: num('pack', 300) }, 'filled');
    await Promise.all(crowd.map((k) => k.ask({ t: 'parties' }, 'partied')));
    await Promise.all(crowd.map((k) => k.ask({ t: 'go' }, 'going')));
    await sleep(num('warmup', 40) * 1000);
    const answers = async (): Promise<string> => { const ms = (await Promise.all(crowd.map((k) => k.ask({ t: 'totals' }, 'totals')))).flatMap((r) => (r['answers'] as { ms: number }[]).map((a) => a.ms)).sort((x, y) => x - y);
      return `${ms.length} asked, p50 ${ms[Math.floor(ms.length / 2)]} ms, p95 ${ms[Math.floor(ms.length * 0.95)]} ms, longest ${ms.at(-1)} ms, over 0.5 s: ${ms.filter((x) => x > 500).length}`; };
    if (num('steady', 0) > 0) { // ordinary play, both ways, by kind
      const r = await host.ask({ t: 'steady', seconds: num('steady', 0) }, 'steadied') as unknown as { out: Kinds; back: Kinds; walking: number };
      for (const [title, k] of [['to the simulator', r.out], ['from the simulator', r.back]] as [string, Kinds][]) {
        const rows = Object.entries(k).sort((a, b) => b[1].bytes - a[1].bytes), all = rows.reduce((a, [, v]) => ({ n: a.n + v.n, bytes: a.bytes + v.bytes }), { n: 0, bytes: 0 }), s = num('steady', 0);
        console.log(`STEADY ${title}, ${r.walking} players, ${s} s, root=${root}: ${(all.n / s).toFixed(0)} messages/s, ${(all.bytes / s / 1024).toFixed(1)} KiB/s`);
        for (const [name, v] of rows.slice(0, 16)) console.log(`  ${name.padEnd(26)} ${(v.n / s).toFixed(1).padStart(8)}/s ${(v.bytes / s / 1024).toFixed(2).padStart(9)} KiB/s`);
      }
    }
    for (const k of crowd) k.p.send({ t: 'count' });
    if (num('cut', 1) === 0) { for (const k of [...crowd, peer]) k.p.send({ t: 'exit' }); return; }
    await sleep(seconds * 1000);
    const before = await answers();
    for (const k of crowd) k.p.send({ t: 'count' });
    const seen = host.ask({ t: 'cut', pack: num('pack', 300), seconds }, 'seen');
    await new Promise<void>((r) => host.p.on('message', (m: { t: string }) => { if (m.t === 'gone') r(); }));
    await connect();
    const s = await seen as unknown as { frames: { ms: number; name: string; n: number }[]; unread: number; waiting: number; joinMs: number; joined: number; closed: string; held: { ms: number; n: number; of: number }[]; stops: { ms: number; long: number }[]; behind: number };
    const first = s.frames.filter((f) => f.ms <= s.joined + 10_000), sum = (l: { n: number }[]): number => l.reduce((a, f) => a + f.n, 0);
    const kinds = new Map<string, { n: number; bytes: number; max: number }>();
    for (const f of first) { const k = kinds.get(f.name) ?? { n: 0, bytes: 0, max: 0 }; k.n++; k.bytes += f.n; k.max = Math.max(k.max, f.n); kinds.set(f.name, k); }
    const when = (part: number): string => { const h = s.held.find((x) => x.ms > s.joined && x.n >= x.of * part); return h ? `${h.ms - Math.round(s.joined)} ms` : 'not'; };
    console.log(`SIMSTART bots=${bots} still in ${s.behind} place=${place} pack=${num('pack', 300)} root=${root}`);
    console.log(`  written        ${first.length} messages, ${kib(sum(first))} KiB in 10 s; in the login's own turn ${kib(sum(first.filter((f) => f.ms <= s.joined + s.joinMs)))} KiB, in the first second ${kib(sum(first.filter((f) => f.ms <= s.joined + 1000)))} KiB; the simulator ${s.closed ? `WAS CUT: ${s.closed}` : 'stayed'}`);
    console.log(`  largest kinds  ${[...kinds].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 9).map(([k, v]) => `${k} ${v.n} x, ${kib(v.bytes)} KiB (largest ${kib(v.max)})`).join('; ')}`);
    console.log(`  waiting        at most ${kib(s.waiting)} KiB on their way out at once, ${kib(s.unread)} KiB of it left over from an earlier turn (over 1024 the old rule cut at the next pose)`);
    console.log(`  loop           the login held it for ${s.joinMs.toFixed(0)} ms; stops over 40 ms (at ms after the cut: length): ${s.stops.map((x) => `${x.ms}: ${x.long}`).join(', ') || 'none'}; login at ${s.joined.toFixed(0)}`);
    console.log(`  held again     after the login: half the players' cells ${when(0.5)}, 95 % ${when(0.95)}, all ${when(1)}`);
    console.log(`  players before ${before}\n  players after  ${await answers()}`);
    for (const k of [...crowd, peer]) k.p.send({ t: 'exit' });
    host.p.send({ t: 'close' });
    await Promise.race([new Promise<void>((r) => host.p.once('exit', () => r())), sleep(15_000)]);
  } finally {
    for (const k of kids) if (k.exitCode === null) k.kill('SIGKILL');
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv.includes('--host')) await runHost();
else await main();
