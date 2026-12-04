// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1523 (OT3-1063 finding 081): ENFORCE FLAGGED AN HONEST "PUT IT IN, TAKE IT BACK". Finding 080
// fixed observe; enforce still refused the declaration that overtook the take and staff-flagged the
// account. The drop/put-covered part is now withheld (not stored, not flagged) until its take or
// pickup lands; only one that never comes is counted and flagged, late.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Departures, OVERTAKE_MS } from '../src/core/departures';
import { metrics } from '../src/metrics';
import type { Player } from '../src/core/players';

const P = { charId: 'c-enf', accountKey: 'acct-enf', name: 'Tester' } as unknown as Player;
const KATANA = 'steel dai-katana';
const enforced = (): number => metrics.itemRedeclared.get({ mode: 'enforce', basis: 'none' }) ?? 0;

test('finding 081: enforce withholds a put taken back, never flags it, and the take withdraws the hold', () => {
  const d = new Departures();
  d.mode = 'enforce';
  const late: unknown[] = [];
  d.onLate = (r) => late.push(r);
  const c0 = enforced();
  let now = 5_000_000;
  d.depart(P, KATANA, 1, now, true); // the put
  const o = { withheld: 0 };
  now += 2_000;
  assert.equal(d.judge(P, KATANA, 1, 'none', now, o), 1, 'not stored yet');
  assert.equal(o.withheld, 1, 'withheld, not refused');
  now += 2_000;
  d.judge(P, KATANA, 1, 'none', now, o); // the next 2 s snapshot of the same pack
  assert.equal(d.heldBack(P, KATANA), 1, 'a snapshot repeats the hold, never adds to it');
  d.arrive(P, KATANA, 1); // the take lands (valueMoved)
  d.overtaken(P, KATANA, 1);
  d.sweep(now + OVERTAKE_MS * 2);
  assert.equal(enforced(), c0, 'never counted');
  assert.equal(late.length, 0, 'never flagged');
  assert.equal(d.outstanding(P, KATANA, now), 0);
});

test('finding 081: enforce flags a withheld put/drop redeclare whose way back never came, late', () => {
  const d = new Departures();
  d.mode = 'enforce';
  const late: { n: number; id: string }[] = [];
  d.onLate = (r) => late.push(r);
  const c0 = enforced();
  const now = 6_000_000;
  d.depart(P, KATANA, 1, now, true);
  d.judge(P, KATANA, 1, 'none', now + 1_000);
  d.sweep(now + 1_000 + OVERTAKE_MS - 1);
  assert.equal(late.length, 0);
  d.sweep(now + 1_000 + OVERTAKE_MS);
  assert.equal(enforced(), c0 + 1);
  assert.deepEqual(late.map((r) => [r.id, r.n]), [[KATANA, 1]]);
});
