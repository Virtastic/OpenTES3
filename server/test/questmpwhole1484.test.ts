// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1484: ONE CHANGE, AND THE WHOLE ROOM FORGOT THE LEADER'S STORY. A friend stands in the leader's world, where
// somebody a quest brought in lies dead. A script of the friend's does something to that body: the server puts the friend's screen
// right again, with a picture of the whole room, for a body is told in no other way. That picture knew the leader's word on this one
// alone: whoever the leader's quests had hidden, moved or killed there stood in the room again for the friend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const [GONE, SET, BODY] = [80, 81, 83];

test('finding 1484: a friend\'s script at a body of the leader\'s world leaves the rest of the room as the leader has it', async (t) => {
  const w = await questWorld(t, {}, { tables: { 'phase-refs.json': { [CELL]: Object.fromEntries([GONE, SET, BODY].map((i) => [`c:${i}:0`, { id: `npc${i}`, ops: i === BODY ? ['disable', 'enable'] : ['disable'] }])) } } });
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  const f = w.server.phaseFacts;
  f.set(ada.charId, CELL, K(GONE), { t: 'disabled' });
  f.set(ada.charId, CELL, K(SET), { t: 'moved', cell: CELL, pos: [4400, 4300, 10], rot: [0, 0, 0] });
  f.set(ada.charId, CELL, K(BODY), { t: 'dead' });
  const of = (p: typeof ada) => w.server.roster.get(p.id)!;
  assert.equal(w.server.social.partyInvite(of(ada), of(bo).accountKey), 'ok');
  assert.equal(w.server.social.partyAccept(of(bo), of(ada).accountKey), 'ok');
  await settle(500);
  const from = bo.c.inbox.events.length;
  bo.c.sendEvent('ScriptEffect', { ref: R(BODY), cellKey: CELL, kind: 'additem', args: { item: 'letter1', count: 1 }, script: '@dialogue:npc83' });
  await settle(500);
  const told = bo.c.inbox.events.slice(from).filter((e) => e.name === 'CellSnapshotReplace').map((e) => e.value as Body);
  for (const b of told) {
    assert.deepEqual([b['disabled'], b['deaths']], [[K(GONE)], [K(BODY)]], 'hidden and dead');
    assert.equal((b['moved'] as Record<string, { x: number }>)[K(SET)]?.x, 4400, 'where the leader\'s quest set them down');
  }
  assert.deepEqual(evs(bo.c, 'ObjectEnabled').filter((v) => v['enabled'] === true && JSON.stringify(v['ref']) === JSON.stringify(R(GONE))), []);
  assert.ok(told.length > 0, 'the case is met: a picture of the whole room was sent');
});
