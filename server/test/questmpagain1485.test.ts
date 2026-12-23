// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1485: HELPING WITH A BOSS YOU HAVE KILLED BEFORE. In the leader's world the boss is not there yet; the friend,
// who has done that quest, has the body on their page. The leader's quest brings the boss in, alive: told "shown" alone, the
// friend's page showed what it had, the body (objects.lua: only `revive` stands one up).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const BOSS = 83;
for (const how of ['they come while the boss is hidden', 'the friend was there first'] as const)
  test(`finding 1485: the boss a leader's quest brings in stands up for a friend who has killed them before (${how})`, async (t) => {
    const w = await questWorld(t, {}, { tables: { 'phase-refs.json': { [CELL]: { [`c:${BOSS}:0`]: { id: 'almalexia_warrior', ops: ['disable', 'enable'] } } } } });
    const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
    (doc.enabled ??= {})[K(BOSS)] = false;
    const ada = await w.join('Ada'), bo = await w.join('Bo'), cy = await w.join('Cy');
    w.server.phaseFacts.set(bo.charId, CELL, K(BOSS), { t: 'dead' });
    const of = (p: typeof ada) => w.server.roster.get(p.id)!;
    const party = (): void => {
      assert.equal(w.server.social.partyInvite(of(ada), of(bo).accountKey), 'ok');
      assert.equal(w.server.social.partyAccept(of(bo), of(ada).accountKey), 'ok');
      assert.equal(w.server.social.partyInvite(of(ada), of(cy).accountKey), 'ok');
      assert.equal(w.server.social.partyAccept(of(cy), of(ada).accountKey), 'ok');
    };
    if (how === 'the friend was there first') { party(); await settle(400); bo.c.sendCellChange('40,40', 4096, 4096, 0); await settle(300); bo.c.sendCellChange(CELL, 4096, 4096, 0); await settle(2500); } else party();
    await settle(500);
    const mark = [bo, cy].map((p) => p.c.inbox.events.length);
    ada.c.sendEvent('ObjectEnabled', { ref: R(BOSS), cellKey: CELL, enabled: true, script: '@dialogue:almalexia_warrior' });
    await settle(500);
    const last = [bo, cy].map((p, k) => p.c.inbox.events.slice(mark[k]).filter((e) => e.name === 'ObjectEnabled').map((e) => e.value as Body).at(-1));
    assert.deepEqual(last.map((v) => [v?.['enabled'], v?.['revive']]), [[true, true], [true, undefined]], 'the friend who killed them before, and one who never met them');
  });
