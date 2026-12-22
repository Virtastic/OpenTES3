// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (docs/sp-with-friends/006): A TRAP HURTS THE BODY THAT FIGHTS. A trapped door or chest
// casts its spell (trap_fire00, trap_poison00, five fingers of pain...) at whoever opens it. That
// lands on the client's own body as a temporary active spell and goes to the server in
// PlayerActiveSpells, where #359 wants a source the player HAS. A trap is none, so the add was
// refused and the avatar never took it: the client's local damage was erased by the peer's next
// report, and every trap in the game did nothing. An add whose effects can only hurt its own body
// is now let through; anything else unknown is still refused -- and only that add, not the potion
// drunk in the same half second.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { cureCheck, type Eff } from '../src/core/curecheck';
import { selfHarmOnly, SELF_HARM_EFFECTS } from '../src/core/playerstate';

const PEER_PASS = 'peer-secret-1';

// The records' effects, as the content tables give them ([ESM effect index, attribute]).
const FX: Record<string, Eff[]> = {
  trap_fire00: [[14, -1]],
  'five fingers of pain': [[23, -1], [14, -1], [16, -1], [15, -1], [53, -1]], // 53: Demoralize Humanoid, not self-harm
  trap_poison00: [[27, -1]],
  fortify_cheat: [[79, -1]], // Fortify Attribute
  absorb_self: [[86, -1]], // Absorb Health: a transfer, not counted
};

test('selfHarmOnly: every named effect must be one that only hurts its own body', () => {
  const was = cureCheck.effectsOf;
  cureCheck.effectsOf = (id) => FX[id.toLowerCase()];
  try {
    assert.equal(selfHarmOnly({ id: 'trap_fire00', effects: [0] }), true);
    assert.equal(selfHarmOnly({ id: 'five fingers of pain', effects: [0, 1, 2, 3] }), true, 'the harmful four');
    assert.equal(selfHarmOnly({ id: 'five fingers of pain', effects: [0, 4] }), false, 'with a non-self-harm effect');
    assert.equal(selfHarmOnly({ id: 'fortify_cheat', effects: [0] }), false);
    assert.equal(selfHarmOnly({ id: 'absorb_self', effects: [0] }), false);
    assert.equal(selfHarmOnly({ id: 'trap_fire00', effects: [3] }), false, 'an index the record does not have');
    assert.equal(selfHarmOnly({ id: 'not_in_tables', effects: [0] }), false, 'an unknown record');
    assert.equal(selfHarmOnly({ id: 'trap_fire00', effects: [] }), false);
  } finally { cureCheck.effectsOf = was; }
  for (const e of [7, 14, 15, 16, 22, 23, 27, 45, 46, 47, 48]) assert.ok(SELF_HARM_EFFECTS.has(e), `effect ${e}`);
  for (const e of [58, 75, 79, 85, 86, 89, 101]) assert.ok(!SELF_HARM_EFFECTS.has(e), `effect ${e}`);
});

test('a sprung trap\'s spell reaches the avatar; a helpful unknown add is still refused, and only it', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 }, server: { password: PEER_PASS } } });
  t.after(() => server.close());
  const was = cureCheck.effectsOf;
  cureCheck.effectsOf = (id) => FX[id.toLowerCase()];
  t.after(() => { cureCheck.effectsOf = was; });
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId } = await c.joinAsNew('Burglar');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
  c.sendEvent('PlayerItemAcquired', { id: 'p_restore_health_c', n: 1 });
  peer.inbox.events.length = 0;
  // The trap and a potion drunk in the same diff, and a self-buff the player has no source for.
  c.sendEvent('PlayerActiveSpells', { add: [
    { key: '1', id: 'trap_fire00', effects: [0] },
    { key: '2', id: 'p_restore_health_c', effects: [0] },
    { key: '3', id: 'fortify_cheat', effects: [0] },
  ], remove: [] });
  const ev = await peer.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number }).id === playerId, 3000);
  const ids = (ev.value as { add: { id: string }[] }).add.map((a) => a.id).sort();
  assert.deepEqual(ids, ['p_restore_health_c', 'trap_fire00'], 'the trap and the potion reach the avatar, the cheat does not');
  await c.waitEvent('Refused', (v) => (v as { what?: string }).what === 'active_spell_unknown', 3000);
});
