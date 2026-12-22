// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 537: an enemy's arrow or spell bolt in flight (ActorProjectile). NPCs shoot on
// the sim peer alone; the server relays the shot to every player who hears the cell. Only the peer
// may say one, and the body is rebuilt and bounded: a modified client cannot fly anything at others.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { JsLike } from '../src/proto/lser';

const PASS = 'peer-pass';
const CELL = '0,0';
const REF = { __refnum: { index: 50, contentFile: 0 } };
type Body = Record<string, JsLike>;

test('finding 537: an NPC\'s shot reaches the players near it, bounded; a player cannot send one', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const join = async (name: string): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CELL, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CELL), 'arrived');
    return c;
  };
  const a = await join('Avis');
  const b = await join('Brannoc');
  const shots = (c: TestClient): Body[] => c.inbox.events.filter((e) => e.name === 'ActorProjectile').map((e) => e.value as Body);
  const shot = (over: Body = {}): Body => ({ ref: REF, cellKey: CELL, epoch, kind: 'arrow', recordId: 'iron arrow',
    from: { x: 4100, y: 4100, z: 60 }, dir: { x: 0, y: 1, z: 0 }, speed: 2500, ...over });

  // Refused: malformed, and a player's own.
  peer.sendEvent('ActorProjectile', shot({ kind: 'banana' }));
  peer.sendEvent('ActorProjectile', shot({ speed: 1e9 }));
  peer.sendEvent('ActorProjectile', shot({ dir: { x: 9, y: 9, z: 9 } }));
  peer.sendEvent('ActorProjectile', shot({ recordId: 'a'.repeat(65) }));
  a.sendEvent('ActorProjectile', shot({ recordId: 'forged' }));
  // Relayed, to both.
  peer.sendEvent('ActorProjectile', shot({ extra: 'x' }));
  peer.sendEvent('ActorProjectile', shot({ kind: 'magic', spellId: 'fireball' }));
  await a.waitUntil(() => shots(a).length >= 2 && shots(b).length >= 2, 'both players hear both shots');
  await new Promise((r) => setTimeout(r, 200));
  for (const c of [a, b]) {
    assert.deepEqual(shots(c).map((s) => [s['kind'], s['recordId'] ?? s['spellId']]), [['arrow', 'iron arrow'], ['magic', 'fireball']]);
    assert.equal('extra' in shots(c)[0]!, false, 'the body is rebuilt');
    assert.deepEqual(shots(c)[0]!['ref'], REF);
  }

  // Finding 538: the spell it starts, the same way.
  const casts = (c: TestClient): Body[] => c.inbox.events.filter((e) => e.name === 'ActorCast').map((e) => e.value as Body);
  peer.sendEvent('ActorCast', { ref: REF, cellKey: CELL, epoch, spellId: 'x'.repeat(65) });
  peer.sendEvent('ActorCast', { ref: REF, cellKey: CELL, epoch });
  a.sendEvent('ActorCast', { ref: REF, cellKey: CELL, epoch, spellId: 'forged' });
  peer.sendEvent('ActorCast', { ref: REF, cellKey: CELL, epoch, spellId: 'fireball', extra: 1 });
  await a.waitUntil(() => casts(a).length >= 1 && casts(b).length >= 1, 'both players hear the cast');
  await new Promise((r) => setTimeout(r, 200));
  for (const c of [a, b]) assert.deepEqual(casts(c), [{ ref: REF, cellKey: CELL, epoch, spellId: 'fireball' }]);
});
