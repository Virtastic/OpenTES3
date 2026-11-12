// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-322 (M1): a condition/charge rise needs a repair/recharge cause in the same report (observed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { observeItemRestore } from '../src/core/playerstate';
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
  // Smith / enchanter service: gold fell.
  assert.deepEqual(observeItemRestore(p, stored, { ...stored, iron_sword: [{ condition: 300 }] },
    new Map([['gold_001', 500]]), inv({ gold_001: 300 }), 3_000), []);
  // Natural recharge over a minute.
  assert.deepEqual(observeItemRestore(p, stored, { ...stored, ring_x: [{ charge: 40 }] }, new Map(), [], 63_000), []);
});
