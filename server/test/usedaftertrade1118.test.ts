// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1118, the server's half: A PACK THAT SAYS THE TRADE IS IN IT IS TAKEN AT ONCE. For 2.5 s after a trade, a
// letter or a fare a declared pack may be the one from before; the page says how many of them its pack has (`applies`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until } from './partygroup';

const GOLD = 'gold_001', RING = 'ring_test_a';

for (const [what, answered, applies, left] of [
  ['the trade is in it', true, 'newest', 1],
  ['an older page, which does not say', true, undefined, 3],
  ['the one before it is in it', true, 'before', 3],
  ['it comes before the answer', false, 'newest', 3],
] as const) test(`1118: two of three are used up right after a trade, and the page is closed: ${what}`, async (t) => {
  const w = await groupWorld(t);
  const f = await w.join('Traveller');
  f.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 100 }, { id: RING, n: 3 }], isrc: 1 } as never);
  const count = (id: string): number => (w.server.playerStore.getCached(f.charId)?.inventory ?? []).reduce((n, i) => n + (i.id === id ? i.n : 0), 0);
  await until(() => count(RING) === 3, 'the pack');
  const friend = await w.join('Friend');
  type Stage = { theirStage: number };
  f.c.sendEvent('TradeRequest', { name: 'Friend' });
  await friend.c.waitEvent('TradeAsk');
  friend.c.sendEvent('TradeAccept', { name: 'Traveller' });
  await f.c.waitEvent('TradeState');
  f.c.sendEvent('TradeOffer', { payload: JSON.stringify([{ id: GOLD, n: 20 }]) });
  await friend.c.waitEvent('TradeState', (v) => JSON.stringify(v).includes(GOLD));
  f.c.sendEvent('TradeConfirm', {});
  await friend.c.waitEvent('TradeState', (v) => (v as Stage).theirStage === 1);
  friend.c.sendEvent('TradeConfirm', {});
  await f.c.waitEvent('TradeState', (v) => (v as Stage).theirStage === 1);
  f.c.sendEvent('TradeConfirm', {});
  await friend.c.waitEvent('TradeState', (v) => (v as Stage).theirStage === 2);
  friend.c.sendEvent('TradeConfirm', {});
  const apply = (await f.c.waitEvent('TradeApply')).value as { id: number; seq?: number };
  if (answered) f.c.sendEvent('TradeApplied', { id: apply.id, short: {} });
  const says = applies === 'newest' ? apply.seq : applies === 'before' ? 0 : undefined;
  f.c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 80 }, { id: RING, n: 1 }], isrc: 1, ...(says !== undefined ? { applies: says } : {}) } as never);
  await settle(100);
  f.c.close();
  await until(() => w.server.roster.inWorld().every((p) => p.name !== 'Traveller'), 'they are gone');
  const stored = (await w.server.playerStore.get(f.charId))?.inventory ?? [], has = (id: string): number => stored.reduce((n, i) => n + (i.id === id ? i.n : 0), 0); // the record on disk: whoever has left is in memory no more
  assert.equal(has(RING), left);
  assert.equal(has(GOLD), 80, 'what was handed over is gone either way');
});
