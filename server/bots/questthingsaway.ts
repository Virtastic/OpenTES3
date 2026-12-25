// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// EVERY THING THE GAME ASKS FOR, PUT DOWN, AND THE SERVER GOES AWAY. The other half of questthings.ts: one character has one of each (what the plans
// ask for, questItems, soldKept, and all that quest-item-sources.mjs finds asked for), puts them into chests, lays them down, sells them or keeps them;
// the server is stopped, or killed as the disk has it; a new login; everything is fetched back. Counted: the pack, on the server's record.
//
//   npx tsx bots/questthingsaway.ts --data-dir <Data Files> --tables <build-tables.sh output> --built plans.json --out <dir>
import * as fs from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { startServer, type RunningServer } from '../src/server';
import { WorldState } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from '../test/helpers';
import { MANIFEST } from './questmodel';

type Row = Record<string, unknown>;
const lc = (s: unknown): string => String(s ?? '').toLowerCase(), nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, ms = 10_000): Promise<boolean> => { for (const t = Date.now() + ms; !ok();) { if (Date.now() > t) return false; await nap(5); } return true; };
const { values: v } = parseArgs({ options: { 'data-dir': { type: 'string' }, tables: { type: 'string' }, built: { type: 'string' }, out: { type: 'string' } } });
const T = v.tables!, PASS = 'things-peer', CELLS = Array.from({ length: 40 }, (_, i) => `${-20 + i},25`);
const say = process.stdout.write.bind(process.stdout);
process.stdout.write = ((s: string, ...r: never[]) => (typeof s === 'string' && s.startsWith('{"ts"') ? true : say(s, ...r))) as typeof process.stdout.write;

(WorldState as unknown as { MAX_HUMAN_PLACES_PER_MIN: number }).MAX_HUMAN_PLACES_PER_MIN = 1e6; // one pair of hands lays down two hundred things here
let dir = tmpDataDir(), server!: RunningServer, peers = 0;
async function up(): Promise<TestClient> {
  process.env.OMW_PHASE_TABLES = T;
  server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1', configOverride: { server: { password: PASS }, time: { scale: 0 }, limits: { harness: true, maxConnsPerIp: 100, loginPerMinPerIp: 100_000, probationHours: 0, cellLoadsPer10s: 0 } } as never });
  const c = await TestClient.connect(server.port, 'omw-mp.2', '/ws', {}, true), account = `simpeer-${++peers}`;
  c.system = true;
  c.hello(MANIFEST); // the retail files, or the server refuses the tables
  await c.waitJson('SessionHelloOk');
  c.sendJson({ t: 'SessionRegister', account, password: PASS, serverPassword: PASS });
  c.playerId = (await c.waitJson('SessionWelcome'))['playerId'] as number;
  c.sendJson({ t: 'SessionReady' });
  return c;
}
class Page {
  pack = new Map<string, number>();
  charId = '';
  op = 0;
  constructor(readonly c: TestClient, readonly name: string) {}
  static async in(name: string, again: boolean): Promise<Page> {
    const c = await TestClient.connect(server.port), p = new Page(c, name);
    if (again) await c.joinExisting(name, 'hunter22', MANIFEST); else await c.joinAsNew(name, 'hunter22', MANIFEST);
    c.sendEvent('ChargenComplete', {});
    await until(() => server.roster.inWorld().some((x) => x.name === name));
    p.charId = server.roster.inWorld().find((x) => x.name === name)!.charId;
    for (const i of server.playerStore.getCached(p.charId)?.inventory ?? []) p.pack.set(lc(i.id), (p.pack.get(lc(i.id)) ?? 0) + i.n);
    return p;
  }
  kept(id: string): number { return (server.playerStore.getCached(this.charId)?.inventory ?? []).filter((i) => lc(i.id) === id).reduce((a, i) => a + i.n, 0); }
  move(id: string, n: number): void { const k = (this.pack.get(id) ?? 0) + n; if (k > 0) this.pack.set(id, k); else this.pack.delete(id); }
  declare(): void { this.c.sendEvent('PlayerInventory', { items: [...this.pack].map(([id, n]) => ({ id, n })), isrc: 1 } as never); }
  async go(cell: string): Promise<void> { const [x, y] = cell.split(',').map((n) => Number(n) * 8192 + 4096); this.c.sendCellChange(cell, x!, y!, 0); await until(() => server.roster.inWorld().some((p) => p.name === this.name && p.cellKey === cell)); }
  private async ask(name: string, answers: string[], key: string, body: Row): Promise<Row> {
    const n = ++this.op;
    this.c.sendEvent(name, { ...body, [key]: n } as never);
    let got: Row | undefined;
    await until(() => { got = this.c.inbox.events.filter((e) => answers.includes(e.name)).map((e) => e.value as Row).find((x) => x[key] === n); return got !== undefined; });
    if (!got && this.c.isClosed) { tell(`${this.name} was thrown out: ${this.c.closeInfo}; last: ${JSON.stringify(this.c.inbox.json.slice(-2))}`); process.exit(1); }
  return got ?? { ok: false, reason: 'no answer' };
  }
  box(op: 'put' | 'take', index: number, cellKey: string, itemId: string): Promise<Row> { return this.ask('ContainerOpRequest', ['ContainerOpResult'], 'opId', { ref: { __refnum: { index, contentFile: 1 } }, cellKey, op, itemId, n: 1 }); }
  drop(recordId: string, cellKey: string): Promise<Row> { const [x, y] = cellKey.split(',').map((n) => Number(n) * 8192 + 4096); return this.ask('ObjectSpawnRequest', ['ObjectSpawnAck', 'ObjectSpawnRefused'], 'tempId', { recordId, cellKey, x, y, z: 0, rotZ: 0, count: 1, fromInventory: true }); }
  lift(net: number, cellKey: string, itemId: string): Promise<Row> { return this.ask('ObjectTakeRequest', ['ObjectTakeResult'], 'opId', { cellKey, net, itemId, n: 1 }); }
}

const plans = (JSON.parse(fs.readFileSync(v.built!, 'utf8')) as { plans: { steps: { seams?: Row[] }[] }[] }).plans, content = JSON.parse(fs.readFileSync(join(T, 'content-table.json'), 'utf8')) as { questItems: string[]; soldKept: string[] };
const planned = new Set(plans.flatMap((p) => p.steps.flatMap((s) => (s.seams ?? []).filter((x) => x['k'] === 'item').map((x) => lc(x['id'])))).filter((i) => !i.startsWith('gold_')));
const { questItemSources } = await import(join(import.meta.dirname, '..', 'tools', 'quest-item-sources.mjs')) as { questItemSources(f: string[]): { items: Map<string, unknown> } };
const masters = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(v['data-dir']!, f));
const known = new Set((JSON.parse(fs.readFileSync(join(T, 'content-table.json'), 'utf8')) as { items: string[] }).items.map(lc)); // the built-in default list names four things no file has
const all = [...new Set([...planned, ...content.questItems.map(lc), ...content.soldKept.map(lc), ...[...questItemSources(masters).items.keys()].map(lc)])].filter((i) => !i.startsWith('gold_') && known.has(i)).sort();
const wrong: string[] = [], tell = (x: string): void => { process.stderr.write(`${new Date().toISOString().slice(11, 19)} ${x}\n`); };
wrong.push = (...x: string[]): number => { for (const i of x) { tell(i); wrong[wrong.length] = i; } return wrong.length; };
const n = { chest: 0, floor: 0, shop: 0, pack: 0, refusedDrop: 0, refusedSale: 0 };

type Lying = { id: string; way: 'chest' | 'floor' | 'shop'; cell: string; at: number };
type Load = { me: Page; ids: string[]; bound: Set<string>; cell: string; lies: Lying[]; want: Map<string, number> };
const HAND = 40, box = (index: number): Row => ({ ref: { __refnum: { index, contentFile: 1 } } });
for (const how of ['stopped', 'killed'] as const) {
  dir = tmpDataDir();
  let peer = await up();
  const isBound = (id: string): boolean => (server.world as unknown as { binding: { isBound(i: string): boolean } }).binding.isBound(id);
  const loads: Load[] = [];
  for (let i = 0; i < all.length; i += HAND) { // forty things to a character, each in a place of their own, all of them there when the server goes
    const k = i / HAND, ids = all.slice(i, i + HAND), bound = new Set(ids.filter(isBound)), cell = CELLS[k]!, chest = 910_000 + k, shop = 920_000 + k, me = await Page.in(`Keeper${k}`, false), lies: Lying[] = [];
    tell(`${how}: ${me.name}`);
    peer.sendCellChange(cell, k * 8192, 0, 0);
    await me.go(cell);
    if (!await until(() => server.world.holderOf(cell) !== undefined)) tell(`nobody simulates ${cell}`);
    for (const id of ids) { me.move(id, 4); me.c.sendEvent('PlayerItemAcquired', { id, n: 4, script: true } as never); } // for the chest, the floor, the shop and the pack
    me.declare();
    if (!await until(() => ids.every((x) => me.kept(x) === 4))) wrong.push(`${how}: the pack was not taken: ${ids.filter((x) => me.kept(x) !== 4).map((x) => `${x} ${me.kept(x)}`).join(', ')}`);
    peer.sendEvent('ContainerOpen', { ...box(chest), cellKey: cell, contents: [{ id: 'misc_com_bottle_01', n: 1 }] } as never);
    peer.sendEvent('ContainerOpen', { ...box(shop), cellKey: cell, contents: [{ id: 'misc_com_bottle_01', n: 1 }], gold: 5000 } as never);
    await nap(150);
    for (const id of ids) {
      me.move(id, -1);
      const a = await me.box('put', chest, cell, id);
      if (a['ok'] === true) lies.push({ id, way: 'chest', cell, at: chest }); else { me.move(id, 1); wrong.push(`${how}: ${id} does not go into the chest: ${String(a['reason'])}`); }
      const d = await me.drop(id, cell);
      if (typeof d['netId'] === 'number') { me.move(id, -1); lies.push({ id, way: 'floor', cell, at: d['netId'] as number }); if (bound.has(id)) wrong.push(`${how}: ${id} is bound and was dropped`); }
      else if (bound.has(id) && d['reason'] === 'bound') n.refusedDrop++; else wrong.push(`${how}: ${id} is not dropped: ${JSON.stringify(d)}`);
      me.c.sendEvent('BarterDone', { ...box(shop), cellKey: cell, got: [], gave: [{ id, n: 1 }], gold: 0 } as never);
      const s = await me.box('put', shop, cell, id);
      if (s['ok'] === true) { me.move(id, -1); lies.push({ id, way: 'shop', cell, at: shop }); if (bound.has(id)) wrong.push(`${how}: ${id} is bound and was sold`); }
      else if (bound.has(id) && s['reason'] === 'bound') n.refusedSale++; else wrong.push(`${how}: ${id} is not sold: ${JSON.stringify(s)}`);
      me.declare();
    }
    loads.push({ me, ids, bound, cell, lies, want: new Map(me.pack) });
  }
  for (const l of loads) await until(() => l.ids.every((x) => l.me.kept(x) === (l.want.get(x) ?? 0)));
  tell(`${how}: ${loads.reduce((x, l) => x + l.lies.length, 0)} things lie about`);
  if (how === 'stopped') { await server.flush(); await server.close(); for (const l of loads) l.me.c.close(); peer.close(); } else {
    await nap(4_000); // the batched writes of the last seconds
    const at = tmpDataDir();
    fs.cpSync(dir, at, { recursive: true });
    for (const l of loads) l.me.c.close();
    peer.close();
    await server.close();
    dir = at;
  }
  peer = await up();
  for (const l of loads) {
    const me = await Page.in(l.me.name, true);
    peer.sendCellChange(l.cell, 0, 0, 0);
    await me.go(l.cell);
    for (const id of l.ids) { const k = me.pack.get(id) ?? 0, w = l.want.get(id) ?? 0; if (k !== w) wrong.push(`${how}: ${id}: ${k} in the pack after the restart, ${w} before`); else n.pack++; }
    for (const x of l.lies) {
      const r = x.way === 'floor' ? await me.lift(x.at, x.cell, x.id) : await me.box('take', x.at, x.cell, x.id);
      if (r['ok'] !== true) { wrong.push(`${how}: LOST ${x.id} (${x.way}): ${JSON.stringify(r)}`); continue; }
      n[x.way]++;
      me.move(x.id, 1);
      me.c.sendEvent('PlayerItemAcquired', { id: x.id, n: 1 } as never);
      if (x.way !== 'floor' && (await me.box('take', x.at, x.cell, x.id))['ok'] === true) { me.move(x.id, 1); wrong.push(`${how}: ${x.id} comes out of the ${x.way} twice`); }
      me.declare();
    }
    if (!await until(() => l.ids.every((x) => me.kept(x) === 4))) for (const x of l.ids.filter((y) => me.kept(y) !== 4)) wrong.push(`${how}: ${x}: ${me.kept(x)} of 4 at the end`);
    me.c.close();
  }
  peer.close();
  await server.close();
}
fs.mkdirSync(v.out!, { recursive: true });
fs.writeFileSync(join(v.out!, 'away.json'), JSON.stringify({ all, planned: [...planned], n, wrong }, null, 1));
say(`AWAY ${all.length} things (${planned.size} of the plans), stopped and killed: ${JSON.stringify(n)}; wrong ${wrong.length}\n${wrong.slice(0, 60).map((s) => `  ${s}\n`).join('')}`);
process.exit(0);
