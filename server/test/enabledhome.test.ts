// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 047: AN ACTOR'S SCRIPTED ENABLE ROW GOES WITH IT. A script's Enable/Disable is
// the shared row `enabled[ref]` of the cell named with it (where the actor stood), and every cell
// state applies its rows by ref wherever the actor stands (objects.lua WorldCellState.enabled).
// A quest NPC revealed on the street that walked indoors and was Disabled there came back: the
// street's next state enabled it again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-047';
const NPC = { __refnum: { index: 78, contentFile: 0 } };
const KEY = 'c:78:0';
type CellState = { cellKey: string; enabled?: string[]; disabled?: string[] };

test('finding 047: an actor that walks into another cell takes its scripted enable row with it', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number }).epoch;
  const settle = () => new Promise((r) => setTimeout(r, 250));

  // A script reveals the NPC on the street; it walks into 1,0; a later script there hides it.
  peer.sendEvent('ObjectEnabled', { ref: NPC as never, cellKey: '0,0', enabled: true });
  await settle();
  peer.sendEvent('ActorCellChange', { cellKey: '0,0', epoch, ref: NPC, toCellKey: '1,0', x: 8300, y: 120, z: 5 });
  await settle();
  peer.sendEvent('ObjectEnabled', { ref: NPC as never, cellKey: '1,0', enabled: false });
  await settle();

  const viewer = await TestClient.connect(server.port);
  t.after(() => viewer.close());
  await viewer.joinAsNew('Viewer');
  await viewer.waitEvent('PlayerList');
  viewer.inbox.events.length = 0;
  viewer.sendCellChange('0,0', 0, 0, 0);
  const states = new Map<string, CellState>();
  for (const ck of ['0,0', '1,0']) {
    states.set(ck, (await viewer.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === ck)).value as CellState);
  }
  const street = states.get('0,0')!;
  const there = states.get('1,0')!;
  assert.ok(!(street.enabled ?? []).includes(KEY), `the street no longer enables the NPC it hid indoors: ${JSON.stringify(street.enabled)}`);
  assert.ok((there.disabled ?? []).includes(KEY), `the cell it walked into keeps it hidden: ${JSON.stringify(there.disabled)}`);
});
