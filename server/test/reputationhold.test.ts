// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 043): A REPUTATION SURPLUS HELD BACK THE WHOLE LEVEL MESSAGE. A rise of more
// than 10 in one window (#369) refused the PlayerLevel declaration that carried it -- the level,
// the count of skill increases and each skill's progress with it -- and since the stored reputation
// never moved, every later declaration carried the same surplus and was refused too, until a relog
// reset all of it. Now the window's share lands, the rest is held and paid out as it refills, and
// the rest of the message is judged on its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('finding 043: a reputation surplus holds back the reputation only, and is paid out as the window refills', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  const { playerId } = await a.joinAsNew('Repper');
  await a.waitEvent('PlayerList');
  const player = server.roster.get(playerId)!;
  const charId = player.charId;
  const stored = () => server.playerStore.getCached(charId)?.stats;
  let fence = 0;
  const sync = async () => {
    const text = `rh-fence-${++fence}`;
    a.sendEvent('ChatSend', { text });
    await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
  };
  a.sendEvent('PlayerAppearance', { race: 'redguard', head: 'b_n_redguard_m_head_01', hair: 'b_n_redguard_m_hair_01',
    isMale: true, class: 'warrior', name: 'Repper' });
  a.sendEvent('PlayerLevel', { level: 1, reputation: 0, progress: 3 });
  await sync();
  assert.equal(stored()?.reputation, 0);

  // Two quest rewards declared together (+12; a resumed session declares what it earned offline
  // the same way), with a skill increase.
  a.sendEvent('PlayerLevel', { level: 1, reputation: 12, progress: 4 });
  await sync();
  assert.equal(stored()?.levelProgress?.progress, 4, 'the skill-increase count lands (refused with the reputation on the old code)');
  assert.equal(stored()?.reputation, 10, "the window's share of the reputation lands");

  // The next skill increase carries the same reputation: judged as before, nothing new to hold.
  a.sendEvent('PlayerLevel', { level: 1, reputation: 12, progress: 5 });
  await sync();
  assert.equal(stored()?.levelProgress?.progress, 5, 'later declarations are not refused for the old surplus');
  assert.equal(stored()?.reputation, 10, 'still bounded inside the window');

  // The window refills; the logout flush pays out what is held.
  player.raiseBudget!.reputation!.at -= 11_000;
  a.close();
  await a.closed;
  for (let i = 0; i < 50 && server.roster.get(playerId); i++) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 100));
  const after = server.playerStore.getCached(charId) ?? await server.playerStore.get(charId);
  assert.equal(after?.stats?.reputation, 12, 'the held two are paid out');
});
