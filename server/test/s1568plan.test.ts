// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 159-161: s1568 covers the lazily filled container class with two friends. This
// pins, without a browser, its shape, its parsers, its table row and its refs against Morrowind.esm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error -- plain .mjs tool without types
import { readRecords, sub, zstr } from '../tools/esm-reader.mjs';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1568-unopened-chests-keep-friends-changes.mjs');
const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'global.lua');
const skip = existsSync(FILE) && existsSync(LUA) ? false : 'wasm-build/ or openmw/ is not in this build context';
const ESM = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].filter((d): d is string => !!d)
  .map((d) => join(d, 'Morrowind.esm')).find((f) => existsSync(f));
type Rec = { type: string; subs: [string, Buffer][] };
type Ref = { id: string; ref: string; item: string; n?: number };
type Mod = {
  SHOP: string; SHOP_KEY: string; SACK: Ref & { n: number }; CUPBOARD: Ref & { n: number; take: number }; CRATE: Ref;
  withQuestRef: (r: Record<string, Record<string, unknown>>) => Record<string, Record<string, { id: string; ops: string[] }>>;
  contCount: (a: string, item: string) => number | null;
  viewCount: (items: Record<string, Record<string, number>>, key: string, item: string) => number | null;
};

test('s1568: one file, in JOURNEY.md, reads B before B opens, the hooks it uses exist', { skip }, async () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1568-/.test(f)), ['s1568-unopened-chests-keep-friends-changes.mjs']);
  srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), /^\| s1568 \| s1568-unopened-chests-keep-friends-changes\.mjs \|/m);
  const s = readFileSync(FILE, 'utf8');
  // B's never-opened copy is read before B's open, and it keeps B's own 10: loot is per character
  // (OT3-82); the hotfix 11 proof failed on a step that wanted A's take on B's copy (OT3-1633).
  const firstB = s.indexOf('await engineCount(b, SACK.item), SACK.n');
  assert.ok(firstB > 0 && firstB < s.indexOf('openView(b, sackB'), "B's unopened copy is read before B opens the sack");
  assert.ok(!s.includes('await engineCount(b, SACK.item), 0'), "B's copy must not lose A's take (A's loot is A's)");
  assert.match(s, /countUntil\(ctx, b, SACK\.item, \(n\) => n === bBefore \+ SACK\.n\)/, 'B loots B\'s own 10');
  // Finding 161 needs a fresh engine (invDeltas arrive with the cell state): a relog before the read.
  assert.ok(s.indexOf('relogFresh') < s.indexOf('await engineCount(a, CUPBOARD.item)'));
  const lua = readFileSync(LUA, 'utf8');
  for (const h of ['mpTestContStates', 'mpTestAdoptChest', 'mpChestTake']) assert.ok(lua.includes(h), `global.lua has ${h}`);
});

test('s1568: the parsers read contstates and the ContainerState view, and the table row is a removeitem', { skip }, async () => {
  const m = await import(FILE) as Mod;
  assert.equal(m.contCount('chest|ingred_saltrice_01=none', 'ingred_saltrice_01'), 0);
  assert.equal(m.contCount('chest|misc_de_glass_green_01=3xnil/nil/nil;1xnil/nil/nil', 'misc_de_glass_green_01'), 4);
  assert.equal(m.contCount('chest|x=no-holder', 'x'), null);
  assert.equal(m.contCount('chest|x=error:boom', 'x'), null);
  assert.equal(m.contCount('chest|other=1xnil/nil/nil', 'x'), null);
  assert.equal(m.viewCount({ k: { Ingred_Saltrice_01: 3, gold_001: 1 } }, 'k', 'ingred_saltrice_01'), 3);
  assert.equal(m.viewCount({}, 'k', 'x'), null);
  const t = m.withQuestRef({ [m.SHOP_KEY]: { 'c:480382:0': { id: 'hrisskar flat-foot', ops: ['additem'], stages: [] } } });
  assert.deepEqual(t[m.SHOP_KEY]![m.CUPBOARD.ref]!.ops, ['removeitem']);
  assert.ok(t[m.SHOP_KEY]!['c:480382:0'], 'the real rows of the shop are kept');
  assert.equal(m.SHOP_KEY, m.SHOP.toLowerCase());
});

test('s1568: every named ref is placed in the shop, unlocked, of a record unique there, holding what the scenario counts', { skip: skip || (ESM ? false : 'needs the retail Morrowind.esm') }, async () => {
  const m = await import(FILE) as Mod;
  const recs = [...readRecords(ESM!) as Iterable<Rec>];
  const conts = new Map<string, Map<string, number>>();
  for (const r of recs) {
    if (r.type !== 'CONT') continue;
    const items = new Map<string, number>();
    for (const [k, v] of r.subs) if (k === 'NPCO') { const id = zstr(v.subarray(4)).toLowerCase(); items.set(id, (items.get(id) ?? 0) + v.readInt32LE(0)); }
    conts.set(zstr(sub(r, 'NAME')).toLowerCase(), items);
  }
  const placed: { frmr: number; id: string; lock?: number }[] = [];
  for (const r of recs) {
    if (r.type !== 'CELL' || zstr(sub(r, 'NAME')) !== m.SHOP) continue;
    let cur: { frmr: number; id: string; lock?: number } | null = null;
    for (const [k, v] of r.subs) {
      if (k === 'FRMR') placed.push(cur = { frmr: v.readUInt32LE(0), id: '' });
      else if (cur && k === 'NAME') cur.id = zstr(v).toLowerCase();
      else if (cur && k === 'FLTV') cur.lock = v.readInt32LE(0);
    }
  }
  for (const want of [m.SACK, m.CUPBOARD, m.CRATE]) {
    const frmr = Number(/^c:(\d+):0$/.exec(want.ref)?.[1]);
    const p = placed.find((x) => x.frmr === frmr);
    assert.ok(p, `${want.ref} is placed in ${m.SHOP}`);
    assert.equal(p.id, want.id);
    assert.ok(!p.lock, `${want.id} is unlocked`);
    assert.equal(placed.filter((x) => x.id === want.id).length, 1, `${want.id} is the only ref of its record in the shop (chest:adopt takes the nearest)`);
    const n = conts.get(want.id)?.get(want.item);
    assert.equal(n, want.n ?? 1, `${want.id} holds ${want.n ?? 1} ${want.item}`);
  }
  assert.ok(m.CUPBOARD.take > 0 && m.CUPBOARD.take < m.CUPBOARD.n);
});

test('s1568 (proof 16cdd7c5): the facts are read by the runtime refKey (:1), the table row by its :0 key', { skip }, async () => {
  const m = await import(FILE) as Mod & { CUPBOARD: { key?: string } };
  assert.equal(m.CUPBOARD.key, m.CUPBOARD.ref.replace(/:0$/, ':1'));
  const s = readFileSync(FILE, 'utf8');
  assert.ok(!/factOn\([^)]*CUPBOARD\.ref\)/.test(s), 'factOn must not be given the table key');
  srcMatch(s, /factOn\(fa, CUPBOARD\.key\)/);
});

test('s1568 (OT3-1635, proof 13): B is still offered its own crate tanto (crate stock is per character, DECISIONS-V2 OT3-640)', { skip }, () => {
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /assert\.ok\(rb\.ok,/);
  assert.ok(!/assert\.ok\(!rb\.ok/.test(s), 'B must not be asserted to lose the tanto A bought: the crate is per character');
});
