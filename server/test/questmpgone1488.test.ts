// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1488: A FRIEND'S ASSASSIN STAYS ON YOUR SCREEN. You come into the cell where a script has sent somebody after the
// leader of your party: the picture of the cell shows them. You leave the party a moment later. The server keeps a list of what it
// has shown you of others, to take it away when you part, and the picture was not on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, evs, questWorld, settle, type Body } from './questmpworld';

test('finding 1488: you come in, see the assassin sent for your friend, and leave the party at once: the assassin is gone from your screen', async (t) => {
  const w = await questWorld(t, {});
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  await w.party(ada, bo);
  const at = { recordId: 'db_assassin1', cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, actor: true };
  ada.c.sendEvent('ObjectSpawnRequest', { ...at, tempId: 1 });
  await w.peer.waitUntil(() => evs(w.peer, 'QuestSpawn').some((v) => v['forId'] === ada.id), 'the ask');
  w.peer.sendEvent('ObjectSpawnRequest', { ...at, tempId: 1001, forId: ada.id });
  const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 1001)).value as { netId: number }).netId;
  /** Whether the assassin stands on this player's screen, by the events in order. */
  const shows = (p: typeof bo): boolean => {
    let on = false;
    for (const { name, value } of p.c.inbox.events) {
      const v = value as Body;
      if (name === 'ObjectPlace' && v['netId'] === net) on = true;
      if (name === 'ObjectDelete' && v['net'] === net) on = false;
      if (name === 'WorldCellState' && v['cellKey'] === CELL) on = ((v['placed'] as Body[] | undefined) ?? []).some((o) => o['netId'] === net);
    }
    return on;
  };
  await settle(400);
  bo.c.sendCellChange('40,40', 4096, 4096, 0);
  await settle(2_500); // the server's pass takes note that Bo has left the cell
  const from = bo.c.inbox.events.length;
  bo.c.sendCellChange(CELL, 4096, 4096, 0);
  await bo.c.waitUntil(() => bo.c.inbox.events.slice(from).some((e) => e.name === 'WorldCellState' && (e.value as Body)['cellKey'] === CELL), 'the cell');
  assert.equal(shows(bo), true, 'the case is met: the picture of the cell shows the assassin');
  w.server.social.partyLeave(w.server.roster.get(bo.id)!.accountKey);
  await settle(2_500);
  assert.equal(shows(bo), false, 'who parted sees no assassin of their friend\'s');
  assert.equal(shows(ada), true, 'the friend does');
});
