// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-322 (M1): a condition/charge rise needs a repair/recharge cause in the same report (observed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { observeItemRestore, noteRepairService } from '../src/core/playerstate';
import { metrics } from '../src/metrics';
import type { Player } from '../src/core/players';

const P = () => ({ name: 'r', accountKey: 'r' } as Player);
const inv = (o: Record<string, number>) => Object.entries(o).map(([id, n]) => ({ id, n }));

test('a bare condition or charge rise is unexplained (counted, not refused)', () => {
  const p = P();
  const before0 = metrics.itemRestoreUnexplained.get({ kind: 'condition' }) ?? 0;
  const stored = { iron_sword: [{ condition: 100 }], ring_x: [{ charge: 10 }] };
  observeItemRestore(p, stored, stored, new Map(), [], 1_000); // baseline report
  const got = observeItemRestore(p, stored, { iron_sword: [{ condition: 400 }], ring_x: [{ charge: 300 }] },
    new Map([['gold_001', 50]]), inv({ gold_001: 50 }), 2_000);
  assert.deepEqual(got.sort(), ['charge:ring_x', 'condition:iron_sword']);
  assert.equal(metrics.itemRestoreUnexplained.get({ kind: 'condition' }), before0 + 1);
});

test('honest repairs and recharges are explained: a hammer wears, a soul gem is used, gold is paid, time passes', () => {
  const p = P();
  const stored = { iron_sword: [{ condition: 100 }], hammer_repair: [{ condition: 20, own: true as const }], ring_x: [{ charge: 10 }] };
  observeItemRestore(p, stored, stored, new Map(), [], 0);
  // Repair hammer: its condition fell in the same report.
  assert.deepEqual(observeItemRestore(p, stored, { iron_sword: [{ condition: 160 }], hammer_repair: [{ condition: 18, own: true as const }], ring_x: [{ charge: 10 }] },
    new Map(), [], 1_000), []);
  // Soul gem recharge: a filled gem left the inventory.
  assert.deepEqual(observeItemRestore(p, stored, { ...stored, ring_x: [{ charge: 300 }] },
    new Map([['misc_soulgem_grand', 1]]), [], 2_000), []);
  // Smith's repair service: gold fell with the repair window opened (ServiceOpen).
  noteRepairService(p, 2_500);
  assert.deepEqual(observeItemRestore(p, stored, { ...stored, iron_sword: [{ condition: 300 }] },
    new Map([['gold_001', 500]]), inv({ gold_001: 300 }), 3_000), []);
  // Natural recharge over a minute.
  assert.deepEqual(observeItemRestore(p, stored, { ...stored, ring_x: [{ charge: 40 }] }, new Map(), [], 63_000), []);
});

test('gold paid without the repair window explains no condition rise, and no charge rise at all', () => {
  const p = P();
  const stored = { iron_sword: [{ condition: 100 }], ring_x: [{ charge: 10 }] };
  observeItemRestore(p, stored, stored, new Map(), [], 0);
  assert.deepEqual(observeItemRestore(p, stored, { iron_sword: [{ condition: 300 }], ring_x: [{ charge: 10 }] },
    new Map([['gold_001', 500]]), inv({ gold_001: 300 }), 1_000), ['condition:iron_sword'], 'gold fell, no repair window');
  noteRepairService(p, 1_500);
  assert.deepEqual(observeItemRestore(p, stored, { iron_sword: [{ condition: 100 }], ring_x: [{ charge: 300 }] },
    new Map([['gold_001', 500]]), inv({ gold_001: 300 }), 2_000), ['charge:ring_x'], 'a smith does not recharge');
});

// ---------------------------------------------------------------- true maxima
test('condition and charge above the record maximum are clamped to it (always); unknown records keep the sanity bound', async () => {
  const { parseItemStatesL } = await import('../src/core/playerstate');
  const before = metrics.itemRestoreUnexplained.get({ kind: 'condition_over_max' }) ?? 0;
  const L = (o: Record<string, Record<string, number>[]>) => new Map(Object.entries(o).map(([k, list]) =>
    [k, new Map(list.map((e, i) => [i + 1, new Map(Object.entries(e))]))])) as never;
  const maxOf = (id: string) => (id === 'iron dagger' ? { h: 400 } : id === 'ring_x' ? { ch: 50 } : undefined);
  const got = parseItemStatesL(L({ 'iron dagger': [{ condition: 9999 }, { condition: 120 }], ring_x: [{ charge: 49 }, { charge: 51 }], mod_blade: [{ condition: 9999 }] }), maxOf);
  assert.deepEqual(got['iron dagger'], [{ condition: 400 }, { condition: 120 }]);
  assert.deepEqual(got.ring_x, [{ charge: 49 }, { charge: 50 }]);
  assert.deepEqual(got.mod_blade, [{ condition: 9999 }], 'no maximum known: sanity bound only');
  assert.equal(metrics.itemRestoreUnexplained.get({ kind: 'condition_over_max' }), before + 1);
});

test('ServiceOpen is accepted and classifies only: nothing is granted', async (t) => {
  const { startServer } = await import('../src/server');
  const { TestClient, tmpDataDir } = await import('./helpers');
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Smith');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  a.inbox.events.length = 0;
  for (let i = 0; i < 12; i++) a.sendEvent('ServiceOpen', { mode: 'MerchantRepair', rid: 'smith_npc' });
  a.sendEvent('ServiceOpen', { mode: 7 });
  await new Promise((r) => setTimeout(r, 300));
  const refused = a.inbox.events.filter((e) => e.name === 'StateRefused').map((e) => (e.value as { kind?: string }).kind);
  assert.deepEqual(refused, ['ServiceOpen'], 'only the malformed one');
  assert.ok(!a.inbox.events.some((e) => ['ItemGrant', 'SelfItemStates', 'SelfInventory'].includes(e.name)), 'nothing granted');
});

test('OT3-1511: hours rested or travelled since the last report explain a charge rise, as the stale judge counts them', async () => {
  const { noteTimeSkip } = await import('../src/core/stalestates');
  const p = P();
  const stored = { ring_x: [{ charge: 10 }] };
  observeItemRestore(p, stored, stored, new Map(), [], 0);
  noteTimeSkip(p, 8); // a night's rest: 8 x 120 s of recharge
  assert.deepEqual(observeItemRestore(p, stored, { ring_x: [{ charge: 300 }] }, new Map(), [], 1_000), []);
  // The rest is spent: the next bare rise is unexplained again.
  assert.deepEqual(observeItemRestore(p, { ring_x: [{ charge: 300 }] }, { ring_x: [{ charge: 900 }] }, new Map(), [], 2_000), ['charge:ring_x']);
});
