// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2380 (findings 2400, 2558, 2559, 2163) without a browser: its counting, a chest fuller than the old list of the page and no fuller than a chest may be, and that Calvus has none of the things of his own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, code, holdersOf, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

type Count = Record<string, number>;
type Rec = { type: string };
interface Scen { KINDS: number; POTION: string; BUCKET: string; OF_A: number; OF_B: number; GOODS(records: Iterable<Rec>): string[]; askew(want: Count, have: Count): string | null;
  together(want: Count, ...places: Count[]): Count; viewOf(doc: unknown, key: string, charId: string): Count | null; onCompanion(doc: unknown, ref: number): Count; OTHERS: number; SEALED: string;
  copiesOf(ids: string[]): Record<string, { items: { id: string; n: number }[] }>; copiesGone(row: unknown, copies: unknown): string[]; tookAndTold(said: string[], id: string): string; grantedAndOpen(events: unknown[]): string[] }
const file = scenarioFile('s2380'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2380: its parts, and what it counts', { skip: gone }, async () => {
  await checkParts('s2380');
  const m = await load();
  assert.equal(m.askew({ a: 1, b: 2 }, { a: 1, b: 2, other: 9 }), null);
  assert.equal(m.askew({ a: 1, b: 2 }, { a: 2 }), '1 too many of (a +1); 1 too few of (b -2)');
  assert.ok(m.askew(Object.fromEntries(Array.from({ length: 440 }, (_, i) => [`k${i}`, 1])), {})!.length < 120, 'a short line for a whole chest');
  assert.deepEqual(m.together({ a: 1, b: 1 }, { a: 1 }, { a: 2, c: 5 }), { a: 3, b: 0 });
  const row = { items: [{ id: 'A', n: 1 }], views: { me: { items: [{ id: 'b', n: 2 }] }, none: { items: [] } } }, doc = { containers: { k: row } };
  assert.deepEqual([m.viewOf(doc, 'k', 'me'), m.viewOf(doc, 'k', 'none'), m.viewOf(doc, 'k', 'you'), m.viewOf(null, 'k', 'me')], [{ b: 2 }, {}, { a: 1 }, null]);
  assert.deepEqual(m.onCompanion({ followerPacks: { 'c:26068:1': { items: [{ id: 'x', n: 2 }] }, 'c:260:1': { items: [{ id: 'y', n: 1 }] } } }, 26068), { x: 2 });
  assert.deepEqual(m.onCompanion(undefined, 26068), {});
  // The eight on the floor were laid down: the server names them under `back` (opentakes.ts closeTakes).
  assert.deepEqual(m.grantedAndOpen([{ back: ['ingred_a'], undone: [] }, {}, { undone: ['ingred_b'] }]), ['ingred_a', 'ingred_b']);
});

test('s2380: the full chest holds ordinary things, more kinds than the page once kept and no more than a chest may', { skip }, async () => {
  const m = await load(), { readRecords } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as { readRecords(f: string): Iterable<Rec> };
  const ids = m.GOODS(readRecords(join(MW!, 'Morrowind.esm')));
  assert.equal(ids.length, m.KINDS);
  assert.ok(m.KINDS > 430 && m.KINDS < 512);
  const { newState, collect, finish } = await import(join(ROOT, 'server', 'tools', 'quest-items.mjs')) as { newState(): unknown; collect(s: unknown, r: Rec): void; finish(s: unknown): { questItems: string[]; rewardArtifacts?: string[] } };
  const st = newState();
  for (const n of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) if (existsSync(join(MW!, n))) for (const r of readRecords(join(MW!, n))) collect(st, r);
  const out = finish(st), bound = new Set([...out.questItems, ...(out.rewardArtifacts ?? [])]);
  assert.deepEqual(ids.filter((id) => bound.has(id)).slice(0, 5), [], 'nothing a quest asks for');
});

test('s2380: he has none of the things of his own', { skip }, async () => {
  const m = await load(), { db, items } = await retail();
  assert.equal(placesOf(db, 'calvus horatius').length, 1);
  for (const id of [m.POTION, m.BUCKET]) assert.ok(!holdersOf(items, id).some((h) => /calvus/i.test(JSON.stringify(h))), id);
});

test('s2380: the copies of the others: more than the server makes anew each time, none it would throw away, and a changed one is seen', { skip: gone }, async () => {
  const m = await load(), ids = Array.from({ length: m.KINDS }, (_, i) => `k${i}`), copies = m.copiesOf(ids), row = () => ({ items: ids.map((id) => ({ id, n: 1 })), views: structuredClone(copies) });
  assert.ok(Object.keys(copies).length === m.OTHERS && m.OTHERS > 16, 'persist/celltext.ts keepFrom');
  for (const [id, c] of Object.entries(copies)) assert.ok(c.items.some((i) => i.n > 1), `${id} holds more than the chest`);
  assert.deepEqual(m.copiesGone(row(), copies), []);
  const less = row(); less.views['s2380-other-3']!.items[0]!.n--; delete (less.views as Record<string, unknown>)['s2380-other-5'];
  assert.deepEqual(m.copiesGone(less, copies), ['s2380-other-3', 's2380-other-5']);
  const more = row(); more.views['s2380-other-0']!.items.push({ id: 'x', n: 1 });
  assert.deepEqual(m.copiesGone(more, copies), ['s2380-other-0']);
  assert.equal(m.copiesGone(undefined, copies).length, m.OTHERS);
});

test('s2380: a page that hears nothing: the take was told, and the pack after it, or it is not judged', { skip: gone }, async () => {
  const m = await load(), take = `ContainerOpRequest take ${m.POTION} 1`, pack = 'PlayerInventory items gold_001';
  assert.equal(m.tookAndTold(['PlayerPosition x', take, 'PlayerPosition x', pack], m.POTION), '');
  assert.match(m.tookAndTold([pack, take], m.POTION), /no pack/, 'a pack told before the take proves nothing');
  assert.match(m.tookAndTold([`ContainerOpRequest take ${m.BUCKET} 1`, pack], m.POTION), /never told/);
  assert.match(m.tookAndTold([], m.POTION), /never told/);
});

test('s2380: the scroll has the box of its own', { skip }, async () => {
  const m = await load(), { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as {
    readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }>; sub(r: unknown, n: string): Buffer | undefined; zstr(b?: Buffer): string };
  const book = [...readRecords(join(MW!, 'Morrowind.esm'))].find((r) => r.type === 'BOOK' && zstr(sub(r, 'NAME')).toLowerCase() === m.SEALED);
  assert.equal(zstr(sub(book, 'SCRI')).toLowerCase(), 'sealedtreasuryreport');
  const script = code((await retail()).db.scripts.get('sealedtreasuryreport')!);
  assert.match(script, /MessageBox[\s\S]*Pick up/i); assert.match(script, /AddItem[\s\S]*Disable|Disable[\s\S]*AddItem/i);
});
