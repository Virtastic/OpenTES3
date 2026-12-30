// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1796: [rules] strayMonstersGoHome reaches the simulator, which sends led-away enemies home
// (strayhome.lua, tested in the Lua runner), and nobody else; off, it is not said at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { helpFor } from '../src/net/admin/help';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-stray';

test('finding 1796: the switch is off by default, and only the simulator hears of it when it is on', async (t) => {
  for (const on of [undefined, true]) {
    const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PASS }, ...(on ? { rules: { strayMonstersGoHome: true } } : {}) } });
    t.after(() => server.close());
    const peer = await TestClient.connect(server.port);
    peer.system = true;
    peer.hello();
    await peer.waitJson('SessionHelloOk');
    peer.sendJson({ t: 'SessionRegister', account: 'simpeer-world', password: PASS, serverPassword: PASS });
    const said = await peer.waitJson('SessionWelcome');
    const c = await TestClient.connect(server.port);
    t.after(() => { c.close(); peer.close(); });
    const { welcome } = await c.joinAsNew('Walker');
    const flags = (w: unknown) => (w as { flags: Record<string, unknown> }).flags;
    assert.equal('strayHome' in flags(welcome), false, 'a player is not told');
    assert.equal(flags(said)['strayHome'], on);
  }
});

test('finding 1796: the dashboard says what the switch does', () => {
  assert.match(helpFor('rules', 'strayMonstersGoHome')?.text ?? '', /Off \(default\)/);
});
