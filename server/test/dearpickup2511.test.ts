// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2511: a dear thing lying in the world, picked up within the hour in which another of its kind was sold, was counted
// as the old one declared again (finding 2066 explains a pickup up to 500 gold; past that the server has to know what lay there, and
// it knew that of quest things only). The scan now names the dear ones (dear-refs.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { departures } from '../src/core/departures';
import { PICKUP_WORTH } from '../src/core/economy';
import { ContentTable } from '../src/core/content-table';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const SWORD = 'ebony longsword', GEM = 'ingred_diamond_01';
const TABLES = {
  'content-table.json': { storyActors: {}, itemValues: { [SWORD]: 15_000, [GEM]: 250 } },
  'dear-refs.json': { [CELL]: { 'c:4711:0': { id: SWORD, n: 1 }, 'c:4713:0': { id: GEM, n: 4 } } },
};
const QUEST_REFS = { [CELL]: { 'c:4714:0': { id: SWORD } } };
const count = (w: GroupWorld, f: Friend, id: string): number => (w.server.playerStore.getCached(f.charId)?.inventory ?? []).reduce((n, i) => n + (i.id === id ? i.n : 0), 0);

/** Under enforce: `had` of the kind were sold a few minutes ago; `n` are taken from the floor at `index` and declared. -> how many are theirs. */
async function picks(t: Parameters<typeof groupWorld>[0], id: string, n: number, index?: number): Promise<number> {
  const w = await groupWorld(t, { economy: { redeclareCheck: 'enforce' } }, QUEST_REFS, TABLES);
  t.after(() => departures.reset());
  const a = await w.join('Avis');
  a.c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }], isrc: 1 });
  await settle(300);
  departures.depart(a.me, id, n);
  if (index !== undefined) {
    a.c.sendEvent('ObjectTakeRequest', { opId: 1, cellKey: CELL, itemId: id, n, ref: contentRef(index) } as never);
    assert.equal(((await a.c.waitEvent('ObjectTakeResult')).value as { ok: boolean }).ok, true);
  }
  a.c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id, n }], isrc: 1 });
  await settle(300);
  return count(w, a, id);
}

test('finding 2511: another dear sword, from the floor: kept', async (t) => assert.equal(await picks(t, SWORD, 1, 4711), 1));
test('finding 2511: four diamonds that lie together: all four kept', async (t) => assert.equal(await picks(t, GEM, 4, 4713), 4));
test('finding 2511: one that a quest touches was known before', async (t) => assert.equal(await picks(t, SWORD, 1, 4714), 1));
test('finding 2511: no pickup: as before', async (t) => assert.equal(await picks(t, SWORD, 1), 0));
test('finding 2511: from a place the tables do not name: as before', async (t) => assert.equal(await picks(t, SWORD, 1, 4712), 0));

type Placed = Map<string, { id: string; cell?: string; count?: number }>;
type Scan = { load: (files: string[]) => { placed: Placed; values: Map<string, number>; kinds: Map<string, string> }; DEAR: number;
  dearRefs: (placed: Placed, values: Map<string, number>) => Record<string, Record<string, { id: string; n: number }>> };
const scanner = async (): Promise<Scan> => await import('../tools/scan-quests.mjs' as string) as Scan;

const z = (s: string): Buffer => Buffer.from(s + '\0', 'latin1');
const u32 = (...v: number[]): Buffer => { const b = Buffer.alloc(4 * v.length); v.forEach((n, i) => b.writeUInt32LE(n >>> 0, 4 * i)); return b; };
const part = (head: number, name: string, data: Buffer): Buffer => { const h = Buffer.alloc(head); h.write(name, 0, 'latin1'); h.writeUInt32LE(data.length, 4); return Buffer.concat([h, data]); };
const rec = (type: string, ...subs: [string, Buffer][]): Buffer => part(16, type, Buffer.concat(subs.map(([k, v]) => part(8, k, v))));
const misc = (id: string, value: number): Buffer => rec('MISC', ['NAME', z(id)], ['MCDT', u32(0, value, 0)]);
const ref = (n: number, id: string, lies?: number): [string, Buffer][] => [['FRMR', u32(n)], ['NAME', z(id)], ...(lies ? [['NAM9', u32(lies)] as [string, Buffer]] : [])];

test('scan: dear-refs.json lists the loose things worth more than a page is taken at its word for, counted together', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dear-')), f = join(dir, 'Test.esm');
  try {
    writeFileSync(f, Buffer.concat([rec('TES3', ['HEDR', Buffer.alloc(300)]), misc('Crown', 9_000), misc('Gem', 250), misc('Cup', 500), misc('Chair', 1),
      rec('CELL', ['NAME', z('Vault')], ['DATA', u32(1, 0, 0)], ...ref(1, 'Crown'), ...ref(2, 'gem'), ...ref(3, 'gem', 4), ...ref(4, 'cup'), ...ref(5, 'chair', 20), ...ref(6, 'no such thing'))]));
    const s = await scanner(), db = s.load([f]);
    assert.deepEqual(s.dearRefs(db.placed, db.values), { vault: { 'c:1:0': { id: 'crown', n: 1 }, 'c:3:0': { id: 'gem', n: 4 } } });
    assert.equal(s.DEAR, PICKUP_WORTH, 'one bound on both sides');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('content table: a malformed row is left out', () => {
  const t = ContentTable.defaults();
  assert.equal(t.dearRef('c:1:0'), undefined, 'no table: none');
  t.setDearRefs({ vault: { 'c:1:0': { id: 'Crown', n: 1 }, 'c:2:0': { id: 'gem' }, 'c:3:0': { id: 'gem', n: 0 } } });
  assert.deepEqual([t.dearRef('c:1:0'), t.dearRefCount], [{ id: 'crown', n: 1 }, 1]);
});

const MW = process.env.OMW_MWDATA ?? join(import.meta.dirname, '..', '..', 'play', 'mwdata');
const ESMS = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(MW, f));
test('the game itself: which dear things lie about', { skip: !ESMS.every((f) => existsSync(f)) && 'no game files' }, async (t) => {
  const s = await scanner(), db = s.load(ESMS), rows = Object.values(s.dearRefs(db.placed, db.values)).flatMap((c) => Object.values(c));
  const by: Record<string, number> = {};
  for (const r of rows) { const k = db.kinds.get(r.id) ?? '?'; by[k] = (by[k] ?? 0) + 1; }
  t.diagnostic(`${rows.length} places, ${new Set(rows.map((r) => r.id)).size} kinds of thing: ${JSON.stringify(by)}`);
  assert.ok(rows.length > 0 && rows.length < 10_000, `${rows.length} rows`);
  assert.equal(by['?'], undefined, 'nothing but things that can be carried');
});
