// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1522 (OT3-1063 finding 080): AN HONEST "PUT IT IN, TAKE IT BACK" COUNTED AS A REDECLARE. The
// put departs the item; the take back is a request on the cell's lane, and the client's inventory
// declaration can land first. Observe counted that declaration's gain as a redeclare at once
// (live 12-01: a steel dai-katana put in a lighthouse barrel and taken back 20 s later). The part a
// drop/put departure covers is now held until its take or pickup lands (withdrawn) or OVERTAKE_MS
// passes (counted). A trade's departure is counted at once, as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Departures, OVERTAKE_MS } from '../src/core/departures';
import { metrics } from '../src/metrics';
import { onLog } from '../src/log';
import type { Player } from '../src/core/players';

const P = { charId: 'c-katana', accountKey: 'acct', name: 'Tester' } as unknown as Player;
const KATANA = 'steel dai-katana';
const n0 = (v: number | undefined): number => v ?? 0;
const counted = (): number => n0(metrics.itemRedeclared.get({ mode: 'observe', basis: 'none' }));

test('finding 080: a put taken back after the declaration overtook the take is not a redeclare', (t) => {
  const lines: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e.event === 'item.redeclared') lines.push(e as never); }));
  const d = new Departures();
  const c0 = counted();
  const w0 = n0(metrics.itemRedeclareWithdrawn.get());
  let now = 1_000_000;
  d.depart(P, KATANA, 1, now, true); // the put into the barrel
  now += 20_000;
  assert.equal(d.judge(P, KATANA, 1, 'none', now), 0, 'observe refuses nothing');
  assert.equal(counted(), c0, 'held, not counted, while its way back may still land');
  assert.equal(d.heldBack(P, KATANA), 1);
  now += 400;
  d.overtaken(P, KATANA, 1); // the take lands on the gain the declaration stored
  assert.equal(d.heldBack(P, KATANA), 0);
  d.sweep(now + OVERTAKE_MS + 1);
  assert.equal(counted(), c0, 'the take explained it: never counted');
  assert.equal(lines.length, 0, 'no item.redeclared line');
  assert.equal(n0(metrics.itemRedeclareWithdrawn.get()), w0 + 1);
  assert.equal(d.outstanding(P, KATANA, now), 0, 'the departure is spent');
});

test('finding 080: a dropped item declared back with no pickup ever landing is still counted, late', (t) => {
  const lines: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (e.event === 'item.redeclared') lines.push(e as never); }));
  const d = new Departures();
  const c0 = counted();
  let now = 2_000_000;
  d.depart(P, KATANA, 1, now, true);
  now += 5_000;
  d.judge(P, KATANA, 1, 'none', now);
  d.sweep(now + OVERTAKE_MS - 1);
  assert.equal(counted(), c0, 'still within the window');
  d.sweep(now + OVERTAKE_MS);
  assert.equal(counted(), c0 + 1, 'no way back came: a redeclare');
  assert.equal(lines.length, 1);
  assert.equal(lines[0]!.late, true);
  assert.equal(lines[0]!.n, 1);
});

test('finding 080: a trade give declared back is counted at once (no lagging way back), and shutdown counts what is held', () => {
  const d = new Departures();
  const c0 = counted();
  const now = 3_000_000;
  d.depart(P, 'silver_sword', 1, now); // a trade give
  d.judge(P, 'silver_sword', 1, 'none', now + 3_000);
  assert.equal(counted(), c0 + 1, 'counted at once, as before');
  d.depart(P, KATANA, 2, now, true);
  d.depart(P, KATANA, 1, now); // two put, one traded
  d.judge(P, KATANA, 3, 'none', now + 1_000);
  assert.equal(counted(), c0 + 2, 'the traded one at once');
  assert.equal(d.heldBack(P, KATANA), 2, 'the two put are held');
  d.sweep(now + 1_001, true);
  assert.equal(counted(), c0 + 3, 'shutdown counts the held ones');
  assert.equal(d.heldBack(P, KATANA), 0);
});

test('finding 080/081: enforce refuses a traded redeclare at the declaration (counted at once)', () => {
  const d = new Departures();
  d.mode = 'enforce';
  const e0 = n0(metrics.itemRedeclared.get({ mode: 'enforce', basis: 'none' }));
  d.depart(P, KATANA, 1, 4_000_000); // a trade give
  const o = { withheld: 0 };
  assert.equal(d.judge(P, KATANA, 1, 'none', 4_001_000, o), 1);
  assert.equal(o.withheld, 0);
  assert.equal(n0(metrics.itemRedeclared.get({ mode: 'enforce', basis: 'none' })), e0 + 1);
});
