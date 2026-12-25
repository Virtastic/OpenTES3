// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 773: A FRIEND JOINS THE PARTY WHERE THE LEADER'S QUEST HAS PUT SOMEBODY. The leader's quest brought an
// NPC to this cell from another one (Bolvyn Venim to the Arena Pit, Brallion to Fara's). Whoever joins the leader while
// they stand here, or leaves them, is told only of the NPCs whose home they can see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { K, R, evs, questWorld, settle, type Body } from './questmpworld';

const HOME = '17,4', ROOM = 'fara\'s hole in the wall', NPC = 80;
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

async function room(t: test.TestContext) {
  const w = await questWorld(t, { [NPC]: 'brallion' }, { cell: ROOM });
  const a = await w.join('Ada'), b = await w.join('Bo'), c = await w.join('Cy');
  w.server.phaseFacts.set(a.charId, HOME, K(NPC), { t: 'moved', cell: ROOM, pos: [80, 100, 140], rot: [0, 0, 1] });
  await settle(300);
  for (const p of [a, b, c]) p.c.inbox.events.length = 0;
  return { w, a, b, c };
}
/** What the live events make of the NPC on a screen that showed nobody. */
const shown = (p: Who): Body | undefined => {
  let at: Body | undefined;
  for (const e of p.c.inbox.events) {
    const v = e.value as Body;
    if (e.name === 'ObjectRelocate' && v['refKey'] === K(NPC)) at = v['home'] === true ? undefined : v;
    if (e.name === 'CellSnapshotReplace') at = (v['foreign'] as Record<string, Body> | undefined)?.[K(NPC)] ?? undefined;
    if (e.name === 'ObjectEnabled' && JSON.stringify(v['ref']) === JSON.stringify(R(NPC)) && v['enabled'] === false) at = undefined;
  }
  return at;
};

test('finding 773: who joins the leader here sees whom the leader\'s quest brought here, and nobody when they leave', async (t) => {
  const { w, a, b, c } = await room(t);
  await w.party(a, b);
  await settle(300);
  const at = shown(b);
  assert.ok(at, 'he does not stand in the room for the friend');
  assert.deepEqual([at['x'], at['y'], at['z'], at['rotZ'], at['from']], [80, 100, 140, 1, HOME]);
  assert.equal(shown(c), undefined, 'a stranger sees nobody');
  w.server.social.partyLeave(w.server.roster.get(b.id)!.accountKey);
  await settle(400);
  assert.equal(shown(b), undefined, 'he still stands there for who has left');
  assert.equal(evs(b.c, 'ObjectRelocate').at(-1)?.['cellKey'], HOME, 'their game takes him home again, where he stands for them');
});

test('finding 773: beside his home: he goes with the leader\'s story, and is back in his place when they part', async (t) => {
  const { w, a, b } = await room(t);
  a.c.sendCellChange(HOME, 100, 100, 0);
  b.c.sendCellChange(HOME, 100, 100, 0);
  await b.c.waitUntil(() => w.server.roster.get(b.id)?.cellKey === HOME, 'outside');
  await settle(300);
  b.c.inbox.events.length = 0;
  await w.party(a, b);
  await settle(300);
  assert.equal(shown(b)?.['cellKey'], ROOM, 'he is in the room now, not switched off');
  assert.equal(evs(b.c, 'ObjectEnabled').length, 0);
  w.server.social.partyLeave(w.server.roster.get(b.id)!.accountKey);
  await settle(400);
  const last = evs(b.c, 'ObjectRelocate').at(-1)!;
  assert.deepEqual([last['cellKey'], last['home']], [HOME, true]);
});

test('finding 773: dead in their own story: gone from the room when they part', async (t) => {
  const { w, a, b } = await room(t);
  w.server.phaseFacts.set(b.charId, HOME, K(NPC), { t: 'dead' });
  await w.party(a, b);
  await settle(300);
  assert.equal(shown(b)?.['cellKey'], ROOM);
  w.server.social.partyLeave(w.server.roster.get(b.id)!.accountKey);
  await settle(400);
  assert.equal(shown(b), undefined);
  assert.equal(evs(b.c, 'ObjectRelocate').some((v) => v['home'] === true), false);
});
