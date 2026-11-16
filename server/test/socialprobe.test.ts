// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-583: a social request must not be a probe. partyInvite answered blocked / private /
// not_online / in_party ahead of the stranger gate and requestFriend answered blocked / private,
// so anyone could learn, for any handle, whether that player had blocked them, their privacy
// mode and their party. Every refusal the sender has no right to read is now the same answer
// as the innocent case it hides behind.

import { unwire } from './helpers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Social } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import type { Player, Roster } from '../src/core/players';

function world() {
  const store = new SocialStore(':memory:');
  const players = new Map<string, Player>();
  const add = (acct: string): Player => {
    const p = {
      id: players.size + 1, name: acct, accountKey: acct, inWorld: true, cellKey: '0,0',
      peer: { sendEvent: (_n: string, b: Record<string, unknown>) => void unwire(social, b) },
    } as unknown as Player;
    players.set(acct, p);
    return p;
  };
  const roster = {
    activeForAccount: (a: string) => players.get(a),
    inWorld: () => [...players.values()].filter((p) => p.inWorld),
    findByName: (n: string) => players.get(n),
  } as unknown as Roster;
  const social = new Social({
    store, roster,
    displayName: (a) => a,
    resolveName: (n) => (players.has(n) ? n : undefined),
    now: () => 1_700_000_000_000,
    journalOf: () => ({}),
  });
  return { store, social, add, stop: () => { social.stop(); store.close(); } };
}

test('OT3-583: a party invite cannot tell a block, private mode or a party from offline', () => {
  const w = world();
  const prober = w.add('prober');
  const blocker = w.add('blocker'); const hermit = w.add('hermit'); const partied = w.add('partied');
  const friend = w.add('friend');
  assert.equal(w.social.block(blocker, 'prober'), 'ok');
  assert.equal(w.social.setPresenceMode(hermit, 'private'), 'ok');
  // `partied` is in a party AND has blocked the prober: the block must not leak as in_party either.
  assert.equal(w.social.partyInvite(friend, 'partied'), 'ok');
  assert.equal(w.social.partyAccept(partied, 'friend'), 'ok');
  assert.equal(w.social.block(partied, 'prober'), 'ok');
  // The prober blocking someone is not announced back to the prober as "blocked" either.
  const answers = ['blocker', 'hermit', 'partied'].map((t) => w.social.partyInvite(prober, t));
  assert.deepEqual(answers, ['not_online', 'not_online', 'not_online']);
  w.stop();
});

test('OT3-583: a friend request to a blocker or a private player answers as an unknown name', () => {
  const w = world();
  const prober = w.add('prober');
  const blocker = w.add('blocker'); const hermit = w.add('hermit');
  assert.equal(w.social.block(blocker, 'prober'), 'ok');
  assert.equal(w.social.setPresenceMode(hermit, 'private'), 'ok');
  const unknown = w.social.requestFriend(prober, 'nobody-here');
  assert.equal(unknown, 'no_such_player');
  assert.equal(w.social.requestFriend(prober, 'blocker'), unknown);
  assert.equal(w.social.requestFriend(prober, 'hermit'), unknown);
  // And nothing was stored or delivered for either.
  assert.equal(w.store.hasRequest('prober', 'blocker', 1_700_000_000_000), false);
  assert.equal(w.store.hasRequest('prober', 'hermit', 1_700_000_000_000), false);
  // A world invite to a blocker is just "not friends", as for any stranger.
  w.add('stranger');
  assert.equal(w.social.invite(prober, 'blocker'), w.social.invite(prober, 'stranger'));
  w.stop();
});

test('OT3-583: honest invites and requests still go through', () => {
  const w = world();
  const a = w.add('a'); w.add('b');
  assert.equal(w.social.partyInvite(a, 'b'), 'ok');
  assert.equal(w.social.requestFriend(a, 'b'), 'sent');
  w.stop();
});
