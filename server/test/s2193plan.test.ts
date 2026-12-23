// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2193 judges findings 1527 to 1530 from counts: a good run passes, each fault as the old code left it fails, and a drop that never happened
// is not judged. The things are retail records, and the page's own line is the one the scenario reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const NAME = 's2193-laid-down-for-a-friend.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
interface Plan { untested: (s: object) => string | null; handedOver: (s: object) => void; isIt: (id: string, record: string) => boolean;
  GOODS: { f: number; id: string; n: number; typed?: string }[]; SHOP: string; FOUND: string; INVENTORY: Record<string, number>;
  spots: (w: number, h: number) => Record<'search' | 'first' | 'ground', { x: number; y: number }>; CLAIMS: Record<string, string>; LIFT: number; NEAR: number; windowSize: string }
const plan = async () => await import(FILE) as Plan;

test('s2193: passes on a good run, fails on each fault', opts, async () => {
  const p = await plan();
  const good = { f: 1528, id: 'gold_001', n: 50, a: { had: 10, page: 10, record: 10 }, b: { had: 0, page: 50, record: 50 }, pile: '7', refused: 0, depth: 90, left: { a: 0, b: 0 } };
  p.handedOver(good);
  assert.equal(p.untested(good), null);
  const bad = (change: object, says: RegExp) => { const s = { ...good, ...change }; assert.equal(p.untested(s), null); assert.throws(() => p.handedOver(s), says); };
  bad({ pile: null, b: { had: 0, page: 0, record: 0 } }, /B never saw 50 gold_001: A has 0 left/); // 1527, 1529 as they were
  bad({ pile: null, refused: 1, a: { had: 10, page: 60, record: 60 }, b: { had: 0, page: 0, record: 0 } }, /took A for a cheat/); // 1528 as it was
  bad({ refused: 1 }, /took A for a cheat/);
  bad({ b: { had: 0, page: 100, record: 50 } }, /by the page B got 100/);
  bad({ b: { had: 0, page: 50, record: 0 } }, /by the record B got 0/);
  bad({ a: { had: 10, page: 60, record: 10 } }, /by the page A still has 50/);
  bad({ a: { had: 10, page: 10, record: 60 } }, /by the record A still has 50/);
  bad({ left: { a: 1, b: 0 } }, /still lies there/);
  p.handedOver({ ...good, later: { a: true, b: true } });
  bad({ later: { a: false, b: true } }, /not there any more when they came back/);
  // nothing was tested
  assert.match(p.untested({ ...good, f: 1530, path: 'command' })!, /clicks in the inventory window laid nothing down/);
  const old = { ...good, f: 1530, path: 'window', pile: null, b: { had: 0, page: 0, record: 0 } }; // 1530 as it was
  assert.equal(p.untested(old), null);
  assert.throws(() => p.handedOver(old), /B never saw/);
  assert.match(p.untested({ ...good, pile: null, a: { had: 10, page: 60, record: 60 } })!, /did nothing/);
  assert.match(p.untested({ ...good, f: 1529, depth: 90 })!, /only 90 units above/);
  assert.equal(p.untested({ ...good, f: 1529, depth: 1_100 }), null);
  assert.equal(p.untested({ ...good, f: 1529, depth: null, pile: null }), null, 'the old page said nothing at all');
  assert.ok(p.isIt('gold_001', 'gold_025') && p.isIt('iron arrow', 'Iron Arrow') && !p.isIt('iron arrow', 'gold_025'));
  assert.deepEqual([...new Set(p.GOODS.map((g) => String(g.f)))].sort(), Object.keys(p.CLAIMS));
  assert.ok(p.LIFT > p.NEAR + 200);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2193 | ${NAME} |`), 'a row in JOURNEY.md');
});

const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'objects.lua');
test('s2193: the page says a drop as the scenario reads it', { skip: opts.skip || !existsSync(LUA) }, async () => {
  const p = await plan(), lua = readFileSync(LUA, 'utf8');
  assert.ok(lua.includes("'[mp] drop: %d x %s appeared %.0f u from us, "));
  assert.ok(lua.includes(`local DROP_DETECT_RANGE = ${p.NEAR} `));
});

test('s2193: the things are in the retail game', { skip: opts.skip || !MW }, async () => {
  const p = await plan();
  const { readRecords, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as { readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string };
  const have = new Set<string>();
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) if (r.type === 'WEAP' || r.type === 'MISC') have.add(zstr(r.subs.find((s) => s[0] === 'NAME')?.[1]).toLowerCase());
  for (const g of p.GOODS) assert.ok(have.has(g.id), g.id);
});

const CFG = join(ROOT, 'openmw', 'files', 'settings-default.cfg');
test('s2193: the clicks land in the inventory window, and the ground between the windows', { skip: opts.skip || !existsSync(CFG) }, async () => {
  const p = await plan(), cfg = readFileSync(CFG, 'utf8');
  const rect = (w: string) => Object.fromEntries(['x', 'y', 'w', 'h'].map((k) => [k, Number(new RegExp(`^${w} ${k} = ([\\d.]+)`, 'm').exec(cfg)?.[1])])) as Record<string, number>;
  assert.deepEqual(rect('inventory'), p.INVENTORY);
  const inside = (r: Record<string, number>, q: { x: number; y: number }, w: number, h: number) => q.x >= r.x! * w && q.x <= (r.x! + r.w!) * w && q.y >= r.y! * h && q.y <= (r.y! + r.h!) * h;
  assert.equal(p.windowSize, '1280,720');
  assert.throws(() => p.spots(640, 273), /no room for its search box/, 'the canvas of the first run: the click hit the Magic button');
  for (const [w, h] of [[1280, 633], [1280, 720], [1920, 1080]] as const) { // 633: what a window of 720 leaves for the canvas
    const s = p.spots(w, h);
    assert.ok(inside(p.INVENTORY, s.search, w, h) && inside(p.INVENTORY, s.first, w, h) && s.first.x < s.search.x && s.first.y > s.search.y, `${w}x${h}`);
    for (const win of ['inventory', 'stats', 'spells', 'map']) assert.ok(!inside(rect(win), s.ground, w, h), `${w}x${h}: ${win} lies over the ground`);
  }
  const layout = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'mygui', 'openmw_inventory_window.layout'), 'utf8');
  assert.match(layout, /position="0 38 350 185" name="ItemView"/);
  assert.match(layout, /position="0 6 350 28"[^>]*name="Categories"/);
});

test('s2193: the dagger lies loose in the shop, once, and is nobody\'s; one name at a time fits the search box', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), there = (await morrowind()).refs.filter((r) => r.id.toLowerCase() === p.FOUND && r.cell === p.SHOP);
  assert.equal(there.length, 1);
  assert.ok(!there[0]!.owner);
  for (const g of p.GOODS.filter((x) => x.typed && x.id !== 'gold_001')) assert.deepEqual(p.GOODS.filter((x) => x.id.includes(g.typed!)).map((x) => x.id), [g.id]);
});
