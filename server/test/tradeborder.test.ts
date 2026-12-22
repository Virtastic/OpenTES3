// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 103: two friends side by side across an exterior cell border (Seyda Neen,
// Balmora and Vivec each straddle one) could not trade or duel: "standing in the same place"
// was the same cellKey, and a step across the border mid-trade ended the trade 'moved'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Trades, standTogether, BORDER_REACH, type Item } from '../src/core/trade';
import { PvpConsent } from '../src/core/pvp-consent';
import type { Player } from '../src/core/players';

const at = (id: number, name: string, cellKey: string, x: number, y: number): Player =>
  ({ id, name, charId: `c${id}`, accountKey: `a${id}`, cellKey, inWorld: true, pose: { x, y, z: 0, yaw: 0 } }) as unknown as Player;

test('standTogether: same cell, or neighbouring exterior cells within reach', () => {
  // -3,-9 spans x in [-24576, -16384); -2,-9 starts at -16384 (Seyda Neen's border).
  const a = at(1, 'A', '-3,-9', -16400, -73000), b = at(2, 'B', '-2,-9', -16300, -73000);
  assert.equal(standTogether(a, b), true, '100 u apart across the border');
  assert.equal(standTogether(a, at(2, 'B', '-2,-9', -16384 + BORDER_REACH, -73000)), false, 'beyond reach');
  assert.equal(standTogether(a, at(2, 'B', '-1,-9', -16300, -73000)), false, 'not neighbouring cells');
  assert.equal(standTogether(at(1, 'A', 'Seyda Neen, Census and Excise Office', 0, 0), at(2, 'B', '-2,-9', 0, 0)), false, 'an interior is its own place');
  assert.equal(standTogether(at(1, 'A', 'Balmora, Guild of Mages', 0, 0), at(2, 'B', 'Balmora, Guild of Mages', 5000, 0)), true);
});

function rig(a: Player, b: Player) {
  const docs = new Map<string, Item[]>([['c1', [{ id: 'gold_001', n: 10 }]], ['c2', []]]);
  const sent: { to: number; event: string; body: Record<string, unknown> }[] = [];
  const trades = new Trades({
    findByName: (n) => [a, b].find((p) => p.name === n),
    inventoryOf: (c) => docs.get(c) ?? [], setInventory: (c, inv) => docs.set(c, inv),
    send: (p, event, body) => sent.push({ to: p.id, event, body: body as Record<string, unknown> }),
    ledger: () => {}, now: () => 0,
  });
  const ev = (p: Player, name: string, body: Record<string, string> = {}) => trades.handleEvent(p, name, new Map(Object.entries(body)));
  return { trades, sent, ev };
}

test('a trade asked across the border opens, survives a step across it, ends when they part', () => {
  const a = at(1, 'A', '-3,-9', -16400, -73000), b = at(2, 'B', '-2,-9', -16300, -73000);
  const { trades, sent, ev } = rig(a, b);
  ev(a, 'TradeRequest', { name: 'B' });
  assert.ok(sent.some((s) => s.to === 2 && s.event === 'TradeAsk'), 'the ask reached B: ' + JSON.stringify(sent));
  ev(b, 'TradeAccept', { name: 'A' });
  assert.ok(!sent.some((s) => s.event === 'TradeEnd' || (s.body as { why?: string }).why === 'too_far'), JSON.stringify(sent));
  // A steps over into B's cell: still beside B, the trade stays open.
  trades.cellChanged(a, { cellKey: '-2,-9', x: -16350, y: -73000 });
  a.cellKey = '-2,-9'; a.pose = { x: -16350, y: -73000, z: 0, yaw: 0 } as never;
  assert.ok(!sent.some((s) => s.event === 'TradeEnd'), 'a step across the border ended the trade');
  ev(a, 'TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 5 }]) });
  assert.equal(sent.some((s) => s.event === 'TradeEnd'), false);
  // B walks off into the next cell, far away: the trade ends 'moved'.
  trades.cellChanged(b, { cellKey: '-3,-9', x: -22000, y: -73000 });
  assert.ok(sent.some((s) => s.to === 1 && s.event === 'TradeEnd' && s.body.why === 'moved'), JSON.stringify(sent));
});

test('a duel challenge across the border is not refused too_far', () => {
  const a = at(1, 'A', '-3,-9', -16400, -73000), b = at(2, 'B', '-2,-9', -16300, -73000);
  const told: string[] = [];
  const pc = new PvpConsent({ findByName: (n) => [a, b].find((x) => x.name === n), byId: (id) => [a, b].find((x) => x.id === id),
    tell: (p, t) => void told.push(`${p.name}: ${t.text}`), now: () => 0 });
  pc.handleEvent(a, 'DuelRequest', new Map([['name', 'B']]) as never);
  assert.ok(!told.some((l) => /too far/i.test(l)), told.join(' | '));
});
