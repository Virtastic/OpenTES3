// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 767: A QUICK RECONNECT PUT A CHARACTER IN EVERYBODY'S WORLD. Their quests' world was
// asked for while they were away and their record was not loaded: "nothing of their own" was remembered
// and still said so once they were back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, questWorld, settle, type Body } from './questmpworld';

test('who drops out while somebody walks with them and is back at once still has their own world', async (t) => {
  const w = await questWorld(t, { 80: 'npc80', 81: 'npc81' }, { tables: { 'actor-homes.json': { [CELL]: { [K(80)]: 1, [K(81)]: 1 } } },
    config: { limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 10_000 } } });
  const key = (id: string): string | undefined => w.server.world.playerPhaseKey?.(id, CELL);
  let bo = await w.join('Bo');
  const ada = await w.join('Ada');
  bo.c.sendEvent('ObjectEnabled', { ref: R(81), cellKey: CELL, enabled: false, script: '@dialogue:npc80' });
  bo.c.sendEvent('DialogueLock', { ref: R(80), cellKey: CELL, want: true });
  await settle(100);
  bo.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(80), follow: bo.id });
  await settle(200);
  const before = key(bo.charId);
  assert.notEqual(before, undefined, 'a world of their own to begin with');
  // The server looks at everybody every 2 s: three quick reconnects, so that at least one falls between two looks.
  for (let i = 0; i < 3; i++) {
    bo.c.close();
    await settle(200);
    ada.c.sendEvent('ObjectEnabled', { ref: R(81), cellKey: CELL, enabled: i % 2 === 1, script: '@dialogue:npc80' }); // a stranger's quest step
    await settle(100);
    bo = await w.join('Bo', true);
    await settle(150);
    assert.equal(key(bo.charId), before, `reconnect ${i + 1}: their own world`);
  }
  await w.reread();
  const row = ((w.peerState()!['variants'] as Body[] | undefined) ?? []).find((v) => v['ref'] === K(80) && v['phase'] === before);
  assert.ok(row, 'the one who walks with them stands in that world');
});
