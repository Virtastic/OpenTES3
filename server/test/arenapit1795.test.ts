// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1795: WHO MAY STRIKE WHOM IN THE ARENA PIT. The quests send people there to fight Bolvyn Venim,
// Trebonius, Vatinius or Garding. Standing in the pit is consent to be struck by other players, but only on a
// server that has `[rules] pvp` on. Ours ships with it off, so nobody can meddle in such a fight: only a duel both
// accepted counts. This holds the settings we ship to that.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PIT = 'Vivec, Arena Pit', PASS = 'peer-secret-pit';
type Pairs = Record<string, number[]>;
const pairsOf = (value: unknown): Pairs => Object.fromEntries(Object.entries(((value as { v?: object }).v ?? {}))
  .map(([k, l]) => [k, (Array.isArray(l) ? l : Object.values(l as object)).map(Number)]));

async function pit(t: import('node:test').TestContext, rules?: { pvp: boolean }) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, ...(rules ? { rules } : {}) } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  const a = await TestClient.connect(server.port), b = await TestClient.connect(server.port);
  t.after(() => { a.close(); b.close(); peer.close(); });
  const A = (await a.joinAsNew('PitAnna')).playerId, B = (await b.joinAsNew('PitBran')).playerId;
  for (const c of [a, b]) c.sendCellChange(PIT, 15, 640, -315);
  await a.waitUntil(() => [A, B].every((id) => server.roster.get(id)?.cellKey === PIT), 'both in the pit');
  await new Promise((r) => setTimeout(r, 4_200)); // past the arrival grace (busy.ts, 3 s)
  const next = async (want: Pairs) => {
    peer.inbox.events.splice(0);
    await peer.waitEvent('PvpPairs', (v) => JSON.stringify(pairsOf(v)) === JSON.stringify(want), 10_000);
  };
  return { server, a, b, A, B, next, name: (id: number) => server.roster.get(id)!.name };
}

test('finding 1795: with the settings we ship, nobody strikes another in the Arena Pit without a duel', async (t) => {
  const { server, a, b, A, B, next, name } = await pit(t);
  assert.equal(server.config.rules.pvp, false, 'the shipped setting');
  await next({});
  a.sendEvent('DuelRequest', { name: name(B) });
  b.sendEvent('DuelRequest', { name: name(A) });
  await next({ [A]: [B], [B]: [A] });
});

test('finding 1795: the pit is consent only where an operator has switched player fights on', async (t) => {
  const { A, B, next } = await pit(t, { pvp: true });
  await next({ [A]: [B], [B]: [A] });
});
