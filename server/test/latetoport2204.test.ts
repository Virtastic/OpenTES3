// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2204: the leader takes the guild guide while the friend's page still loads the hall. The friend was never asked to follow.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { eventsOf, groupWorld, settle, until, type Friend, type GroupWorld } from './partygroup';

const HALL = 'balmora, guild of mages', FAR = 'vivec, guild of mages', STREET = '-3,-2';
const cards = (f: Friend) => eventsOf(f.c, 'PartyFollowPrompt');
const says = (f: Friend) => f.c.sendEvent('UiBusy', { busy: true, kind: 'loading' });
async function street(t: TestContext): Promise<{ w: GroupWorld; a: Friend; b: Friend; c: Friend }> {
  const w = await groupWorld(t);
  const [a, b, c] = [await w.join('Avis'), await w.join('Brannoc'), await w.join('Cael')];
  w.party(a, b);
  for (const f of [a, b, c]) { w.server.playerStore.update(f.charId, (d) => { d.inventory = [{ id: 'gold_001', n: 50 }]; }); await w.walk(f, STREET); }
  return { w, a, b, c };
}
const guide = async (w: GroupWorld, a: Friend) => { await w.walk(a, HALL); await w.walk(a, FAR); a.c.sendEvent('PartyTravel', { state: HALL, value: 14, hours: 0 }); await settle(300); };

for (const late of [300, 1_000, 3_000]) test(`2204: the hall is loaded ${late} ms after the leader took the guide: the card comes then, once, and the ride goes where the leader went`, async (t) => {
  const { w, a, b, c } = await street(t);
  says(b); says(c);
  await guide(w, a);
  await settle(late);
  assert.equal(cards(b).length, 0);
  await w.walk(b, HALL); await w.walk(c, HALL);
  await until(() => cards(b).length === 1, 'the card', 3_000);
  assert.deepEqual([cards(b)[0]!['fare'], cards(b)[0]!['leaderName']], [14, 'Avis']);
  assert.equal(cards(c).length, 0, 'a stranger is asked nothing');
  assert.equal(w.server.social.partyFollow(b.me, a.me.accountKey), 'ok');
  await until(() => eventsOf(b.c, 'PartyFollowGo').length === 1, 'they go');
  assert.equal(eventsOf(b.c, 'PartyFollowGo')[0]!['cellKey'], FAR);
  await w.walk(b, FAR); await w.walk(b, HALL); await settle();
  assert.equal(cards(b).length, 1, 'once');
});

test('2204: who leaves the party on the way, or never comes to the hall, is asked nothing', async (t) => {
  const { w, a, b } = await street(t);
  await guide(w, a);
  await w.walk(b, 'balmora, a shop'); await settle();
  assert.equal(cards(b).length, 0);
  w.server.social.partyLeave(b.me.accountKey);
  await w.walk(b, STREET); await w.walk(b, HALL); await settle(300);
  assert.equal(cards(b).length, 0);
});
