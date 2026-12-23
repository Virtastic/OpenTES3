// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1777: YOUR FRIEND'S ASSASSIN SERVES FOR YOURS AFTER YOU HAVE PARTED. One assassin does for a party whose scripts ask
// within five seconds. The friend's came, you left the party (he stays with the friend) and your own script asked: nobody was sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, evs, questWorld, settle } from './questmpworld';

test('finding 1777: one assassin does for a party, and only for a party', async (t) => {
  const w = await questWorld(t, {});
  const bo = await w.join('Bo'), ada = await w.join('Ada');
  await w.party(bo, ada);
  await settle(300);
  const sent = (p: typeof bo): number => evs(w.peer, 'QuestSpawn').filter((v) => v['forId'] === p.id).length;
  const ask = async (p: typeof bo): Promise<void> => {
    p.c.sendEvent('ObjectSpawnRequest', { recordId: 'db_assassin1', cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, actor: true, tempId: 1 });
    await settle(200);
  };
  await ask(ada);
  await ask(bo);
  assert.deepEqual([sent(ada), sent(bo)], [1, 0], 'one for the two of them');
  w.server.social.partyLeave(w.server.roster.get(bo.id)!.accountKey);
  await settle(200);
  await ask(bo);
  assert.equal(sent(bo), 1, 'whoever left the party gets their own');
});
