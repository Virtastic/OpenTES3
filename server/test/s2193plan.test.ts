// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2193 judges findings 1527 to 1529 from counts: a good run passes, each fault as the old code left it fails, and a drop that never happened
// is not judged. The things are retail records, and the page's own line is the one the scenario reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR } from './esmfacts';

const NAME = 's2193-laid-down-for-a-friend.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
interface Plan { untested: (s: object) => string | null; handedOver: (s: object) => void; isIt: (id: string, record: string) => boolean;
  GOODS: { f: number; id: string; n: number }[]; CLAIMS: Record<string, string>; LIFT: number; NEAR: number }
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
  // nothing was tested
  assert.match(p.untested({ ...good, pile: null, a: { had: 10, page: 60, record: 60 } })!, /did nothing/);
  assert.match(p.untested({ ...good, f: 1529, depth: 90 })!, /only 90 units above/);
  assert.equal(p.untested({ ...good, f: 1529, depth: 1_100 }), null);
  assert.equal(p.untested({ ...good, f: 1529, depth: null, pile: null }), null, 'the old page said nothing at all');
  assert.ok(p.isIt('gold_001', 'gold_025') && p.isIt('iron arrow', 'Iron Arrow') && !p.isIt('iron arrow', 'gold_025'));
  assert.deepEqual([...new Set(p.GOODS.map((g) => String(g.f)))], Object.keys(p.CLAIMS));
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
