// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1596 (OT3-1063 finding 132): a greater power used once a day stayed used across a save and
// load in single player (SpellState::mUsedPowers); the browser restores a character from its
// doc, which had no copy, so every relog recharged every power. PlayerPowers stores the set and
// the Welcome hands it back; an empty list clears it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

test('PlayerPowers stores the used powers on the doc, the relog record carries them, junk is refused, [] clears', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { limits: { maxConnsPerIp: 16 } } as never });
  t.after(() => server.close());
  let c = await TestClient.connect(server.port);
  const { welcome } = await c.joinAsNew('Wombburn', 'hunter22');
  const charId = String(welcome['characterId']);
  await c.waitEvent('PlayerList');
  c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade', name: 'Wombburn' });
  c.sendEvent('PlayerPowers', { list: [{ id: 'wombburn', at: 24 * 430 + 13.5 }, { id: 'vivec_s_mercy', at: 24 * 429 + 2 }] });
  c.sendEvent('PlayerPowers', { list: [{ id: 'wombburn', at: -1 }] });
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerPowers');
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as { powers?: Record<string, number> } | undefined;
  assert.deepEqual(doc?.powers, { wombburn: 24 * 430 + 13.5, vivec_s_mercy: 24 * 429 + 2 }, 'the used powers were not kept');
  c.close();
  await c.closed;

  c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const w = await c.joinExisting('Wombburn');
  const rec = w['playerRecord'] as { powers?: Record<string, number> };
  assert.deepEqual(rec.powers, { wombburn: 24 * 430 + 13.5, vivec_s_mercy: 24 * 429 + 2 }, 'the relog record lost the used powers');

  c.sendEvent('PlayerPowers', { list: [] });
  c.sendEvent('ChatSend', { text: 'sync' });
  await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'sync');
  c.close();
  await c.closed;
  // A character still in creation is kept in memory (PlayerStore.stage), so read it back the
  // way the game does: the next relog's record.
  const d = await TestClient.connect(server.port);
  t.after(() => d.close());
  const w2 = await d.joinExisting('Wombburn');
  assert.equal((w2['playerRecord'] as { powers?: unknown }).powers, undefined, 'an empty set did not clear the record');
});
