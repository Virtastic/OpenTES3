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
  const purse = { gold: 1000 }, disk = { full: false };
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
    refundGold: (_p, n) => (disk.full ? false : ((purse.gold += n), true)),
  });
  const lead = add('lead'), friend = add('friend');
  social.partyInvite(lead, 'friend');
  assert.equal(social.partyAccept(friend, 'lead'), 'ok');
  Object.assign(lead, { prevCellKey: HOME, cellKey: FAR, cellChangedAt: clock.now, pose: { x: 10, y: 20, z: 30 } });
  social.partyTravel(lead, HOME, 14);
  const go = () => sent.filter((e) => e.to === 'friend' && e.name === 'PartyFollowGo').map((e) => e.body);
  const cards = () => sent.filter((e) => e.to === 'friend' && e.name === 'PartyFollowPrompt').map((e) => e.body);
  return { social, lead, friend, offline, talking, fighting, clock, purse, disk, go, cards, done: () => { social.stop(); store.close(); } };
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

// OT3-3807: a ride that was paid for, lost with the line, and never made gives the fare back, once, however it ends.
const lostOnCard = (t: Parameters<typeof lineBack>[0] & { mock: { timers: { enable(o: { apis: ['setTimeout'] }): void } } }) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = trip();
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
  assert.equal(w.purse.gold, 986);
  lineBack(t, w);
  assert.equal(w.cards().length, 2, 'offered again');
  return w;
};
const runOut = (t: Parameters<typeof lineBack>[0], w: ReturnType<typeof trip>) => { w.clock.now += FOLLOW_TTL_MS + 1; t.mock.timers.tick(FOLLOW_TTL_MS + 1); };
const say = (w: ReturnType<typeof trip>, name: string) => w.social.handleEvent(w.friend, name, new Map([['acct', 'lead']]) as never);

for (const [what, answer, end] of [
  ['the friend blocks the leader', 'no_request', (w) => { w.social.block(w.friend, 'lead'); }],
  ['the leader blocks the friend', 'no_request', (w) => { w.social.block(w.lead, 'friend'); }],
  ['the party is over', 'not_in_party', (w) => { w.social.partyLeave('lead'); }],
] as const satisfies readonly (readonly [string, string, (w: ReturnType<typeof trip>) => void])[]) {
  test(`OT3-3807: ${what} before the yes to the lost ride: the fare is back, once`, (t) => {
    for (const yes of [true, false]) {
      const w = lostOnCard(t);
      end(w);
      if (yes) assert.equal(w.social.partyFollow(w.friend, 'lead'), answer);
      runOut(t, w);
      assert.equal(w.purse.gold, 1000, yes ? 'asked for' : 'left alone');
      assert.equal(w.social.partyFollow(w.friend, 'lead'), 'no_request');
      lineBack(t, w); runOut(t, w);
      assert.deepEqual([w.purse.gold, w.cards().length, w.go().length], [1000, 2, 1], 'and that was all');
      w.done(); t.mock.timers.reset();
    }
  });
}

test('OT3-3807: no answer, a no, and the leader gone: the fare is back, or the ride is made', (t) => {
  let w = lostOnCard(t);
  runOut(t, w);
  assert.equal(w.purse.gold, 1000, 'the minute is over');
  say(w, 'PartyFollowDecline');
  assert.equal(w.purse.gold, 1000);
  w.done(); t.mock.timers.reset();
  w = lostOnCard(t);
  say(w, 'PartyFollowDecline');
  assert.equal(w.purse.gold, 1000, 'a no');
  runOut(t, w); say(w, 'PartyFollowDecline');
  assert.equal(w.purse.gold, 1000, 'once');
  w.done(); t.mock.timers.reset();
  w = lostOnCard(t);
  w.offline.add('lead');
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok', 'a ticket of one\'s own needs nobody there');
  runOut(t, w); arrive(w); lineBack(t, w); runOut(t, w);
  assert.equal(w.purse.gold, 986, 'who rode has paid');
  w.done();
});

test('OT3-3807: the block or the end of the party comes while the line is down: no card, and the fare is back', (t) => {
  for (const end of [(w: ReturnType<typeof trip>) => w.social.block(w.lead, 'friend'), (w: ReturnType<typeof trip>) => w.social.partyLeave('friend'),
    (w: ReturnType<typeof trip>) => { w.clock.now += RIDE_KEPT_MS; }]) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const w = trip();
    assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
    w.social.onLeave(w.friend);
    end(w);
    lineBack(t, w);
    assert.deepEqual([w.purse.gold, w.cards().length], [1000, 1]);
    w.done(); t.mock.timers.reset();
  }
});

test('OT3-3807: the line goes again with the card up, and another character of theirs is played meanwhile', (t) => {
  const w = lostOnCard(t);
  w.social.onLeave(w.friend);
  const own = w.friend.charId;
  w.friend.charId = 'other';
  w.social.onJoin(w.friend);
  assert.equal(w.cards().length, 2, 'the other one paid for nothing and is asked nothing');
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'no_request');
  runOut(t, w);
  assert.equal(w.purse.gold, 986, 'nor given the gold');
  w.friend.charId = own;
  lineBack(t, w);
  assert.equal(w.purse.gold, 1000);
  w.done();
});

test('OT3-3807: another trip instead of the lost one: the first fare is back before the second is taken', (t) => {
  const w = lostOnCard(t);
  w.purse.gold = 0;
  w.lead.cellChangedAt = w.clock.now;
  w.social.partyTravel(w.lead, HOME, 14);
  assert.equal(w.cards().at(-1)?.fare, 14);
  assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
  assert.equal(w.purse.gold, 0, '14 back, 14 paid');
  arrive(w); runOut(t, w); lineBack(t, w);
  assert.equal(w.purse.gold, 0);
  w.done();
});

test('OT3-3807: a yes to the next trip before the first is made: the first fare is back, the second is owed on its own', () => {
  for (const full of [false, true]) {
    const w = trip();
    assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
    assert.equal(w.purse.gold, 986);
    w.disk.full = full;
    w.lead.cellChangedAt = w.clock.now;
    w.social.partyTravel(w.lead, HOME, 14);
    assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
    assert.equal(w.purse.gold, full ? 972 : 986, 'one trip is paid for, or both are still on record');
    w.disk.full = false;
    w.done();
  }
});

test('OT3-3807: the second trip is made while the fare of the first could not be written back: that one is still owed, once', (t) => {
  for (const later of ['the next cell', 'the next time they are back'] as const) {
    const w = trip();
    assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
    w.disk.full = true;
    w.lead.cellChangedAt = w.clock.now;
    w.social.partyTravel(w.lead, HOME, 14);
    assert.equal(w.social.partyFollow(w.friend, 'lead'), 'ok');
    arrive(w);
    assert.equal(w.purse.gold, 972, 'nothing can be written');
    w.disk.full = false;
    if (later === 'the next cell') arrive(w); else { t.mock.timers.enable({ apis: ['setTimeout'] }); lineBack(t, w); }
    assert.equal(w.purse.gold, 986, later);
    arrive(w);
    assert.equal(w.purse.gold, 986, 'once');
    w.done();
  }
});

test('OT3-3807: gold that cannot be written now is still owed', (t) => {
  const w = lostOnCard(t);
  w.disk.full = true;
  runOut(t, w);
  assert.equal(w.purse.gold, 986);
  w.disk.full = false;
  w.clock.now += RIDE_KEPT_MS;
  lineBack(t, w);
  assert.equal(w.purse.gold, 1000);
  w.done();
});

test('OT3-3807: a blocked pair is not asked again after a reload, nor by a late arrival at the port', () => {
  const w = trip();
  w.social.block(w.lead, 'friend');
  w.social.onLeave(w.friend); w.social.onJoin(w.friend);
  assert.equal(w.cards().length, 1, 'the card from before the block, and no other');
  w.done();
  const v = trip();
  v.friend.cellKey = 'Balmora, Guild of Mages';
  v.social.partyTravel(v.lead, HOME, 14); // not at the port: asked when they come to it
  assert.equal(v.cards().length, 1);
  v.social.block(v.friend, 'lead');
  v.friend.cellKey = HOME;
  v.social.onCellChange(v.friend, 'Balmora, Guild of Mages', HOME);
  assert.equal(v.cards().length, 1);
  v.done();
});
