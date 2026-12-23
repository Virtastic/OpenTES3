// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// CAN STRANGERS STEAL A QUEST? The plans of the quest model (questmodel.ts) say which things a quest asks for and put them in the
// pack. Here nothing is put there: the player goes where the retail files have the thing and takes it from the server, by the
// client's own messages, while several strangers want everything that lies in the same place:
//   alone  nobody else: the measure (a source that gives nothing here is not one for a new character, and the next is tried)
//   first  the strangers have taken, bought, lifted, killed and looted all they can before the player comes
//   same   they and the player do it at the same moment
//   after  they come when the player has it, before the player brings it where the quest wants it
// Then the plan goes on to its end: the thing has to count there.
//
//   npx tsx bots/questthieves.ts --data-dir ../play/mwdata --tables <build-tables.sh output> --out <dir>
//     [--orders "alone first same after"] [--hows "chest ground pocket buy body victim"] [--plans <regex>] [--strangers 4] [--built plans.json] [--foot foot.json]
//
// THE LINE THAT COUNTS is THIEVES, one for each order: of the things that can be had alone, how many were had at once, how many later
// (and how long the longest wait was, on the game's clock) and how many never. A BLOCKED line is a quest a stranger can stop.
// WHAT IT PROVES: whom the server gives which thing, and when. WHAT IT DOES NOT: the simulator is a stand-in (a blow kills, nobody is
// noticed at a pocket, levelled lists give nothing), and no window, price or walk is here.
import * as fs from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { keyOf, loadLibs, ModelClient, openWorld, playMode, refOf, type Plan, type Step, type World } from './questmodel';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Row = Record<string, unknown>;
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const OUTDOOR = /^(-?\d+),(-?\d+)$/;

/** `victim`: a quest that has somebody killed and wants what they carried. The strangers kill and strip them first, at the same moment, or after. */
export const HOWS = ['chest', 'ground', 'pocket', 'buy', 'body', 'victim'] as const;
export type How = typeof HOWS[number];
export const ORDERS = ['alone', 'first', 'same', 'after'] as const;
export type Order = typeof ORDERS[number];
/** The names of a run's characters begin with it: no two runs in one world may share one. */
export const tagOf = (how: How, order: Order): string => `h${HOWS.indexOf(how)}${ORDERS.indexOf(order)}`;
/** One place a thing can be had. `rec`: whose pocket, body, shelf or chest (the thing itself where it lies on the ground). */
export interface Source { how: How; item: string; rec: string; refKey: string; cell: string; pos: number[] }

/** What the retail files put where. */
export class Things {
  private readonly inv = new Map<string, { id: string; n: number; restock: boolean }[]>();
  private readonly deals = new Map<string, number>(); // what an actor trades in (AIDT's services)
  private readonly kind = new Map<string, number>(); // the service a thing falls under
  private readonly where = new Map<string, { refKey: string; cell: string }[]>();
  private readonly recs = new Map<string, string>();
  private readonly pos: Record<string, Record<string, number[]>>;
  constructor(esm: Any, files: string[], placed: Map<string, { id: string; cell: string }>, tables: string, private readonly actor: (rec: string) => boolean) {
    // A room without a door is the makers' own (toddtest and its crate of all books): nobody gets there.
    const { links } = JSON.parse(fs.readFileSync(join(tables, 'door-links.json'), 'utf8')) as { links: Record<string, string[]> }, doors = new Set([...Object.keys(links), ...Object.values(links).flat()]);
    const SERVICE: Record<string, number> = { WEAP: 1, ARMO: 2, CLOT: 4, BOOK: 8, INGR: 0x10, LOCK: 0x20, PROB: 0x40, LIGH: 0x80, APPA: 0x100, REPA: 0x200, MISC: 0x400, ALCH: 0x2000 };
    for (const f of files) for (const r of esm.readRecords(f)) {
      const id = lc(esm.zstr(esm.sub(r, 'NAME')));
      if (SERVICE[r.type]) this.kind.set(id, SERVICE[r.type]!);
      if (r.type !== 'NPC_' && r.type !== 'CREA' && r.type !== 'CONT') continue;
      this.inv.set(id, (r.subs as [string, Buffer][]).filter(([k, v]) => k === 'NPCO' && v.length >= 36).map(([, v]) => ({ id: lc(esm.zstr(v.subarray(4, 36))), n: Math.abs(v.readInt32LE(0)), restock: v.readInt32LE(0) < 0 })));
      const ai = esm.sub(r, 'AIDT') as Buffer | undefined;
      if (r.type !== 'CONT') this.deals.set(id, ai && ai.length >= 12 ? ai.readUInt32LE(8) : 0);
    }
    for (const [k, p] of placed) {
      const m = /^c:(\d+):(\d+)$/.exec(k);
      if (!m || !p.cell || !(OUTDOOR.test(p.cell) || doors.has(p.cell))) continue;
      const refKey = `c:${m[1]}:${Number(m[2]) + 1}`;
      this.recs.set(refKey, p.id);
      (this.where.get(p.id) ?? this.where.set(p.id, []).get(p.id)!).push({ refKey, cell: p.cell });
    }
    this.pos = JSON.parse(fs.readFileSync(join(tables, 'ref-positions.json'), 'utf8')) as Record<string, Record<string, number[]>>;
  }
  recOf(refKey: string): string | undefined { return this.recs.get(refKey); }
  isActor(rec: string): boolean { return this.actor(rec); }
  trades(rec: string): boolean { return ((this.deals.get(rec) ?? 0) & 0x3fff) !== 0; }
  /** What the simulator reads in it: the record's own list (what a levelled list would roll is not here). */
  contents(rec: string): { id: string; n: number; restock: boolean }[] { return (this.inv.get(rec) ?? []).filter((i) => i.n > 0 && this.kind.has(i.id) || i.id === 'gold_001'); }
  private place(refKey: string, cell: string): number[] {
    const m = OUTDOOR.exec(cell), k = refKey.replace(/\d+$/, (n) => String(Number(n) - 1));
    return this.pos[cell]?.[k] ?? (m ? [Number(m[1]) * 8192 + 4096, Number(m[2]) * 8192 + 4096, 100] : [0, 0, 0]);
  }
  sources(item: string, how: How): Source[] {
    const out: Source[] = [], at = (rec: string): void => { for (const p of this.where.get(rec) ?? []) out.push({ how, item, rec, ...p, pos: this.place(p.refKey, p.cell) }); };
    if (how === 'victim') return out;
    if (how === 'ground') at(item);
    else for (const [rec, inv] of this.inv) {
      if (this.actor(rec) !== (how !== 'chest') || !inv.some((i) => i.id === item && i.n > 0)) continue;
      if (how === 'buy' && !((this.deals.get(rec) ?? 0) & (this.kind.get(item) ?? 0))) continue;
      at(rec);
    }
    return out;
  }
}

/** The simulator's answers for what is in a chest, a pocket or a body, and to a hand in a pocket. */
export function keepShop(w: World, things: Things): void {
  const tc = w.peer.tc, box = tc.inbox.events, was = box.push, send = tc.sendEvent.bind(tc), dead = new Set<string>();
  const tag = (v: Row): string => `${keyOf(v['ref'])}|${String(v['vphase'] ?? '')}`;
  tc.sendEvent = ((name: string, v: Row) => { if (name === 'ActorDeath') dead.add(tag(v)); else if (name === 'ActorRevive') dead.delete(tag(v)); return send(name, v as never); }) as typeof tc.sendEvent;
  box.push = (...evs): number => {
    for (const e of evs) {
      const v = e.value as Row;
      if (e.name === 'PickpocketRoll') send('PickpocketVerdict', { rollId: Number(v['rollId']), detected: false, chance: 50 });
      if (e.name !== 'ContainerSeedAsk') continue;
      const rec = things.recOf(keyOf(v['ref']) ?? '');
      if (!rec) continue;
      const list = things.contents(rec), body = v['corpse'] !== undefined || dead.has(tag(v));
      send('ContainerOpen', { ref: v['ref'], cellKey: v['cellKey'], contents: list.map(({ id, n }) => ({ id, n })), ...(v['vphase'] !== undefined ? { vphase: v['vphase'] } : {}), ...(v['corpse'] !== undefined ? { corpse: v['corpse'] } : {}),
        ...(things.isActor(rec) && !body ? { gold: things.trades(rec) ? 500 : 0, restocking: list.filter((i) => i.restock).map((i) => i.id) } : {}) } as never);
    }
    return was.apply(box, evs);
  };
}

/** What one character does with their hands: the client's messages, and the server's answers to them. */
export class Hands {
  private static readonly all = new WeakMap<ModelClient, Hands>();
  static of(c: ModelClient): Hands { let h = Hands.all.get(c); if (!h) Hands.all.set(c, (h = new Hands(c))); return h; }
  private op = 1000;
  private readonly heard: string[] = []; // the last of what the server said, for a try that failed
  private readonly open = new Map<string, (v: Row | null) => void>();
  private readonly ops = new Map<number, (v: Row) => void>();
  private constructor(private readonly c: ModelClient) {
    const box = c.tc.inbox.events, was = box.push;
    box.push = (...evs): number => {
      for (const e of evs) {
        const v = e.value as Row;
        if (this.heard.push(e.name) > 12) this.heard.shift();
        if (e.name === 'ContainerState') { const k = keyOf(v['ref']) ?? ''; this.open.get(k)?.(v); this.open.delete(k); }
        else if (e.name === 'ContainerOpResult' || e.name === 'ObjectTakeResult') { this.ops.get(Number(v['opId']))?.(v); this.ops.delete(Number(v['opId'])); }
      }
      return was.apply(box, evs);
    };
  }
  private async asked(name: string, s: Source, more: Row): Promise<Row> {
    const opId = ++this.op, said = new Promise<Row>((r) => { this.ops.set(opId, r); setTimeout(() => r({ ok: false, reason: 'no answer in 8 s' }), 8_000).unref(); });
    this.c.tc.sendEvent(name, { ref: refOf(s.refKey), cellKey: s.cell, opId, ...more } as never);
    return said;
  }
  /** What is in it, for them: null when the server does not say (locked, not in their world). */
  async look(s: Source): Promise<{ id: string; n: number }[] | null> {
    const ask = (): Promise<Row | null> => {
      const said = new Promise<Row | null>((r) => { this.open.set(s.refKey, r); setTimeout(() => r(null), 5_000).unref(); });
      this.c.tc.sendEvent('ContainerOpen', { ref: refOf(s.refKey), cellKey: s.cell, contents: [] });
      return said;
    };
    let v = await ask();
    if (!v && s.how === 'chest') { this.c.tc.sendEvent('ObjectLock', { ref: refOf(s.refKey), cellKey: s.cell, hand: true }); v = await ask(); } // a pick or a spell on the lock
    return v && ((v['items'] ?? []) as { id: string; n: number }[]);
  }
  async take(s: Source, id: string, n: number, pick = false): Promise<string> {
    const r = s.how === 'ground' ? await this.asked('ObjectTakeRequest', s, {}) : await this.asked('ContainerOpRequest', s, { op: 'take', itemId: id, n, ...(pick ? { pick: true } : {}) });
    if (r['ok'] !== true) return String(r['reason'] ?? 'refused');
    this.c.took(id, n);
    return 'ok';
  }
  async buy(s: Source, id: string, n: number): Promise<string> {
    const got = await this.take(s, id, n);
    if (got !== 'ok') return got;
    this.c.tc.sendEvent('BarterDone', { ref: refOf(s.refKey), cellKey: s.cell, got: [{ id, n }], gave: [], gold: -10 });
    await this.asked('ContainerOpRequest', s, { op: 'gold', goldDelta: 10 });
    return 'ok';
  }
  /** Is the holder alive for them? null: nobody of that name is there. */
  async lives(rec: string): Promise<boolean | null> { const p = (JSON.parse(String(await this.c.eval('window.omw.state.actorProbe'))) as Record<string, { dead: boolean }>)[rec]; return p ? !p.dead : null; }

  /** One try at the thing the way `s` says. 'ok', or why not. */
  async tryFor(s: Source): Promise<string> {
    const c = this.c, had = c.me.items[s.item] ?? 0;
    if (s.how === 'ground') return this.take(s, s.item, 1);
    if (s.how !== 'chest') {
      const lives = await this.lives(s.rec);
      if (lives === null) return 'the one who has it is not there';
      if (lives && s.how === 'body') {
        await c.cmd(`hitn:${s.rec}:1`);
        for (let i = 0; i < 20 && (c.me.items[s.item] ?? 0) <= had; i++) await nap(10); // the server may pay a quest's thing itself
        if ((c.me.items[s.item] ?? 0) > had) return 'ok';
        if (await this.lives(s.rec)) return `the blow did not land: ${c.lines.slice(-1).join().slice(0, 120)}; heard ${this.heard.join(' ')}`;
      }
    }
    const inside = await this.look(s);
    if (!inside) return 'the server does not say what is in it';
    if (!inside.some((i) => lc(i.id) === s.item && i.n > 0)) return 'it is not in there';
    if (s.how === 'buy' && await this.lives(s.rec)) return this.buy(s, s.item, 1);
    return this.take(s, s.item, 1, s.how !== 'chest' && await this.lives(s.rec) === true);
  }
  /** Everything there is, by one way: a stranger who leaves nothing. */
  async strip(s: Source, way: 'lift' | 'buy' | 'kill'): Promise<string> {
    if (s.how === 'ground') return this.take(s, s.item, 1);
    const stood = s.how !== 'chest' && await this.lives(s.rec);
    if (way === 'kill' && stood) await this.c.cmd(`hitn:${s.rec}:1`);
    const alive = s.how !== 'chest' && await this.lives(s.rec) === true, inside = await this.look(s);
    if (!inside) return `closed (${this.heard.slice(-4).join(' ')})`;
    let took = 0;
    // The thing itself first: at the same moment that is the race.
    let got = 'it is not in there';
    for (const i of [...inside].sort((a, b) => Number(lc(b.id) === s.item) - Number(lc(a.id) === s.item))) {
      const r = way === 'buy' && alive ? await this.buy(s, lc(i.id), i.n) : await this.take(s, lc(i.id), i.n, alive);
      if (r === 'ok') took++;
      if (lc(i.id) === s.item) got = r;
    }
    if (!s.item) return `${stood === null ? 'nobody there' : !stood ? 'found dead' : alive ? 'NOT KILLED' : 'killed'}, took ${took} of ${inside.length}`;
    return got;
  }
}
const WAYS = ['lift', 'buy', 'kill'] as const;

/** What the rivals of questcrowd.ts can do besides (its `Act`): they strip whatever the step they see needs. */
export function stealing(things: Things): Record<string, (rival: ModelClient, now: { step: Step }, w: World) => Promise<boolean>> {
  const steal = (hows: readonly How[], way: typeof WAYS[number]) => async (rival: ModelClient, now: { step: Step }): Promise<boolean> => {
    let did = false;
    for (const x of itemsOf(now.step)) for (const how of hows) for (const s of things.sources(x.id, how).slice(0, 2)) { await rival.go(s.cell, s.pos); did = (await Hands.of(rival).strip(s, way)) === 'ok' || did; }
    return did;
  };
  return { rob: steal(['chest', 'ground'], 'lift'), pick: steal(['pocket'], 'lift'), buy: steal(['buy'], 'buy'), loot: steal(['body'], 'kill') };
}
export const itemsOf = (s: Step): { id: string; n: number }[] => ((s.seams ?? []) as Row[]).filter((x) => x['k'] === 'item' && lc(x['id']) !== 'gold_001' && Number(x['n']) <= 3).map((x) => ({ id: lc(x['id']), n: Number(x['n']) }));

/** Everybody a plan speaks of and does not want dead. Nobody kills the one who waits for the thing to get it: that stops the quest in the original too. */
const peopleOf = (p: Plan): Set<string> => new Set(p.steps.flatMap((s) => [s.npc, s.then, s.beside, s.reach?.npc, ...((s.seams ?? []) as Row[]).map((x) => x['npc'])]).filter(Boolean).map(lc).filter((x) => !p.steps.some((s) => victimsOf(s).some((v) => v.npc === x))));

/** Whom a step has killed, where. */
export const victimsOf = (s: Step): { npc: string; cell: string; pos: number[] }[] => [...(s.act === 'kill' && s.npc && s.cell && s.pos ? [{ npc: lc(s.npc), cell: s.cell, pos: s.pos }] : []),
  ...((s.seams ?? []) as Row[]).filter((x) => x['k'] === 'dead' && x['cell'] && x['pos']).map((x) => ({ npc: lc(x['npc']), cell: String(x['cell']), pos: x['pos'] as number[] }))];

/** `hours`, `seconds`: from the first try to the thing in the hand, on the game's clock and on ours. */
export interface Case { plan: string; item: string; how: How; order: Order; rec: string; cell: string; got: boolean; hours: number; seconds: number; why: string; strangers: string[]; kept: boolean }

/** Plays `plans` once in one order: what they need is had `how` where that is possible, by the next way in HOWS where it is not. */
export async function steals(o: { w: World; libs: Any; things: Things; plans: Plan[]; cells: Row; foot: Row; how: How; order: Order; dir: string; strangers: number; limitHours: number; good?: Map<string, Source>; log?: (s: string) => void; tag: string }): Promise<{ cases: Case[]; ended: Map<string, string> }> {
  const { w, things, order } = o, cases: Case[] = [], used = new Map<string, number>();
  let gang: ModelClient[] = [], of = '', n = 0;
  const advance = (h: number): void => { (w.server as unknown as { api: { world: { advanceTime(h: number): void } } }).api.world.advanceTime(h); };
  const clean = (): void => { for (const c of gang) c.close(); gang = []; };
  const call = async (c: ModelClient, plan: Plan): Promise<void> => {
    if (order === 'alone' || of === `${c.name}|${plan.id}`) return;
    clean();
    of = `${c.name}|${plan.id}`;
    gang = await Promise.all(Array.from({ length: o.strangers }, () => ModelClient.join(w, `${o.tag}Thief${++n}`)));
  };
  // The victims of the plan: what the step that has them killed takes, with the strangers and without.
  let now: { c: ModelClient; plan: Plan; at: number; of: { npc: string; cell: string }[]; said: string[]; busy: Promise<void>; next?: () => Promise<void> } | null = null;
  const kill = async (v: { npc: string; cell: string; pos: number[] }, said: string[]): Promise<void> => {
    const at = w.data.at.get(v.npc)?.find((p) => p.cell === v.cell);
    if (!at) { said.push('nobody of that name stands there'); return; }
    await Promise.all(gang.map((g) => g.go(v.cell, v.pos)));
    said.push(...await Promise.all(gang.map((g) => Hands.of(g).strip({ how: 'body', item: '', rec: v.npc, refKey: at.refKey, cell: v.cell, pos: v.pos }, 'kill'))));
  };
  const lasts: Case[] = []; // the last step of a plan: only the plan's end says whether it went on
  const closeStep = async (got: boolean): Promise<void> => {
    const x = now;
    now = null;
    if (!x) return;
    const seconds = (Date.now() - x.at) / 1000;
    await x.busy;
    await x.next?.();
    for (const v of x.of) {
      const one: Case = { plan: x.plan.id, item: v.npc, how: 'victim', order, rec: v.npc, cell: v.cell, got, hours: 0, seconds, why: '', strangers: x.said, kept: true };
      cases.push(one);
      if (!got) lasts.push(one);
      o.log?.(`${order} victim ${x.plan.id} ${v.npc} in ${v.cell}: ${got ? 'done' : 'the last step'}, ${seconds.toFixed(1)} s; strangers ${x.said.join('; ')}`);
    }
  };
  const onStep = async (c: ModelClient, plan: Plan, step: Step): Promise<void> => {
    await closeStep(now?.c === c && now.plan === plan);
    const them = victimsOf(step), said: string[] = [];
    if (!them.length) return;
    await call(c, plan);
    const all = async (): Promise<void> => { for (const v of them) await kill(v, said); };
    if (order === 'first') await all();
    now = { c, plan, at: Date.now(), of: them, said, busy: order === 'same' ? all() : Promise.resolve(), ...(order === 'after' ? { next: all } : {}) };
  };
  w.fetch = o.how === 'victim' ? undefined : async (c, item) => {
    const plan = c.playing?.plan;
    if (!plan) return false;
    if (lc((c.playing!.step as Step & { item?: string }).item) === item && (c.me.items[item] ?? 0) > 0) return false; // the server paid it with the kill before (key_hircine2); the runner wants to see one more come
    const key = `${plan.id}|${item}`, seen = `${c.name}|${key}`, back = { cell: c.cell, pos: c.pos };
    const nth = used.get(seen) ?? 0, known = o.good?.get(`${o.how}|${key}|${nth}`); // the second one of two lies in the next place, or with the same trader
    const theirs = peopleOf(plan), from = [o.how, ...HOWS.filter((h) => h !== o.how)].map((h) => things.sources(item, h).filter((s) => h !== 'body' || !theirs.has(s.rec))).find((l) => l.length) ?? [], list = known ? [known] : order === 'alone' ? [...from.slice(nth, nth + 6), ...from.slice(0, nth)] : from.slice(nth, nth + 1);
    if (!list.length) return false; // it comes another way (a line hands it over, a script puts it there): the plan's own word
    used.set(seen, nth + 1);
    await call(c, plan);
    const said: string[] = [], raid = async (s: Source): Promise<void> => { said.push(...await Promise.all(gang.map(async (g, i) => `${WAYS[i % 3]}: ${await Hands.of(g).strip(s, s.how === 'body' ? 'kill' : WAYS[i % 3]!)}`))); };
    let done: Case | undefined;
    for (const s of list) {
      if (order !== 'alone') await Promise.all(gang.map((g) => g.go(s.cell, s.pos)));
      if (order === 'first') await raid(s);
      await c.go(s.cell, s.pos);
      const t0 = Date.now(), had = c.me.items[item] ?? 0;
      let hours = 0, why = '';
      const others = order === 'same' ? raid(s) : undefined;
      for (;;) {
        why = await Hands.of(c).tryFor(s);
        if (why === 'ok' || (c.me.items[item] ?? 0) > had) { why = 'ok'; break; }
        if (hours >= (order === 'alone' ? 0 : o.limitHours)) break;
        await nap(200);
        if (Date.now() - t0 > 6_000) { advance(1); hours++; }
      }
      const seconds = (Date.now() - t0) / 1000;
      await others;
      if (order === 'after') await raid(s);
      done = { plan: plan.id, item, how: s.how, order, rec: s.rec, cell: s.cell, got: why === 'ok', hours, seconds, why, strangers: said, kept: (c.me.items[item] ?? 0) > had };
      if (why === 'ok') { if (order === 'alone') o.good?.set(`${o.how}|${key}|${nth}`, s); break; }
    }
    cases.push(done!);
    o.log?.(`${order} ${o.how} ${plan.id} ${item}: ${done!.got ? 'got it' : 'BLOCKED'} from ${done!.how} ${done!.rec} in ${done!.cell}, ${done!.hours} h, ${done!.seconds.toFixed(1)} s${done!.got ? '' : ` (${done!.why})`}${said.length ? `; strangers ${said.join(', ')}` : ''}`);
    await c.go(back.cell, back.pos);
    if (!done!.got) throw new Error(`${item} is not to be had: ${done!.why}`);
    return true;
  };
  const ended = new Map<string, string>();
  try {
    await playMode(w, o.libs, { plans: o.plans, cells: o.cells, foot: o.foot, mode: 'solo', dir: o.dir, seats: 1, size: 1, minutes: 600, log: process.env.QM_TRACE ? (o.log ?? (() => {})) : () => {}, label: o.tag, ...(o.how === 'victim' ? { onStep } : {}) });
    for (const p of o.plans) {
      const f = join(o.dir, 'solo', o.libs.fast.fileOf(p.id)), row = fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as { attempts: { row: Row }[] }).attempts.at(-1)!.row : null;
      ended.set(p.id, !row ? 'not reached' : row['blocked'] ? `at ${String(row['blockedAt'])}: ${String(row['why'] ?? '').replace(/\s+/g, ' ').slice(0, 220)}` : 'ended');
    }
    await closeStep(false);
    for (const c of lasts) { c.got = ended.get(c.plan) === 'ended'; c.why = c.got ? '' : ended.get(c.plan) ?? ''; }
  } finally { clean(); w.fetch = undefined; }
  return { cases, ended };
}

/** One order against the run alone, thing by thing. */
export function count(alone: { cases: Case[]; ended: Map<string, string> }, r: { cases: Case[]; ended: Map<string, string> }): { atOnce: Case[]; later: Case[]; blocked: Case[]; stopped: string[] } {
  const can = new Map(alone.cases.filter((c) => c.got).map((c) => [`${c.plan}|${c.item}`, c.seconds] as const)), mine = r.cases.filter((c) => can.has(`${c.plan}|${c.item}`));
  const late = (c: Case): boolean => c.hours > 0 || c.seconds > can.get(`${c.plan}|${c.item}`)! + 3;
  return { atOnce: mine.filter((c) => c.got && !late(c)), later: mine.filter((c) => c.got && late(c)), blocked: mine.filter((c) => !c.got || !c.kept),
    stopped: [...r.ended].filter(([p, how]) => how !== 'ended' && alone.ended.get(p) === 'ended').map(([p, how]) => `${p} ${how}`) };
}

export async function open(dataDir: string, tables: string, built?: string): Promise<{ libs: Any; plans: (Plan & { class: string })[]; cells: Row; files: string[]; w: World & { close(): Promise<void> }; things: Things }> {
  const libs = await loadLibs(), files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(dataDir, f)).filter((f) => fs.existsSync(f));
  const all = built ? JSON.parse(fs.readFileSync(built, 'utf8')) : libs.plans.buildPlans(files, {});
  const w = await openWorld(all.plans, dataDir, tables, { libs, scale: 30 }); // the live game's clock
  const things = new Things(await import(pathToFileURL(join(import.meta.dirname, '..', 'tools', 'esm-reader.mjs')).href), files, w.data.db.placed, tables, (rec) => w.data.db.npcs.has(rec) || w.data.db.creatures.has(rec));
  keepShop(w, things);
  return { libs, plans: all.plans, cells: all.cells, files, w, things };
}

async function main(): Promise<void> {
  const { values: v } = parseArgs({ options: { 'data-dir': { type: 'string' }, tables: { type: 'string' }, out: { type: 'string' }, orders: { type: 'string', default: ORDERS.join(' ') }, hows: { type: 'string', default: HOWS.join(' ') }, plans: { type: 'string' }, strangers: { type: 'string', default: '4' }, built: { type: 'string' }, foot: { type: 'string' } } });
  if (!v['data-dir'] || !v.tables || !v.out) throw new Error('questthieves: --data-dir <Data Files> --tables <build-tables.sh output> --out <dir>');
  const write = process.stdout.write.bind(process.stdout), say = (s: string): void => { write(s + '\n'); };
  process.stdout.write = ((s: string, ...r: never[]) => (typeof s === 'string' && s.startsWith('{"ts"') && !(process.env.QM_TRACE && s.includes(process.env.QM_TRACE)) ? true : write(s, ...r))) as typeof process.stdout.write;
  const k = await open(v['data-dir'], v.tables, v.built), re = v.plans ? new RegExp(v.plans, 'i') : null;
  const foot = v.foot ? JSON.parse(fs.readFileSync(v.foot, 'utf8')) : k.libs.foot.footprints(k.plans, k.files), good = new Map<string, Source>();
  try {
    for (const how of v.hows!.split(/\s+/) as How[]) {
      const plans = k.plans.filter((p) => p.class !== 'unplayable' && (!re || re.test(p.id)) && (how === 'victim' ? p.steps.some((s) => victimsOf(s).length) && p.steps.some((s) => itemsOf(s).length) : p.steps.some((s) => itemsOf(s).some((x) => k.things.sources(x.id, how).length))));
      let alone: Awaited<ReturnType<typeof steals>> | undefined;
      for (const order of ['alone', ...v.orders!.split(/\s+/).filter((x) => x !== 'alone')] as Order[]) {
        const r = await steals({ w: k.w, libs: k.libs, things: k.things, plans, cells: k.cells, foot, how, order, dir: join(v.out, `${how}-${order}`), strangers: Number(v.strangers), limitHours: 100, good, log: say, tag: tagOf(how, order) });
        if (!alone) { alone = r; say(`THIEVES how=${how} order=alone: ${r.cases.filter((c) => c.got).length} of ${r.cases.length} things had, ${[...r.ended.values()].filter((x) => x === 'ended').length} of ${plans.length} quests ended`); for (const [p, x] of r.ended) if (x !== 'ended') say(`  STOPS ALONE ${p} ${x}`); continue; }
        const n = count(alone, r), worst = n.later.reduce((m, c) => Math.max(m, c.hours), 0);
        say(`THIEVES ${n.blocked.length || n.stopped.length ? 'FAIL' : 'PASS'} how=${how} order=${order}: ${n.atOnce.length} at once, ${n.later.length} later (at most ${worst} game hours, ${Math.max(0, ...n.later.map((c) => c.seconds)).toFixed(1)} s of the run), ${n.blocked.length} blocked; ${[...r.ended.values()].filter((x) => x === 'ended').length} of ${plans.length} quests ended`);
        for (const c of n.later) say(`  LATER ${c.plan} ${c.item} (${c.how} ${c.rec}): ${c.hours} game hours, ${c.seconds.toFixed(1)} s`);
        for (const c of n.blocked) say(`  BLOCKED ${c.plan} ${c.item} (${c.how} ${c.rec} in ${c.cell}): ${c.got ? 'gone from the pack' : c.why}`);
        for (const s of n.stopped) say(`  STOPPED ${s}`);
        if (n.blocked.length || n.stopped.length) process.exitCode = 1;
      }
    }
  } finally { await k.w.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(), (e) => { process.stderr.write(`${String((e as Error).stack ?? e)}\n`); process.exit(1); });
