// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063, pass 212: TWO FRIENDS AT ONE TRADER AT THE SAME MOMENT. Random rounds: they buy, sell, take lessons, rest,
// travel, and join and leave each other's party, each page trading in the order objects.lua does. At the end no thing is lost
// or doubled, each one's record holds what their page shows, each saw their own purse, and nobody was noted.
// OMW_SEED / OMW_RUNS: more of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL, type Friend } from './partygroup';
const T = 77, ref = contentRef(T), GOLD = 'gold_001';
const STOCK = [{ id: 'iron dagger', n: 3 }, { id: 'chitin cuirass', n: 1 }, { id: 'ash_yam', n: 6 }];
const PRICE: Record<string, number> = { 'iron dagger': 20, 'chitin cuirass': 60, ash_yam: 2, 'steel mace': 40 };
const rng = (s: number) => () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
let opSeq = 1000;
const errs: string[] = [];
/** A page at a shop, as objects.lua trades: the pack moves at once, BarterDone, the item ops, the purse op when all are answered. */
class Page {
  pack = new Map<string, number>(); purse = 0; shelf = new Map<string, number>(); log: string[] = []; clock = 0; trips = 0; due?: number; want?: number;
  due1(): void { if (this.due !== undefined && this.clock >= this.due) { this.want = 300; this.due = undefined; } }
  paid(d: number): void { this.due1(); this.purse += d; this.want = Math.max(0, (this.want ?? 300) + d); this.due ??= this.clock + 24; }
 
  constructor(public f: Friend, public r: () => number) {}
  add(id: string, n: number): void { const v = (this.pack.get(id) ?? 0) + n; if (v) this.pack.set(id, v); else this.pack.delete(id); }
  /** The newest number of SelfItemStates it has heard: every page says it with its pack (refusalheard.ts). */
  seen: number | undefined;
  heard(): number | undefined { for (const e of this.f.c.inbox.events) if (e.name === 'SelfItemStates') this.seen = Math.max(this.seen ?? 0, (e.value as { seq: number }).seq); return this.seen; }
  tell(): void { const statesSeen = this.heard(); this.f.c.sendEvent('PlayerInventory', { items: [...this.pack].map(([id, n]) => ({ id, n })), ...(statesSeen !== undefined ? { statesSeen } : {}) }); }
  wait(): Promise<void> { return settle(Math.floor(this.r() * 60)); }
  async open(): Promise<void> {
    this.f.c.sendEvent('DialogueLock', { ref, cellKey: CELL, want: true });
    this.heard(); this.f.c.inbox.events.length = 0;
    this.f.c.sendEvent('ContainerOpen', { ref, cellKey: CELL, contents: STOCK, gold: 300 });
    const st = (await this.f.c.waitEvent('ContainerState')).value as { gold: number; items: { id: string; n: number }[] };
    this.due1();
    if (this.want !== undefined && this.want !== st.gold) errs.push(`${this.f.name} purse shown ${st.gold}, expected ${this.want} (own hour ${this.clock}, due ${this.due})`);
    this.want = st.gold;
    this.purse = st.gold; this.shelf = new Map(st.items.map((i) => [i.id, i.n]));
  }
  op(op: string, more: Record<string, unknown>): Promise<{ ok: boolean; reason?: string }> {
    const opId = ++opSeq; this.f.c.sendEvent('ContainerOpRequest', { ref, cellKey: CELL, opId, op, ...more });
    return this.f.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId).then((e) => e.value as { ok: boolean; reason?: string });
  }
  close(): void { this.f.c.sendEvent('DialogueLock', { ref, cellKey: CELL, want: false }); }
  async trade(): Promise<void> {
    await this.open(); await this.wait(); await this.wait();
    const got = [...this.shelf].filter(([id, n]) => n > 0 && id in PRICE && this.r() < 0.5).map(([id, n]) => ({ id, n: 1 + Math.floor(this.r() * n) }));
    const gave = [...this.pack].filter(([id]) => id !== GOLD && !got.some((g) => g.id === id) && this.r() < 0.5).map(([id, n]) => ({ id, n: 1 + Math.floor(this.r() * n) }));
    const sum = (l: { id: string; n: number }[]) => l.reduce((a, i) => a + PRICE[i.id]! * i.n, 0);
    let gold = sum(gave) - sum(got); // to the player
    if (!got.length && !gave.length) return this.close();
    if (gold < 0 && (this.pack.get(GOLD) ?? 0) < -gold) { this.log.push('too dear'); return this.close(); }
    if (gold > this.purse) gold = this.purse; // the trader has no more
    for (const i of got) this.add(i.id, i.n); for (const i of gave) this.add(i.id, -i.n); this.add(GOLD, gold);
    this.f.c.sendEvent('BarterDone', { ref, cellKey: CELL, got, gave, gold });
    if (this.r() < 0.5) this.tell();
    const asks = [...got.map((i) => ({ i, op: 'take' })), ...gave.map((i) => ({ i, op: 'put' }))];
    const res = await Promise.all(asks.map(({ i, op }) => this.op(op, { itemId: i.id, n: i.n })));
    let back = 0;
    res.forEach((r, k) => { if (r.ok) return; const { i, op } = asks[k]!; this.log.push(`${op} ${i.id} refused ${r.reason}`);
      if (op === 'take') { this.add(i.id, -i.n); back += PRICE[i.id]! * i.n; } else { this.add(i.id, i.n); back -= PRICE[i.id]! * i.n; } });
    if (res.every((r) => !r.ok)) back = -gold;
    if (back < 0) back = Math.max(back, -Math.max(gold, 0)); if (back > 0) back = Math.min(back, Math.max(-gold, 0));
    this.add(GOLD, back); const purse = -(gold + back);
    this.log.push(`trade got ${got.map((i) => `${i.n} ${i.id}`)} gave ${gave.map((i) => `${i.n} ${i.id}`)} gold ${gold} back ${back}`);
    if (purse !== 0) { const r = await this.op('gold', { goldDelta: purse }); if (!r.ok) errs.push(`${this.f.name} purse ${purse} refused: ${r.reason}`); else this.paid(purse); }
    this.tell(); if (this.r() < 0.6) this.close();
  }
  async lesson(): Promise<void> {
    if ((this.pack.get(GOLD) ?? 0) < 30) return;
    await this.open(); this.add(GOLD, -30); this.tell(); await this.wait();
    this.f.c.sendEvent('WorldTimeRequest', { advanceHours: 2, reason: 'rest' }); this.clock += 2; await settle(40);
    const r = await this.op('gold', { goldDelta: 30, fee: true }); if (!r.ok) errs.push(`${this.f.name} fee refused: ${r.reason}`); else this.paid(30); this.log.push('lesson 30'); this.close();
  }
}
const seed0 = Number(process.env['OMW_SEED'] ?? 1), runs = Number(process.env['OMW_RUNS'] ?? 3);
for (let seed = seed0; seed < seed0 + runs; seed++) test(`two friends at one trader, round ${seed}`, async (t) => {
  errs.length = 0; const r = rng(seed * 7919); for (let i = 0; i < 5; i++) r();
  const out: string[] = []; const write = process.stdout.write.bind(process.stdout);
  (process.stdout as { write: unknown }).write = (s: string | Uint8Array, ...a: unknown[]) => { if (typeof s === 'string') for (const l of s.split('\n')) if (/"level":"warn"|anomaly|unexplained|suspect|refused/.test(l) && !/config\.|locker|content_table|DialogueLock/.test(l)) out.push(l.slice(0, 330)); return (write as (...x: unknown[]) => boolean)(s, ...a); };
  t.after(() => { (process.stdout as { write: unknown }).write = write; });
  const w = await groupWorld(t); const a = await w.join('Avis'), b = await w.join('Brannoc'); const A = new Page(a, r), B = new Page(b, r), pages = [A, B];
  for (const p of pages) { p.pack = new Map([[GOLD, 200], ['steel mace', 2]]); p.tell(); }
  w.peer.sendEvent('ContainerOpen', { ref, cellKey: CELL, contents: STOCK, gold: 300 });
  await settle(400); await A.open(); A.close(); out.length = 0;
  let together = false;
  for (let step = 0; step < 14; step++) {
    const act = async (p: Page): Promise<void> => { const x = r();
      if (x < 0.62) await p.trade(); else if (x < 0.77) await p.lesson();
      else if (x < 0.87) { p.f.c.sendEvent('WorldTimeRequest', { advanceHours: 8, reason: 'rest', slept: 8 }); p.clock += 8; p.log.push('rest 8'); await settle(50); }
      else if (++p.trips > 2) await p.trade();
      else { await w.walk(p.f, '6,6'); await settle(60); await w.walk(p.f, CELL); await settle(60); p.log.push('walk'); } };
    if (step % 5 === 4 && r() < 0.7) { if (together) w.server.social.partyLeave(b.me.accountKey); else if (r() < 0.5) w.party(a, b); else w.party(b, a); together = !together; await settle(60); }
    await Promise.all(pages.map((p) => act(p)));
  }
  await settle(600);
  const bad: string[] = [...errs];
  await A.open(); const shelf = A.shelf; A.close();
  const doc = (p: Page) => new Map(((w.server.playerStore.getCached(p.f.charId) as { inventory?: { id: string; n: number }[] }).inventory ?? []).map((i) => [i.id, i.n]));
  for (const p of pages) for (const id of new Set([...p.pack.keys(), ...doc(p).keys()])) if ((p.pack.get(id) ?? 0) !== (doc(p).get(id) ?? 0)) bad.push(`${p.f.name} ${id}: page ${p.pack.get(id) ?? 0}, record ${doc(p).get(id) ?? 0}`);
  for (const id of Object.keys(PRICE)) { const start = (STOCK.find((i) => i.id === id)?.n ?? 0) + (id === 'steel mace' ? 4 : 0), now = (shelf.get(id) ?? 0) + pages.reduce((s, p) => s + (p.pack.get(id) ?? 0), 0); if (start !== now) bad.push(`${id}: ${start} before, ${now} now`); }
  const noted = out.filter((l) => !/barter_over_value/.test(l)).map((l) => l.replace(/"ts":"[^"]*",/, ''));
  if (bad.length || noted.length) console.log('RES', seed, JSON.stringify({ bad, noted: [...new Set(noted)].slice(0, 6), a: A.log, b: B.log }));
  assert.deepEqual(bad, []); assert.equal(noted.length, 0, 'noted');
});
