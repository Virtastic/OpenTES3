// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 461: a friend's "Follow" on the leader's strider, boat or guide trip was refused while the
// leader talked to somebody at the far end, and any refusal used the offer up: the friend was left behind.

import { unwire } from './helpers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOLLOW_TTL_MS, RIDE_KEPT_MS, RIDE_LOOK_MS, Social } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import type { Player, Roster } from '../src/core/players';

const HOME = '-2,-9', FAR = '2,-7';

function trip(summon: { enabled: boolean } = { enabled: false }) {
  const store = new SocialStore(':memory:');
  const players = new Map<string, Player>();
  const offline = new Set<string>();
  const talking = new Set<string>(), fighting = new Set<string>();
  const sent: { to: string; name: string; body: Record<string, unknown> }[] = [];
  const clock = { now: 1_700_000_000_000 };
  const purse = { gold: 1000 };
  const add = (acct: string): Player => {
    const p = {
      id: players.size + 1, charId: `c-${acct}`, name: acct, accountKey: acct, inWorld: true, cellKey: HOME, pose: { x: 0, y: 0, z: 0 },
      peer: { sendEvent: (name: string, b: Record<string, unknown>) => { sent.push({ to: acct, name, body: unwire(social, b) as Record<string, unknown> }); } },
    } as unknown as Player;
    players.set(acct, p);
    return p;
  };
  const roster = {
    activeForAccount: (a: string) => (offline.has(a) ? undefined : players.get(a)),
    inWorld: () => [...players.values()].filter((p) => !offline.has(p.accountKey)),
    findByName: (n: string) => players.get(n),
  } as unknown as Roster;
  const social = new Social({
    store, roster, displayName: (a) => a, resolveName: (n) => (players.has(n) ? n : undefined),
    now: () => clock.now,
    summon: { enabled: summon.enabled, fareGold: 0, cooldownMs: 0, denyCells: [] },
    talking: (p) => talking.has(p.accountKey), inCombat: (p) => fighting.has(p.accountKey),
    chargeGold: (_p, n) => (purse.gold >= n ? ((purse.gold -= n), true) : false),
  });
  const lead = add('lead'), friend = add('friend');
  social.partyInvite(lead, 'friend');
  assert.equal(social.partyAccept(friend, 'lead'), 'ok');
  Object.assign(lead, { prevCellKey: HOME, cellKey: FAR, cellChangedAt: clock.now, pose: { x: 10, y: 20, z: 30 } });
  social.partyTravel(lead, HOME, 14);
  const go = () => sent.filter((e) => e.to === 'friend' && e.name === 'PartyFollowGo').map((e) => e.body);
  const cards = () => sent.filter((e) => e.to === 'friend' && e.name === 'PartyFollowPrompt').map((e) => e.body);
  return { social, lead, friend, offline, talking, fighting, clock, purse, go, cards, done: () => { social.stop(); store.close(); } };
}

for (const what of ['talking', 'fighting'] as const) {
  test(`finding 461: the leader ${what} at the far end does not leave the friend behind: they land where the trip ended`, () => {
    const w = trip();
    w.lead.pose = { ...w.lead.pose!, x: 900, y: 900, z: 30 }; // walked on, same cell
    w[what].add('lead');
    assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
    const [g] = w.go();
    assert.deepEqual([g?.cellKey, g?.x, g?.y, g?.z, g?.paid], [FAR, 10, 20, 30, 14]);
    w.done();
  });
}

test('finding 461: a friend refused for a passing reason can say yes again while the offer lasts, and pays once', () => {
  const w = trip();
  w.talking.add('friend');
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'not_allowed', 'never out of a conversation (finding 302)');
  w.talking.delete('friend');
  w.fighting.add('friend');
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'in_combat');
  w.fighting.delete('friend');
  w.purse.gold = 5;
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'cannot_afford');
  w.purse.gold = 100;
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
  assert.equal(w.purse.gold, 86);
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'no_request', 'one offer, one ride');
  assert.equal(w.go().length, 1);
  w.done();
});

test('finding 461: the kept offer still runs out', () => {
  const w = trip();
  w.talking.add('friend');
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'not_allowed');
  w.talking.delete('friend');
  w.clock.now += FOLLOW_TTL_MS + 1;
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'no_request');
  w.done();
});

// Finding 806: the offer outlives a page reload (60 s on the server), the card did not.
test('finding 806: a friend who reloads the page while the offer stands is shown the card again, and can ride', () => {
  const w = trip();
  assert.equal(w.cards().length, 1);
  w.social.onLeave(w.friend);
  w.clock.now += 25_000;
  w.social.onJoin(w.friend);
  assert.equal(w.cards().length, 2, 'the card comes back');
  assert.deepEqual(w.cards()[1], w.cards()[0], 'the same offer: the same leader, the same fare');
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
  assert.equal(w.purse.gold, 986, 'paid once');
  w.social.onLeave(w.friend);
  w.social.onJoin(w.friend);
  assert.equal(w.cards().length, 2, 'a ride taken is not offered again');
  w.done();
});

for (const [what, gone] of [
  ['ran out', (w: ReturnType<typeof trip>) => { w.clock.now += FOLLOW_TTL_MS + 1; }],
  ['was declined', (w: ReturnType<typeof trip>) => { w.social.handleEvent(w.friend, 'PartyFollowDecline', new Map([['acct', 'lead']]) as never); }],
  ['is of a party they left', (w: ReturnType<typeof trip>) => { w.social.partyLeave('friend'); }],
] as const) {
  test(`finding 806: an offer that ${what} does not come back`, () => {
    const w = trip();
    gone(w);
    w.social.onLeave(w.friend);
    w.social.onJoin(w.friend);
    assert.equal(w.cards().length, 1);
    w.done();
  });
}

// Finding 1884: the leader's own line drops at the far end (the load there), and the friends press Follow meanwhile.
test('finding 1884: a leader whose line is gone for a moment does not cost the friend the ride', () => {
  const w = trip();
  w.offline.add('lead');
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
  const [g] = w.go();
  assert.deepEqual([g?.cellKey, g?.x, g?.y, g?.z, g?.paid], [FAR, 10, 20, 30, 14], 'where the trip ended');
  w.done();
});

test('finding 1884: a summon still needs the one who asked', () => {
  const w = trip({ enabled: true });
  assert.equal(w.social.summonRequest(w.lead, 'friend'), 'ok');
  w.offline.add('lead');
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'not_online');
  assert.equal(w.purse.gold, 1000);
  w.done();
});

// Finding 1885: the server took the fare and sent the ride once; a line that died before the arrival lost both.
const lineBack = (t: { mock: { timers: { tick(ms: number): void } } }, w: ReturnType<typeof trip>) => {
  w.social.onLeave(w.friend);
  w.clock.now += 20_000;
  w.social.onJoin(w.friend);
  w.clock.now += RIDE_LOOK_MS;
  t.mock.timers.tick(RIDE_LOOK_MS);
};
const arrive = (w: ReturnType<typeof trip>) => {
  Object.assign(w.friend, { prevCellKey: HOME, cellKey: FAR });
  w.social.onCellChange(w.friend, HOME, FAR);
};

test('finding 1885: a ride paid for and lost with the line is offered again, for nothing, and once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = trip();
  w.clock.now += FOLLOW_TTL_MS - 1000; // a late yes: the first card is long out when the line is back
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
  lineBack(t, w);
  assert.equal(w.cards().length, 2, 'the card is back');
  assert.equal(w.cards()[1]?.fare, 0);
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
  assert.deepEqual([w.go().length, w.go()[1]?.cellKey, w.go()[1]?.x, w.purse.gold], [2, FAR, 10, 986], 'the same landing, paid once');
  lineBack(t, w);
  assert.equal(w.cards().length, 3, 'lost a second time: still theirs');
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
  arrive(w);
  lineBack(t, w);
  assert.equal(w.cards().length, 3, 'taken: over');
  w.done();
});

test('finding 1885: whoever arrived after all is offered nothing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = trip();
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
  w.social.onLeave(w.friend);
  w.social.onJoin(w.friend);
  arrive(w); // the page had taken them there already and says so now (finding 1441)
  t.mock.timers.tick(RIDE_LOOK_MS);
  assert.equal(w.cards().length, 1);
  w.done();
});

test('finding 1885: not after a while, not for another character, not after leaving the party', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const [what, undo] of [
    ['a while', (w: ReturnType<typeof trip>) => { w.clock.now += RIDE_KEPT_MS; }],
    ['another character', (w: ReturnType<typeof trip>) => { w.friend.charId = 'other'; }],
    ['another party', (w: ReturnType<typeof trip>) => { w.social.partyLeave('friend'); }],
  ] as const) {
    const w = trip();
    assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
    undo(w);
    lineBack(t, w);
    assert.equal(w.cards().length, 1, what);
    w.done();
  }
});
