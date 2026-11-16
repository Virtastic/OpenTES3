// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-632: a party invite to someone playing in ANOTHER process (another layer of a crowded
// world, s540) reaches them on that process's presence heartbeat. Before, partyInvite pushed
// PartyInviteReceived through the local roster only and answered the leader 'ok': the invitee
// in the other layer never saw it until they reconnected, so friends split over two layers of a
// town could not party up (and the party is what moves a player into the leader's layer).
// Two Social instances over one SocialStore stand for two layer processes over the shared dir.

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Social } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import type { Player, Roster } from '../src/core/players';

interface Sent { name: string; body: Record<string, unknown> }

function layers() {
  const store = new SocialStore(':memory:');
  const clock = 1_700_000_000_000;
  const wireSecret = randomBytes(32); // loadWireSecret(sharedDir): one secret for every layer
  const names = new Map<string, string>();
  const sent = new Map<string, Sent[]>();
  const make = (worldId: string) => {
    const players = new Map<string, Player>();
    const roster = {
      activeForAccount: (acct: string) => players.get(acct),
      findByName: (name: string) => [...players.values()].find((p) => p.name.toLowerCase() === name.toLowerCase()),
      inWorld: () => [...players.values()],
    } as unknown as Roster;
    const social = new Social({
      store, roster, worldId, wireSecret,
      displayName: (acct) => names.get(acct),
      resolveName: (n) => [...names].find(([, v]) => v.toLowerCase() === n.toLowerCase())?.[0],
      now: () => clock,
    });
    const add = (acct: string, name: string): Player => {
      names.set(acct, name);
      const box: Sent[] = [];
      sent.set(acct, box);
      const p = {
        id: players.size + 1, name, accountKey: acct, inWorld: true, cellKey: '0,0', pose: { x: 1, y: 2, z: 3 },
        peer: { sendEvent: (n: string, b: Record<string, unknown>) => void box.push({ name: n, body: b }) },
      } as unknown as Player;
      players.set(acct, p);
      store.setPresence(acct, worldId, name, '0,0', false, clock);
      return p;
    };
    return { social, add };
  };
  const l0 = make('vvardenfell'), l1 = make('vvardenfell-l1');
  return {
    store, l0, l1,
    invites: (acct: string) => (sent.get(acct) ?? []).filter((e) => e.name === 'PartyInviteReceived'),
    close: () => { l0.social.stop(); l1.social.stop(); store.close(); },
  };
}

test('a party invite reaches a friend in another layer on that layer\'s heartbeat, once', () => {
  const w = layers();
  const ada = w.l0.add('ada', 'Ada');
  const bob = w.l1.add('bob', 'Bob');
  w.store.addFriend('ada', 'bob', 0);

  assert.equal(w.l0.social.partyInvite(ada, 'bob'), 'ok');
  assert.equal(w.invites('bob').length, 0, 'Bob is not in layer 0: nothing could be pushed there');

  w.l1.social.refreshPresenceViews(); // layer 1's heartbeat
  const got = w.invites('bob');
  assert.equal(got.length, 1, 'the heartbeat in Bob\'s layer pushes the pending invite');
  assert.equal(w.l1.social.acctIn(String(got[0]!.body['fromAcct'])), 'ada', 'naming the inviter by a wire id layer 1 can map back');
  assert.equal(got[0]!.body['fromName'], 'Ada');
  assert.equal(got[0]!.body['fromAcct'], w.l0.social.wireId('ada'), 'the same wire id in both layers');

  w.l1.social.refreshPresenceViews();
  assert.equal(w.invites('bob').length, 1, 'a second heartbeat does not push it again');

  // Bob accepts in his own layer: the invite row is shared, so the accept finds it.
  assert.equal(w.l1.social.partyAccept(bob, 'ada'), 'ok');
  assert.deepEqual([...w.store.partyOf('bob')!.members].sort(), ['ada', 'bob']);
  w.close();
});

test('a declined invite sent again is pushed again; a blocked inviter\'s is never pushed', () => {
  const w = layers();
  const ada = w.l0.add('ada', 'Ada');
  const bob = w.l1.add('bob', 'Bob');
  w.l0.add('cyd', 'Cyd');
  w.store.addFriend('ada', 'bob', 0);

  assert.equal(w.l0.social.partyInvite(ada, 'bob'), 'ok');
  w.l1.social.refreshPresenceViews();
  assert.equal(w.invites('bob').length, 1);
  w.store.removePartyInvite('ada', 'bob'); // declined
  w.l1.social.refreshPresenceViews();
  w.store.addPartyInvite('ada', 'bob', 1_700_000_000_000, 60_000); // invited again
  w.l1.social.refreshPresenceViews();
  assert.equal(w.invites('bob').length, 2, 'a new invite after a decline is a new notice');

  w.store.addPartyInvite('cyd', 'bob', 1_700_000_000_000, 60_000);
  w.l1.social.block(bob, 'Cyd');
  w.l1.social.refreshPresenceViews();
  assert.ok(w.invites('bob').every((e) => w.l1.social.acctIn(String(e.body['fromAcct'])) !== 'cyd'),
    'a block silences the invite');
  w.close();
});

test('a same-layer invite is pushed at once and not repeated by the heartbeat', () => {
  const w = layers();
  const ada = w.l0.add('ada', 'Ada');
  w.l0.add('bob', 'Bob');
  w.store.addFriend('ada', 'bob', 0);
  assert.equal(w.l0.social.partyInvite(ada, 'bob'), 'ok');
  assert.equal(w.invites('bob').length, 1);
  w.l0.social.refreshPresenceViews();
  assert.equal(w.invites('bob').length, 1);
  w.close();
});
