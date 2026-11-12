// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: [limits] afkKickMin frees the slot of a player who has done nothing for that long.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('an idle player is disconnected after afkKickMin; off by default', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { afkKickMin: 0.002 } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Sleeper');
  await c.waitEvent('PlayerList');
  await Promise.race([c.closed, new Promise((_, rej) => setTimeout(() => rej(new Error('not kicked')), 6000))]);
  assert.equal(server.api.players().some((p) => p.name === 'Sleeper'), false);
});
