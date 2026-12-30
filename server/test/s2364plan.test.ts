// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2364 (finding 1899) without a browser: the shop, its wares and the wrapper that cuts the line between the goods and the gold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { markersAreCode } from './partsplan';
import { MW, ROOT, holdersOf, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';

interface Scen {
  SHOP: { cell: string; who: string; purse: string; piles: number }; TRADES: Record<string, { item: string; n: number; had: number; has: number }>;
  cutAfterGoods(w: unknown): number;
  THINGS: string[]; SPARKS: string; BLOWS: number; castOf(records: Iterable<unknown>, id: string): { type: number; cost: number; charge: number } | undefined;
  charged(rows: { landed: number; before: number; after: number; secs: number }[]): { costs: number[]; free: number[] };
  holdBack(w: unknown, ms: number): number; LOOKS: Record<string, unknown>; NEEDS: Record<string, [string, string]>;
  ORDER: number[]; EXTRA: number[]; CLAIMS: Record<string, string>; LIMIT_MS: Record<string, number>; PARTS: Record<string, unknown>; timeoutMs: number; managedPeer: boolean; serverRules: string;
}

const file = scenarioFile('s2364'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2364: which parts are played, and for how long', { skip: gone }, async () => {
  const m = await load(), all = [...m.ORDER, ...m.EXTRA].sort();
  for (const o of [m.CLAIMS, m.LIMIT_MS, m.PARTS, m.LOOKS]) assert.deepEqual(Object.keys(o).map(Number).sort(), all);
  assert.ok(m.managedPeer && Object.values(m.LIMIT_MS).reduce((a, b) => a + b, 0) < m.timeoutMs, 'no part takes the time of the next');
  markersAreCode(m);
  srcMatch(m.serverRules, /scriptClasses = true/); srcMatch(m.serverRules, /partyCredit = "adjacent"/);
  srcMatch(journeyText(), journeyRow('s2364'), 'JOURNEY.md has the row');
});

test('s2364: from the trade on, one item order still goes out, and nothing after it', { skip: gone }, async () => {
  const m = await load(), out: string[] = [];
  const nameOf = (d: Uint8Array): string => Buffer.from(d.slice(7, 7 + d[6]!)).toString();
  class WebSocket { send(d: unknown): void { out.push(typeof d === 'string' ? d : nameOf(d instanceof ArrayBuffer ? new Uint8Array(d) : d as Uint8Array)); } }
  const w = { WebSocket } as { WebSocket: typeof WebSocket; __s2364?: { sent: string[]; held: string[] } };
  const s = new WebSocket(), frame = (name: string): Uint8Array => new Uint8Array([2, 0, 1, 0, 0, 0, name.length, ...Buffer.from(name), 9]);
  m.cutAfterGoods(w);
  for (const n of ['PlayerInventory', 'ContainerOpRequest', 'PlayerPosition', 'BarterDone', 'PlayerPosition']) s.send(frame(n));
  s.send(frame('ContainerOpRequest').buffer);
  for (const n of ['ContainerOpRequest', 'PlayerInventory', 'PlayerPosition']) s.send(frame(n));
  s.send('text');
  assert.deepEqual(out, ['PlayerInventory', 'ContainerOpRequest', 'PlayerPosition', 'BarterDone', 'PlayerPosition', 'ContainerOpRequest']);
  assert.deepEqual({ ...w.__s2364 }, { sent: ['BarterDone', 'ContainerOpRequest'], held: ['ContainerOpRequest', 'PlayerInventory'] });
});

test('s2364: Arrille has the one ware and not the other', { skip }, async () => {
  const m = await load(), { db, items } = await retail();
  assert.deepEqual(placesOf(db, m.SHOP.who).map((p) => p.cell), [m.SHOP.cell.toLowerCase()]);
  for (const t of Object.values(m.TRADES)) {
    assert.equal(holdersOf(items, t.item).includes(m.SHOP.who), t.had === 0, t.item);
    assert.equal(t.has - t.had, t.had === 0 ? t.n : -t.n);
  }
});

test('s2364: a blow that cost nothing is seen among those that did, and when none did', { skip: gone }, async () => {
  const m = await load(), row = (cost: number, landed = 1, secs = 10) => ({ landed, before: 50, after: 50 - cost * landed + 0.05 * secs, secs });
  assert.deepEqual(m.charged([row(5), row(5, 2), row(4)]), { costs: [5, 5, 4], free: [] });
  assert.deepEqual(m.charged([row(5), row(0), row(5)]).free, [2]);
  assert.deepEqual(m.charged([row(0), row(0), row(0)]).free, [1, 2, 3]);
  assert.deepEqual(m.charged([row(1), row(0.98), row(0), row(0.99)]).free, [3]); // 26 December: blows of 1 called free
});

test('s2364: what the page says later goes out whole, in its order, and as it was', { skip: gone }, async () => {
  const m = await load(), out: string[] = [];
  let go = (): void => {};
  class WebSocket { send(d: unknown): void { out.push(typeof d === 'string' ? d : Buffer.from(d as Uint8Array).toString()); } }
  const w = { WebSocket, setTimeout: (f: () => void) => { go = f; } } as { __s2364late?: number };
  m.holdBack(w, 1);
  const s = new WebSocket(), buf = new Uint8Array(Buffer.from('one'));
  s.send(buf); buf.fill(0); s.send('two'); s.send(new Uint8Array(Buffer.from('three')).buffer);
  assert.deepEqual(out, []);
  go(); s.send('four');
  assert.deepEqual([...out, w.__s2364late], ['one', 'two', 'three', 'four', 3]);
});

test('s2364: the sword casts when it strikes, and its charge is enough for the blows; the three things are no script\'s', { skip }, async () => {
  const m = await load(), { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as {
    readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }>; sub(r: unknown, n: string): Buffer | undefined; zstr(b?: Buffer): string };
  const all = [...readRecords(join(MW!, 'Morrowind.esm'))], e = m.castOf(all, m.SPARKS)!;
  assert.equal(e?.type, 1);
  assert.ok(e.cost >= 1 && Math.floor(e.charge * 0.8) >= (m.BLOWS + 1) * e.cost, `${e.cost} of ${e.charge}`);
  for (const id of m.THINGS) {
    const rec = all.find((x) => /^(MISC|ALCH)$/.test(x.type) && zstr(sub(x, 'NAME')).toLowerCase() === id);
    assert.ok(rec && !sub(rec, 'SCRI'), id);
  }
});
