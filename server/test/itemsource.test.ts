// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: core/itemsource.ts -- observe-only attribution of inventory increases.
import test from 'node:test';
import assert from 'node:assert/strict';
import { metrics } from '../src/metrics';
import { ItemSources, itemSources, PENDING_MS, CREDIT_BACK_MS, RING, MAX_PENDING, MAX_CHARS, REPORT_ENTRIES_PER_MIN, REPORT_MAX_N } from '../src/core/itemsource';
import type { Player } from '../src/core/players';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const inv = (o: Record<string, number>) => Object.entries(o).map(([id, n]) => ({ id, n }));
const before = (o: Record<string, number>) => new Map(Object.entries(o));
const P = (charId = 'c1', extra: Partial<Player> = {}) => ({ charId, accountKey: 'acct', cellKey: 'seyda neen', ...extra }) as Player;
const BASE = { iron_dagger: 1 }; // a non-empty `before`, so nothing is the baseline declaration
const got = (result: string, source: string) => metrics.itemIncrease.get({ result, source }) ?? 0;

function fresh(): ItemSources { metrics.itemIncrease.reset(); metrics.itemExplained.reset(); metrics.itemCreditReports.reset(); return new ItemSources(); }
const basis = (b: string) => metrics.itemExplained.get({ basis: b }) ?? 0;

test('each server-seen source explains the matching increase', () => {
  for (const kind of ['pickup', 'container', 'trade', 'staff', 'reward', 'script'] as const) {
    const s = fresh(); const p = P();
    s.credit(p, kind, 'Ebony_Shield', 2, 'balmora', 1000);
    s.observe(p, before(BASE), inv({ ...BASE, ebony_shield: 2 }), 2000);
    assert.equal(got('explained', kind), 1, kind);
    assert.equal(s.tally('c1')!.explained, 1);
  }
});

test('wildcard credits: a content-ref pickup explains one id, a journal entry a few', () => {
  const s = fresh(); const p = P();
  s.credit(p, 'pickup', undefined, 1, 'x', 1000);
  s.observe(p, before(BASE), inv({ ...BASE, a: 1, b: 1 }), 1500);
  assert.equal(got('explained', 'pickup'), 1);
  s.sweep(1500 + PENDING_MS + 1);
  assert.equal(got('unexplained', 'none'), 1, 'the second id was not covered by a one-use wildcard');
  s.credit(p, 'quest', undefined, 1, 'x', 20_000);
  s.observe(p, before(BASE), inv({ ...BASE, c: 1, d: 1, e: 1 }), 20_500);
  assert.equal(got('explained', 'quest'), 3);
});

test('benign classes: baseline, chargen, bound, engine-minted, gold with a hint', () => {
  const s = fresh();
  s.observe(P(), before({}), inv({ common_shirt_01: 1, gold_001: 50 }), 1000);
  assert.equal(got('explained', 'baseline'), 2);
  s.observe(P('c2', { inChargen: true }), before(BASE), inv({ ...BASE, pick: 1 }), 1000);
  assert.equal(got('explained', 'chargen'), 1);
  s.observe(P('c3'), before(BASE), inv({ ...BASE, bound_dagger: 1, 'Generated:0x5': 1 }), 1000);
  assert.equal(got('explained', 'bound'), 1);
  assert.equal(got('explained', 'crafted'), 1);
  // Finding 593: the hide the engine puts on a werewolf at each change is nobody's loot.
  s.observe(P('c3w'), before(BASE), inv({ ...BASE, werewolfrobe: 1 }), 1000);
  assert.equal(got('explained', 'form'), 1);
  s.observe(P('c4', { goldHint: { source: 'merchant', at: 900 } }), before({ gold_001: 10 }), inv({ gold_001: 300 }), 1000);
  assert.equal(got('explained', 'gold_merchant'), 1);
});

test('the test-hook give shape: a known item from nowhere is unexplained, logged, tallied, NOT refused', () => {
  const s = fresh(); const p = P();
  const b = before(BASE); const a = inv({ ...BASE, daedric_katana: 1 });
  const bSnap = JSON.stringify([...b]); const aSnap = JSON.stringify(a);
  s.observe(p, b, a, 1000);
  assert.equal(got('unexplained', 'none'), 0, 'held for a late credit first');
  s.sweep(1000 + PENDING_MS + 1);
  assert.equal(got('unexplained', 'none'), 1);
  assert.deepEqual(s.tally('c1'), { unexplained: 1, unexplainedItems: 1, unexplainedValue: 0, likely: 0, explained: 0, explainedExact: 0, explainedWildcard: 0 });
  assert.equal(JSON.stringify([...b]), bSnap, 'before is read-only');
  assert.equal(JSON.stringify(a), aSnap, 'after is read-only');
  assert.deepEqual(s.worst().map((w) => w.charId), ['c1']);
});

test('a value estimate is summed when the server has one', () => {
  const s = fresh(); s.valueOf = (id) => (id === 'daedric_katana' ? 3000 : undefined);
  s.observe(P(), before(BASE), inv({ ...BASE, daedric_katana: 2 }), 1000);
  s.sweep(1000 + PENDING_MS + 1);
  assert.equal(s.tally('c1')!.unexplainedValue, 6000);
});

test('ordering: a credit that arrives after the report, within the window, explains it', () => {
  const s = fresh(); const p = P();
  s.observe(p, before(BASE), inv({ ...BASE, netch_leather_boots: 1 }), 1000);
  s.credit(p, 'container', 'netch_leather_boots', 1, 'x', 1000 + PENDING_MS - 1);
  s.sweep(1000 + PENDING_MS + 100);
  assert.equal(got('explained', 'container'), 1);
  assert.equal(got('unexplained', 'none'), 0);
  // ...and too late does not.
  s.observe(p, before(BASE), inv({ ...BASE, x: 1 }), 50_000);
  s.sweep(50_000 + PENDING_MS + 1);
  s.credit(p, 'container', 'x', 1, 'x', 50_000 + PENDING_MS + 2);
  assert.equal(got('unexplained', 'none'), 1);
});

test('stale and spent credits do not explain; partial coverage leaves the rest pending', () => {
  const s = fresh(); const p = P();
  s.credit(p, 'pickup', 'arrow', 5, 'x', 0);
  s.observe(p, before(BASE), inv({ ...BASE, arrow: 5 }), CREDIT_BACK_MS + 1);
  s.sweep(CREDIT_BACK_MS + PENDING_MS + 2);
  assert.equal(got('unexplained', 'none'), 1, 'a credit older than the window is not used');
  s.credit(p, 'pickup', 'arrow', 3, 'x', 100_000);
  s.observe(p, before({ ...BASE, arrow: 5 }), inv({ ...BASE, arrow: 10 }), 100_001);
  s.sweep(100_001 + PENDING_MS + 1);
  assert.equal(got('unexplained', 'none'), 2, '3 of 5 credited: the other 2 are unexplained');
  assert.equal(s.tally('c1')!.unexplainedItems, 7);
});

test('purchase heuristics: gold fell in the same report, or a merchant purse rose', () => {
  const s = fresh(); const p = P();
  s.observe(p, before({ gold_001: 500 }), inv({ gold_001: 300, silver_longsword: 1 }), 1000);
  assert.equal(got('unobservable-source-likely', 'purchase_gold_fell'), 1);
  s.credit(p, 'purchase', undefined, 1, 'x', 2000);
  s.observe(p, before({ gold_001: 300 }), inv({ gold_001: 300, silver_dagger: 1 }), 2500);
  assert.equal(got('unobservable-source-likely', 'purchase_purse_rose'), 1);
  assert.equal(s.tally('c1')!.likely, 2);
});

test('memory is bounded: the ring, the pending list and the character map', () => {
  const s = fresh(); const p = P();
  for (let i = 0; i < RING * 3; i++) s.credit(p, 'container', `i${i}`, 1, 'x', 1000);
  s.observe(p, before(BASE), inv({ ...BASE, i0: 1, [`i${RING * 3 - 1}`]: 1 }), 1001);
  assert.equal(got('explained', 'container'), 1, 'only the newest RING credits are kept');
  const many: Record<string, number> = { ...BASE };
  for (let i = 0; i < MAX_PENDING + 10; i++) many[`z${i}`] = 1;
  s.observe(p, before(BASE), inv(many), 2000);
  assert.ok(got('unexplained', 'none') >= 10, 'overflow past MAX_PENDING is settled at once');
  for (let i = 0; i < MAX_CHARS + 5; i++) s.credit(P(`k${i}`), 'trade', 'a', 1, 'x', 3000);
  assert.equal(s.tally('c1'), undefined, 'the oldest character is dropped at MAX_CHARS');
  assert.ok(s.tally(`k${MAX_CHARS + 4}`));
});

test('off: nothing is counted or kept; the system peer is never tracked', () => {
  const s = fresh(); s.mode = 'off';
  s.credit(P(), 'pickup', 'a', 1, 'x', 1);
  s.observe(P(), before(BASE), inv({ ...BASE, b: 1 }), 2);
  s.sweep(PENDING_MS + 10);
  assert.equal(s.tally('c1'), undefined);
  assert.equal(metrics.itemIncrease.toText().includes('result='), false);
  const on = fresh();
  on.observe(P('peer', { system: true }), before(BASE), inv({ ...BASE, b: 1 }), 2);
  assert.equal(on.tally('peer'), undefined);
});

test('hot path: a declaration with no increase is cheap', () => {
  const s = fresh(); const p = P();
  const items: Record<string, number> = {};
  for (let i = 0; i < 200; i++) items[`item_${i}`] = 5;
  const b = before(items); const a = inv(items);
  s.observe(p, b, a, 0);
  const N = 20_000;
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < N; i++) s.observe(p, b, a, i);
  const perCallUs = Number(process.hrtime.bigint() - t0) / 1000 / N;
  // A 200-stack inventory is one Map lookup per stack; 2 s diffs make this negligible.
  assert.ok(perCallUs < 50, `observe took ${perCallUs.toFixed(2)} us per 200-stack report`);
});

test('OT3-314: explained is split by basis -- exact, wildcard, class', () => {
  const s = fresh(); const p = P();
  s.credit(p, 'container', 'netch_leather_boots', 1, 'x', 1000);
  s.credit(p, 'quest', undefined, 1, 'x', 1000);
  s.observe(p, before(BASE), inv({ ...BASE, netch_leather_boots: 1, ebony_shield: 1 }), 1500);
  s.observe(P('c9'), before({}), inv({ common_shirt_01: 1 }), 1500);
  assert.equal(basis('exact'), 1);
  assert.equal(basis('wildcard'), 1);
  assert.equal(basis('class'), 1);
  assert.deepEqual([s.tally('c1')!.explainedExact, s.tally('c1')!.explainedWildcard], [1, 1]);
  // A wildcard that settles a PENDING increase is still a wildcard.
  s.observe(p, before(BASE), inv({ ...BASE, glass_dagger: 1 }), 5000);
  s.credit(p, 'pickup', undefined, 1, 'x', 5500);
  assert.equal(s.tally('c1')!.explainedWildcard, 2);
});

test('OT3-314: client-reported credits are budgeted and capped', () => {
  const s = fresh(); const p = P();
  const many = Array.from({ length: REPORT_ENTRIES_PER_MIN + 20 }, (_, i) => ({ id: `r${i}`, n: 1 }));
  assert.equal(s.reportCredits(p, 'grant', many, 'x', 1000), REPORT_ENTRIES_PER_MIN);
  assert.equal(metrics.itemCreditReports.get({ kind: 'grant', result: 'over_budget' }), 20);
  assert.equal(s.reportCredits(p, 'grant', [{ id: 'late', n: 1 }], 'x', 30_000), 0, 'still the same minute');
  assert.equal(s.reportCredits(p, 'grant', [{ id: 'later', n: 1 }, { id: '', n: 1 }, { id: 'x', n: 0 }], 'x', 61_001), 1);
  assert.equal(metrics.itemCreditReports.get({ kind: 'grant', result: 'invalid' }), 2);
  // A huge count explains at most REPORT_MAX_N of that id.
  const q = fresh(); const p2 = P('c2');
  q.reportCredits(p2, 'grant', [{ id: 'arrow', n: 1e9 }], 'x', 1000);
  q.observe(p2, before(BASE), inv({ ...BASE, arrow: REPORT_MAX_N + 5 }), 1500);
  q.sweep(1500 + PENDING_MS + 1);
  assert.equal(q.tally('c2')!.unexplainedItems, 5);
});

test('OT3-314 INVARIANT: a credit classifies, it never grants', () => {
  // The module has no path back into the declaration: observe() reads both maps and returns
  // nothing, credit()/reportCredits() return nothing a caller could act on but a count.
  const s = fresh(); const p = P();
  s.reportCredits(p, 'grant', [{ id: 'daedric_katana', n: 1000 }], 'x', 1000);
  const b = before(BASE); const a = inv({ ...BASE, daedric_katana: 3 });
  const snap = JSON.stringify([[...b], a]);
  assert.equal(s.observe(p, b, a, 1500), undefined);
  assert.equal(JSON.stringify([[...b], a]), snap, 'neither map is touched');
  // A credit outlives nothing: after CREDIT_BACK_MS it explains nothing.
  s.observe(p, before({ ...BASE, daedric_katana: 3 }), inv({ ...BASE, daedric_katana: 4 }), 1000 + CREDIT_BACK_MS + 1);
  s.sweep(1000 + CREDIT_BACK_MS + PENDING_MS + 2);
  assert.equal(s.tally('c1')!.unexplained, 1);
});

// ------------------------------------------------------------------------- through the server

async function play(mode: 'observe' | 'off') {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { itemSourceCheck: mode } } });
  const c = await TestClient.connect(server.port);
  const { welcome } = await c.joinAsNew('Grantee');
  const charId = String(welcome['characterId']);
  await c.waitEvent('PlayerList');
  c.sendEvent('ChargenComplete', {});
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 1 }] });
  await new Promise((r) => setTimeout(r, 200));
  const seen = c.inbox.events.length;
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 1 }, { id: 'daedric_katana', n: 1 }] });
  await new Promise((r) => setTimeout(r, 300));
  itemSources.sweep(Date.now() + PENDING_MS + 1);
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId);
  const after = c.inbox.events.slice(seen).map((e) => (e as { name?: string }).name);
  return { server, c, charId, doc, after };
}

test('observe changes neither the record nor the outgoing messages; the admin API shows the tally', async (t) => {
  const on = await play('observe');
  t.after(() => { on.c.close(); return on.server.close(); });
  assert.deepEqual(on.doc?.['inventory'], [{ id: 'iron_dagger', n: 1 }, { id: 'daedric_katana', n: 1 }], 'not refused');
  assert.equal(itemSources.tally(on.charId)?.unexplained, 1);
  assert.ok((metrics.itemIncrease.get({ result: 'unexplained', source: 'none' }) ?? 0) >= 1);

  // The admin Accounts list carries it next to the character.
  const base = `http://127.0.0.1:${on.server.port}/admin/api`;
  const owner = await fetch(`${base}/setup/owner`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'owner@example.com', password: 'a-long-enough-passphrase' }) });
  assert.equal(owner.status, 200);
  const token = (await owner.json() as { token: string }).token;
  const auth = { authorization: `Bearer ${token}` };
  const list = await (await fetch(`${base}/accounts`, { headers: auth })).json() as
    { accounts: { characterList: { itemSource?: { unexplained: number } | null }[] }[] };
  const rows = list.accounts.flatMap((a) => a.characterList);
  assert.ok(rows.some((r) => r.itemSource?.unexplained === 1), JSON.stringify(rows));
  const worst = await (await fetch(`${base}/itemsources`, { headers: auth })).json() as { mode: string; characters: { charId: string }[] };
  assert.equal(worst.mode, 'observe');
  assert.ok(worst.characters.some((w) => w.charId === on.charId));

  const off = await play('off');
  t.after(() => { off.c.close(); return off.server.close(); });
  assert.deepEqual(off.doc?.['inventory'], on.doc?.['inventory'], 'same record either way');
  assert.deepEqual(off.after, on.after, 'same outgoing messages either way');
  assert.equal(itemSources.tally(off.charId), undefined);
  itemSources.reset();
});

test('OT3-314 INVARIANT through the server: a reported credit does not let a refused declaration land', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  const c = await TestClient.connect(server.port);
  t.after(() => { c.close(); return server.close(); });
  const { welcome } = await c.joinAsNew('Invariant');
  const charId = String(welcome['characterId']);
  await c.waitEvent('PlayerList');
  c.sendEvent('ChargenComplete', {});
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 1 }] });
  await new Promise((r) => setTimeout(r, 200));
  // Every client-reported credit shape, naming a stack the declaration caps refuse.
  c.sendEvent('ItemGain', { items: [{ id: 'daedric_katana', n: 9500, why: 'script' }] });
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 1 }, { id: 'daedric_katana', n: 9500 }] });
  await new Promise((r) => setTimeout(r, 300));
  await server.flush();
  // OT3-278 (F3): held to the item budget exactly as without the credit (client credits never widen it).
  assert.deepEqual(readPlayerDoc(dataDir, charId)?.['inventory'], [{ id: 'iron_dagger', n: 1 }, { id: 'daedric_katana', n: 9000 }], 'held exactly as without the credit');
  itemSources.reset();
});

// ------------------------------------------------------------------- OT3-314 source 1: pickups

async function pickupWorld(t: { after: (fn: () => unknown) => void }) {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  const c = await TestClient.connect(server.port);
  t.after(() => { c.close(); itemSources.reset(); return server.close(); });
  const { welcome } = await c.joinAsNew(`Picker${Math.floor(Math.random() * 1e6)}`);
  const charId = String(welcome['characterId']);
  await c.waitEvent('PlayerList');
  c.sendEvent('ChargenComplete', {});
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('WorldCellState');
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 1 }] });
  await new Promise((r) => setTimeout(r, 150));
  metrics.itemIncrease.reset(); metrics.itemExplained.reset(); metrics.itemCreditReports.reset();
  let op = 100;
  const take = async (index: number, extra: Record<string, unknown>) => {
    const opId = ++op;
    c.sendEvent('ObjectTakeRequest', { opId, ref: { __refnum: { index, contentFile: 0 } }, cellKey: '0,0', ...extra });
    const r = (await c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean };
    assert.equal(r.ok, true);
  };
  const declare = async (items: Record<string, number>) => {
    c.sendEvent('PlayerInventory', { items: inv({ iron_dagger: 1, ...items }) });
    await new Promise((r) => setTimeout(r, 200));
    itemSources.sweep(Date.now() + PENDING_MS + 1);
  };
  return { server, c, charId, take, declare };
}

test('OT3-314 pickup: a named content pickup credits exactly that record', async (t) => {
  const w = await pickupWorld(t);
  await w.take(501, { itemId: 'ring_keening', n: 1 });
  await w.declare({ ring_keening: 1, daedric_katana: 1 });
  const tl = itemSources.tally(w.charId)!;
  assert.equal(tl.explainedExact, 1, JSON.stringify(tl));
  assert.equal(tl.unexplained, 1, 'the named credit does not cover a different id');
  assert.equal(metrics.itemCreditReports.get({ kind: 'pickup', result: 'accepted' }), 1);
});

test('OT3-314 pickup: a claim the server can disprove credits nothing', async (t) => {
  const w = await pickupWorld(t);
  w.server.world.contentRefId = (_cell, key) => (key.startsWith('c:502:') ? 'bk_note' : undefined);
  await w.take(502, { itemId: 'daedric_katana', n: 1 }); // the ref is a note
  w.server.world.isKnownItem = (id) => id !== 'invented_item';
  await w.take(503, { itemId: 'invented_item', n: 1 });
  await w.declare({ daedric_katana: 1 });
  assert.equal(itemSources.tally(w.charId)!.unexplained, 1);
  assert.equal(metrics.itemCreditReports.get({ kind: 'pickup', result: 'implausible' }), 2);
});

test('OT3-314 pickup: an older client (no itemId) still gets the one-use wildcard', async (t) => {
  const w = await pickupWorld(t);
  await w.take(504, {});
  await w.declare({ glass_dagger: 1, ebony_shield: 1 });
  const tl = itemSources.tally(w.charId)!;
  assert.equal(tl.explainedWildcard, 1);
  assert.equal(tl.unexplained, 1);
});

test('OT3-314 pickup: claims go through the report budget', async (t) => {
  // (The connection's own msgsPerSec ends a take flood first; the budget is what is left.)
  const w = await pickupWorld(t);
  const p = { charId: w.charId, accountKey: 'x' } as Player;
  itemSources.reportCredits(p, 'grant', Array.from({ length: REPORT_ENTRIES_PER_MIN }, (_, i) => ({ id: `g${i}`, n: 1 })));
  await w.take(601, { itemId: 'ring_keening', n: 1 });
  assert.equal(metrics.itemCreditReports.get({ kind: 'pickup', result: 'over_budget' }), 1);
});

// -------------------------------------------------------------------- OT3-314 source 2: barter

test('OT3-314 barter: a BarterDone at a known merchant credits exactly what was bought', async (t) => {
  const w = await pickupWorld(t);
  const M = { __refnum: { index: 700, contentFile: 0 } };
  w.c.sendEvent('ContainerOpen', { ref: M, cellKey: '0,0', contents: [{ id: 'silver_longsword', n: 1 }], gold: 500 });
  await w.c.waitEvent('ContainerState');
  // Gold neither fell nor rose in the declaration below (sold a dagger for its price): only
  // the report can explain the sword.
  w.c.sendEvent('BarterDone', { ref: M, cellKey: '0,0', got: [{ id: 'silver_longsword', n: 1 }], gave: [{ id: 'iron_dagger', n: 1 }], gold: 0 });
  await new Promise((r) => setTimeout(r, 100));
  w.c.sendEvent('PlayerInventory', { items: inv({ silver_longsword: 1, ebony_shield: 1 }) });
  await new Promise((r) => setTimeout(r, 200));
  itemSources.sweep(Date.now() + PENDING_MS + 1);
  const tl = itemSources.tally(w.charId)!;
  assert.equal(tl.explainedExact, 1, JSON.stringify(tl));
  assert.equal(tl.unexplained, 1, 'the shield was not in the report');
  assert.equal(metrics.itemIncrease.get({ result: 'explained', source: 'barter' }), 1);
});

test('OT3-314 barter: a report against a non-merchant, or goods for free, credits nothing', async (t) => {
  const w = await pickupWorld(t);
  const CHEST = { __refnum: { index: 701, contentFile: 0 } };
  w.c.sendEvent('ContainerOpen', { ref: CHEST, cellKey: '0,0', contents: [] }); // no purse
  await w.c.waitEvent('ContainerState');
  w.c.sendEvent('BarterDone', { ref: CHEST, cellKey: '0,0', got: [{ id: 'daedric_katana', n: 1 }], gave: [], gold: -10 });
  const M = { __refnum: { index: 702, contentFile: 0 } };
  w.c.sendEvent('ContainerOpen', { ref: M, cellKey: '0,0', contents: [], gold: 500 });
  await w.c.waitEvent('ContainerState', (v) => (v as { ref?: { __refnum?: { index: number } } }).ref?.__refnum?.index === 702);
  w.c.sendEvent('BarterDone', { ref: M, cellKey: '0,0', got: [{ id: 'daedric_katana', n: 1 }], gave: [], gold: 0 });
  w.c.sendEvent('BarterDone', { ref: M, cellKey: '0,0', got: Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, n: 1 })), gave: [], gold: -1 });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(metrics.itemCreditReports.get({ kind: 'barter', result: 'implausible' }), 2);
  assert.equal(metrics.itemCreditReports.get({ kind: 'barter', result: 'invalid' }), 1, 'over the size cap');
  await w.declare({ daedric_katana: 1 });
  assert.equal(itemSources.tally(w.charId)!.unexplained, 1);
});

test('OT3-314 barter: an older client (no BarterDone) keeps the purchase heuristics', async (t) => {
  const w = await pickupWorld(t);
  w.c.sendEvent('PlayerInventory', { items: inv({ gold_001: 500 }) });
  await new Promise((r) => setTimeout(r, 150));
  w.c.sendEvent('PlayerInventory', { items: inv({ gold_001: 300, silver_longsword: 1 }) });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(metrics.itemIncrease.get({ result: 'unobservable-source-likely', source: 'purchase_gold_fell' }), 1);
});

// --------------------------------------------------- OT3-314 source 3: script / dialogue grants

async function grantWorld(t: { after: (fn: () => unknown) => void }, isrc: boolean) {
  const w = await pickupWorld(t);
  const declare = async (items: Record<string, number>) => {
    w.c.sendEvent('PlayerInventory', { items: inv({ iron_dagger: 1, ...items }), ...(isrc ? { isrc: 1 } : {}) });
    await new Promise((r) => setTimeout(r, 200));
  };
  await declare({}); // the flag rides the declaration
  return { ...w, declare };
}

test('OT3-314 grant: an ItemGain credits the script reward exactly; the journal opens no wildcard', async (t) => {
  const w = await grantWorld(t, true);
  w.c.sendEvent('JournalEntry', { questId: 'a1_1_findspymaster', index: 1 });
  w.c.sendEvent('ItemGain', { items: [{ id: 'bk_a1_1_caiuspackage', n: 1, why: 'script', script: '@dialogue:caius cosades' }] });
  await new Promise((r) => setTimeout(r, 100));
  await w.declare({ bk_a1_1_caiuspackage: 1, daedric_katana: 1 });
  itemSources.sweep(Date.now() + PENDING_MS + 1);
  const tl = itemSources.tally(w.charId)!;
  assert.equal(tl.explainedExact, 1, JSON.stringify(tl));
  assert.equal(tl.explainedWildcard, 0);
  assert.equal(tl.unexplained, 1, 'the katana: no journal wildcard for a reporting client');
  assert.equal(metrics.itemIncrease.get({ result: 'explained', source: 'grant' }), 1);
});

test('OT3-314 grant: an older client keeps the journal wildcard', async (t) => {
  const w = await grantWorld(t, false);
  w.c.sendEvent('JournalEntry', { questId: 'a1_1_findspymaster', index: 1 });
  await new Promise((r) => setTimeout(r, 100));
  await w.declare({ daedric_katana: 1 });
  assert.equal(itemSources.tally(w.charId)!.explainedWildcard, 1);
});

test('OT3-314 grant: unknown records, bad shapes and floods credit nothing', async (t) => {
  const w = await grantWorld(t, true);
  w.c.sendEvent('ItemGain', { items: [{ id: 'x', n: 0, why: 'script' }, { id: 'y', n: 1, why: 'cheat' }] });
  w.c.sendEvent('ItemGain', { items: Array.from({ length: 17 }, (_, i) => ({ id: `z${i}`, n: 1, why: 'script' })) });
  for (let k = 0; k < 5; k++) {
    w.c.sendEvent('ItemGain', { items: Array.from({ length: 16 }, (_, i) => ({ id: `f${k}_${i}`, n: 1, why: 'script' })) });
  }
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(metrics.itemCreditReports.get({ kind: 'grant', result: 'invalid' }), 3);
  assert.equal(metrics.itemCreditReports.get({ kind: 'grant', result: 'accepted' }), REPORT_ENTRIES_PER_MIN);
  assert.equal(metrics.itemCreditReports.get({ kind: 'grant', result: 'over_budget' }), 80 - REPORT_ENTRIES_PER_MIN);
  assert.ok(w.c.inbox.events.every((e) => (e as { name?: string }).name !== 'StateRefused'), 'never a resend loop');
});

// ------------------------------------------------- OT3-314 source 4: harvests and brews

test('OT3-314 harvest / alchemy: an ItemGain credits exactly; a different id stays unexplained', async (t) => {
  const w = await grantWorld(t, true);
  w.c.sendEvent('ItemGain', { items: [{ id: 'ingred_marshmerrow_01', n: 2, why: 'harvest' }, { id: 'p_restore_health_c', n: 1, why: 'alchemy' }] });
  await new Promise((r) => setTimeout(r, 100));
  await w.declare({ ingred_marshmerrow_01: 3, p_restore_health_c: 1 });
  itemSources.sweep(Date.now() + PENDING_MS + 1);
  assert.equal(metrics.itemIncrease.get({ result: 'explained', source: 'alchemy' }), 1);
  assert.equal(itemSources.tally(w.charId)!.unexplainedItems, 1, '3 marshmerrow, 2 harvested');
  assert.equal(metrics.itemCreditReports.get({ kind: 'harvest', result: 'accepted' }), 1);
});

test('finding 058: loot taken in a chargen cell (reported nowhere) is likely, never unexplained -- inside, and in the declarations just past the door', () => {
  const s = fresh();
  // Live, release 6 (2026-12-01 16:24): Player J took the census office's silverware and Firmament
  // book after character creation; declared outside the door, both were unexplained.
  s.observe(P('c3', { cellKey: 'Seyda Neen, Census and Excise Office' }), before(BASE), inv({ ...BASE, misc_imp_silverware_bowl: 2 }), 1000);
  const out = P('c3', { cellKey: '-2,-9', chargenCellLeftAt: 5000 });
  s.observe(out, before({ ...BASE, misc_imp_silverware_bowl: 2 }), inv({ ...BASE, misc_imp_silverware_bowl: 2, bk_firmament: 1 }), 5000 + 11_000);
  s.sweep(5000 + 11_000 + PENDING_MS + 1);
  assert.equal(got('unobservable-source-likely', 'chargen_cell'), 2);
  assert.equal(got('unexplained', 'none'), 0);
  // Long after the door, an uncredited gain is unexplained again.
  s.observe(out, before(BASE), inv({ ...BASE, glass_dagger: 1 }), 5000 + CREDIT_BACK_MS + 1);
  s.sweep(5000 + CREDIT_BACK_MS + 1 + PENDING_MS + 1);
  assert.equal(got('unexplained', 'none'), 1);
});

// Finding 073: a gold pile's take adds count x value of gold_001 to the pack (Class::isGold); the
// pickup credit names the ref's record (gold_025, one unit). Live 2026-12-03: two gold_025 piles,
// 50 gold unexplained, both credits left unspent.
test('finding 073: a gold_025 pickup credit explains 25 gold_001 in the pack', () => {
  const s = fresh(); const p = P();
  s.reportCredits(p, 'pickup', [{ id: 'gold_025', n: 1 }], '-2,-8', 1000);
  s.reportCredits(p, 'pickup', [{ id: 'Gold_025', n: 1 }], '-2,-8', 1200);
  s.observe(p, before({ ...BASE, gold_001: 10 }), inv({ ...BASE, gold_001: 60 }), 1500);
  s.sweep(1500 + PENDING_MS + 1);
  assert.equal(got('unexplained', 'none'), 0, 'the two piles explain the 50 gold');
  assert.equal(got('explained', 'pickup'), 1);
  // a credit that lands after the declaration settles it the same way
  const s2 = fresh(); const p2 = P('c2');
  s2.observe(p2, before({ ...BASE, gold_001: 0 }), inv({ ...BASE, gold_001: 100 }), 1000);
  s2.credit(p2, 'pickup', 'gold_100', 1, '-2,-8', 1100);
  s2.sweep(1000 + PENDING_MS + 1);
  assert.equal(got('unexplained', 'none'), 0);
});

// OT3-1063 finding 399 (live 2026-12-11, caldera mages guild: 8 item.unexplained_increase, all
// mp_potion_*): the FIRST brew of a new potion is made under the engine's local record id. Its
// ItemGain (why=alchemy) names that local id, which no content defines, so the credit is
// dropped; the ack then names mp_potion_<n>, and the declaration's +1 of it had no credit at all.
test('finding 399: the first brew of a record this character just minted is explained, not unexplained', async (t) => {
  itemSources.reset();
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  const c = await TestClient.connect(server.port);
  t.after(() => { c.close(); return server.close(); });
  const { welcome } = await c.joinAsNew('Alchemist');
  const charId = String(welcome['characterId']);
  await c.waitEvent('PlayerList');
  c.sendEvent('ChargenComplete', {});
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 1 }] });
  await new Promise((r) => setTimeout(r, 200));
  c.sendEvent('RecordCreate', { tempId: 1, kind: 'potion', data: { name: 'Brew', value: 10 } });
  const id = String(((await c.waitEvent('RecordCreateAck')).value as { recordNetId: string }).recordNetId);
  const made = 40; // finding 1694: brewed at one press (the number in the alchemy window)
  c.sendEvent('PlayerItemAcquired', { id, n: made });
  c.sendEvent('PlayerInventory', { items: [{ id: 'iron_dagger', n: 1 }, { id, n: made }] });
  await new Promise((r) => setTimeout(r, 300));
  itemSources.sweep(Date.now() + PENDING_MS + 1);
  assert.equal(itemSources.tally(charId)?.unexplained ?? 0, 0, 'the minted record\'s first brew has a source');
});
