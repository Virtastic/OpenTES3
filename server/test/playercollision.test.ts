// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: [rules].playerCollision rides SessionWelcome.flags; with it off (the default) a
// client makes a stranger's puppet intangible on its own engine while world pvp is off.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

async function welcomeFlags(t: { after(fn: () => unknown): void }, rules: Record<string, unknown>) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 }, rules },
  });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { welcome } = await a.joinAsNew('Blocker');
  return (welcome as Record<string, unknown>)['flags'] as Record<string, unknown>;
}

test('players do not block players by default', async (t) => {
  assert.equal((await welcomeFlags(t, {}))['playerCollision'], false);
});

test('[rules] playerCollision = "on" reaches the client', async (t) => {
  assert.equal((await welcomeFlags(t, { playerCollision: 'on' }))['playerCollision'], true);
});
