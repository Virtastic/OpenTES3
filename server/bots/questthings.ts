// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A QUEST'S THING GOES THE LONG WAY ROUND: every plan of the quest model (questmodel.ts), but what a step asks for is first put away, laid down,
// sold and died with, and only then handed in, on the real server.
//
//   npx tsx bots/questthings.ts --data-dir <Data Files> --tables <build-tables.sh output> --out <dir> [--built plans.json] [--filter <regex>] [--minutes 60] [--seats 4]
//     [--plain]   nothing is done to the things: the run to compare with (compare.mjs reads things.json of both)
//
// For each thing, each time a plan has it, before the step that asks for it goes on:
//   chest   into a chest; a friend of the party and a stranger try to take it; a new login while it lies there; taken back; a second take
//   floor   dropped; a new login; picked up again. A bound thing is refused and stays in the pack
//   shop    sold and bought back. A bound thing is refused, the gold stays with the merchant
//   death   died and stood up again
// Judged each time by the server's record and by the page. Afterwards: every chest once more, for what must not be there any more.
// PLAYED: the server and a model of the page. NOT PLAYED: the engine, the page's own scripts, a line that fails in the middle.
import * as fs from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadLibs, ModelClient, openWorld, playMode, type Plan, type World } from './questmodel';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Row = Record<string, unknown>;
type Hand = Any; // a ModelClient, its private parts too
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const GOLD = 'gold_001', WAYS = ['chest', 'floor', 'shop', 'death'] as const;
type Way = (typeof WAYS)[number];
type Verdict = { fine: number; refused: number; wrong: string[]; reason?: string };

class Things {
  readonly rows = new Map<string, Record<Way, Verdict>>();
  readonly plansOf = new Map<string, Set<string>>();
  readonly chests: { who: string; cell: string; pos: number[]; ref: Row; id: string }[] = [];
  readonly after: Record<string, { items: Record<string, number>; gained: Record<string, number>; stage: number }> = {};
  readonly took: number[] = [];
  readonly ms: Partial<Record<Way, number>> = {};
  private op = 700_000;
  private box = 900_000;
  private readonly others = new Map<string, Promise<{ friend: Hand; stranger: Hand }>>();
  private readonly begun = new Map<Hand, { plan: Plan; items: Record<string, number>; gained: Record<string, number> }>();
  constructor(private readonly w: World, readonly asked: Set<string>) {}

  kept(c: Hand, id: string): number { const doc = this.w.server.playerStore.getCached(c.charId) as { inventory?: { id: string; n: number }[] } | undefined; return (doc?.inventory ?? []).filter((i) => lc(i.id) === id).reduce((a, i) => a + i.n, 0); }
  private async until(ok: () => boolean, ms = 6_000): Promise<boolean> { for (const t = Date.now() + ms; !ok();) { if (Date.now() > t) return false; await nap(5); } return true; }
  /** The next answer that fits; the ear is there before `send`. */
  private async hear(c: Hand, names: string[], fits: (v: Row) => boolean, send: () => void, ms = 6_000): Promise<Row | null> {
    let got: Row | null = null;
    const ear = (n: string, v: Row): void => { if (!got && names.includes(n) && fits(v)) got = { ...v, event: n }; };
    c.ears.add(ear);
    send();
    await this.until(() => got !== null, ms);
    c.ears.delete(ear);
    return got;
  }
  wire(c: Hand): void {
    if (c.ears) return;
    c.ears = new Set<(n: string, v: Row) => void>();
    const on = c.on.bind(c);
    c.on = (name: string, v: Row): void => { on(name, v); for (const e of [...c.ears]) e(name, v); };
  }
  declare(c: Hand): void { c.tc.sendEvent('PlayerInventory', { items: Object.entries(c.me.items as Record<string, number>).filter(([, k]) => k > 0).map(([i, k]) => ({ id: i, n: k })), itemStates: {}, isrc: 1 }); }
  private move(c: Hand, id: string, n: number): void { c.me.items[id] = (c.me.items[id] ?? 0) + n; }

  private company(c: Hand): Promise<{ friend: Hand; stranger: Hand }> {
    let f = this.others.get(c.name);
    if (!f) this.others.set(c.name, f = (async () => {
      const friend: Hand = await ModelClient.join(this.w, `${c.name}f`), stranger: Hand = await ModelClient.join(this.w, `${c.name}s`);
      this.wire(friend); this.wire(stranger);
      return { friend, stranger };
    })());
    return f;
  }
  private async party(c: Hand, friend: Hand): Promise<void> {
    const of = (x: Hand): Any => this.w.server.roster.get(x.playerId)!, s = this.w.server.social as Any;
    if (!s) return;
    s.partyInvite(of(c), of(friend).accountKey);
    s.partyAccept(of(friend), of(c).accountKey);
  }
  /** The page is closed and opened again: the same character, with what the server gives back. */
  private async relog(c: Hand): Promise<void> {
    const cell = c.cell, pos = c.pos;
    c.tc.close();
    await c.tc.closed;
    await this.until(() => !this.w.server.roster.get(c.playerId));
    const again: Hand = await ModelClient.join(this.w, c.name, true);
    await again.cameBack(c);
    for (const k of ['tc', 'playerId', 'me', 'offRefs', 'deadRefs', 'syncs', 'menus', 'cell', 'pos']) c[k] = again[k];
    c.seen = new Set();
    c.version++;
    c.state['bot'] = undefined;
    again.on = (n: string, v: Row): void => c.on(n, v);
    this.declare(c);
    await c.go(cell, pos);
  }
  private async content(c: Hand, body: Row): Promise<Row | null> {
    const opId = ++this.op;
    return this.hear(c, ['ContainerOpResult'], (v) => v['opId'] === opId, () => c.tc.sendEvent('ContainerOpRequest', { cellKey: c.cell, opId, ...body }));
  }
  private async stands(c: Hand, gold?: number): Promise<Row> { // a chest or a merchant beside them, told by whoever simulates the cell
    const ref = { __refnum: { index: ++this.box, contentFile: 1 } };
    await this.w.peer.holds(c.cell);
    await this.hear(c, ['ContainerState'], (v) => (v['ref'] as Any)?.__refnum?.index === this.box, () => {
      this.w.peer.tc.sendEvent('ContainerOpen', { ref, cellKey: c.cell, contents: [{ id: 'misc_com_bottle_01', n: 1 }], ...(gold !== undefined ? { gold } : {}) });
      setTimeout(() => c.tc.sendEvent('ContainerOpen', { ref, cellKey: c.cell, contents: [] }), 60);
    });
    return ref;
  }

  private readonly ways: Record<Way, (c: Hand, id: string, n: number, bound: boolean) => Promise<string | { refused: string }>> = {
    chest: async (c, id, n) => {
      const ref = await this.stands(c), { friend, stranger } = await this.company(c);
      await this.party(c, friend);
      for (const x of [friend, stranger]) await x.go(c.cell, c.pos);
      this.move(c, id, -n);
      const put = this.content(c, { ref, op: 'put', itemId: id, n });
      this.declare(c);
      const r = await put;
      if (r?.['ok'] !== true) { this.move(c, id, n); this.declare(c); return `the chest does not take it: ${JSON.stringify(r)}`; }
      this.chests.push({ who: c.name, cell: c.cell, pos: c.pos, ref, id });
      if (!await this.until(() => this.kept(c, id) === 0)) return `put away, and the record still has ${this.kept(c, id)}`;
      for (const [who, x] of [['a friend', friend], ['a stranger', stranger]] as const) {
        x.tc.sendEvent('ContainerOpen', { ref, cellKey: c.cell, contents: [] });
        const t = await this.content(x, { ref, op: 'take', itemId: id, n: 1 });
        if (t?.['ok'] !== false) return `${who} takes it out of the chest: ${JSON.stringify(t)}`;
      }
      await this.relog(c);
      await nap(30);
      if (this.kept(c, id) !== 0 || (c.me.items[id] ?? 0) !== 0) return `in the chest, and ${this.kept(c, id)} in the pack after a new login (the page ${c.me.items[id]})`;
      c.tc.sendEvent('ContainerOpen', { ref, cellKey: c.cell, contents: [] });
      const back = await this.content(c, { ref, op: 'take', itemId: id, n });
      if (back?.['ok'] !== true) return `LOST: it does not come out of the chest: ${JSON.stringify(back)}`;
      this.move(c, id, n);
      c.tc.sendEvent('PlayerItemAcquired', { id, n });
      this.declare(c);
      const twice = await this.content(c, { ref, op: 'take', itemId: id, n: 1 });
      if (twice?.['ok'] !== false) return `it comes out of the chest twice: ${JSON.stringify(twice)}`;
      return '';
    },
    floor: async (c, id, n, bound) => {
      const tempId = ++this.op;
      this.move(c, id, -n);
      const asked = this.hear(c, ['ObjectSpawnAck', 'ObjectSpawnRefused'], (v) => v['tempId'] === tempId, () => c.tc.sendEvent('ObjectSpawnRequest', { tempId, recordId: id, cellKey: c.cell, x: c.pos[0], y: c.pos[1], z: c.pos[2], rotZ: 0, count: n, fromInventory: true }));
      this.declare(c);
      const r = await asked;
      if (r?.['event'] !== 'ObjectSpawnAck') {
        this.move(c, id, n); c.tc.sendEvent('PlayerItemAcquired', { id, n }); this.declare(c);
        return bound && r?.['reason'] === 'bound' ? { refused: 'bound' } : `the drop is refused: ${JSON.stringify(r)}`;
      }
      if (bound) return 'bound, and dropped all the same';
      if (!await this.until(() => this.kept(c, id) === 0)) return `dropped, and the record still has ${this.kept(c, id)}`;
      await this.relog(c);
      if (this.kept(c, id) !== 0) return `on the floor, and ${this.kept(c, id)} in the pack after a new login`;
      const opId = ++this.op, net = r['netId'];
      const t = await this.hear(c, ['ObjectTakeResult'], (v) => v['opId'] === opId, () => c.tc.sendEvent('ObjectTakeRequest', { opId, cellKey: c.cell, net, itemId: id, n }));
      if (t?.['ok'] !== true) return `LOST: it cannot be picked up again: ${JSON.stringify(t)}`;
      this.move(c, id, n);
      c.tc.sendEvent('PlayerItemAcquired', { id, n });
      this.declare(c);
      return '';
    },
    shop: async (c, id, n, bound) => {
      const ref = await this.stands(c, 5_000), at = { ref, cellKey: c.cell }, it = [{ id, n }], had = c.me.items[GOLD] ?? 0;
      c.tc.sendEvent('BarterDone', { ...at, got: [], gave: it, gold: 1 });
      this.move(c, id, -n);
      const r = await this.content(c, { ref, op: 'put', itemId: id, n });
      if (r?.['ok'] !== true) {
        this.move(c, id, n); c.tc.sendEvent('PlayerItemAcquired', { id, n }); this.declare(c);
        return bound && r?.['reason'] === 'bound' ? { refused: 'bound' } : `the merchant does not take it: ${JSON.stringify(r)}`;
      }
      this.move(c, GOLD, 1);
      await this.content(c, { ref, op: 'gold', goldDelta: -1 });
      this.declare(c);
      if (bound) return 'bound, and sold all the same';
      if (!await this.until(() => this.kept(c, id) === 0 && this.kept(c, GOLD) === had + 1)) return `sold, and the record has ${this.kept(c, id)}, gold ${this.kept(c, GOLD)} of ${had + 1}`;
      c.tc.sendEvent('BarterDone', { ...at, got: it, gave: [], gold: -1 });
      this.move(c, GOLD, -1);
      const b = await this.content(c, { ref, op: 'take', itemId: id, n });
      if (b?.['ok'] !== true) return `LOST: it cannot be bought back: ${JSON.stringify(b)}`;
      await this.content(c, { ref, op: 'gold', goldDelta: 1 });
      this.move(c, id, n);
      c.tc.sendEvent('PlayerItemAcquired', { id, n });
      this.declare(c);
      if (!await this.until(() => this.kept(c, GOLD) === had)) return `bought back, and the record has ${this.kept(c, GOLD)} gold of ${had}`;
      return '';
    },
    death: async (c) => {
      const cell = c.cell, pos = c.pos;
      c.deaths = (c.deaths ?? 0) + 1;
      const up = await this.hear(c, ['PlayerResurrect'], () => true, () => c.tc.sendEvent('PlayerDeath', { n: c.deaths }), 8_000);
      if (!up) return 'NOT PLAYED: no respawn came';
      await nap(20);
      c.seen.delete(cell);
      await c.go(cell, pos);
      return '';
    },
  };

  /** `id`, all of it the character has, goes round. */
  async round(c: Hand, id: string): Promise<void> {
    const n = Math.round(c.me.items[id] ?? 0), t0 = Date.now();
    if (n < 1 || !c.playing) return;
    this.wire(c);
    const world = (this.w.server as Any).world, bound = world.binding?.isBound?.(id) === true, where = `${c.playing.plan.id} ${c.playing.step.stage ?? c.playing.step.act}`;
    if (!this.rows.has(id)) this.rows.set(id, Object.fromEntries(WAYS.map((k) => [k, { fine: 0, refused: 0, wrong: [] }])) as never);
    this.plansOf.set(id, (this.plansOf.get(id) ?? new Set()).add(c.playing.plan.id));
    if (!await this.until(() => this.kept(c, id) === n)) this.rows.get(id)!.chest.wrong.push(`${where}: before anything: the record has ${this.kept(c, id)} of ${n}`);
    for (const way of WAYS) {
      const v = this.rows.get(id)![way];
      const t1 = Date.now();
      let r = await this.ways[way](c, id, n, bound).catch((e: Error) => `the walk itself broke: ${e.message}`);
      this.ms[way] = (this.ms[way] ?? 0) + Date.now() - t1;
      if (typeof r === 'object') { v.refused++; v.reason = r.refused; r = ''; } else if (r === '') v.fine++;
      if (!r && !await this.until(() => this.kept(c, id) === n)) r = `afterwards the record has ${this.kept(c, id)} of ${n}`;
      if (!r && c.me.items[id] !== n) r = `afterwards the page has ${c.me.items[id]} of ${n}`;
      if (r) { v.wrong.push(`${where} (${c.name}, ${c.cell}): ${r}`); c.me.items[id] = n; this.declare(c); await this.until(() => this.kept(c, id) === n, 1_000); }
    }
    this.took.push(Date.now() - t0);
  }
  /** What a plan left: its last stage, the pack against the one it began with, and what lines gave. */
  at(c: Hand, plan: Plan | null): void {
    const was = this.begun.get(c);
    if (was?.plan === plan) return;
    const less = (now: Record<string, number>, old: Record<string, number>): Record<string, number> => Object.fromEntries([...new Set([...Object.keys(now), ...Object.keys(old)])].sort().map((k) => [k, (now[k] ?? 0) - (old[k] ?? 0)]).filter(([, n]) => n !== 0)) as Record<string, number>;
    const rec = (): Record<string, number> => { const doc = this.w.server.playerStore.getCached(c.charId) as { inventory?: { id: string; n: number }[] } | undefined, o: Record<string, number> = {}; for (const i of doc?.inventory ?? []) o[lc(i.id)] = (o[lc(i.id)] ?? 0) + i.n; return o; };
    if (was) this.after[was.plan.id] = { items: less(rec(), was.items), gained: less(c.me.gained, was.gained), stage: c.me.journal[lc((was.plan as Any).quest ?? was.plan.id)] ?? -1 };
    if (plan) this.begun.set(c, { plan, items: rec(), gained: { ...c.me.gained } }); else this.begun.delete(c);
  }
  /** Everybody once more: is there still something in a chest it was taken out of? */
  async left(): Promise<string[]> {
    const out: string[] = [], by = new Map<string, typeof this.chests>();
    for (const x of this.chests) by.set(x.who, [...(by.get(x.who) ?? []), x]);
    for (const [who, all] of by) {
      const c: Hand = await ModelClient.join(this.w, who, true).catch(() => null);
      if (!c) { out.push(`${who}: no new login`); continue; }
      this.wire(c);
      for (const x of all) { await c.go(x.cell, x.pos); const r = await this.content(c, { ref: x.ref, op: 'take', itemId: x.id, n: 1 }); if (r?.['ok'] !== false) out.push(`${who}: ${x.id} once more out of the chest in ${x.cell}: ${JSON.stringify(r)}`); }
      c.close();
    }
    return out;
  }
}

async function main(): Promise<void> {
  const { values: v } = parseArgs({ options: { 'data-dir': { type: 'string' }, tables: { type: 'string' }, out: { type: 'string' }, built: { type: 'string' }, filter: { type: 'string' }, minutes: { type: 'string', default: '60' }, seats: { type: 'string', default: '4' }, part: { type: 'string' }, plain: { type: 'boolean' } } });
  if (!v['data-dir'] || !v.tables || !v.out) throw new Error('questthings: --data-dir <Data Files> --tables <build-tables.sh output> --out <dir>');
  const write = process.stdout.write.bind(process.stdout), say = (s: string): void => { write(s + '\n'); };
  fs.mkdirSync(v.out, { recursive: true });
  const log = fs.createWriteStream(join(v.out, 'server.log'));
  process.stdout.write = ((s: string, ...r: never[]) => { if (typeof s !== 'string' || !s.startsWith('{"ts"')) return write(s, ...r); if (/"level":"(?:warn|error)"|bound_drop/.test(s)) log.write(s); return true; }) as typeof process.stdout.write;
  const libs = { ...await loadLibs() }, files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(v['data-dir']!, f));
  const built = v.built ? JSON.parse(fs.readFileSync(v.built, 'utf8')) : libs.plans.buildPlans(files, {});
  const foot = libs.foot.footprints(built.plans, files), re = v.filter ? new RegExp(v.filter, 'i') : null, table = JSON.parse(fs.readFileSync(join(v.tables, 'content-table.json'), 'utf8')) as { questItems: string[]; soldKept: string[] };
  const seam = (p: Plan): string[] => p.steps.flatMap((s) => ((s.seams ?? []) as Row[]).filter((x) => x['k'] === 'item' && !/^gold_/i.test(String(x['id']))).map((x) => lc(x['id'])));
  const asked = new Set([...(built.plans as Plan[]).flatMap(seam), ...table.questItems, ...table.soldKept].map(lc));
  let plans = (built.plans as Plan[]).filter((p) => (p as Any).class !== 'unplayable' && (re ? re.test(p.id) : seam(p).length > 0));
  const [k, of] = (v.part ?? '1/1').split('/').map(Number) as [number, number];
  plans = plans.filter((_, i) => i % of === k - 1);
  const w = await openWorld(built.plans, v['data-dir'], v.tables, { libs, rules: { respawnDelaySeconds: 0 } }), things = new Things(w, asked);
  const done = new WeakMap<object, Set<string>>(), step = libs.s710.playStep, cmd = ModelClient.prototype.cmd as (t: string) => Promise<void>;
  const gone = async (c: Hand, only?: string): Promise<void> => {
    if (v.plain || !c.playing) return;
    const had = done.get(c.playing.plan) ?? new Set<string>();
    done.set(c.playing.plan, had);
    for (const id of only ? [only] : Object.keys(c.me.items).filter((x) => asked.has(x) && c.me.items[x] > 0 && !had.has(x))) { had.add(id); await things.round(c, id); }
  };
  libs.s710 = { ...libs.s710, playStep: async (cx: Any, c: Hand, cells: Any, plan: Plan, s: Any, side: number) => { things.at(c, plan); await gone(c); return step(cx, c, cells, plan, s, side); } }; // what a line gave two steps ago
  ModelClient.prototype.cmd = async function (this: Hand, text: string): Promise<void> { // what the plan says they found
    await cmd.call(this, text);
    const m = /^give:(?!gold_)(.+)$/i.exec(text) ?? /^mwscript:.*?:Player->AddItem,?\s*"?((?!gold_)[^",]+?)"?[\s,]+(\d+)\s*$/is.exec(text);
    if (m && asked.has(lc(m[1]))) await gone(this, lc(m[1]));
  };
  // The page says what a line put into the pack at once (global.lua, `script`), and the server stops owing it; the model only declares it.
  (ModelClient.prototype as Any).addItem = function (this: Hand, id0: string, n: number): void {
    const id = lc(id0), had = this.me.items[id] ?? 0, now = Math.max(0, had + n);
    if (now === had) return;
    this.me.items[id] = now;
    if (n > 0) { this.tc.sendEvent('PlayerItemAcquired', { id, n, script: true }); this.tc.sendEvent('ItemGain', { items: [{ id, n, why: 'script' }] }); }
    things.declare(this);
  };
  const close = ModelClient.prototype.close;
  ModelClient.prototype.close = function (this: Hand): void { things.at(this, null); close.call(this); };
  say(`PLANS ${plans.length}, things asked for ${asked.size}`);
  try {
    const r = await playMode(w, libs, { plans, cells: built.cells, foot, mode: 'solo', dir: v.out, seats: Number(v.seats), size: 10, minutes: Number(v.minutes), log: (s) => { if (/^MATRIX/.test(s)) say(s); } });
    const rep = libs.fast.report(plans, libs.fast.readResults(v.out, 'solo', { ...fs, join }), { mode: 'solo (questthings)' });
    fs.writeFileSync(join(v.out, 'report.md'), rep.text);
    const left = await things.left();
    fs.writeFileSync(join(v.out, 'things.json'), JSON.stringify({ rows: Object.fromEntries(things.rows), plans: Object.fromEntries([...things.plansOf].map(([i, s]) => [i, [...s]])), after: things.after, left }, null, 1));
    const all = [...things.rows], n = (way: Way, f: (x: Verdict) => boolean): number => all.filter(([, x]) => f(x[way])).length;
    say(`QUESTTHINGS ${JSON.stringify(rep.totals)}; ${all.length} things; ${WAYS.map((x) => `${x}: ${n(x, (y) => y.fine > 0)} fine, ${n(x, (y) => y.refused > 0)} refused, ${n(x, (y) => y.wrong.length > 0)} wrong`).join('; ')}; left in chests ${left.length}; rounds ${things.took.length}, ${Math.round(things.took.reduce((a, b) => a + b, 0) / Math.max(1, things.took.length))} ms each ${JSON.stringify(things.ms)}`);
    for (const [id, x] of all) for (const way of WAYS) for (const s of x[way].wrong) say(`  ${way} ${id}: ${s}`);
    for (const s of [...left.map((l) => `LEFT ${l}`), ...r.crew.leaks.map((l: string) => `LEAK ${l}`), ...r.relogs.map((l) => `RELOG ${l}`), ...r.crew.failed.map((l: string) => `RUNNER ${l}`)]) say(`  ${s}`);
    say(`notes ${JSON.stringify([...w.notes].sort((a, b) => b[1] - a[1]).slice(0, 12))}`);
  } finally { await w.close(); }
}
main().then(() => process.exit(0), (e) => { process.stderr.write(`${String((e as Error).stack ?? e)}\n`); process.exit(1); });
