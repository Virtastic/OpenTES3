// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-525 over real clients: the PvpPairs table the sim peer gets is kept between pushes and
// re-asked only where an input moved (pvp-pairs.ts PvpPairsTable.sync). The server's wiring of
// those inputs (server.ts pvpRule) must still follow a duel, a busy window, the 2 s pass and a
// departure, exactly as the full rebuild did.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { metrics } from '../src/metrics';

const PEER_PASS = 'peer-secret-pvp';

type Pairs = Record<string, number[]>;
const pairsOf = (value: unknown): Pairs => {
  const v = ((value as { v?: unknown }).v ?? {}) as Record<string, unknown>;
  const out: Pairs = {};
  for (const [k, l] of Object.entries(v)) out[k] = (Array.isArray(l) ? l : Object.values(l as object)).map(Number).sort((a, b) => a - b);
  return out;
};

test('the peer\'s PvpPairs follows a duel, a busy window, the pass and a departure', async (t) => {
  const drift0 = metrics.pvpPairsDrift.get() ?? 0;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, rules: { pvp: true, duels: true } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  const a = await TestClient.connect(server.port), b = await TestClient.connect(server.port);
  t.after(() => { a.close(); b.close(); peer.close(); });
  const ja = await a.joinAsNew('PvpAnna'), jb = await b.joinAsNew('PvpBran');
  a.sendCellChange('Balmora, Eight Plates');
  b.sendCellChange('Balmora, Eight Plates');
  await a.waitUntil(() => server.roster.get(ja.playerId)?.cellKey === 'Balmora, Eight Plates'
    && server.roster.get(jb.playerId)?.cellKey === 'Balmora, Eight Plates', 'both in the room');
  const nameOf = (id: number) => server.roster.get(id)!.name;
  const want = (p: Pairs) => (value: unknown) => JSON.stringify(pairsOf(value)) === JSON.stringify(p);
  const A = ja.playerId, B = jb.playerId;
  // Only tables pushed after the step count (an arrival grace made earlier ones that match later states).
  const drop = () => { const ev = peer.inbox.events; for (let i = ev.length - 1; i >= 0; i--) if (ev[i]!.name === 'PvpPairs') ev.splice(i, 1); };
  // Nobody consented: an empty table.
  await peer.waitEvent('PvpPairs', want({}), 10_000);
  // Past the arrival grace (busy.ts, 3 s) and a pass, so the duel is the only input that moves.
  await new Promise((r) => setTimeout(r, 4_200));
  // A duel: both ways, pushed at once (PvpConsent.changed), only the two duellists re-asked.
  drop();
  a.sendEvent('DuelRequest', { name: nameOf(B) });
  b.sendEvent('DuelRequest', { name: nameOf(A) });
  await peer.waitEvent('PvpPairs', want({ [A]: [B], [B]: [A] }), 10_000);
  // Bran opens a window: nobody may hurt him (a busy edge pushes; only his pairs are re-asked).
  drop();
  b.sendEvent('UiBusy', { busy: true, kind: 'ui' });
  await peer.waitEvent('PvpPairs', want({ [A]: [B] }), 10_000);
  drop();
  b.sendEvent('UiBusy', { busy: false, kind: 'ui' });
  await peer.waitEvent('PvpPairs', want({ [A]: [B], [B]: [A] }), 10_000);
  // Anna leaves: the duel ends and no pair names her.
  drop();
  a.close();
  await peer.waitEvent('PvpPairs', want({}), 10_000);
  // Every step above was reached by re-asking the changed player, never by the slow reconcile.
  assert.equal((metrics.pvpPairsDrift.get() ?? 0) - drift0, 0, 'no pair needed the reconcile');
});
