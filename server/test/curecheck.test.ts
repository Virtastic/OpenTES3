// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-322 (H1): a client-declared fall of attribute damage is a cure only with a cause.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { cureCheck, COMBAT_MS, CURE_BUDGET } from '../src/core/curecheck';
import type { Player } from '../src/core/players';

const PEER_PASS = 'peer-secret-1';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function world(t: { after(fn: () => unknown): void }, mode: 'observe' | 'enforce') {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, cureCheck: mode } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const welcome = await a.joinAsNew('Curer');
  a.playerId = welcome['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 8 });
  await sleep(200);
  peer.inbox.events.length = 0;
  return { server, peer, a };
}
const cureSent = (peer: TestClient) => peer.inbox.events.some((e) => e.name === 'AvatarRestore' && (e.value as { ad?: unknown }).ad);

test('enforce: a bare fall of damage is refused, the client is corrected back, the record keeps it', async (t) => {
  const { peer, a } = await world(t, 'enforce');
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0 });
  const back = await a.waitEvent('SelfAttrDamage', undefined, 3000);
  assert.deepEqual((back.value as { damage: Record<string, number> }).damage, { strength: 8 });
  await sleep(200);
  assert.ok(!cureSent(peer), 'no cure reached the avatar');
});

test('enforce: a fall after a potion was used up (inventory) is a cure', async (t) => {
  const { peer, a } = await world(t, 'enforce');
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: 'p_restore_strength_s', n: 1 }] });
  await sleep(150);
  a.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }] });
  await sleep(150);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0 });
  const got = await peer.waitEvent('AvatarRestore', (v) => (v as { ad?: unknown }).ad !== undefined, 3000);
  assert.deepEqual((got.value as { ad: unknown }).ad, { strength: { to: 0, by: 8 } });
});

test('observe: a bare cure passes, but one right after the attribute was hit is refused (combat window)', async (t) => {
  const { peer, a } = await world(t, 'observe');
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 4 });
  await peer.waitEvent('AvatarRestore', (v) => (v as { ad?: unknown }).ad !== undefined, 3000);
  peer.inbox.events.length = 0;
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 9 }); // drained again on the peer
  await sleep(150);
  a.sendEvent('PlayerAttributes', { strength: 50, strength_damage: 0 }); // ...and "cured" at once
  const back = await a.waitEvent('SelfAttrDamage', undefined, 3000);
  assert.deepEqual((back.value as { damage: Record<string, number> }).damage, { strength: 9 });
  assert.ok(!cureSent(peer), 'mid-fight cure refused even in observe');
});

test('combat window: a relayed effect (own potion via PlayerActiveSpells) explains a mid-fight cure', () => {
  const p = { name: 'x', accountKey: 'k' } as Player;
  let now = 1_000_000;
  cureCheck.now = () => now;
  try {
    cureCheck.noteHit(p);
    assert.equal(cureCheck.attr(p, 'strength').accept, false, 'hit, no cause');
    cureCheck.noteCause(p, 'item');
    assert.equal(cureCheck.attr(p, 'strength').accept, false, 'an item alone does not explain a mid-fight cure');
    cureCheck.noteCause(p, 'effect');
    assert.equal(cureCheck.attr(p, 'strength').accept, true);
    now += COMBAT_MS + CURE_BUDGET * 0 + 25_000; // causes expired, fight over
    const saved = cureCheck.mode;
    cureCheck.mode = 'observe';
    assert.equal(cureCheck.attr(p, 'speed').accept, true, 'observe lets an unmatched cure through');
    cureCheck.mode = 'enforce';
    assert.equal(cureCheck.attr(p, 'speed').accept, false, 'enforce refuses it');
    cureCheck.mode = saved;
    // budget backstop
    cureCheck.noteCause(p, 'rest');
    for (let i = 1; i < CURE_BUDGET; i++) assert.equal(cureCheck.attr(p, 'speed').accept, true);
    assert.equal(cureCheck.attr(p, 'speed').accept, false, 'budget');
  } finally { cureCheck.now = () => Date.now(); }
});
