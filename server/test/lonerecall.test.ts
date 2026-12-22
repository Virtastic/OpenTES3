// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 025 (docs/sp-with-friends/025-followers-carried-by-recall.md): Recall and the
// Interventions leave a player's followers where they stood (vanilla's ActionTeleport with
// teleportFollowers false), but the peer carried every follower and escort of the avatar on any
// far jump, so an escort could be teleported to its goal. The client marks such a jump `alone`
// and the server hands that to the peer (global.lua then carries nobody); never to a player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-lone';

test('finding 025: a PlayerCellChange marked alone reaches the peer alone; a plain one and the watchers never carry it', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const watcher = await TestClient.connect(server.port);
  t.after(() => watcher.close());
  await watcher.joinAsNew('Watcher');
  watcher.sendCellChange('-2,2', 0, 0, 0);
  const mover = await TestClient.connect(server.port);
  t.after(() => mover.close());
  await mover.joinAsNew('Mover');
  mover.sendCellChange('-2,-9', -12412, -67944, 333);
  await new Promise((r) => setTimeout(r, 200));
  peer.inbox.events.length = 0;
  watcher.inbox.events.length = 0;
  mover.sendEvent('PlayerCellChange', { cellKey: '-2,2', x: -10000, y: 17000, z: 1200, alone: true }); // a Recall to Caldera
  const atPeer = await peer.waitEvent('PlayerCellChange', (v) => (v as { cellKey: string }).cellKey === '-2,2');
  assert.equal((atPeer.value as { alone?: boolean }).alone, true, 'the peer is told the followers stay');
  const atWatcher = await watcher.waitEvent('PlayerCellChange');
  assert.equal((atWatcher.value as { alone?: boolean }).alone, undefined, 'a player never hears it');
  mover.sendEvent('PlayerCellChange', { cellKey: 'Caldera, Guild of Mages', x: 0, y: 0, z: 0, alone: 'yes' }); // a door: carried
  const door = await peer.waitEvent('PlayerCellChange', (v) => (v as { cellKey: string }).cellKey === 'Caldera, Guild of Mages');
  assert.equal((door.value as { alone?: boolean }).alone, undefined, 'only `alone = true` counts');
});
