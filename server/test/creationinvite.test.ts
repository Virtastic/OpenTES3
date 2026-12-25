// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 589: two friends start together; the first one out of the Census office invites the other, who is
// still choosing a birthsign and has neither chat nor the Social panel. The invite waits for them.
import { unwire } from './helpers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Social } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import { STRINGS } from '../src/l10n';
import type { Player, Roster } from '../src/core/players';

const MIN = 60_000;
function world() {
  const store = new SocialStore(':memory:'), players = new Map<string, Player>(), got: string[] = [], clock = { now: 1_700_000_000_000 };
  const add = (acct: string, inChargen: boolean): Player => {
    const p = { id: players.size + 1, name: acct, accountKey: acct, inWorld: true, cellKey: '0,0', inChargen,
      peer: { sendEvent: (n: string, b: Record<string, unknown>) => { if (n === 'PartyInviteReceived') got.push(`${acct}<${(unwire(social, b) as { fromAcct: string }).fromAcct}`); } } } as unknown as Player;
    players.set(acct, p);
    return p;
  };
  const roster = { activeForAccount: (a: string) => players.get(a), inWorld: () => [...players.values()], findByName: (n: string) => players.get(n) } as unknown as Roster;
  const social = new Social({ store, roster, displayName: (a) => a, resolveName: (n) => (players.has(n) ? n : undefined), now: () => clock.now, journalOf: () => ({}) });
  const done = (p: Player) => { p.inChargen = false; social.onCreationDone(p); };
  return { store, social, add, got, clock, done, stop: () => { social.stop(); store.close(); } };
}

test('589: an invite to a friend in creation is told and good when they are out, however long that took', () => {
  const w = world(), a = w.add('a', false), b = w.add('b', true);
  assert.equal(w.social.partyInvite(a, 'b'), 'ok');
  for (let i = 0; i < 25; i++) { w.clock.now += MIN; w.social.refreshPresenceViews(); } // the heartbeat
  assert.deepEqual(w.got, [], 'nothing is said to somebody who cannot see it');
  w.done(b);
  assert.deepEqual(w.got, ['b<a']);
  w.social.refreshPresenceViews();
  assert.deepEqual(w.got, ['b<a'], 'once');
  w.clock.now += 5 * MIN; // the welcome slides, a look around
  assert.equal(w.social.partyAccept(b, 'a'), 'ok');
  assert.deepEqual(w.store.partyOf('b')?.members, ['a', 'b']);
  w.stop();
});

test('589: it is not good for ever, and an ordinary invite is as short as before', () => {
  const w = world(), a = w.add('a', false), b = w.add('b', true), c = w.add('c', false);
  w.social.partyInvite(a, 'b'); w.done(b);
  w.clock.now += 20 * MIN;
  assert.equal(w.social.partyAccept(b, 'a'), 'no_request');
  assert.equal(w.social.partyInvite(a, 'c'), 'ok');
  assert.deepEqual(w.got, ['b<a', 'c<a'], 'told at once');
  w.clock.now += 3 * MIN;
  assert.equal(w.social.partyAccept(c, 'a'), 'no_request');
  w.stop();
});

test('589: a block made meanwhile still counts, and finishing creation twice says nothing twice', () => {
  const w = world(), a = w.add('a', false), b = w.add('b', true), c = w.add('c', false);
  w.social.partyInvite(a, 'b'); w.clock.now += MIN; w.social.partyInvite(c, 'b');
  w.social.block(b, 'a');
  w.done(b); w.done(b);
  assert.deepEqual(w.got, ['b<c']);
  w.stop();
});

// Finding 1109: "invite" (come to me) is the first button on a friend's row, and it had the same hole.
test('1109: "come to me", sent to a friend in creation, is told and good when they are out', () => {
  const store = new SocialStore(':memory:'), players = new Map<string, Player>(), clock = { now: 1_700_000_000_000 };
  const told: string[] = [];
  let listed: string[] = [];
  const add = (acct: string, inChargen: boolean): Player => {
    const p = { id: players.size + 1, name: acct, accountKey: acct, inWorld: true, cellKey: '0,0', pose: { x: 1, y: 2, z: 3 }, inChargen,
      peer: { sendEvent: (n: string, b: Record<string, unknown>) => {
        const v = unwire(social, b) as { fromAcct?: string; invites?: { acct: string }[] };
        if (acct === 'b' && n === 'InviteReceived') told.push(v.fromAcct!);
        if (acct === 'b' && n === 'FriendList') listed = v.invites!.map((i) => i.acct);
      } } } as unknown as Player;
    players.set(acct, p);
    return p;
  };
  const roster = { activeForAccount: (x: string) => players.get(x), inWorld: () => [...players.values()], findByName: (n: string) => players.get(n) } as unknown as Roster;
  const social = new Social({ store, roster, displayName: (x) => x, resolveName: (n) => (players.has(n) ? n : undefined), now: () => clock.now, journalOf: () => ({}) });
  const a = add('a', false), b = add('b', true), c = add('c', false);
  for (const x of [a, c]) { social.requestFriend(x, 'b'); social.requestFriend(b, x.name); }
  assert.equal(social.invite(a, 'b'), 'ok');
  for (let i = 0; i < 25; i++) { clock.now += MIN; social.refreshPresenceViews(); }
  assert.deepEqual([told, listed], [[], []], 'nothing is said to somebody who cannot see it');
  assert.equal(social.acceptInvite(b, 'a').ok, false, 'nor can it be taken from in there');
  b.inChargen = false; social.onCreationDone(b);
  assert.deepEqual(told, ['a']);
  clock.now += 5 * MIN; social.refreshPresenceViews();
  assert.deepEqual(listed, ['a'], 'its card stands');
  assert.equal(social.acceptInvite(b, 'a').ok, true);
  assert.equal(social.invite(c, 'b'), 'ok');
  assert.deepEqual(told, ['a', 'c'], 'an ordinary one is told at once');
  clock.now += 3 * MIN; social.refreshPresenceViews();
  assert.deepEqual(listed, [], 'and as short as before');
  social.stop(); store.close();
});

const path = join(import.meta.dirname, '..', '..', 'play', 'index.html');
const html = existsSync(path) ? readFileSync(path, 'utf8') : '';
test('589: the prompt a new player gets on the way out names who is waiting', html === '' ? { skip: 'play/ is not part of the server image' } : {}, () => {
  const m = html.match(/  function omwFinderText\(m\)\{[\s\S]*?\n  \}\n/);
  assert.ok(m, 'the prompt asks who is waiting');
  const T = (c: string, a: Record<string, string> = {}) => STRINGS.en[c]!.replace(/\{(\w+)\}/g, (_, k: string) => a[k]!);
  const text = new Function('pj', 'pageT', `${m[0]}\nreturn omwFinderText;`)((s: string) => (s ? JSON.parse(s) : null), T) as (m: Record<string, string>) => string;
  const who = (name: string) => JSON.stringify([{ acct: 'x', name }]);
  assert.equal(text({}), '', 'nobody waits: nothing is said (finding 2571)');
  assert.match(text({ friendRequests: who('Ann') }), /Ann.*friend request/);
  assert.match(text({ friendRequests: who('Ann'), partyInvites: who('Bo') }), /Bo.*party/);
});
