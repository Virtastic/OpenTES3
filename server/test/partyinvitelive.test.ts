// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1100: a party invite the friend did not see in time (a dialogue, a shop, away from the keys) ends after
// two minutes. Their client was never told: the dead card stayed, and the next invite was not said.
import { unwire } from './helpers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Social } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import type { Player, Roster } from '../src/core/players';

const MIN = 60_000;
type Body = Record<string, unknown>;
function world() {
  const store = new SocialStore(':memory:'), players = new Map<string, Player>(), clock = { now: 1_700_000_000_000 };
  const got: { to: string; name: string; body: Body }[] = [];
  const add = (acct: string, inChargen = false): Player => {
    const p = { id: players.size + 1, name: acct, accountKey: acct, inWorld: true, cellKey: '0,0', inChargen,
      peer: { sendEvent: (name: string, b: Body) => void got.push({ to: acct, name, body: unwire(social, b) }) } } as unknown as Player;
    players.set(acct, p);
    return p;
  };
  const roster = { activeForAccount: (a: string) => players.get(a), inWorld: () => [...players.values()], findByName: (n: string) => players.get(n) } as unknown as Roster;
  const social = new Social({ store, roster, displayName: (a) => a, resolveName: (n) => (players.has(n) ? n : undefined), now: () => clock.now, journalOf: () => ({}) });
  /** The party invites the newest snapshot sent to `to` lists, as account names. */
  const listed = (to: string): string[] | undefined => {
    const snap = got.filter((e) => e.to === to && e.name === 'FriendList').at(-1);
    return (snap?.body.partyInvites as { acct: string }[] | undefined)?.map((i) => i.acct);
  };
  const told = (to: string) => got.filter((e) => e.to === to && e.name === 'PartyInviteReceived').map((e) => ({ from: e.body.fromAcct, fresh: e.body.fresh }));
  return { store, social, add, clock, got, listed, told, beat: () => social.refreshPresenceViews(), stop: () => { social.stop(); store.close(); } };
}

test('1100: the snapshot lists the party invites that stand, and drops one that ran out', () => {
  const w = world(), a = w.add('a'); w.add('b');
  assert.equal(w.social.partyInvite(a, 'b'), 'ok');
  w.beat();
  assert.deepEqual(w.listed('b'), ['a']);
  assert.deepEqual(w.listed('a'), [], 'the one who sent it has none');
  w.clock.now += 3 * MIN;
  w.beat();
  assert.deepEqual(w.listed('b'), [], 'the card of an invite that ended goes');
  w.stop();
});

test('1100: an invite sent again after the first ran out is marked as new; the same one is not', () => {
  const w = world(), a = w.add('a'), b = w.add('b');
  w.social.partyInvite(a, 'b');
  w.clock.now += 3 * MIN; // no heartbeat in between: the client still holds the first card
  assert.equal(w.social.partyInvite(a, 'b'), 'ok');
  assert.deepEqual(w.told('b'), [{ from: 'a', fresh: true }, { from: 'a', fresh: true }]);
  w.clock.now += MIN;
  w.social.partyInvite(a, 'b'); // pressed again while it stands
  assert.equal(w.told('b').at(-1)!.fresh, undefined, 'one that still stands is not said twice');
  assert.equal(w.social.partyAccept(b, 'a'), 'ok');
  w.stop();
});

test('1100: a creating, partied or blocking player is listed none', () => {
  const w = world(), a = w.add('a'), b = w.add('b', true), c = w.add('c'), d = w.add('d');
  w.social.partyInvite(a, 'b'); w.beat();
  assert.deepEqual(w.listed('b'), [], 'finding 589: nothing is said before the character exists');
  b.inChargen = false; w.social.onCreationDone(b); w.beat();
  assert.deepEqual(w.listed('b'), ['a']);
  w.social.partyInvite(c, 'b'); w.social.block(b, 'c'); w.beat();
  assert.deepEqual(w.listed('b'), ['a'], 'a blocked sender is not listed');
  w.social.partyInvite(d, 'b'); w.social.partyAccept(b, 'a'); w.beat();
  assert.deepEqual(w.listed('b'), [], 'in a party the others are moot');
  w.stop();
});

test('1100: Accept on an invite that ran out takes the card away at once', () => {
  const w = world(), a = w.add('a'), b = w.add('b');
  w.social.partyInvite(a, 'b'); w.beat();
  w.clock.now += 3 * MIN;
  w.social.handleEvent(b, 'PartyAccept', { acct: w.social.wireId('a') } as never);
  assert.deepEqual(w.listed('b'), []);
  w.stop();
});

// Finding 1101: "Nobody" is kept by the server and keeps every friend's invite out. After a login the panel said "Friends".
test('1101: the snapshot carries the visibility and availability this player chose, in any session', () => {
  const w = world(), a = w.add('a');
  const mine = () => { const b = w.got.filter((e) => e.to === 'a' && e.name === 'FriendList').at(-1)!.body; return [b.presence, b.availability]; };
  w.social.onJoin(a);
  assert.deepEqual(mine(), ['friends', 'online'], 'the defaults, said and not assumed');
  assert.equal(w.social.setPresenceMode(a, 'private'), 'ok');
  assert.equal(w.social.setAvailability(a, 'offline'), 'ok');
  w.social.onLeave(a); w.social.onJoin(a); // a reload
  assert.deepEqual(mine(), ['private', 'offline']);
  w.stop();
});
