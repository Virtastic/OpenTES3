// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 193): Torasa Aram's museum pays up to 30,000 gold per artifact in one dialogue
// result (player->RemoveItem <artifact> 1 + player->AddItem gold_001 30000). The gold rise had no
// server-seen credit: noted inventory_gold past 20,000, and a second sale in the minute was held.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { handleStateEvent } from '../src/core/playerstate';
import { jsToL } from '../src/proto/lser';
import { metrics } from '../src/metrics';
import { dialogueSales } from '../src/core/dialoguesales';
// @ts-ignore -- a plain .mjs tool, no types
import { dialogueSales as scanSales } from '../tools/scan-quests.mjs';

type Inv = { id: string; n: number }[];
let seq = 1000;
function rig(start: Inv) {
  const doc: { inventory?: Inv } = { inventory: start.map((i) => ({ ...i })) };
  const sent: { name: string; body: unknown }[] = [];
  const id = ++seq;
  const player = { id, charId: `m${id}`, name: `M${id}`, accountKey: `ma${id}`, cellKey: '0,0',
    peer: { sendEvent: (name: string, body: unknown) => sent.push({ name, body }) } } as never as Record<string, unknown>;
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, fn: (d: typeof doc) => void) => fn(doc) },
    roster: { inWorld: () => [] }, peerFor: () => undefined, isPeer: () => false, worldPeer: () => undefined,
  } as never;
  const declare = (items: Inv) => handleStateEvent(ctx, player as never, 'PlayerInventory', jsToL({ items }));
  const count = (rid: string) => (doc.inventory ?? []).filter((i) => i.id === rid).reduce((a, i) => a + i.n, 0);
  return { sent, declare, count };
}
const TABLE: Record<string, number> = { katana_goldbrand_unique: 30_000, claymore_chrysamere_unique: 30_000, staff_magnus_unique: 30_000 };
const gains = () => metrics.implausibleGains.get({ kind: 'inventory_gold' }) ?? 0;
const held = (sent: { name: string }[]) => sent.filter((e) => e.name === 'Refused').length;

test('finding 193: three artifacts sold to the museum back to back: no inventory_gold, nothing held', () => {
  dialogueSales.goldFor = (id) => TABLE[id];
  try {
    const r = rig([{ id: 'gold_001', n: 100 }, { id: 'katana_goldbrand_unique', n: 1 }, { id: 'claymore_chrysamere_unique', n: 1 }, { id: 'staff_magnus_unique', n: 1 }]);
    const g0 = gains();
    r.declare([{ id: 'gold_001', n: 30_100 }, { id: 'claymore_chrysamere_unique', n: 1 }, { id: 'staff_magnus_unique', n: 1 }]);
    r.declare([{ id: 'gold_001', n: 60_100 }, { id: 'staff_magnus_unique', n: 1 }]);
    r.declare([{ id: 'gold_001', n: 90_100 }]);
    assert.equal(r.count('gold_001'), 90_100);
    assert.equal(gains() - g0, 0, 'no inventory_gold');
    assert.equal(held(r.sent), 0, 'nothing held, nothing told');
  } finally { dialogueSales.goldFor = undefined; }
});

test('finding 193: the same artifact declared back and sold again within the hour gets no credit', () => {
  dialogueSales.goldFor = (id) => TABLE[id];
  try {
    const r = rig([{ id: 'gold_001', n: 0 }, { id: 'katana_goldbrand_unique', n: 1 }]);
    r.declare([{ id: 'gold_001', n: 30_000 }]);
    r.declare([{ id: 'gold_001', n: 30_000 }, { id: 'katana_goldbrand_unique', n: 1 }]);
    const g0 = gains();
    r.declare([{ id: 'gold_001', n: 60_000 }]);
    assert.equal(gains() - g0, 1, 'the second sale is noted as before');
  } finally { dialogueSales.goldFor = undefined; }
});

test('finding 193: gold with no item leaving is noted as before', () => {
  dialogueSales.goldFor = (id) => TABLE[id];
  try {
    const r = rig([{ id: 'gold_001', n: 0 }, { id: 'katana_goldbrand_unique', n: 1 }]);
    const g0 = gains();
    r.declare([{ id: 'gold_001', n: 30_000 }, { id: 'katana_goldbrand_unique', n: 1 }]);
    assert.equal(gains() - g0, 1);
  } finally { dialogueSales.goldFor = undefined; }
});

const MW = process.env.OMW_MWDATA ?? '';
test('finding 193: the retail scan lists the museum artifacts', { skip: !existsSync(`${MW}/Tribunal.esm`) && 'no retail data' }, async () => {
  // @ts-ignore -- a plain .mjs tool, no types
  const { load } = await import('../tools/scan-quests.mjs');
  const db = load(['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => `${MW}/${f}`));
  const t = scanSales(db.dials) as Record<string, number>;
  assert.equal(t.katana_goldbrand_unique, 30_000);
  assert.equal(t['bipolar blade'], 20_000);
  assert.equal(t.gold_001, undefined);
});
