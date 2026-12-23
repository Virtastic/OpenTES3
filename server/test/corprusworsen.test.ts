// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1598 (OT3-1063 finding 134): a save game kept the Corprus disease's worsenings and the next
// one's time; the browser restores a character from its doc, which had no copy, so a relog reset
// them (the Fortify share of every worsening went, the next came a day after the login).
// PlayerCorprus stores them and the Welcome hands them back; {} clears.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('PlayerCorprus stores the worsenings, the relog record carries them, junk is refused, {} clears', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { limits: { maxConnsPerIp: 16 } } as never });
  t.after(() => server.close());
  let c = await TestClient.connect(server.port);
  await c.joinAsNew('Gareswake', 'hunter22');
  await c.waitEvent('PlayerList');
  c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade', name: 'Gareswake' });
  c.sendEvent('PlayerCorprus', { w: 3, next: 24 * 431 + 9.25 });
  c.sendEvent('PlayerCorprus', { w: 1.5, next: 10 });
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerCorprus');
  c.sendEvent('PlayerCorprus', { w: -1, next: 10 });
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerCorprus');
  c.close();
  await c.closed;

  c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const w = await c.joinExisting('Gareswake');
  assert.deepEqual((w['playerRecord'] as { corprus?: unknown }).corprus, { w: 3, next: 24 * 431 + 9.25 }, 'the relog record lost the corprus worsenings');

  c.sendEvent('PlayerCorprus', {});
  c.sendEvent('ChatSend', { text: 'sync' });
  await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'sync');
  c.close();
  await c.closed;
  const d = await TestClient.connect(server.port);
  t.after(() => d.close());
  const w2 = await d.joinExisting('Gareswake');
  assert.equal((w2['playerRecord'] as { corprus?: unknown }).corprus, undefined, 'a cure ({}) did not clear the record');
});

// Finding 1782: what the disease's worsenings gave stays with the character after the cure (the engine takes back the harm only).
// The page reports it as k, with the disease or alone.
test('finding 1782: the share that stays after the cure is stored and handed back', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { limits: { maxConnsPerIp: 16 } } as never });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Gareskept', 'hunter22');
  await c.waitEvent('PlayerList');
  c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_02', isMale: true, class: 'nightblade', name: 'Gareskept' });
  c.sendEvent('PlayerCorprus', { w: 2, next: 500, k: 3 });
  c.sendEvent('PlayerCorprus', { k: 1.5 });
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerCorprus');
  c.close();
  await c.closed;
  const d = await TestClient.connect(server.port);
  const w = await d.joinExisting('Gareskept');
  assert.deepEqual((w['playerRecord'] as { corprus?: unknown }).corprus, { w: 2, next: 500, k: 3 });
  d.sendEvent('PlayerCorprus', { k: 5 });
  d.sendEvent('ChatSend', { text: 'sync' });
  await d.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'sync');
  d.close();
  await d.closed;
  const e = await TestClient.connect(server.port);
  t.after(() => e.close());
  const w2 = await e.joinExisting('Gareskept');
  assert.deepEqual((w2['playerRecord'] as { corprus?: unknown }).corprus, { k: 5 }, 'cured, with what it gave');
});
