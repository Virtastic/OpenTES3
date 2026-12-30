// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 3855: whoever came into the Arena Pit by no door outdoors (a Recall, a friend's side) had the pit for their town: they
// stood up beside the opponent who had just killed them, fell again, and then he stood calm with the duel still on (s1942).

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { believedTown, settlementOf } from '../src/net/connection';
import { TestClient, tmpDataDir } from './helpers';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('finding 3855: the Arena Pit is no town to come back to; the one before it stays', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { cellLoadsPer10s: 0, doorLinkCheck: 'off' } },
  });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Challenger');
  await c.waitEvent('PlayerList');
  const me = server.roster.inWorld().find((p) => p.name === 'Challenger')!;
  me.joinedWorldAt = Date.now() - 60_000;
  const settlement = () => server.playerStore.getCached(me.charId)?.settlement;
  c.sendCellChange('Ebonheart, Grand Council Chambers', 0, 0, 0); await pause(100);
  assert.equal(settlement()?.name, 'ebonheart');
  c.sendCellChange('Vivec, Arena Pit', 15, 640, -315); await pause(100);
  assert.equal(settlement()?.cellKey, 'Ebonheart, Grand Council Chambers', 'not beside the opponent');
  c.sendCellChange('Vivec, Arena Canton Works', 0, 0, 0); await pause(100);
  assert.equal(settlement()?.cellKey, 'Vivec, Arena Canton Works', 'any other room of the canton is Vivec, as before');
});

test('finding 3855: a pit saved as the town by an earlier version counts as none', () => {
  const pit = { name: 'vivec', cellKey: 'Vivec, Arena Pit', x: 0, y: 0, z: 0 };
  assert.equal(believedTown(pit, undefined), undefined);
  assert.ok(believedTown({ ...pit, cellKey: 'Vivec, Arena Storage' }, undefined));
  assert.equal(settlementOf('vivec, arena pit'), undefined);
});
