// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 361): A REFUSED LEVEL-UP IS NEVER CORRECTED ON THE CLIENT. When finding 039's
// quick-step exemption does not apply (no stored count of skill increases: an older client, or a
// malformed count), the second of two quick level-ups is refused (level_rate). The client keeps the
// higher level, and its next honest level-up declares two above the stored one: level_jump, which
// quarantines the account (contained: no selling, no drops). A step the server itself refused for
// its rate is not a jump: the next claim one above it is held to the rate, one level per window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('finding 361: a level-up after a refused quick one is held to the rate, never quarantined', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { playerId } = await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  const player = server.roster.get(playerId)!;
  const charId = player.charId;
  const stored = () => server.playerStore.getCached(charId)?.stats;
  const refusal = () => a.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerLevel', 3000);
  let fence = 0;
  const sync = async () => {
    const text = `lr-fence-${++fence}`;
    a.sendEvent('ChatSend', { text });
    await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
  };
  a.sendEvent('PlayerAppearance', { race: 'redguard', head: 'b_n_redguard_m_head_01', hair: 'b_n_redguard_m_hair_01',
    isMale: true, class: 'warrior', name: 'Alice' });
  a.sendEvent('PlayerLevel', { level: 1 }); // no count: an older client (or a malformed one)
  await sync();
  a.sendEvent('PlayerLevel', { level: 2 });
  await sync();
  assert.equal(stored()?.level, 2);
  let why = refusal();
  a.sendEvent('PlayerLevel', { level: 3 }); // the second sleep's level-up, seconds later
  assert.equal(((await why).value as { why?: string }).why, 'level_rate');
  assert.equal(stored()?.level, 2);

  // The client kept 3. Past the window, its next level-up declares 4: two above the stored 2.
  // It was level_jump (the anomaly that quarantines the account); it is one step, and the rest waits.
  player.levelStepAt = Date.now() - 60_000;
  why = refusal();
  a.sendEvent('PlayerLevel', { level: 4 });
  assert.equal(((await why).value as { why?: string }).why, 'level_rate', 'an honest step after a refused one is not a jump');
  assert.equal(stored()?.level, 3, 'one level lands per window');
  // The client re-sends; the next window takes the other.
  player.levelStepAt = Date.now() - 60_000;
  a.sendEvent('PlayerLevel', { level: 4 });
  await sync();
  assert.equal(stored()?.level, 4);

  // The allowance is the refused claim plus one, never more: 4 -> 7 is still a jump.
  player.levelStepAt = Date.now() - 60_000;
  why = refusal();
  a.sendEvent('PlayerLevel', { level: 7 });
  assert.equal(((await why).value as { why?: string }).why, 'level_jump');
});

test('finding 361: a cheater cannot ride a refused step past one more level', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { playerId } = await a.joinAsNew('Bob');
  await a.waitEvent('PlayerList');
  const player = server.roster.get(playerId)!;
  a.sendEvent('PlayerLevel', { level: 1 });
  a.sendEvent('PlayerLevel', { level: 2 });
  let why = a.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerLevel', 3000);
  a.sendEvent('PlayerLevel', { level: 3 });
  assert.equal(((await why).value as { why?: string }).why, 'level_rate');
  player.levelStepAt = Date.now() - 60_000;
  why = a.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerLevel', 3000);
  a.sendEvent('PlayerLevel', { level: 5 });
  assert.equal(((await why).value as { why?: string }).why, 'level_jump');
});
