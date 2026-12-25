// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 302: a party teleport (summon, group-travel follow) out of a conversation.

import { unwire } from './helpers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Social } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import type { Player, Roster } from '../src/core/players';

function world() {
  const store = new SocialStore(':memory:');
  const players = new Map<string, Player>();
  const talking = new Set<string>();
  const add = (acct: string): Player => {
    const p = {
      id: players.size + 1, name: acct, accountKey: acct, inWorld: true, cellKey: '0,0',
      pose: { x: 0, y: 0, z: 0 },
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
    now: () => 1_700_000_000_000,
    summon: { enabled: true, fareGold: 0, cooldownMs: 0, denyCells: [] },
    talking: (p) => talking.has(p.accountKey),
  });
  return { store, social, add, talking, done: () => { social.stop(); store.close(); } };
}

test('finding 302: a member talking to an NPC (or held in a guard\'s arrest) cannot be summoned out of the conversation', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b');
  w.social.partyInvite(a, 'b'); assert.equal(w.social.partyAccept(b, 'a'), 'ok');
  w.talking.add('b');
  assert.equal(w.social.summonRequest(a, 'b'), 'not_allowed', 'the target is in a dialogue');
  w.talking.delete('b');
  w.talking.add('a');
  assert.equal(w.social.summonRequest(a, 'b'), 'not_allowed', 'the summoner is in a dialogue');
  w.talking.delete('a');
  assert.equal(w.social.summonRequest(a, 'b'), 'ok');
  // Checked again at the answer: B opened a conversation (or was stopped by a guard) meanwhile.
  (b as { arrestBy?: { key: string; at: number } }).arrestBy = { key: 'guard', at: Date.now() };
  assert.equal(w.social.partyFollow(b, 'a'), 'not_allowed', 'an arrest is no moment to leave');
  w.done();
});
