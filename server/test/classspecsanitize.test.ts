// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 322 (OT3-1063): a custom class's name and description are typed by the player and
// reach every other player (PlayerAppearance to everyone who sees the avatar, the inspect
// panel). They follow the chat text rule: no bidi overrides, isolates, zero-width or C1
// controls; the name is one line, the description keeps its line breaks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

async function fence(c: TestClient, n: number): Promise<void> {
  const text = `fence-${n}`;
  c.sendEvent('ChatSend', { text });
  await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
}
const LOOK = { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', isMale: true, name: 'Vel', birthsign: 'the warrior' };
const CONTROLS = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f​‎‏‪-‮⁦-⁩]/;

test('a custom class name and description lose bidi, zero-width and control characters', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port); t.after(() => a.close());
  await a.joinAsNew('Vel');
  await fence(a, 1);
  const spec = { name: 'Sea‮ Reaver​\nAdmin', description: 'salt⁦ and\u0085 steel\nline two', specialization: 'combat',
    attributes: ['strength', 'endurance'], majorSkills: ['longblade', 'block', 'heavyarmor', 'athletics', 'armorer'],
    minorSkills: ['axe', 'bluntweapon', 'mediumarmor', 'restoration', 'mercantile'] };
  a.sendEvent('PlayerAppearance', { ...LOOK, class: 'Generated:0x3', classSpec: spec });
  await fence(a, 2);
  const looks = a.inbox.events.filter((e) => e.name === 'PlayerAppearance').map((e) => e.value as Record<string, unknown>);
  const got = looks.at(-1)!['classSpec'] as { name: string; description: string } | undefined;
  assert.ok(got, 'the custom class is echoed');
  assert.equal(got.name, 'Sea Reaver Admin');
  assert.equal(got.description, 'salt and steel\nline two');
  assert.ok(!CONTROLS.test(got.name) && !CONTROLS.test(got.description));
});
