// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1836: a trade question every 10 s and a challenge every 30 s from the same
// stranger, without end, whatever the other did not answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PvpConsent, DUEL_ASK_MS } from '../src/core/pvp-consent';
import { Trades, ASK_COOLDOWN_MS } from '../src/core/trade';
import type { Player } from '../src/core/players';

const mk = (id: number, name: string): Player => ({ id, name, accountKey: name.toLowerCase(), charId: name.toLowerCase(), cellKey: 'Balmora, Eight Plates', inWorld: true, x: 0, y: 0, z: 0 }) as unknown as Player;

function rig(friends = false) {
  let now = 1_000_000_000;
  const ps = [mk(1, 'Pest'), mk(2, 'Ann'), mk(3, 'Ben')];
  const findByName = (n: string) => ps.find((p) => p.name === n);
  const challenges: string[] = []; const asks: number[] = []; const ends: string[] = [];
  const duel = new PvpConsent({ findByName, byId: (id) => ps.find((p) => p.id === id), now: () => now,
    tell: (p, m) => { if (m.code === 'srv.pvp.challenged_by') challenges.push(p.name); }, friends: () => friends });
  const trades = new Trades({ findByName, inventoryOf: () => [], setInventory: () => {}, ledger: () => {}, now: () => now, friends: () => friends,
    later: () => () => {},
    send: (p, e, b) => { if (e === 'TradeAsk') asks.push(p.id); else if (e === 'TradeEnd') ends.push(String(b.why)); } });
  return { ps, duel, trades, challenges, asks, ends, tick: (ms: number) => { now += ms; },
    askDuel: (p: Player, n: string) => duel.handleEvent(p, 'DuelRequest', new Map([['name', n]]) as never),
    askTrade: (p: Player, n: string) => trades.handleEvent(p, 'TradeRequest', new Map([['name', n]]) as never) };
}

test('a stranger may ask for a trade three times in ten minutes without an answer', () => {
  const r = rig();
  for (let i = 0; i < 50; i++) { r.askTrade(r.ps[0]!, 'Ann'); r.tick(ASK_COOLDOWN_MS); }
  assert.equal(r.asks.length, 3);
  assert.equal(r.ends.at(-1), 'cooldown');
  r.askTrade(r.ps[2]!, 'Ann');
  assert.equal(r.asks.length, 4, 'somebody else may still ask');
  r.tick(600_000);
  r.askTrade(r.ps[0]!, 'Ann');
  assert.equal(r.asks.length, 5, 'and the first again when the ten minutes are over');
});

test('a stranger may challenge three times in ten minutes without an answer', () => {
  const r = rig();
  for (let i = 0; i < 15; i++) { r.askDuel(r.ps[0]!, 'Ann'); r.tick(DUEL_ASK_MS); }
  assert.equal(r.challenges.filter((n) => n === 'Ann').length, 3);
});

test('friends are not held, and an answer starts the count anew', () => {
  const f = rig(true);
  for (let i = 0; i < 6; i++) { f.askTrade(f.ps[0]!, 'Ann'); f.askDuel(f.ps[0]!, 'Ann'); f.tick(DUEL_ASK_MS); }
  assert.equal(f.asks.length, 6);
  assert.equal(f.challenges.filter((n) => n === 'Ann').length, 6);
  const r = rig();
  for (let i = 0; i < 3; i++) { r.askDuel(r.ps[0]!, 'Ann'); r.tick(DUEL_ASK_MS); }
  r.tick(-DUEL_ASK_MS + 1000);
  r.askDuel(r.ps[1]!, 'Pest'); // yes
  assert.equal(r.duel.consent(1, 2), 'duel');
  r.duel.diedInDuel(2);
  r.tick(DUEL_ASK_MS);
  r.askDuel(r.ps[0]!, 'Ann');
  assert.equal(r.challenges.filter((n) => n === 'Ann').length, 4);
});
