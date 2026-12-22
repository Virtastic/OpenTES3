// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 072: A SCRIPTED DOOR'S LOCAL WRITTEN ON THE FRAME IT TELEPORTS. CavernIncarnateDoor
// sets state 10 on activation and, 5 s later, state 0 and Activate on one frame: the client's watch
// reads the 0 a poll after the teleport and names the door's cell, which the server already saw
// left. It was dropped ('cell out of reach'), so the door kept state 10 filed for the character
// and the next replay ran the countdown again and pulled them back inside.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const DOOR = { __refnum: { index: 91, contentFile: 0 } };
const KEY = 'c:91:0';
type CellState = { cellKey: string; memberVars?: Record<string, Record<string, number>> };

test('finding 072: a member write naming the cell just left through a door is filed; a far cell still is not', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-secret-072' }, time: { scale: 0 }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const settle = () => new Promise((r) => setTimeout(r, 250));
  const player = await TestClient.connect(server.port);
  t.after(() => player.close());
  await player.joinAsNew('Nerevarine');
  await player.waitEvent('PlayerList');
  player.sendCellChange('2,4', 0, 0, 0);
  await player.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === '2,4');

  // At the door: activation, state 10 (read while still outside).
  player.sendEvent('MemberVarUpdate', { ref: DOOR as never, cellKey: '2,4', name: 'state', value: 10 });
  await settle();
  // The door's Activate: the player is inside; the watch's next poll reports state 0, door's cell.
  player.sendCellChange('cavern of the incarnate', 0, 0, 0);
  await player.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === 'cavern of the incarnate');
  player.sendEvent('MemberVarUpdate', { ref: DOOR as never, cellKey: '2,4', name: 'state', value: 0 });
  // A cell never stood in is still out of reach.
  player.sendEvent('MemberVarUpdate', { ref: DOOR as never, cellKey: '30,30', name: 'state', value: 7 });
  await settle();

  // Back out: the door's cell replays what was filed.
  player.inbox.events.length = 0;
  player.sendCellChange('2,4', 0, 0, 0);
  const st = (await player.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === '2,4')).value as CellState;
  assert.equal(st.memberVars?.[KEY]?.state, 0, `the door's last state is the one written as the player went through: ${JSON.stringify(st.memberVars)}`);
  player.inbox.events.length = 0;
  player.sendCellChange('30,30', 0, 0, 0);
  const far = (await player.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === '30,30')).value as CellState;
  assert.equal(far.memberVars?.[KEY], undefined, `a write naming a cell never stood in is not filed: ${JSON.stringify(far.memberVars)}`);
});
