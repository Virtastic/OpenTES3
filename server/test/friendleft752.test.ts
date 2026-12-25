// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 752: a friend who has just left is not online. The rows every world shares are read at most
// once a second; whoever logged in within that second was told the friend was there, until the next beat (10 s).
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { groupWorld, settle, until, type Body, type Friend } from './partygroup';

test('finding 752: who logs in just after a friend left is told the friend is away', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  a.c.sendEvent('FriendRequest', { name: 'Brannoc' });
  await settle(200);
  b.c.sendEvent('FriendAccept', { acct: a.me.accountKey });
  const social = w.server.social;
  await until(() => social.friendList(b.me.accountKey).length === 1, 'they are friends');
  const gone = async (f: Friend) => { f.c.close(); await until(() => w.server.roster.get(f.id) === undefined, `${f.name} left`); };
  await gone(b);
  await settle(1100);
  assert.equal(social.friendList(a.me.accountKey)[0]?.online, false, 'Avis sees Brannoc gone (and the server has read the rows with Avis in them)');
  await gone(a);

  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting('Brannoc');
  const list = (await c.waitEvent('FriendList')).value as { friends: Body[] };
  assert.deepEqual(list.friends.map((f) => [f['name'], f['online'], f['cellKey']]), [['Avis', false, undefined]]);
  const party = (await c.waitEvent('PartyState')).value as { members: Body[] };
  assert.deepEqual(party.members.map((m) => [m['name'], m['online']]).sort(), [['Avis', false], ['Brannoc', true]]);
});
