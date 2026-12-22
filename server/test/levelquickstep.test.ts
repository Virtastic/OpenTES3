// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 039): TWO LEVEL-UPS IN A ROW. Morrowind takes iLevelUpTotal (10) off the count
// of skill increases per level-up and opens the dialog again on the next sleep, so a player with 20
// or more banked (a training spree, a long session without rest) levels twice in a few seconds. The
// server's one-step-per-10-s rate refused the second (level_rate): a relog before the next skill
// rise lost that level while its attribute points were kept, and a third level-up was declared two
// above the stored level -- level_jump, which quarantines the account. A quick step backed by the
// stored count is taken; one the count does not back is still refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('finding 039: a second level-up seconds after the first is kept when the banked increases earned it', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { playerId } = await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  const charId = server.roster.get(playerId)!.charId;
  const stored = () => server.playerStore.getCached(charId)?.stats;
  let fence = 0;
  const sync = async () => {
    const text = `lq-fence-${++fence}`;
    a.sendEvent('ChatSend', { text });
    await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
  };
  a.sendEvent('PlayerAppearance', { race: 'redguard', head: 'b_n_redguard_m_head_01', hair: 'b_n_redguard_m_hair_01',
    isMale: true, class: 'warrior', name: 'Alice' });
  // 25 increases banked at level 1 (trained, never slept).
  a.sendEvent('PlayerLevel', { level: 1, progress: 25 });
  await sync();
  assert.equal(stored()?.levelProgress?.progress, 25);

  a.sendEvent('PlayerLevel', { level: 2, progress: 15 }); // sleep, level-up dialog, OK
  await sync();
  assert.equal(stored()?.level, 2);
  a.sendEvent('PlayerLevel', { level: 3, progress: 5 }); // T, Rest an hour, OK again: three seconds later
  await sync();
  assert.equal(stored()?.level, 3, 'the second level-up is kept (refused as level_rate on the old code)');
  assert.equal(stored()?.levelProgress?.progress, 5);

  // Only 5 banked now: a third step inside the window is not backed, and stays refused.
  const why = a.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerLevel', 3000);
  a.sendEvent('PlayerLevel', { level: 4, progress: 0 });
  assert.equal(((await why).value as { why?: string }).why, 'level_rate');
  assert.equal(stored()?.level, 3);
});

test('finding 039: a quick step must spend the 10, and only one level at a time', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { playerId } = await a.joinAsNew('Bob');
  await a.waitEvent('PlayerList');
  const charId = server.roster.get(playerId)!.charId;
  const stored = () => server.playerStore.getCached(charId)?.stats;
  a.sendEvent('PlayerAppearance', { race: 'redguard', head: 'b_n_redguard_m_head_01', hair: 'b_n_redguard_m_hair_01',
    isMale: true, class: 'warrior', name: 'Bob' });
  a.sendEvent('PlayerLevel', { level: 1, progress: 40 });
  a.sendEvent('PlayerLevel', { level: 2, progress: 30 });
  let why = a.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerLevel', 3000);
  a.sendEvent('PlayerLevel', { level: 3, progress: 30 }); // the count did not go down: not a level-up
  assert.equal(((await why).value as { why?: string }).why, 'level_rate');
  why = a.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerLevel', 3000);
  a.sendEvent('PlayerLevel', { level: 3 }); // no count at all (an older client): the timer, as before
  assert.equal(((await why).value as { why?: string }).why, 'level_rate');
  assert.equal(stored()?.level, 2);
});
