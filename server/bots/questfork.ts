// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// TWO FRIENDS WHO CHOOSE DIFFERENTLY. Every quest with two or more ways through it (quest-plans.mjs --branches: spare or kill, sell
// to the other side, refuse or accept) is played by two characters of the quest model (questmodel.ts) against the real server: what
// both ways have in common together, then each their own way, one after the other with the other standing beside. In both orders,
// as one party and as two strangers. Each plan is played alone first; the same end is what each must have here too.
//
//   ../ci/capped.sh 5 -- npx tsx bots/questfork.ts --data-dir ../play/mwdata --tables <build-tables.sh output> --plans <plans.json of --branches> --out <dir>
//     [--modes "party strangers"] [--filter <regex on the quest>] [--seats 10] [--part 1/4] [--cross] [--minutes 50]
//
//   --cross    not two ways through one quest, but two quests of which one kills, or moves the journal of, somebody the other needs
//
// WHAT IT SAYS, one line each: STOP (a step of a way that ends alone does not go on beside the other's), DIFF (it ends, with another
// journal, rank, pack or list of the dead than alone; `by credit` when party credit wrote it). WHAT IT CANNOT SHOW is in
// questmodel.ts's header: no engine, no script of the game, nobody walks. A DIFF is a question, not a finding.
// PARTED: somebody gone in the world the party shares was asked for again after both had left the party (`--cross`).
import * as fs from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { onLog } from '../src/log';
import { loadLibs, ModelClient, openWorld, type Plan, type Step, type World } from './questmodel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Row = Record<string, unknown>;
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const questId = (p: Plan): string => lc(p.id).replace(/\+\d+$/, '');
const sameStep = (s: Step): string => JSON.stringify([s.act, s.stage, s.npc, s.topic, (s as Any).expectInfo, ((s as Any).choices ?? []).map((c: Any) => c.n)]);
/** How many steps two ways through a quest have in common before they part; null when one is only the shorter of the two. */
export function partAt(a: Plan, b: Plan): number | null {
  const x = a.steps.map(sameStep), y = b.steps.map(sameStep);
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n === x.length || n === y.length ? null : n;
}
export type End = { why: string | null; journal: Record<string, number>; ranks: Record<string, string>; gained: Record<string, number>; dead: Record<string, number>; off: string[] };
/** What a character has now that it did not have alone, and the other way round. */
export function differs(alone: End, now: End): string[] {
  const out: string[] = [];
  const diff = (what: string, a: Record<string, unknown>, b: Record<string, unknown>): void => { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[k] ?? 0) !== JSON.stringify(b[k] ?? 0)) out.push(`${what} ${k}: alone ${String(a[k] ?? 'none')}, here ${String(b[k] ?? 'none')}`); };
  diff('journal', alone.journal, now.journal);
  diff('rank', alone.ranks, now.ranks);
  diff('got', alone.gained, now.gained);
  diff('dead', alone.dead, now.dead);
  for (const x of now.off) if (!alone.off.includes(x)) out.push(`gone ${x}: only here`);
  for (const x of alone.off) if (!now.off.includes(x)) out.push(`gone ${x}: only alone`);
  return out;
}

async function main(): Promise<void> {
  const { values: v } = parseArgs({ options: { 'data-dir': { type: 'string' }, tables: { type: 'string' }, plans: { type: 'string' }, out: { type: 'string' }, modes: { type: 'string', default: 'party strangers' },
    filter: { type: 'string' }, seats: { type: 'string', default: '10' }, part: { type: 'string', default: '1/1' }, cross: { type: 'boolean' }, minutes: { type: 'string', default: '50' } } });
  if (!v['data-dir'] || !v.tables || !v.plans || !v.out) { process.stderr.write('usage: see the head of questfork.ts\n'); process.exit(2); }
  const say = (s: string): void => { process.stderr.write(s + '\n'); };
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((s: string, ...r: never[]) => (typeof s === 'string' && s.startsWith('{"ts"') ? true : write(s, ...r))) as typeof process.stdout.write;
  fs.mkdirSync(v.out, { recursive: true });
  const libs = await loadLibs(), built = JSON.parse(fs.readFileSync(v.plans, 'utf8')) as { plans: Plan[]; cells: Row };
  Object.assign(libs.s710.PACE, { states: false, move: 0, snap: 0, seam: 0, global: 10, poll: 10 });
  const { stepPassed } = await import(pathToFileURL(join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', '_qmrun.mjs')).href) as Any;
  const re = v.filter ? new RegExp(v.filter, 'i') : null, [k, n] = v.part!.split('/').map(Number) as [number, number];
  const all = built.plans.filter((p) => p.steps.length > 0 && !/unplayable/.test((p as Any).class ?? ''));
  type Duel = { a: Plan; b: Plan; at: number };
  let duels: Duel[] = [];
  if (v.cross) duels = crossing(all.filter((p) => !p.id.includes('+')));
  else {
    const of = new Map<string, Plan[]>();
    for (const p of all) of.set(questId(p), [...(of.get(questId(p)) ?? []), p]);
    for (const l of of.values()) for (const [i, a] of l.entries()) for (const b of l.slice(i + 1)) { const at = partAt(a, b); if (at !== null) duels.push({ a, b, at }); }
  }
  duels = duels.filter((d) => !re || re.test(d.a.id) || re.test(d.b.id));
  const quests = [...new Set(duels.map((d) => questId(d.a)))].filter((_, i) => i % n === k - 1), mine = new Set(quests);
  duels = duels.filter((d) => mine.has(questId(d.a)));
  const w = await openWorld(built.plans, v['data-dir'], v.tables, { realChecks: true, libs });
  const log: string[] = [];
  const stop = onLog((e) => { const l = JSON.stringify(e); if (/party_credit|helper|party_step/.test(l)) log.push(l); });
  const until = Date.now() + Number(v.minutes) * 60_000;
  let label = 0;
  const ctx = { log: () => {}, sleep: (ms: number) => nap(Math.min(ms, 10)), serverLogSince: (m: number) => ({ text: log.slice(m).join('\n') + '\n', mark: log.length }) };
  type Seat = { c: ModelClient; plan: Plan; why: string | null; last: number | null; missed: Row[]; notes: string[]; credited: number };
  const seat = async (plan: Plan): Promise<Seat> => {
    const c = await ModelClient.join(w, `fork${v.part!.replace('/', '')}${v.cross ? 'x' : ''}-${label++}`);
    c.keepsMenus = c.opensMenus = true;
    (c as Any).dice = [...plan.id].reduce((x, ch) => Math.imul(x, 31) + ch.charCodeAt(0) | 0, 7) || 1; // the same rolls as alone
    return { c, plan, why: null, last: null, missed: [], notes: [], credited: 0 };
  };
  const stageOf = (s: Seat): number | null => s.c.me.journal[questId(s.plan)] ?? null;
  /** One step of a character's own way; false when it ended there. */
  const play = async (s: Seat, i: number, o?: Seat): Promise<boolean> => {
    if (s.why !== null) return false;
    const step = s.plan.steps[i]!, c = s.c, had = stageOf(s);
    if (o && had !== null && had === step.stage && had !== s.last) { // party credit gave it: not played again
      s.credited++; s.last = had;
      s.missed.push(...((step as Any).seams ?? []).filter((x: Row) => ['item', 'journal', 'global', 'faction', 'dead'].includes(String(x['k']))));
      return true;
    }
    // What the runner hands over for a credited step this one has not: a player fetches it.
    const need: Row[] = s.missed.filter((x) => x['k'] === 'item' ? x['id'] !== 'gold_001' && (c.me.items[lc(x['id'])] ?? 0) < Number(x['total'] ?? x['n'] ?? 1) && (o?.c.me.items[lc(x['id'])] ?? 0) > 0
      : x['k'] === 'journal' ? !((c.me.journal[lc(x['quest'])] ?? -1) >= Number(x['value'])) : x['k'] === 'global' ? c.me.globals[lc(x['name'])] !== x['value'] : x['k'] === 'dead' ? !((c.me.dead[lc(x['npc'])] ?? 0) >= Number(x['n'] ?? 1)) : true);
    s.missed = [];
    const seams = [...need, ...((step as Any).seams ?? []).filter((x: Row) => !(o && x['k'] === 'dead' && (c.me.dead[lc(x['npc'])] ?? 0) >= Number(x['n'] ?? 1)))];
    c.playing = { plan: s.plan, step };
    for (const x of [s, o]) { const p = x && w.server.roster.get(x.c.playerId); if (p) p.lastInputAt = Date.now(); } // both are at the keyboard
    if (step.act === 'script' && !step.reach) c.asScript();
    if ((step as Any).spots) c.asPlaced();
    try { await libs.s710.playStep(ctx, c, built.cells, s.plan, { ...step, seams }, 0); }
    catch (e) { s.why = `${step.act} ${step.stage ?? ''} ${step.npc ?? ''} (journal ${had}${stepPassed(had, step) ? ', past it' : ''}): ${String((e as Error).message).split('\n')[0]!.slice(0, 260)}`; if ((c as Any).talk) await c.cmd('bot:bye').catch(() => {}); return false; }
    s.last = stageOf(s);
    return true;
  };
  /** `o` goes wherever `c` goes, and is there before anything is said or struck. */
  const beside = (c: ModelClient, o: ModelClient): (() => void) => {
    const go = c.go.bind(c);
    c.go = async (cell, pos) => { await go(cell, pos); if (!o.closed) await o.go(cell, [pos[0]! + 60, pos[1]!, pos[2]!]); };
    return () => { delete (c as Any).go; };
  };
  const endOf = (s: Seat): End => {
    const c = s.c as Any, me = s.c.me, cells = [...new Set(s.plan.steps.map((x) => x.cell).filter(Boolean))] as string[];
    const off = cells.flatMap((cell) => [...(c.offRefs.get(cell) ?? [])].map((x: string) => w.data.recOf(x) ?? x));
    const deadHere = cells.flatMap((cell) => (w.data.inCell.get(cell) ?? []).filter((b: Any) => c.deadRefs.has(b.refKey)).map((b: Any) => `dead:${b.rec}`));
    return { why: s.why, journal: { ...me.journal }, ranks: Object.fromEntries([...me.factions].map(([f, x]) => [f, `${x.rank}|${x.reputation}|${x.expelled}`])), gained: { ...me.gained }, dead: { ...me.dead }, off: [...new Set([...off, ...deadHere])].sort() };
  };
  /** Everybody goes once more to every place of their way: what the server shows them there now. */
  const look = async (s: Seat): Promise<void> => { for (const cell of new Set(s.plan.steps.filter((x) => x.cell && x.pos).map((x) => x.cell!))) await s.c.go(cell, s.plan.steps.find((x) => x.cell === cell && x.pos)!.pos!); await nap(60); };
  const alone = new Map<string, Promise<End>>();
  const solo = (p: Plan): Promise<End> => { let r = alone.get(p.id); if (!r) alone.set(p.id, r = (async () => { const s = await seat(p); for (let i = 0; i < p.steps.length && s.why === null; i++) await play(s, i); await look(s); const e = endOf(s); s.c.close(); return e; })()); return r; };
  const lines: string[] = [], put = (l: string): void => { lines.push(l); say(l); fs.appendFileSync(join(v.out!, `fork-${v.part!.replace('/', '-')}${v.cross ? '-cross' : ''}.txt`), l + '\n'); };
  const count = { duels: 0, clean: 0, stops: 0, diffs: 0, skipped: 0, late: 0, parted: 0 };
  const duel = async (d: Duel, mode: string, first: 'a' | 'b'): Promise<void> => {
    const ends = { a: await solo(d.a), b: await solo(d.b) };
    if (ends.a.why || ends.b.why) { count.skipped++; return; }
    const a = await seat(d.a), b = await seat(d.b), mark = log.length, party = mode === 'party';
    try {
      if (party) {
        a.c.tc.sendEvent('PartyInvite', { name: b.c.name });
        for (const end = Date.now() + 5_000; !together(w, a.c, b.c) && Date.now() < end; await nap(20)) b.c.tc.sendEvent('PartyAccept', { acct: w.server.roster.get(a.c.playerId)!.accountKey });
        if (!together(w, a.c, b.c)) throw new Error('they are no party');
      }
      const [x, y] = first === 'a' ? [a, b] : [b, a];
      let undo = beside(x.c, y.c);
      for (let i = 0; i < d.at; i++) { // the common way: the first one, then the other whatever credit did not give
        await play(x, i, y);
        undo(); undo = beside(y.c, x.c);
        await play(y, i, x);
        undo(); undo = beside(x.c, y.c);
      }
      const fork = log.length;
      for (let i = d.at; i < x.plan.steps.length; i++) await play(x, i, y);
      const between = stageOf(y);
      if (v.cross) { await x.c.go(...AWAY); await nap(2_600); } // both go there, as anybody walks from one job to the next: a death only lent (1180, 1470) ends at the 2 s pass
      undo(); undo = beside(y.c, x.c);
      for (let i = d.at; i < y.plan.steps.length; i++) {
        if (await play(y, i, x) || !party || !GONE.test(y.why ?? '') || y.notes.length) continue;
        // Gone in the world the party shares, which is the leader's: is the person there in the friend's own, once they part?
        y.notes.push(y.why!); y.why = null; undo();
        y.c.tc.sendEvent('PartyLeave', {}); x.c.tc.sendEvent('PartyLeave', {});
        for (const end = Date.now() + 5_000; together(w, a.c, b.c) && Date.now() < end; await nap(20));
        await y.c.go(...AWAY); await nap(2_600); await look(y); i--; // who is spared a death (1180) has the dead back at the first 2 s pass (respawndead.ts) after they left the place
      }
      undo();
      await look(x); await look(y);
      const credits = (s: Seat): string[] => log.slice(mark).filter((l) => l.includes(`"to":"${s.c.name}"`)).map((l) => { const e = JSON.parse(l) as Row; return `${String(e['event'] ?? e['msg']).replace('quest.party_credit', 'credit')}${e['questId'] ? ` ${String(e['questId'])} ${String(e['index'])}` : ''}${e['item'] ? ` ${String(e['item'])}` : ''}`; });
      const crossed = log.slice(fork).filter((l) => l.includes('"quest.party_credit"')).map((l) => JSON.parse(l) as Row).filter((e) => [a.c.name, b.c.name].includes(String(e['to']))).map((e) => `${String(e['questId'])} ${String(e['index'])}->${e['to'] === x.c.name ? 'first' : 'second'}`);
      let bad = false;
      for (const [who, s, end] of [['first', x, first === 'a' ? ends.a : ends.b], ['second', y, first === 'a' ? ends.b : ends.a]] as [string, Seat, End][]) {
        const x3 = s.why ? [] : differs(end, endOf(s));
        fs.appendFileSync(join(v.out!, `fork-${v.part!.replace('/', '-')}${v.cross ? '-cross' : ''}.jsonl`), JSON.stringify({ mode, quest: questId(s.plan), plan: s.plan.id, beside: (s === x ? y : x).plan.id, who, at: d.at, why: s.why, diff: x3, credit: credits(s), parted: s.notes, stoodAt: who === 'second' ? between : null }) + '\n');
        const id = `${mode} ${s.plan.id} beside ${(s === x ? y : x).plan.id}, ${who}`;
        if (s.notes.length) { count.parted++; put(`PARTED ${id}: ${s.why ? 'LOST FOR GOOD' : 'there again in their own world'}: ${s.notes[0]}`); }
        if (s.why) { bad = true; count.stops++; put(`STOP ${id}: ${s.why}${who === 'second' ? `; stood at ${between} after the first one's way` : ''}; credit: ${credits(s).slice(-8).join(', ') || 'none'}`); }
        else { const x2 = x3.filter((l) => !(party && /^got gold_001/.test(l))); if (x2.length) { bad = true; count.diffs++; put(`DIFF ${id}: ${x2.join('; ')}${credits(s).length ? `; by credit: ${credits(s).slice(-10).join(', ')}` : ''}`); } }
      }
      if (crossed.length) put(`CROSSED ${mode} ${x.plan.id} then ${y.plan.id}: ${crossed.join(', ')}`);
      count.duels++;
      if (!bad) count.clean++;
    } finally { a.c.close(); b.c.close(); }
  };
  const queue: (() => Promise<void>)[] = [];
  for (const mode of v.modes!.split(/\s+/)) for (const d of duels) for (const first of ['a', 'b'] as const) queue.push(async () => {
    if (Date.now() > until) { count.late++; return; }
    await duel(d, mode, first).catch((e) => put(`BROKEN ${mode} ${d.a.id} and ${d.b.id}: ${String((e as Error).message).slice(0, 300)}`));
  });
  // Two of one quest never at once: a body one duel needs is not another's.
  const jobs = duels.length * 2, byQuest = new Map<string, (() => Promise<void>)[]>();
  queue.forEach((q, i) => { const d = duels[Math.floor((i % jobs) / 2)]!, key = questId(d.a); byQuest.set(key, [...(byQuest.get(key) ?? []), q]); });
  const lanes = [...byQuest.values()].sort((x, y) => y.length - x.length);
  put(`${duels.length} pairs of ways in ${byQuest.size} quests, part ${v.part}, ${v.modes}${v.cross ? ', cross' : ''}`);
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Number(v.seats) }, async () => { for (let l; (l = lanes.shift());) for (const q of l) await q(); }));
  stop();
  const stopped = (await Promise.all([...alone].map(async ([id, p]) => { const e = await p; return e.why ? `${id}: ${e.why}` : null; }))).filter(Boolean);
  for (const s of stopped) put(`ALONE ${s}`);
  put(`FORKS ${JSON.stringify(count)} in ${Math.round((Date.now() - t0) / 1000)} s`);
  await w.close();
}

/** Is `b` in `a`'s party, by the server's own word? */
/** What a step says when the person it needs is not there. */
/** A room no plan of the two needs: out of sight of any of their places. */
const AWAY: [string, [number, number, number]] = ['seyda neen, census and excise office', [0, 0, 0]];
const GONE = /is disabled in|lies dead|not here|is not in/;
export function together(w: World, a: ModelClient, b: ModelClient): boolean {
  const key = (c: ModelClient): string => w.server.roster.get(c.playerId)?.accountKey ?? '?';
  return w.server.social.partyMembers(key(a)).includes(key(b));
}

/** Two quests that touch: one of them kills somebody the other speaks with, or writes the other's journal. */
export function crossing(plans: Plan[]): { a: Plan; b: Plan; at: number }[] {
  const victims = (p: Plan): Set<string> => new Set(p.steps.flatMap((s) => [...(s.act === 'kill' ? [lc(s.npc)] : []), ...((s as Any).seams ?? []).filter((x: Row) => x['k'] === 'dead').map((x: Row) => lc(x['npc']))]));
  const speakers = (p: Plan): Set<string> => new Set(p.steps.filter((s) => s.act === 'talk' && s.npc).map((s) => lc(s.npc)));
  const v = plans.map(victims), sp = plans.map(speakers), out: { a: Plan; b: Plan; at: number }[] = [];
  for (const [i, a] of plans.entries()) for (const [j, b] of plans.entries()) if (i !== j && questId(a) !== questId(b) && [...v[i]!].some((x) => sp[j]!.has(x)) && !(j < i && [...v[j]!].some((x) => sp[i]!.has(x)))) out.push({ a, b, at: 0 });
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(0), (e) => { process.stderr.write(`${String((e as Error).stack ?? e)}\n`); process.exit(1); });
