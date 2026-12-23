// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2207 (finding 1693): what passes and what does not, the four ends of a race, and prices that make the two kinds of trade.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR } from './esmfacts';

const FILE = join(SCEN_DIR, 's2207-the-loot-that-paid-for-it.mjs');
const opts = { skip: !existsSync(FILE) };
interface Round { id: number; x: string; loot: number; onTop: number }
interface Plan {
  judgeRound(r: object): void; raceOf(o: { xA: number; xB: number; settled: boolean }): string;
  ROUNDS: Round[]; LOOT: string; MERCHANT: string; SHOP: string;
}
const plan = async () => await import(FILE) as Plan;

test('s2207: a round passes with the loot paid for, and with nothing else', opts, async () => {
  const p = await plan();
  const good = { loot: 124, x: 234, gold: 124, purse: 0, again: 0, lootGone: 1, wantGone: 1, xA: 0, xB: 1, goldB: -233, xForB: 233, refusals: 0 };
  p.judgeRound(good);
  p.judgeRound({ ...good, loot: 248, x: 117, gold: 250, purse: -131, again: -131, lootGone: 2, wantGone: 2 });
  const bad = (o: object, re: RegExp) => assert.throws(() => p.judgeRound({ ...good, ...o }), re);
  bad({ gold: 0 }, /shown at 124 and A has 0 more/); // before 0ade389e6: only what was paid on top came back
  bad({ gold: 189 }, /A has 189 more/); // 0ade389e6: 300 back for a piece of 234
  bad({ lootGone: 0 }, /0 of 1 pieces/);
  bad({ xB: 0 }, /0 times with A and 0 times with B/);
  bad({ purse: -124, again: -124 }, /the purse moved by -124, the trade said 110/);
  bad({ again: 110 }, /by 110 when the window was opened again/);
  bad({ goldB: 0 }, /B paid 0/);
  bad({ refusals: 1 }, /refused 1 purse change/);
});

test('s2207: the ends of a race', opts, async () => {
  const p = await plan();
  assert.equal(p.raceOf({ xA: 0, xB: 1, settled: true }), 'met');
  assert.equal(p.raceOf({ xA: 0, xB: 1, settled: false }), 'gone early');
  assert.equal(p.raceOf({ xA: 1, xB: 0, settled: false }), 'a won');
  assert.match(p.raceOf({ xA: 1, xB: 1, settled: true }), /odd/);
});

test('s2207: the line it counts is the one the page prints, and it has a row in JOURNEY.md', opts, () => {
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes('\n| s2207 | s2207-the-loot-that-paid-for-it.mjs |'));
  const lua = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'objects.lua');
  if (existsSync(lua)) assert.ok(readFileSync(lua, 'utf8').includes("'[mp] barter settled: purse "));
});

test('s2207: only A brings the goods, and their prices make both kinds of trade', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const goods = [p.LOOT, ...p.ROUNDS.map((r) => r.x)], value: Record<string, number> = {};
  let inShop = 0, shop = 0;
  for (const r of readRecords(join(MW!, 'Morrowind.esm')) as Iterable<{ type: string; subs: [string, Buffer][] }>) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'MISC' && goods.includes(id)) { value[id] = sub(r, 'MCDT')!.readInt32LE(4); assert.equal(sub(r, 'SCRI'), undefined, `${id} has a script`); }
    const own = r.type === 'NPC_' && id === p.MERCHANT, here = r.type === 'CELL' && id === p.SHOP;
    if (here) shop++;
    if (own || here) for (const [k, b] of r.subs) if ((k === 'NPCO' && goods.includes(zstr(b.subarray(4)).toLowerCase())) || (k === 'NAME' && goods.includes(zstr(b).toLowerCase()))) inShop++;
  }
  assert.equal(shop, 1);
  assert.equal(inShop, 0, 'none of them is for sale before A sells it');
  // The engine asks 1 - t and pays 0.5 + t of the value; a new character's t is about -0.17 (s442: 58 and 15 for a coin of 50).
  for (const t of [-0.2, -0.17, -0.1]) {
    for (const r of p.ROUNDS) assert.equal(Math.sign(r.loot * value[p.LOOT]! * (0.5 + t) - value[r.x]! * (1 - t)), r.onTop, `${r.x} at ${t}`);
  }
});
