// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 767: A QUICK RECONNECT PUT A CHARACTER IN EVERYBODY'S WORLD. Their quests' world was
// asked for while they were away and their record was not loaded: "nothing of their own" was remembered
// and still said so once they were back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, questWorld, settle, type Body } from './questmpworld';
import { MovedIndex } from '../src/phase/relocate';
import type { CellFacts } from '../src/phase/facts';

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
  assert.notEqual(key(bo.charId), undefined, 'a world of their own to begin with');
  // The server looks at everybody every 2 s: three quick reconnects, so that at least one falls between two looks.
  for (let i = 0; i < 3; i++) {
    bo.c.close();
    await settle(200);
    ada.c.sendEvent('ObjectEnabled', { ref: R(81), cellKey: CELL, enabled: i % 2 === 1, script: '@dialogue:npc80' }); // a stranger's quest step
    await settle(100);
    bo = await w.join('Bo', true);
    await settle(150);
    assert.notEqual(key(bo.charId), undefined, `reconnect ${i + 1}: their own world`);
  }
  // When the server's look fell into the gap, the walk goes on at the next one, under a new name (finding 741).
  const walks = async (): Promise<boolean> => {
    await w.reread();
    return ((w.peerState()!['variants'] as Body[] | undefined) ?? []).some((v) => v['ref'] === K(80) && v['phase'] === key(bo.charId) && v['follow'] === bo.id);
  };
  let ok = false;
  for (let n = 0; n < 12 && !(ok = await walks()); n++) await settle(200);
  assert.ok(ok, 'the one who walks with them follows them in that world');
});

test('whoever asks for their world while they are away changes nothing for when they are back', async (t) => {
  const w = await questWorld(t, { 80: 'npc80' }, { tables: { 'actor-homes.json': { [CELL]: { [K(80)]: 1 } } },
    config: { limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 10_000 } } });
  const key = (id: string): string | undefined => w.server.world.playerPhaseKey?.(id, CELL);
  let bo = await w.join('Bo');
  bo.c.sendEvent('ObjectEnabled', { ref: R(80), cellKey: CELL, enabled: false, script: '@dialogue:npc80' });
  await settle(300);
  const before = key(bo.charId);
  assert.notEqual(before, undefined);
  for (let i = 0; i < 3; i++) {
    bo.c.close();
    await settle(200);
    // A write that lands while they leave keeps it in memory a little longer.
    for (let n = 0; n < 50 && w.server.playerStore.getCached(bo.charId); n++) { await w.server.playerStore.releaseCached(bo.charId); await settle(20); }
    assert.equal(w.server.playerStore.getCached(bo.charId), undefined, 'their record is put away');
    // What was remembered while they were here goes at the server's next look (2 s); the question after that is the one.
    for (let n = 0; n < 150 && key(bo.charId) !== undefined; n++) await settle(20);
    assert.equal(key(bo.charId), undefined, 'asked without their record');
    bo = await w.join('Bo', true);
    assert.equal(key(bo.charId), before, `reconnect ${i + 1}: their own world`);
  }
});

test('what stands where for them is not remembered without their record either', () => {
  let facts: Record<string, CellFacts> | undefined;
  const index = new MovedIndex(() => facts);
  assert.equal(index.into('bo', CELL), undefined);
  facts = { '5,5': { [K(80)]: { t: 'moved', cell: CELL, pos: [1, 2, 3], rot: [0, 0, 0] } } };
  assert.equal(index.into('bo', CELL)?.[0]?.refKey, K(80), 'the one their quest sent here');
});
