// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-289: [rules].hitPrediction rides SessionWelcome.flags; the client's puppet.lua plays an NPC
// hit's feel at swing time while it is on (the default) and only on the bar drop when it is off.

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
  const { welcome } = await a.joinAsNew('Swinger');
  return (welcome as Record<string, unknown>)['flags'] as Record<string, unknown>;
}

test('hitPrediction is on by default', async (t) => {
  assert.equal((await welcomeFlags(t, {}))['hitPrediction'], true);
});

test('[rules] hitPrediction = false reaches the client', async (t) => {
  assert.equal((await welcomeFlags(t, { hitPrediction: false }))['hitPrediction'], false);
});
