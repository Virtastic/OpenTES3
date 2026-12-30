// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (findings 1500 on): EVERY PLACE AN ITEM CAN BE IN, COUNTED AT ONCE. A test helper, not a test. One character moves
// things between the pack, two chests, the floor and what the game placed, on a line that dies after any message; the page comes
// back as it was, reloaded, or to a server that was killed. What there is of each thing stays the same, wherever it lies.
// The page here does what the Lua does: outbox.lua (kept until the Ack, said again), global.lua restoreTick (a page that dropped
// keeps its pack but for the ids the server moved), reconcile.lua (withStoredPack, lateGives).
import type { TestContext } from 'node:test';
import { cpSync } from 'node:fs';
import { giveItem } from '../src/core/owedgives';
import { takesDeclared } from '../src/core/opentakes';
import { groupWorld, contentRef, settle, until, GROUP_CELL, type GroupWorld } from './partygroup';
import { MANIFEST, TestClient, tmpDataDir } from './helpers';

type Json = Record<string, unknown>;
/** OMW_THING: another thing in the ring's place, one that exists in the game (oweall2164.test.ts). */
export const RING = process.env.OMW_THING ?? 'ring_test_a', GOLD = 'gold_001', SHIELD = 'ebony_shield', AMULET = 'amulet_test_b';
export const HOUSE = 'balmora, council club';
export const CHESTS: [number, string][] = [[301, GROUP_CELL], [302, HOUSE]];
/** Loose things of the content files: one ring in each place. */
export const LOOSE: [number, string][] = [[4711, GROUP_CELL], [4712, HOUSE]];
const DURABLE = new Set(['JournalEntry', 'ItemGain']); // outbox.lua DURABLE, what is used here
const LIMITS = { harness: false, maxConnsPerIp: 64, loginPerMinPerIp: 6000 };
/** As the release plays: script classes on (OMW_CLASSES=0: off). */
const CONFIG = { limits: LIMITS, sharing: { scriptClasses: process.env.OMW_CLASSES !== '0' } };
export const tables = {
  'phase-quests.json': { hort: { name: 'H', stages: [10, 50], items: { 50: { [RING]: 1 } } } },
  'phase-ref-effects.json': { stages: {}, writers: { 'hort:50': ['info:1'] } },
  'script-classes.json': { hortscript: { run: 'client', why: ['reads-player'], attachedTo: ['hort_man'], analysis: { readsPlayer: ['journal'], globalsRead: [], globalsWritten: [],
    refWrites: [], onActivate: false, onDeath: false, journalRead: ['hort'] } } },
};

/** Until the server has read everything sent so far. */
async function fence(c: TestClient): Promise<void> {
  if (c.isClosed) return;
  await new Promise<void>((res) => {
    const end = (): void => { c.ws.off('pong', end); c.ws.off('close', end); res(); };
    c.ws.on('pong', end); c.ws.on('close', end);
    c.ws.ping();
  });
}
type Entry = { seq: number; name: string; body: Json; stored?: true };
type Item = { id: string; n: number };
/** How far a message gets: the server hears it and the page its answer; the page is deaf; nobody hears it. */
export type Line = 'live' | 'deaf' | 'dead';
/** `grabOnce`: today's page before finding 2002, which says a take made with a window open once and then forgets it. */
export type Rules = { warmMoves: boolean; opFirst: boolean; grabOnce?: boolean };

export class Mover {
  pack = new Map<string, number>();
  queue: Entry[] = [];
  seq = 0;
  c!: TestClient;
  token: string | undefined;
  /** The record in the last Welcome. */
  told: Json = {};
  cell = GROUP_CELL;
  line: Line = 'live';
  /** Nothing is waited for: the next act goes out on the heels of this one. */
  rush = false;
  /** Messages that still get through before the line dies; undefined: it holds. */
  left: number | undefined;
  op = 0;
  /** Where they stand, along x; things are laid down there. */
  x = 4096;
  read = 0;
  had = new Set<string>();
  /** What lies on the floor by our own hand and has a name: tempId -> [id, n, cell], net -> the same. */
  temp = new Map<number, [string, number, string]>();
  floor = new Map<number, [string, number, string]>();
  asks = new Map<number, [string, number, number | undefined]>();
  grabs = new Map<number, [string, number]>();
  pendingOps = new Map<number, { op: string; id: string; n: number; chest?: number }>();
  /** A refusal that comes after two looks at the pack (a quarter of a second apart): what goes back in is reported like every gain (identity.lua). */
  slowNo = false;
  chests = new Map<number, Map<string, number>>();
  loose = new Set(LOOSE.map(([i]) => i));
  /** A refused take's things that were not in the pack any more: the move that took them out is refused next (objects.lua undoOwes). */
  owes = new Map<string, number>();
  /** What the record no longer had when we came back: owed by the puts and drops that waited then, and by no other (objects.lua shortIs, OT3-3524). */
  short = new Map<string, { n: number; moves: Set<number> }>();
  charId = '';
  log: string[] = [];
  constructor(public w: GroupWorld, readonly name: string, readonly rules: Rules) {}

  have(id: string): number { return this.pack.get(id) ?? 0; }
  add(id: string, n: number): void { const v = this.have(id) + n; if (v < 0) this.log.push(`!! pack of ${id} below 0`); if (v > 0) this.pack.set(id, v); else this.pack.delete(id); }
  private wire(name: string, body: Json): void {
    if (this.left !== undefined && this.left-- <= 0) this.line = 'dead';
    if (this.line !== 'dead') this.c.sendEvent(name, body as never);
  }
  one(name: string, body: Json): void {
    const e = { seq: ++this.seq, name, body: { ...body, oseq: this.seq } };
    this.queue.push(e);
    this.wire(name, e.body);
  }
  /** The newest number of SelfItemStates the page has applied: it goes back with the pack (identity.lua statesSeen). */
  seen: number | undefined;
  declare(): void { this.wire('PlayerInventory', { items: [...this.pack].map(([id, n]) => ({ id, n })), isrc: 1, ...(this.seen !== undefined ? { statesSeen: this.seen } : {}) }); }
  /** The engine has the item; the watch of the chest (op), the credit and the declaration go out, the first two in either order. */
  private gained(id: string, n: number, op: () => void, order: number): void {
    const credit = (): void => this.one('PlayerItemAcquired', { id, n });
    if (this.rules.opFirst) order = 0;
    if (order === 1) { credit(); op(); this.declare(); } else if (order === 2) { credit(); this.declare(); op(); } else { op(); credit(); this.declare(); }
  }
  async take(chest: number, id: string, n: number, order = 0): Promise<void> {
    const cell = CHESTS.find(([i]) => i === chest)![1], opId = ++this.op;
    this.add(id, n); this.box(chest, id, -n);
    this.pendingOps.set(opId, { op: 'take', id, n, chest });
    this.gained(id, n, () => this.one('ContainerOpRequest', { ref: contentRef(chest), cellKey: cell, opId, op: 'take', itemId: id, n }), order);
    await this.answers();
  }
  async put(chest: number, id: string, n: number): Promise<void> {
    const cell = CHESTS.find(([i]) => i === chest)![1], opId = ++this.op;
    this.add(id, -n); this.box(chest, id, n);
    this.pendingOps.set(opId, { op: 'put', id, n, chest });
    this.one('ContainerOpRequest', { ref: contentRef(chest), cellKey: cell, opId, op: 'put', itemId: id, n });
    this.declare();
    await this.answers();
  }
  box(chest: number, id: string, n: number): void { const b = this.chests.get(chest)!; b.set(id, (b.get(id) ?? 0) + n); }
  async drop(id: string, n: number): Promise<void> {
    const tempId = ++this.op;
    this.add(id, -n); this.temp.set(tempId, [id, n, this.cell]);
    this.one('ObjectSpawnRequest', { tempId, recordId: id, cellKey: this.cell, x: this.x, y: 4096, z: 0, rotZ: 0, count: n, fromInventory: true });
    this.declare();
    await this.answers();
  }
  async pick(what: { net: number } | { loose: number }): Promise<void> {
    const opId = ++this.op, net = 'net' in what ? what.net : undefined;
    const [id, n] = net !== undefined ? this.floor.get(net)! : [RING, 1];
    this.asks.set(opId, [id, n, 'loose' in what ? what.loose : -net!]);
    this.wire('ObjectTakeRequest', { opId, cellKey: this.cell, itemId: id, n, ...(net !== undefined ? { net } : { ref: contentRef((what as { loose: number }).loose) }) });
    await this.answers();
  }
  /** Finding 2002: taken by the game first (a window was open, or it was the book in its own window), told afterwards. */
  async grab(what: { net: number } | { loose: number }): Promise<void> {
    const opId = ++this.op, net = 'net' in what ? what.net : undefined;
    const [id, n] = net !== undefined ? this.floor.get(net)! : [RING, 1];
    this.add(id, n);
    if (net !== undefined) this.floor.delete(net); else this.loose.delete((what as { loose: number }).loose);
    this.grabs.set(opId, [id, n]);
    const body = { opId, cellKey: this.cell, itemId: id, n, native: true, ...(net !== undefined ? { net } : { ref: contentRef((what as { loose: number }).loose) }) };
    this.gained(id, n, () => { if (this.rules.grabOnce) this.wire('ObjectTakeRequest', body); else this.one('ObjectTakeRequest', body); }, 0);
    await this.answers();
  }
  async quest(): Promise<void> { // a line: the stage, the ring, the gold
    this.add(RING, 1); this.add(GOLD, 20);
    this.one('JournalEntry', { questId: 'hort', index: 50 });
    this.one('PlayerItemAcquired', { id: RING, n: 1, script: true });
    this.one('PlayerItemAcquired', { id: GOLD, n: 20, script: true });
    this.declare();
    await this.answers();
  }
  /** The server refuses what is done in `f`. */
  async refused(f: () => Promise<void>): Promise<void> {
    const world = this.w.server.world as unknown as { cellCopy?: unknown }, was = world.cellCopy;
    world.cellCopy = () => true;
    try { await f(); await settle(20); await this.w.server.world.drain(); } finally { world.cellCopy = was; }
  }
  async go(cell: string): Promise<void> {
    this.cell = cell;
    if (this.line === 'dead' || (this.left ?? 1) <= 0) { this.line = 'dead'; return; }
    this.c.sendCellChange(cell, this.x, 4096, 0);
    await this.answers();
  }
  gifts = new Map<string, number>();
  /** The server gives (staff, party credit, a helper's gold). */
  async gift(id: string, n: number): Promise<void> {
    const p = this.w.server.roster.inWorld().find((x) => x.name === this.name);
    if (!p) return;
    giveItem(p, this.w.server.playerStore as never, id, n);
    this.gifts.set(id, (this.gifts.get(id) ?? 0) + n);
    await this.answers();
  }
  /** Finding 1559: with a container's window open the game has a dropped thing back in the pack at once, and the page asks for it
   *  when the drop has been answered (objects.lua, finding 074). */
  async native(id: string): Promise<void> {
    this.rush = true;
    await this.drop(id, 1);
    this.add(id, 1); this.one('PlayerItemAcquired', { id, n: 1 }); this.declare();
    this.rush = false;
    await this.answers();
    const net = [...this.floor.keys()][0];
    if (net === undefined) throw new Error('the drop was not answered');
    this.c.sendEvent('ObjectTakeRequest', { opId: 900, cellKey: this.cell, net, native: true, itemId: id, n: 1 } as never);
    this.floor.clear();
    await this.answers();
  }
  /** What the server said reaches the page (not a deaf one). */
  async answers(): Promise<void> {
    if (this.line === 'dead' || this.rush) return;
    await fence(this.c); await this.w.server.world.drain(); await fence(this.c);
    if (this.line !== 'live' || this.left !== undefined) return; // the line is about to go: nothing comes back on it
    this.hear();
  }
  private paid(id: string, n: number, move: number): number {
    const s = this.short.get(id), first = s?.moves.has(move) ? Math.min(n, s.n) : 0;
    if (s) s.n -= first;
    const use = Math.min(n - first, this.owes.get(id) ?? 0);
    this.owes.set(id, (this.owes.get(id) ?? 0) - use);
    return first + use;
  }
  /** What the server refused to take goes back into the pack. */
  private returned(id: string, n: number, move: number): void { const k = n - this.paid(id, n, move); this.add(id, k); if (this.slowNo && k > 0) this.one('PlayerItemAcquired', { id, n: k }); }
  hear(): void {
    const ev = this.c.inbox.events;
    let changed = false;
    for (; this.read < ev.length; this.read++) {
      const { name, value } = ev[this.read]!, v = value as Json;
      if (name === 'SelfItemStates') this.seen = v['seq'] as number;
      else if (name === 'ContainerOpResult') {
        const o = this.pendingOps.get(v['opId'] as number);
        this.pendingOps.delete(v['opId'] as number);
        if (o && v['ok'] !== true) { this.log.push(`refused ${o.op} ${o.id}: ${String(v['reason'])}`); if (o.op === 'take') { const out = Math.min(o.n, this.have(o.id)); this.add(o.id, -out); this.owes.set(o.id, o.n - out); } else this.returned(o.id, o.n, v['opId'] as number); if (o.chest !== undefined) this.box(o.chest, o.id, o.op === 'take' ? o.n : -o.n); changed = true; }
      } else if (name === 'ObjectSpawnAck' || name === 'ObjectSpawnRefused') {
        const t = this.temp.get(v['tempId'] as number);
        this.temp.delete(v['tempId'] as number);
        if (t && name === 'ObjectSpawnAck') this.floor.set(v['netId'] as number, t);
        else if (t) { this.log.push(`refused drop ${t[0]}: ${String(v['reason'])}`); this.returned(t[0], t[1], v['tempId'] as number); changed = true; }
      } else if (name === 'ObjectTakeResult') {
        const g = this.grabs.get(v['opId'] as number);
        this.grabs.delete(v['opId'] as number);
        if (g && v['ok'] !== true) { this.log.push(`refused grab ${g[0]}: ${String(v['reason'])}`); const out = Math.min(g[1], this.have(g[0])); this.add(g[0], -out); this.owes.set(g[0], g[1] - out); changed = true; }
        const a = this.asks.get(v['opId'] as number);
        this.asks.delete(v['opId'] as number);
        if (!a) continue;
        if (a[2]! > 0) this.loose.delete(a[2]!); else this.floor.delete(-a[2]!);
        if (v['ok'] !== true) { this.log.push(`refused pick ${a[0]}: ${String(v['reason'])}`); continue; }
        this.add(a[0], a[1]);
        this.one('PlayerItemAcquired', { id: a[0], n: a[1] }); changed = true;
      } else if (name === 'AdminGive') { if (typeof v['k'] === 'string') this.had.add(v['k']); /* net.givesHad (global.lua) */ this.add(String(v['recordId']).toLowerCase(), v['count'] as number); this.one('PlayerItemAcquired', { id: String(v['recordId']).toLowerCase(), n: v['count'] }); changed = true; }
    }
    const ack = Math.max(0, ...this.c.inbox.json.filter((j) => j['t'] === 'Ack').map((j) => j['seq'] as number));
    this.queue = this.queue.filter((q) => q.seq > ack);
    if (changed) this.declare();
  }

  async first(items: Item[]): Promise<void> {
    const f = await this.w.join(this.name);
    this.charId = f.charId;
    f.c.sendEvent('ChargenComplete', {});
    f.c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'h', hair: 'x', isMale: true, class: 'nightblade', name: this.name });
    f.c.sendEvent('JournalEntry', { questId: 'hort', index: 10 });
    f.c.sendEvent('PlayerInventory', { items, isrc: 1 } as never);
    for (const i of items) this.pack.set(i.id, i.n);
    await until(() => (this.rec()?.inventory ?? []).length === items.length && this.rec()!.appearance !== undefined, 'the pack');
    f.c.close();
    await this.gone();
    for (const [i] of CHESTS) this.chests.set(i, new Map());
    await this.back(true);
  }
  /** The loose things of the game files that are gone from this character's world. */
  async taken(): Promise<number[]> {
    const cells = (this.w.server.world as unknown as { cells: { get(k: string): Promise<{ taken?: Record<string, string[]> }> } }).cells, out: number[] = [];
    for (const [i, cell] of LOOSE) if ((await cells.get(cell)).taken?.[`c:${i}:1`]?.includes(this.charId)) out.push(i);
    return out;
  }
  rec() { return this.w.server.playerStore.getCached(this.charId); }
  async gone(): Promise<void> { await until(() => this.w.server.roster.inWorld().every((p) => p.name !== this.name), `${this.name} is gone`); }
  /** The line is found dead: the socket goes. */
  async lose(): Promise<void> { this.c.ws.terminate(); await this.gone(); await this.w.server.world.drain(); }
  /** `fresh`: a new page (reloaded); else the page that was cut off, on its token or signed in anew. */
  async back(fresh: boolean, token = true): Promise<void> {
    const c = await TestClient.connect(this.w.server.port);
    this.c = c; this.read = 0; this.line = 'live'; this.left = undefined; this.seen = undefined;
    c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
    await c.waitJson('SessionHelloOk');
    if (this.token && token && !fresh) c.sendJson({ t: 'SessionResume', token: this.token }); else c.login(this.name, 'hunter22');
    const hi = await c.waitJson('SessionWelcome');
    this.token = hi['sessionToken'] as string;
    const oseq = ((hi['flags'] as Json)['oseq'] as number | undefined) ?? 0;
    if (fresh) { // outbox.storedBody: only what outlives a page
      this.queue = this.queue.filter((e) => DURABLE.has(e.name) || (e.name === 'PlayerItemAcquired' && e.body['script'] === true)).map((e) => ({ ...e, stored: true as const }));
      this.had = new Set(); this.pendingOps.clear(); this.temp.clear(); this.asks.clear(); this.grabs.clear();
    }
    this.queue = this.queue.filter((e) => e.seq > oseq);
    if (fresh) this.seq = Math.max(oseq, ...this.queue.map((e) => e.seq)); else this.seq = Math.max(this.seq, oseq);
    this.told = hi['playerRecord'] as Json;
    this.restore(this.told, fresh);
    if (this.rules.grabOnce) this.grabs.clear();
    for (const o of [...this.asks.keys()]) this.asks.delete(o); // an ask that was not answered is not asked again
    c.sendJson({ t: 'SessionReady' });
    for (const e of this.queue) { delete e.stored; this.c.sendEvent(e.name, e.body as never); }
    c.sendCellChange(this.cell, this.x, 4096, 0);
    await until(() => this.w.server.roster.inWorld().some((p) => p.name === this.name && p.cellKey === this.cell), `${this.name} is back`);
    const me = this.w.server.roster.inWorld().find((p) => p.name === this.name)!;
    me.lastInputAt = me.lastActivityAt = Date.now();
    if (this.queue.length) await until(() => (me.oseqApplied ?? 0) >= this.queue[this.queue.length - 1]!.seq, 'the rest is said');
  }
  /** global.lua restoreTick 'inventory'. */
  private restore(rec: Json, fresh: boolean): void {
    const list = (rec['inventory'] ?? []) as Item[], gives = (rec['gives'] ?? []) as (Item & { k?: string; line?: boolean })[];
    const only = fresh ? undefined : new Set(((rec['invSrv'] ?? []) as string[]).map((i) => i.toLowerCase()));
    const out = new Map<string, number>();
    for (const i of list) out.set(i.id, (out.get(i.id) ?? 0) + i.n);
    const counted = new Map<string, number>();
    for (const g of gives) if (g.line) counted.set(g.id.toLowerCase(), (counted.get(g.id.toLowerCase()) ?? 0) + g.n);
    const delta = (id: string, n: number): void => { if (!only || only.has(id)) out.set(id, (out.get(id) ?? 0) + n); };
    const laid = new Map<string, number>(), away = (id: string, n: number): void => { laid.set(id, (laid.get(id) ?? 0) + n); }; // finding 2514
    for (const e of this.queue) {
      if (fresh && !e.stored) continue;
      const b = e.body as { id: string; n: number; script?: boolean; op?: string; itemId?: string; recordId?: string; count?: number };
      if (e.name === 'PlayerItemAcquired' && b.script) { const use = Math.min(b.n, counted.get(b.id) ?? 0); counted.set(b.id, (counted.get(b.id) ?? 0) - use); delta(b.id, b.n - use); }
      if (this.rules.warmMoves && only) {
        if (e.name === 'ContainerOpRequest' && b.op !== 'gold') { delta(b.itemId!, b.op === 'take' ? b.n : -b.n); if (b.op === 'put') away(b.itemId!, b.n); }
        if (e.name === 'ObjectTakeRequest') delta(b.itemId!, b.n);
        if (e.name === 'BarterDone') delta(GOLD, (e.body as { gold: number }).gold);
        if (e.name === 'ObjectSpawnRequest') { delta(b.recordId!, -b.count!); away(b.recordId!, b.count!); }
      }
    }
    if (!only) { this.short.clear(); this.pack = new Map([...out].filter(([, n]) => n > 0)); }
    else for (const id of only) { const n = Math.max(0, out.get(id) ?? 0), lost = Math.min(-(out.get(id) ?? 0), laid.get(id) ?? 0); this.short.delete(id); if (lost > 0) this.short.set(id, { n: lost, moves: new Set([...[...this.pendingOps].filter(([, o]) => o.op === 'put' && o.id === id), ...[...this.temp].filter(([, t]) => t[0] === id)].map(([k]) => k)) }); if (n > 0) this.pack.set(id, n); else this.pack.delete(id); }
    for (const g of gives) if (g.k && !this.had.has(g.k)) { this.had.add(g.k); if (only && !g.line && !only.has(g.id.toLowerCase())) this.add(g.id, g.n); }
  }
}

/** Where everything is by the server's own account. */
export async function everywhere(m: Mover, ids: readonly string[]): Promise<Record<string, Record<string, number>>> {
  const cells = (m.w.server.world as unknown as { cells: { get(k: string): Promise<{ containers: Record<string, { items: Item[]; views?: Record<string, { items: Item[] }> }>; placed: Record<string, { recordId: string; count?: number; [k: string]: unknown }> }> } }).cells;
  const out: Record<string, Record<string, number>> = {};
  for (const id of ids) {
    const at: Record<string, number> = { pack: (m.rec()?.inventory ?? []).reduce((n, i) => n + (i.id.toLowerCase() === id ? i.n : 0), 0) };
    for (const [i, cell] of CHESTS) {
      const doc = await cells.get(cell), row = doc.containers[`c:${i}:1`]!;
      at[`chest ${i}`] = (row.views?.[m.charId]?.items ?? row.items).reduce((n, x) => n + (x.id === id ? x.n : 0), 0);
      at[`floor of ${cell}`] = Object.values(doc.placed).reduce((n, p) => n + (p.recordId?.toLowerCase() === id ? p.count ?? 1 : 0), 0);
    }
    out[id] = at;
  }
  return out;
}
export const sum = (at: Record<string, number>): number => Object.values(at).reduce((a, b) => a + b, 0);

export async function start(t: TestContext, name: string, rules: Rules, before: { pack: Item[]; chest: Item[] }): Promise<Mover> {
  const w = await groupWorld(t, CONFIG, undefined, tables);
  const cells = (w.server.world as unknown as { cells: { get(k: string): Promise<{ containers: Json }>; markDirty(k: string): void } }).cells;
  const m = new Mover(w, name, rules);
  for (const [i, cell] of CHESTS) {
    (await cells.get(cell)).containers[`c:${i}:1`] = { items: before.chest.map((x) => ({ ...x })), origin: before.chest.map((x) => ({ ...x })), stateSeq: 1 };
    cells.markDirty(cell);
  }
  await m.first(before.pack);
  for (const [i] of CHESTS) for (const x of before.chest) m.box(i, x.id, x.n);
  await w.server.flush();
  return m;
}
/** The server is killed as it stands on disk, and starts again. */
export async function kill(t: TestContext, m: Mover): Promise<void> {
  const dir = tmpDataDir(t), old = m.w;
  cpSync(old.dataDir, dir, { recursive: true });
  m.c.ws.terminate();
  const w = await groupWorld(t, CONFIG, undefined, tables, dir);
  m.w = w;
  old.peer.close(); await old.stop();
  await settle(20);
}
/** The server is stopped as a release stops it (SIGTERM), with whatever is still on the wire, and starts again on the same folder. */
export async function stop(t: TestContext, m: Mover): Promise<void> {
  const old = m.w;
  await old.server.close();
  if (!m.c.isClosed) await new Promise((res) => m.c.ws.once('close', res));
  m.line = 'live'; m.left = undefined; m.hear(); m.line = 'dead'; // all that was said before the goodbye is heard
  await old.stop().catch(() => undefined);
  takesDeclared({ charId: m.charId } as never, [], true); // the next one is another process: what this one remembers of undone pickups is gone with it
  m.w = await groupWorld(t, { limits: LIMITS }, undefined, tables, old.dataDir);
  m.rush = false;
}

/** What a character does, in short: 'take gold_001 2 301; left 1; drop gold_001 3; lose; back token'. */
export async function play(t: TestContext, m: Mover, acts: string): Promise<void> {
  for (const s of acts.split(';')) {
    const [op, a, b, c] = s.trim().split(' ');
    if (op === 'take') await m.take(Number(c ?? 301), a!, Number(b));
    else if (op === 'put') await m.put(Number(c ?? 301), a!, Number(b));
    else if (op === 'drop') await m.drop(a!, Number(b));
    else if (op === 'quest') await m.quest();
    else if (op === 'settle') await settle(150);
    else if (op === 'gift') await m.gift(a!, Number(b));
    else if (op === 'loose') await m.pick({ loose: Number(a) });
    else if (op === 'grab') { if (a) await m.grab({ loose: Number(a) }); else for (const [net] of [...m.floor]) await m.grab({ net }); }
    else if (op === 'pickup') { for (const [net] of m.floor) await m.pick({ net }); }
    else if (op === 'walk') m.x = Number(a);
    else if (op === 'go') await m.go(a === 'house' ? HOUSE : GROUP_CELL);
    else if (op === 'left') m.left = Number(a);
    else if (op === 'lose') { await m.lose(); m.rush = false; }
    else if (op === 'back') await m.back(a === 'new', a === 'token');
    else if (op === 'kill') { await kill(t, m); m.token = undefined; }
    else if (op === 'rush') m.rush = a !== 'off';
    else if (op === 'stop') await stop(t, m);
    else if (op === 'gift') await m.gift(a!, Number(b));
    else if (op === 'native') await m.native(a!);
    else if (op === 'settle') await settle(150);
    else if (op === 'declare') { m.declare(); await m.answers(); await settle(20); await m.answers(); }
    else throw new Error(`no such act: ${s}`);
  }
}
