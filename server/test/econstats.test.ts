// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-379: economy observability. The sliced pass (never more than one slice of rows per tick),
// money supply and wealth quantiles, merchant purse totals, the sink/source ratio, the gauges,
// the real SQLite source, and the trade.short counter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { EconStats, quantile, sqliteEconSource, type EconSource, type MerchantRow } from '../src/core/econstats';
import { countInventory, countTrade, goldFlowTotals, hintGold } from '../src/core/economy';
import { Trades } from '../src/core/trade';
import { metrics, renderMetrics } from '../src/metrics';
import { openDb } from '../src/persist/sqlite';
import type { Player } from '../src/core/players';
import { tmpDataDir } from './helpers';

function memSource(chars: Record<string, number>, cells: Record<string, MerchantRow[]>) {
  const calls: { what: string; rows: number }[] = [];
  const source: EconSource = {
    characters(after, limit) {
      const rows = Object.keys(chars).sort().filter((k) => k > after).slice(0, limit).map((key) => ({ key, gold: chars[key]! }));
      calls.push({ what: 'characters', rows: rows.length });
      return rows;
    },
    merchants(after, limit) {
      const keys = Object.keys(cells).sort().filter((k) => k > after).slice(0, limit);
      calls.push({ what: 'cells', rows: keys.length });
      const lastKey = keys[keys.length - 1];
      return { ...(lastKey !== undefined ? { lastKey } : {}), rows: keys.flatMap((k) => cells[k]!) };
    },
  };
  return { source, calls };
}

test('quantile: nearest rank on an ascending list', () => {
  const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(quantile(xs, 0.5), 5);
  assert.equal(quantile(xs, 0.9), 9);
  assert.equal(quantile(xs, 0.99), 10);
  assert.equal(quantile(xs, 1), 10);
  assert.equal(quantile([], 0.5), 0);
  assert.equal(quantile([7], 0.5), 7);
});

test('a pass is sliced: one bounded read per tick, and the numbers change only when it completes', () => {
  const chars: Record<string, number> = {};
  for (let i = 0; i < 10; i++) chars[`c${i}`] = (i + 1) * 100; // 100..1000, supply 5500
  const cells: Record<string, MerchantRow[]> = {
    a: [{ origin: 500, views: [0, 200] }, { gold: 0, origin: 800, views: [] }],
    b: [],
    c: [{ gold: 250, origin: 250, views: [250] }],
  };
  const { source, calls } = memSource(chars, cells);
  let now = 0;
  const e = new EconStats({ source, now: () => now, sliceRows: 4, passEveryMs: 1000, firstPassAfterMs: 50, flows: () => ({ in: 0, out: 0 }) });
  assert.equal(e.tick(), 'idle', 'nothing is read before the first pass is due');
  assert.equal(calls.length, 0);
  now = 50;
  const steps: string[] = [];
  for (let i = 0; i < 20 && steps[steps.length - 1] !== 'done'; i++) { steps.push(e.tick()); if (steps[steps.length - 1] !== 'done') assert.equal(e.snapshot(), undefined, 'a half-read world is never shown'); }
  assert.deepEqual(steps, ['characters', 'characters', 'characters', 'cells', 'done']);
  assert.ok(calls.every((c) => c.rows <= 4), 'no read is larger than the slice');
  assert.deepEqual(calls.map((c) => c.rows), [4, 4, 2, 3, 0]);

  const s = e.snapshot()!;
  assert.equal(s.characters, 10);
  assert.equal(s.supply, 5500);
  assert.deepEqual(s.quantiles, { '0.5': 500, '0.9': 900, '0.99': 1000, '1': 1000 });
  assert.deepEqual(s.top.slice(0, 2), [{ key: 'c9', gold: 1000 }, { key: 'c8', gold: 900 }]);
  assert.deepEqual(s.shared, { purses: 3, empty: 1, gold: 500 + 0 + 250, origin: 500 + 800 + 250 }, 'an untouched shared purse counts at its origin');
  assert.deepEqual(s.character, { purses: 3, empty: 1, gold: 450, origin: 500 + 500 + 250 });

  // The next pass waits passEveryMs, and the published numbers stay until it completes.
  chars['c0'] = 1_000_000;
  now = 500;
  assert.equal(e.tick(), 'idle');
  now = 1050;
  assert.equal(e.tick(), 'characters');
  assert.equal(e.snapshot()!.supply, 5500);
  while (e.tick() !== 'done') { /* run the pass out */ }
  assert.equal(e.snapshot()!.supply, 5500 - 100 + 1_000_000);
  assert.equal(e.snapshot()!.quantiles['1'], 1_000_000);
});

test('a failing source ends the pass, keeps the last good numbers and tries again later', () => {
  let fail = false;
  let now = 0;
  const source: EconSource = {
    characters: (after) => { if (fail) throw new Error('database is locked'); return after === '' ? [{ key: 'a', gold: 7 }] : []; },
    merchants: () => ({ rows: [] }),
  };
  const e = new EconStats({ source, now: () => now, sliceRows: 5, passEveryMs: 100, firstPassAfterMs: 0, flows: () => ({ in: 0, out: 0 }) });
  while (e.tick() !== 'done') { /* first pass */ }
  assert.equal(e.snapshot()!.supply, 7);
  fail = true;
  now = 100;
  assert.equal(e.tick(), 'failed');
  assert.equal(e.snapshot()!.supply, 7);
  assert.equal(e.tick(), 'idle', 'no retry storm');
  fail = false;
  now = 200;
  assert.equal(e.tick(), 'characters');
});

test('sink/source ratio: gold out / gold in over the window, trades left out', () => {
  const p = {} as Player;
  const inv = (g: number) => [{ id: 'gold_001', n: g }];
  const base = goldFlowTotals();
  let now = 0;
  const e = new EconStats({ source: memSource({}, {}).source, now: () => now, passEveryMs: 1e9, firstPassAfterMs: 1e9, ratioWindowMs: 3_600_000 });
  e.tick(); // the first sample
  assert.equal(e.sinkSourceRatio(), undefined, 'no gold came in yet');
  hintGold(p, 'loot', 0);
  countInventory(p, new Map([['gold_001', 0]]), inv(1000), 0);
  hintGold(p, 'merchant', 0);
  countInventory(p, new Map([['gold_001', 1000]]), inv(750), 0);
  countTrade([[{ id: 'gold_001', n: 5000 }], []]);
  assert.deepEqual(goldFlowTotals(), { in: base.in + 1000, out: base.out + 250 }, 'a trade is neither a source nor a sink');
  assert.equal(e.sinkSourceRatio(), 0.25);
  // Two hours on, with samples every minute: the window has moved past that hour.
  for (now = 60_000; now <= 7_200_000; now += 60_000) e.tick();
  assert.equal(e.sinkSourceRatio(), undefined);
  countInventory(p, new Map([['gold_001', 750]]), inv(850), now);
  countInventory(p, new Map([['gold_001', 850]]), inv(650), now);
  assert.equal(e.sinkSourceRatio(), 2);
});

test('gauges: nothing misleading before the first pass, the last pass after it', () => {
  let now = 0;
  const { source } = memSource({ a: 10, b: 30 }, { x: [{ origin: 100, views: [40] }] });
  const e = new EconStats({ source, now: () => now, firstPassAfterMs: 0, flows: () => ({ in: 0, out: 0 }) });
  const unhooks = e.hookMetrics();
  try {
    const line = (re: RegExp) => renderMetrics().split('\n').find((l) => re.test(l));
    assert.equal(line(/^omwmp_econ_scan_age_seconds /), 'omwmp_econ_scan_age_seconds -1');
    assert.equal(line(/^omwmp_econ_gold_per_character\{/), undefined);
    assert.equal(line(/^omwmp_econ_sink_source_ratio /), 'omwmp_econ_sink_source_ratio -1');
    while (e.tick() !== 'done') { /* one pass */ }
    now = 42_000;
    assert.equal(line(/^omwmp_econ_gold_supply /), 'omwmp_econ_gold_supply 40');
    assert.equal(line(/^omwmp_econ_characters /), 'omwmp_econ_characters 2');
    assert.equal(line(/^omwmp_econ_scan_age_seconds /), 'omwmp_econ_scan_age_seconds 42');
    assert.equal(line(/^omwmp_econ_gold_per_character\{quantile="1"\}/), 'omwmp_econ_gold_per_character{quantile="1"} 30');
    assert.equal(line(/^omwmp_econ_gold_per_character\{quantile="0.5"\}/), 'omwmp_econ_gold_per_character{quantile="0.5"} 10');
    assert.equal(line(/^omwmp_econ_merchant_purse_gold\{scope="character",what="now"\}/), 'omwmp_econ_merchant_purse_gold{scope="character",what="now"} 40');
    assert.equal(line(/^omwmp_econ_merchant_purse_gold\{scope="character",what="origin"\}/), 'omwmp_econ_merchant_purse_gold{scope="character",what="origin"} 100');
    assert.equal(line(/^omwmp_econ_merchant_purses\{scope="shared",state="all"\}/), 'omwmp_econ_merchant_purses{scope="shared",state="all"} 1');
  } finally {
    for (const u of unhooks) u();
  }
  assert.equal(renderMetrics().split('\n').find((l) => /^omwmp_econ_gold_supply /.test(l)), 'omwmp_econ_gold_supply 0', 'a closed server stops contributing');
});

test('sqlite source: gold per saved character and the merchants of saved cells, in key-ordered slices', () => {
  const dir = tmpDataDir();
  mkdirSync(join(dir, 'world'), { recursive: true });
  const players = openDb(join(dir, 'players.db'), [{ name: '001', up: (db) => db.exec('CREATE TABLE players (key TEXT PRIMARY KEY, doc TEXT NOT NULL)') }]);
  const world = openDb(join(dir, 'world', 'world.db'), [{ name: '001', up: (db) => db.exec('CREATE TABLE cells (cellKey TEXT PRIMARY KEY, doc TEXT NOT NULL)') }]);
  const put = players.prepare('INSERT INTO players (key, doc) VALUES (?, ?)');
  put.run('acc:a', JSON.stringify({ inventory: [{ id: 'gold_001', n: 1200 }, { id: 'iron dagger', n: 1 }] }));
  put.run('acc:b', JSON.stringify({ inventory: [{ id: 'Gold_001', n: 5 }, { id: 'gold_001', n: 10 }] }));
  put.run('acc:c', JSON.stringify({ appearance: { name: 'no pack yet' } }));
  put.run('acc:d', JSON.stringify({ inventory: [] }));
  const cell = world.prepare('INSERT INTO cells (cellKey, doc) VALUES (?, ?)');
  cell.run('balmora, ra\'virr: trader', JSON.stringify({ containers: {
    'c:1:1': { items: [], stateSeq: 1, gold: 120, goldOrigin: 600, purses: { 'acc:a': { gold: 0, restockAt: 9 }, 'acc:b': { gold: 600, restockAt: 9 } } },
    'c:2:1': { items: [{ id: 'gold_001', n: 50 }], stateSeq: 3 },
  } }));
  cell.run('0,0', JSON.stringify({ containers: {} }));
  cell.run('seyda neen, arrille\'s tradehouse', JSON.stringify({ containers: { 'c:9:1': { items: [], stateSeq: 1, goldOrigin: 800 } } }));
  cell.run('zz, no containers', JSON.stringify({ placed: {} }));

  const src = sqliteEconSource(join(dir, 'players.db'), join(dir, 'world', 'world.db'));
  try {
    assert.deepEqual(src.characters('', 3), [{ key: 'acc:a', gold: 1200 }, { key: 'acc:b', gold: 15 }, { key: 'acc:c', gold: 0 }]);
    assert.deepEqual(src.characters('acc:c', 3), [{ key: 'acc:d', gold: 0 }]);
    const first = src.merchants('', 2);
    assert.equal(first.lastKey, 'balmora, ra\'virr: trader');
    assert.deepEqual(first.rows, [{ gold: 120, origin: 600, views: [0, 600] }], 'a plain chest holding gold is not a merchant');
    const second = src.merchants(first.lastKey!, 2);
    assert.deepEqual(second.rows, [{ origin: 800, views: [] }]);
    assert.deepEqual(src.merchants(second.lastKey!, 2), { rows: [] }, 'no cell left');

    // A row written after the connection opened is seen by the next pass (the live server writes).
    put.run('acc:e', JSON.stringify({ inventory: [{ id: 'gold_001', n: 1 }] }));
    const e = new EconStats({ source: src, sliceRows: 2, firstPassAfterMs: 0, flows: () => ({ in: 0, out: 0 }) });
    while (e.tick() !== 'done') { /* one pass */ }
    const s = e.snapshot()!;
    assert.equal(s.characters, 5);
    assert.equal(s.supply, 1216);
    assert.deepEqual(s.shared, { purses: 2, empty: 0, gold: 920, origin: 1400 });
    assert.deepEqual(s.character, { purses: 2, empty: 1, gold: 600, origin: 1200 });
  } finally {
    src.close!();
    players.close();
    world.close();
  }
  const none = sqliteEconSource(join(dir, 'absent.db'), join(dir, 'absent2.db'));
  assert.deepEqual(none.characters('', 5), []);
  assert.deepEqual(none.merchants('', 5), { rows: [] }, 'no file yet: an empty world, not an error');
});

test('trade.short is counted', () => {
  const p = { id: 1, name: 'P1', charId: 'c1', accountKey: 'a1', cellKey: '0,0', inWorld: true, tradeHoldUntil: 5 } as Player;
  const notes: string[] = [];
  const trades = new Trades({
    findByName: () => undefined, inventoryOf: () => [], setInventory: () => undefined, send: () => undefined, ledger: () => undefined,
    now: () => 0, noteAnomaly: (_a, kind) => notes.push(kind),
  });
  const before = metrics.tradeShort.get() ?? 0;
  trades.handleEvent(p, 'TradeApplied', new Map());
  assert.equal(metrics.tradeShort.get() ?? 0, before, 'a clean apply is not short');
  p.tradeHoldUntil = 5;
  trades.handleEvent(p, 'TradeApplied', new Map([['short', new Map([[1, 'sword_1']])]]));
  assert.equal(metrics.tradeShort.get(), before + 1);
  assert.deepEqual(notes, ['trade_short']);
});
