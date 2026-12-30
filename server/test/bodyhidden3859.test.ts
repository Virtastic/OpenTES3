// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 3859: THE BODY OF SOMEBODY WHO IS NOT THERE. You killed a quest's boss and stand beside the body; you join a
// friend in whose world the boss is still hidden. "Dead" and "hidden" both read as "not shown", so the page was told nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { factDelta } from '../src/phase/facts';
import { CELL, K, R, questWorld, settle, type Body } from './questmpworld';

const HIDE = [{ name: 'ObjectEnabled', enabled: false }];
test('finding 3859: from dead to hidden the body is taken from the screen, and only then', () => {
  const base = { dead: false };
  assert.deepEqual(factDelta(CELL, base, { t: 'dead' }, { t: 'disabled' }).events, HIDE, 'the leader has them hidden by a fact');
  assert.deepEqual(factDelta(CELL, { dead: false, enabled: false }, { t: 'dead' }, undefined).events, HIDE, 'the world has them hidden');
  assert.deepEqual(factDelta(CELL, base, { t: 'dead' }, { t: 'dead' }).events, [], 'dead in both: nothing to say');
  assert.deepEqual(factDelta(CELL, base, { t: 'forked', id: 'f' } as never, { t: 'dead' }).events, [], 'who has just died stays lying (OT3-269)');
  assert.deepEqual(factDelta(CELL, base, { t: 'dead' }, { t: 'enabled' }).events, [{ name: 'ObjectEnabled', enabled: true, revive: true }], 'alive there: stood up');
  assert.deepEqual(factDelta(CELL, base, { t: 'disabled' }, { t: 'disabled' }).events, [], 'hidden in both');
});

const BOSS = 83;
test("finding 3859: the body goes from the friend's screen when they join a leader who has the boss hidden", async (t) => {
  const w = await questWorld(t, {}, { tables: { 'phase-refs.json': { [CELL]: { [`c:${BOSS}:0`]: { id: 'almalexia_warrior', ops: ['disable', 'enable'] } } } } });
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  w.server.phaseFacts.set(ada.charId, CELL, K(BOSS), { t: 'disabled' });
  w.server.phaseFacts.set(bo.charId, CELL, K(BOSS), { t: 'dead' });
  await settle(300);
  const of = (p: typeof ada) => w.server.roster.get(p.id)!;
  const mark = bo.c.inbox.events.length;
  assert.equal(w.server.social.partyInvite(of(ada), of(bo).accountKey), 'ok');
  assert.equal(w.server.social.partyAccept(of(bo), of(ada).accountKey), 'ok');
  await settle(1_000);
  const said = bo.c.inbox.events.slice(mark).filter((e) => e.name === 'ObjectEnabled').map((e) => (e.value as Body)['enabled']);
  assert.deepEqual(said, [false], 'Bo sees the world of Ada, where the boss is not there yet');
  const back = bo.c.inbox.events.length;
  ada.c.sendEvent('ObjectEnabled', { ref: R(BOSS), cellKey: CELL, enabled: true, script: '@dialogue:almalexia_warrior' });
  await settle(500);
  const up = bo.c.inbox.events.slice(back).filter((e) => e.name === 'ObjectEnabled').map((e) => e.value as Body).at(-1);
  assert.deepEqual([up?.['enabled'], up?.['revive']], [true, true], 'and stands up alive when the quest of Ada brings the boss in (1485)');
});
