// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278 (false-positives F3): inventory gains spend a refilling per-key budget; a server-seen
// source (container take, pickup, trade, staff give, reward, merchant sale) is taken as is; only
// the surplus beyond the budget is held and paid out later. Never the whole snapshot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStateEvent, settleHeldInventory } from '../src/core/playerstate';
import { jsToL } from '../src/proto/lser';
import { itemSources } from '../src/core/itemsource';
import { refusals } from '../src/core/refusals';

type Inv = { id: string; n: number }[];
let seq = 0;
function rig(start: Inv) {
  const doc: { inventory?: Inv } = { inventory: start.map((i) => ({ ...i })) };
  const sent: { name: string; body: unknown }[] = [];
  const id = ++seq;
  const player = { id, charId: `c${id}`, name: `P${id}`, accountKey: `a${id}`, cellKey: '0,0',
    peer: { sendEvent: (name: string, body: unknown) => sent.push({ name, body }) } } as never as Record<string, unknown>;
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, fn: (d: typeof doc) => void) => fn(doc) },
    roster: { inWorld: () => [] }, peerFor: () => undefined, isPeer: () => false, worldPeer: () => undefined,
  } as never;
  const declare = (items: Inv) => handleStateEvent(ctx, player as never, 'PlayerInventory', jsToL({ items }));
  const count = (rid: string) => (doc.inventory ?? []).filter((i) => i.id === rid).reduce((a, i) => a + i.n, 0);
  return { doc, sent, player, ctx, declare, count };
}

test('withdrawing 50k stored gold from a chest lands whole (server-seen container credit)', () => {
  const r = rig([{ id: 'gold_001', n: 100 }]);
  itemSources.credit(r.player as never, 'container', 'gold_001', 50_000, '0,0');
  assert.equal(r.declare([{ id: 'gold_001', n: 50_100 }]), true);
  assert.equal(r.count('gold_001'), 50_100);
  assert.equal(r.sent.filter((e) => e.name === 'Refused').length, 0, 'nothing held, nothing told');
});

test('a dropped purse picked back up, a quest reward, a trade, a staff give', () => {
  for (const kind of ['pickup', 'reward', 'trade', 'staff'] as const) {
    const r = rig([{ id: 'gold_001', n: 10 }]);
    itemSources.credit(r.player as never, kind, 'gold_001', 25_000, '0,0');
    r.declare([{ id: 'gold_001', n: 25_010 }]);
    assert.equal(r.count('gold_001'), 25_010, kind);
  }
});

test('selling to five 10k merchants in a minute: every sale lands', () => {
  const r = rig([{ id: 'gold_001', n: 0 }, { id: 'daedric_cuirass', n: 5 }]);
  let gold = 0;
  for (let i = 0; i < 5; i++) {
    gold += 10_000;
    itemSources.credit(r.player as never, 'sale', 'gold_001', 10_000, '0,0');
    r.declare([{ id: 'gold_001', n: gold }, { id: 'daedric_cuirass', n: 4 - i }]);
  }
  assert.equal(r.count('gold_001'), 50_000);
});

test('an unexplained 45k quest gold (client-side script reward) is mostly stored, the rest settles', () => {
  const r = rig([{ id: 'gold_001', n: 0 }]);
  r.declare([{ id: 'gold_001', n: 45_000 }]);
  assert.equal(r.count('gold_001'), 40_000, 'the budget at once');
  assert.ok(r.sent.some((e) => e.name === 'Refused' && (e.body as { held?: boolean }).held), 'client told, held');
  assert.equal(r.sent.filter((e) => e.name === 'ChatMessage').length, 1, 'told once in plain words');
  const p = r.player as { invBucket: Record<string, { tokens: number; at: number }> };
  p.invBucket['gold']!.at -= 10_000; // ten seconds later
  assert.equal(settleHeldInventory(r.ctx, r.player as never), true);
  assert.equal(r.count('gold_001'), 45_000, 'converged without a new declaration');
  assert.equal((r.player as { invHeld?: unknown }).invHeld, undefined);
});

test('1,000 arrows bought, and a stack over 10,000, never refuse the snapshot', () => {
  const r = rig([{ id: 'gold_001', n: 5000 }]);
  r.declare([{ id: 'gold_001', n: 4000 }, { id: 'iron arrow', n: 1000 }]);
  assert.equal(r.count('iron arrow'), 1000);
  const r2 = rig([{ id: 'iron arrow', n: 10_000 }]);
  itemSources.credit(r2.player as never, 'container', 'iron arrow', 500, '0,0');
  assert.equal(r2.declare([{ id: 'iron arrow', n: 10_500 }, { id: 'gold_001', n: 7 }]), true);
  assert.equal(r2.count('iron arrow'), 10_500);
  assert.equal(r2.count('gold_001'), 7, 'the rest of the snapshot lands');
});

test('looting a 300-item chest: no snapshot refused, no quarantine kind, all converges', () => {
  const r = rig([{ id: 'gold_001', n: 1 }]);
  const loot = Array.from({ length: 300 }, (_, i) => ({ id: `item_${i}`, n: 1 }));
  for (const it of loot) itemSources.credit(r.player as never, 'container', it.id, 1, '0,0'); // ring keeps 32
  assert.equal(r.declare([{ id: 'gold_001', n: 1 }, ...loot]), true);
  assert.ok((r.doc.inventory ?? []).length >= 251, 'all but the over-breadth tail stored');
  const p = r.player as { invBucket: Record<string, { tokens: number; at: number }> };
  p.invBucket['breadth']!.at -= 60_000;
  settleHeldInventory(r.ctx, r.player as never);
  assert.equal((r.doc.inventory ?? []).length, 301, 'held ids paid out');
});

test('a declared 1,000,000 gold from nowhere is held back, counted and flagged', () => {
  const r = rig([{ id: 'gold_001', n: 100 }]);
  r.declare([{ id: 'gold_001', n: 1_000_100 }, { id: 'iron_dagger', n: 1 }]);
  assert.equal(r.count('gold_001'), 40_100, 'only the budget landed');
  assert.equal(r.count('iron_dagger'), 1, 'the rest of the snapshot landed');
  const acct = (r.player as { accountKey: string }).accountKey;
  assert.equal(refusals.flags(acct).length, 1, 'flagged for staff');
  assert.ok(refusals.recent(acct).some((e) => e.check === 'inventory_budget'));
  assert.equal(refusals.clearFlags(acct), 1);
  // a re-declaration does not grant more than the refill
  r.declare([{ id: 'gold_001', n: 1_000_100 }, { id: 'iron_dagger', n: 1 }]);
  assert.ok(r.count('gold_001') < 41_000, `refill only: ${r.count('gold_001')}`);
});

// OT3-322 (review 2026-11-13): the per-key map was WIPED past 2,048 keys, so declaring 2,049
// held ids at +1 with gold last refilled the gold bucket on every snapshot.
test('OT3-322: a flood of bucket keys never refills the gold budget', () => {
  const start: Inv = [{ id: 'gold_001', n: 0 }];
  for (let i = 0; i < 2100; i++) start.push({ id: `item_${i}`, n: 1 });
  const r = rig(start);
  let gold = 0;
  for (let round = 1; round <= 3; round++) {
    gold += 40_000;
    r.declare([...start.slice(1).map((i) => ({ id: i.id, n: 1 + round })), { id: 'gold_001', n: gold }]);
  }
  // The bucket refills with time (3 gold too many on a loaded machine, 2026-12-22); a reset gives 40,000.
  assert.ok(r.count('gold_001') <= 40_000 + 5_000, `gold stored ${r.count('gold_001')}: the budget was reset`);
  const p = r.player as { invBucket: Record<string, unknown> };
  assert.ok(Object.keys(p.invBucket).length <= 2048 + 2, `${Object.keys(p.invBucket).length} buckets kept`);
});

// OT3-736 (s431 step 1): the declaration overtook its own container take (the cell lane, the
// outbox backlog): 25,000 gold out of the player's own chest was counted inventory_gold with
// credit 0. What a take in flight could bring is deferred: not judged, not stored by the
// declaration; the take credits the doc itself when it lands, and a refused one brings nothing.
test('OT3-736: a withdrawal whose take is still on its way is deferred, not counted as an implausible gain', async () => {
  const { metrics } = await import('../src/metrics');
  const { takeSent, takeDone } = await import('../src/core/takesinflight');
  const gains = () => metrics.implausibleGains.get({ kind: 'inventory_gold' }) ?? 0;
  const g0 = gains();
  const r = rig([{ id: 'gold_001', n: 0 }]);
  takeSent(r.player as never, 'gold_001', 25_000);
  assert.equal(r.declare([{ id: 'gold_001', n: 25_000 }]), true);
  assert.equal(gains() - g0, 0, 'an honest withdrawal is not an implausible gain');
  assert.equal(r.count('gold_001'), 0, 'nothing stored on the declaration\'s word');
  assert.equal(r.sent.filter((e) => e.name === 'Refused').length, 0, 'nothing refused, nothing held');
  // The take lands: the server's own path credits the doc (worldstate valueMoved), then settles the op.
  const at = r.doc.inventory!.find((i) => i.id === 'gold_001');
  if (at) at.n += 25_000; else r.doc.inventory!.push({ id: 'gold_001', n: 25_000 });
  takeDone(r.player as never, 'gold_001', 25_000);
  assert.equal(r.count('gold_001'), 25_000, 'the take, not the declaration, stored it');
  assert.equal(r.declare([{ id: 'gold_001', n: 25_000 }]), true);
  assert.equal(r.count('gold_001'), 25_000, 'the next declaration agrees');
  assert.equal(gains() - g0, 0);

  // A forged take (refused: the chest held nothing) brings nothing, and the gain it fronted is
  // judged as any other once it is decided.
  const f = rig([{ id: 'gold_001', n: 0 }]);
  takeSent(f.player as never, 'gold_001', 30_000);
  f.declare([{ id: 'gold_001', n: 30_000 }]);
  assert.equal(f.count('gold_001'), 0, 'a take in flight grants nothing');
  takeDone(f.player as never, 'gold_001', 30_000); // refused
  f.declare([{ id: 'gold_001', n: 30_000 }]);
  assert.equal(gains() - g0, 1, 'the unexplained 30,000 is counted once the take is decided');
});

// OT3-886 (s431 step 2 on fb598a53): the other order. The declaration with the 1,000 bought arrows
// (gold fell: a client-side barter) arrived BEFORE the merchant-stock take that moves them was
// received, so nothing was in flight to defer and the declaration stored them; the take then
// landed and valueMoved (server.ts) credited the doc again: 2,000 on record, 1,000 in the pack.
test('OT3-886: a take that lands after the declaration that already stored its gain does not credit the doc twice', async () => {
  const { spendDeclaredAhead, takeSent } = await import('../src/core/takesinflight');
  // valueMoved's credit, as server.ts applies it.
  const land = (r: ReturnType<typeof rig>, id: string, n: number) => {
    itemSources.credit(r.player as never, 'container', id, n, '0,0');
    const add = n - spendDeclaredAhead(r.player as never, id, n);
    if (add <= 0) return;
    const at = r.doc.inventory!.find((i) => i.id.toLowerCase() === id.toLowerCase());
    if (at) at.n += add; else r.doc.inventory!.push({ id, n: add });
    itemSources.applied(r.player as never, id, add); // OT3-1022: in the record now
  };
  const r = rig([{ id: 'gold_001', n: 25_000 }]);
  assert.equal(r.declare([{ id: 'gold_001', n: 24_000 }, { id: 'iron arrow', n: 1000 }]), true);
  assert.equal(r.count('iron arrow'), 1000, 'the declaration stored the purchase');
  land(r, 'iron arrow', 1000);
  assert.equal(r.count('iron arrow'), 1000, 'the late take is the same 1,000 arrows, not 1,000 more');
  land(r, 'iron arrow', 5); // a real take of the same id later: credited (the ahead is spent)
  assert.equal(r.count('iron arrow'), 1005);

  // The usual order is unchanged: the take lands first, the declaration agrees, nothing is ahead.
  const u = rig([{ id: 'gold_001', n: 25_000 }]);
  land(u, 'iron arrow', 1000);
  u.declare([{ id: 'gold_001', n: 24_000 }, { id: 'iron arrow', n: 1000 }]);
  land(u, 'iron arrow', 3);
  assert.equal(u.count('iron arrow'), 1003, 'a take after an explained declaration credits in full');

  // OT3-1022: a take that landed first leaves no credit behind to explain the NEXT take's gain
  // when that take's declaration overtakes it (s1030: 3 gems on the record of a pack holding 2).
  const w = rig([{ id: 'gold_001', n: 100 }]);
  land(w, 'iron arrow', 10);
  w.declare([{ id: 'gold_001', n: 100 }, { id: 'iron arrow', n: 10 }]);
  w.declare([{ id: 'gold_001', n: 100 }, { id: 'iron arrow', n: 20 }]);
  land(w, 'iron arrow', 10);
  assert.equal(w.count('iron arrow'), 20, 'the second take is counted once');

  // ...and a take received before the declaration (OT3-736: deferred) stores it once, by the take.
  const d = rig([{ id: 'gold_001', n: 25_000 }]);
  takeSent(d.player as never, 'iron arrow', 1000);
  d.declare([{ id: 'gold_001', n: 24_000 }, { id: 'iron arrow', n: 1000 }]);
  assert.equal(d.count('iron arrow'), 0);
  land(d, 'iron arrow', 1000);
  assert.equal(d.count('iron arrow'), 1000);
});
