// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// THE SAME QUEST, THE SAME ROOM, THE SAME MINUTES. Unlike questcrowd.ts (many plans, a crowd around them) here everybody is on ONE quest: `--players`
// characters come to its first speaker within `--spread` seconds and all play it to its end, two of every eight as friends in a party.
// On the real server with the retail tables, script classes on, the world's clock as live. The simulator is a stand-in: a fight lasts `--fight` seconds,
// whoever strikes meanwhile has a share in it, and a body stands up when the server says so.
//   ../ci/capped.sh 4 -- npx tsx bots/questrooms.ts --data-dir ../play/mwdata --tables <build-tables.sh output> --plans "<ids, a pattern>" [--players 24] [--built plans.json]
// Told for each quest: whom something was refused, at which step, by what, how long until it went through, and who never ended it.
import * as fs from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { onLog } from '../src/log';
import { loadLibs, ModelClient, openWorld, type Plan, type Step } from './questmodel';
import { MAIN } from './questcrowd';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Row = Record<string, unknown>;
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const refOf = (key: string): Row => { const m = /^c:(\d+):(\d+)$/.exec(key)!; return { __refnum: { index: Number(m[1]), contentFile: Number(m[2]) } }; };

const { values: v } = parseArgs({ options: { 'data-dir': { type: 'string' }, tables: { type: 'string' }, built: { type: 'string' }, plans: { type: 'string', default: '' }, players: { type: 'string', default: '24' },
  spread: { type: 'string', default: '20' }, fight: { type: 'string', default: '15' }, patience: { type: 'string', default: '150' }, scale: { type: 'string', default: '30' }, log: { type: 'string' }, trace: { type: 'string' }, late: { type: 'boolean' }, target: { type: 'string', default: 'leader' }, rules: { type: 'string', default: '{}' } } });
const write = process.stdout.write.bind(process.stdout), say = (s: string): void => { write(s + '\n'); };
const events = new Map<string, number>(), file = v.log ? fs.createWriteStream(v.log) : null;
process.stdout.write = ((s: string, ...r: never[]) => (typeof s === 'string' && s.startsWith('{"ts"') ? true : write(s, ...r))) as typeof process.stdout.write;
onLog((e) => { if (v.trace && new RegExp(v.trace).test(String(e['event']))) file?.write(`${JSON.stringify(e)}\n`); if (e['level'] === 'warn' || e['level'] === 'error' || /refus|capped|waits|over_live|too_many/.test(String(e['event']))) { const k = `${String(e['event'])}${e['reason'] ? ` ${String(e['reason'])}` : ''}${e['why'] ? ` ${String(e['why'])}` : ''}`; events.set(k, (events.get(k) ?? 0) + 1); file?.write(`${JSON.stringify(e)}\n`); } });

const N = Number(v.players), PATIENCE = Number(v.patience) * 1000, FIGHT = Number(v.fight) * 1000, LATE = v.late === true;
const libs = await loadLibs(), files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(v['data-dir']!, f));
const built = v.built ? JSON.parse(fs.readFileSync(v.built, 'utf8')) : libs.plans.buildPlans(files, {});
Object.assign(libs.s710.PACE, { states: false, move: 0, snap: 0, seam: 0, global: 10, poll: 10 });
const ids = v.plans ? (built.plans as Plan[]).filter((p) => new RegExp(v.plans!, 'i').test(p.id) && !p.id.includes('+') && p.steps.length).map((p) => lc(p.id)) : MAIN;
const order = v.plans ? ids.sort((a, b) => (MAIN.indexOf(a) + 1 || 99) - (MAIN.indexOf(b) + 1 || 99)) : MAIN;
const w = await openWorld(built.plans, v['data-dir']!, v.tables!, { libs, scriptClasses: true, scale: Number(v.scale), rules: { partyTarget: v.target, ...JSON.parse(v.rules!) as Row } });
const srv = w.server as Any, awake = (c: ModelClient): void => { const p = srv.roster.get(c.playerId); if (p) p.lastInputAt = Date.now(); };

// ---- fights that last: the stand-in's one blow that kills, with time between the first blow and the death
const peer = w.peer as Any, open = new Map<string, { hitters: Set<number>; end: Promise<string> }>();
const fights = { private: 0, shared: 0, joined: 0, refused: 0, most: 0 };
peer.kill = async (who: ModelClient, b: { rec: string; refKey: string; cell: string }, fight: number): Promise<string> => {
  const epoch = await peer.holds(b.cell);
  if (epoch === null) return `the peer was never given ${b.cell}`;
  const ref = refOf(b.refKey);
  let vphase: string | undefined;
  if (fight < 80) {
    const token = ++peer.token, said = new Promise<Row>((r) => { peer.answers.set(token, r); setTimeout(() => r({ why: 'no answer' }), 10_000).unref(); });
    peer.tc.sendEvent('ActorForkRequest', { cellKey: b.cell, epoch, ref, recordId: b.rec, playerId: who.playerId, hp: { c: 70, b: 100 }, token });
    const r = await said;
    if (r['land'] !== true) {
      vphase = srv.forks.all().find((f: Any) => f.cellKey === b.cell && f.actors.has(b.refKey) && f.members.includes(who.charId))?.phase ?? srv.phases.keyOf(who.charId, b.cell);
      if (r['why'] !== 'forked' && r['why'] !== 'already') { fights.refused++; return `no private fight: ${String(r['why'])}`; }
    }
  }
  const key = `${b.refKey}|${vphase ?? ''}`, on = open.get(key);
  if (on) { on.hitters.add(who.playerId); fights.joined++; return on.end; }
  if (!vphase && peer.down.has(b.refKey)) return 'they lie dead already';
  const hitters = new Set([who.playerId]);
  const end = (async (): Promise<string> => {
    await nap(FIGHT * (0.5 + Math.random()));
    open.delete(key);
    if (!vphase) peer.down.add(b.refKey);
    fights[vphase ? 'private' : 'shared']++;
    peer.tc.sendEvent('ActorDeath', { ref, cellKey: b.cell, epoch, deathNo: ++peer.deathNo, killedRecordId: b.rec, ...(vphase ? { vphase } : {}), killerPlayerId: who.playerId, hitters: [...hitters] });
    return 'struck';
  })();
  open.set(key, { hitters, end });
  fights.most = Math.max(fights.most, open.size);
  return end;
};

const text: string[] = [];
const ctx = { log: () => {}, sleep: (ms: number) => nap(Math.min(ms, 50)), serverLogSince: () => ({ text: text.join('\n'), mark: 0 }), deathsOf: () => 0 };
const people = await Promise.all(Array.from({ length: N }, async (_, i) => { const c = await ModelClient.join(w, `room${i}`); c.keepsMenus = c.opensMenus = true; return c; }));
const mates = new Map<ModelClient, ModelClient>();
for (let i = 0; i + 1 < N; i += 8) { // two of every eight are friends
  const a = srv.roster.get(people[i]!.playerId), b = srv.roster.get(people[i + 1]!.playerId);
  srv.social.partyInvite(a, b.accountKey); srv.social.partyAccept(b, a.accountKey);
  mates.set(people[i + 1]!, people[i]!);
}
const stageOf = (c: ModelClient, p: Plan): number => c.me.journal[lc(p.quest ?? p.id)] ?? -1;
let bad = 0;
for (const id of order) {
  const plan = (built.plans as Plan[]).find((p) => lc(p.id) === id)!;
  if (!plan) { say(`${id}: no plan`); continue; }
  const waits: { step: string; ms: number; why: string }[] = [], never: string[] = [], from = Date.now();
  const last = Math.max(...plan.steps.map((s) => s.stage ?? 0));
  let most = 0; const watch = setInterval(() => { most = Math.max(most, srv.world.variants.size ?? 0); for (const c of people) awake(c); }, 500);
  await Promise.all(people.map(async (c, i) => {
    await nap(mates.has(c) ? 0 : Math.random() * Number(v.spread) * 1000);
    for (const s of plan.steps as Step[]) {
      const lead = mates.get(c), tag = `${s.act} ${s.stage ?? ''} ${s.npc ?? s.script ?? ''}`;
      if (lead) for (const until = Date.now() + (LATE ? 20 : 1) * PATIENCE; stageOf(lead, plan) < (LATE ? last : s.stage ?? -1) && Date.now() < until; await nap(200)) if (!LATE && s.cell && s.pos && c.cell !== s.cell) await c.go(s.cell, s.pos); // beside the one who leads
      if (lead && !LATE) await nap(2000); // what they are given for being beside the one who leads comes a moment later
      const started = Date.now();
      let first = '';
      for (;;) {
        if (s.stage !== undefined && stageOf(c, plan) >= s.stage) break;
        c.playing = { plan, step: s };
        try {
          if (s.act === 'script' && !(s as Any).reach) c.asScript();
          const seams = (s.seams ?? []).filter((e) => e['k'] !== 'dead' || !!e['counts'] || (c.me.dead[lc(e['npc'])] ?? 0) < Number(e['n'] ?? 1));
          await libs.s710.playStep(ctx, c, built.cells, plan, { ...s, seams }, 0);
          break;
        } catch (e) {
          const why = String((e as Error).message).split('\n')[0]!.slice(0, 230);
          first ||= why;
          await c.cmd('bot:bye').catch(() => {});
          if (Date.now() - started > PATIENCE) { never.push(`#${i}${lead ? ' (friend)' : ''} at ${stageOf(c, plan)}, ${tag}: first "${first}", last "${why}"`); return; }
          await nap(3000);
        }
      }
      if (first) waits.push({ step: tag, ms: Date.now() - started, why: first });
    }
  }));
  clearInterval(watch);
  bad += never.length;
  say(`ROOM ${id}: ${N - never.length} of ${N} ended it in ${Math.round((Date.now() - from) / 1000)} s; ${waits.length} steps had to be tried again; private copies at most ${most}; fights ${JSON.stringify(fights)}`);
  const by = new Map<string, number[]>();
  for (const x of waits) { const k = `${x.step} <- ${x.why.replace(/room\d+/g, 'they').replace(/\d{2,}/g, '#')}`; by.set(k, [...(by.get(k) ?? []), x.ms]); }
  for (const [k, ms] of [...by].sort((a, b) => b[1].length - a[1].length).slice(0, 12)) say(`   again ${ms.length}x, up to ${Math.round(Math.max(...ms) / 1000)} s: ${k}`);
  for (const x of never.slice(0, 12)) say(`   NEVER ${x}`);
}
say(`EVENTS ${[...events].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, n]) => `${k} ${n}`).join('; ')}`);
say(`PEER ${JSON.stringify(w.peer.did)} NOTES ${JSON.stringify([...w.notes].slice(0, 30))}`);
await w.close();
process.exit(bad ? 1 : 0);
