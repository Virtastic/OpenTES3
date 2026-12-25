// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 300-301: party invite/accept and anchor edge cases.

import { unwire } from './helpers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Social } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import type { Player, Roster } from '../src/core/players';

function world() {
  const store = new SocialStore(':memory:');
  let now = 1_700_000_000_000;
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
    store, roster, displayName: (a) => a,
    resolveName: (n) => (players.has(n) ? n : undefined),
    now: () => now,
  });
  return { store, social, add, tick: (ms: number) => { now += ms; }, done: () => { social.stop(); store.close(); } };
}

test('finding 300: a stale invite from someone who has since joined another party as a member does not let the invitee into that party', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); const d = w.add('d'); w.add('e');
  assert.equal(w.social.partyInvite(a, 'b'), 'ok'); // a, unpartied, invites b
  assert.equal(w.social.partyInvite(d, 'a'), 'ok'); // meanwhile d invites a
  assert.equal(w.social.partyAccept(a, 'd'), 'ok'); // a joins d's party as a plain member
  assert.notEqual(w.social.partyAccept(b, 'a'), 'ok', 'only the leader admits members (d never invited b)');
  assert.deepEqual(w.social.partyMembers('d'), ['d', 'a']);
  assert.equal(w.store.partyOf('b'), undefined);
  void d; w.done();
});

test('finding 300: an invite from a leader who passed the lead before it was accepted is refused', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c');
  w.social.partyInvite(a, 'b'); w.social.partyAccept(b, 'a');
  assert.equal(w.social.partyInvite(a, 'c'), 'ok');
  assert.equal(w.social.partyLead(a, 'b'), 'ok');
  assert.notEqual(w.social.partyAccept(c, 'a'), 'ok');
  assert.deepEqual(w.social.partyMembers('a'), ['a', 'b']);
  w.done();
});

test('finding 301: a synced anchor who leaves and is later re-invited does not silently become the anchor again', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c');
  for (const p of [b, c]) { w.social.partyInvite(a, p.accountKey); w.social.partyAccept(p, 'a'); }
  assert.equal(w.social.partySync(a, 'b'), 'ok');
  assert.equal(w.social.partyLeave('b'), 'ok');
  assert.equal(w.social.phaseAnchorOf(w.store.partyOf('a')!), 'a');
  w.tick(31_000);
  assert.equal(w.social.partyInvite(a, 'b'), 'ok'); assert.equal(w.social.partyAccept(b, 'a'), 'ok');
  assert.equal(w.social.phaseAnchorOf(w.store.partyOf('a')!), 'a', 'the party stays on the leader until the leader syncs again');
  assert.equal(w.store.partyOf('a')!.anchor, undefined);
  w.done();
});
