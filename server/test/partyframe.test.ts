// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-114 / OT3-120: the low-rate PartyUpdate behind the party frame and the compass.

import { unwire } from './helpers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { Social } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import type { Player, Roster } from '../src/core/players';

interface Sent { name: string; body: Record<string, unknown> }

function world(opts: { handles?: boolean } = {}) {
  const store = new SocialStore(':memory:');
  const players = new Map<string, Player>();
  const sent = new Map<string, Sent[]>();
  const add = (acct: string, x = 0): Player => {
    const box: Sent[] = [];
    sent.set(acct, box);
    const p = {
      id: players.size + 1, name: acct, accountKey: acct, inWorld: true, cellKey: '0,0',
      pose: { x, y: 2, z: 3 },
      peer: { sendEvent: (n: string, b: Record<string, unknown>) => void box.push({ name: n, body: unwire(social, b) }) },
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
    // handles: false = server.ts's resolver for accounts with no username: the character name
    // from the roster while in the world, nothing once offline (OT3-980).
    store, roster, displayName: opts.handles === false ? (a) => { const p = players.get(a); return p?.inWorld ? p.name : undefined; } : (a) => a, resolveName: (n) => (players.has(n) ? n : undefined),
    now: () => 1_700_000_000_000,
    vitalsOf: (p) => ({ hp: [p.id * 10, 100], mp: [5, 50], ft: [7, 70] }),
  });
  const updates = (a: string) => (sent.get(a) ?? []).filter((e) => e.name === 'PartyUpdate');
  return { store, social, add, updates, players };
}

test('PartyUpdate: each member gets the OTHERS with bars, cell and position; strangers get nothing', () => {
  const w = world();
  const a = w.add('a', 100); const b = w.add('b', 200); w.add('c', 300);
  assert.equal(w.social.partyInvite(a, 'b'), 'ok');
  assert.equal(w.social.partyAccept(b, 'a'), 'ok');
  w.social.pushPartyUpdates();
  const forA = w.updates('a').at(-1)!.body as { members: Record<string, unknown>[] };
  assert.deepEqual(forA.members.map((m) => m.acct), ['b']);
  assert.deepEqual(forA.members[0]!.hp, [20, 100]);
  assert.deepEqual(forA.members[0]!.mp, [5, 50]);
  assert.equal(forA.members[0]!.cell, '0,0');
  assert.equal(forA.members[0]!.x, 200);
  assert.equal(w.updates('b').at(-1)!.body.members instanceof Array, true);
  assert.equal(w.updates('c').length, 0, 'an unpartied player is sent nothing');
  w.social.stop(); w.store.close();
});

test('PartyUpdate: an offline member is a bare row, a solo "party" sends nothing', () => {
  const w = world();
  const a = w.add('a'); const b = w.add('b');
  assert.equal(w.social.partyInvite(a, 'b'), 'ok');
  assert.equal(w.social.partyAccept(b, 'a'), 'ok');
  b.inWorld = false;
  w.social.pushPartyUpdates();
  const row = (w.updates('a').at(-1)!.body.members as Record<string, unknown>[])[0]!;
  assert.equal(row.acct, 'b');
  assert.equal(row.hp, undefined);
  assert.equal(row.x, undefined);
  w.social.stop(); w.store.close();
});

test('OT3-980: an offline member with no handle keeps the name it had in the world, not "Someone"', () => {
  // s874 on 833e1eaf: "A's frame has C offline" timed out -- C's offline row was named Someone.
  const w = world({ handles: false });
  const a = w.add('a'); const b = w.add('b'); const c = w.add('c');
  b.name = 'Brannoc'; c.name = 'Cyra'; // the character names the roster fallback shows
  w.social.onJoin(a); w.social.onJoin(b);
  assert.equal(w.social.partyInvite(a, 'b'), 'ok');
  assert.equal(w.social.partyAccept(b, 'a'), 'ok');
  assert.equal(w.social.partyInvite(a, 'c'), 'ok');
  assert.equal(w.social.partyAccept(c, 'a'), 'ok');
  w.social.pushPartyUpdates(); // c never passed onJoin here: a frame row while online is enough
  const online = (w.updates('a').at(-1)!.body.members as Record<string, unknown>[]);
  assert.deepEqual(online.map((r) => r.name), ['Brannoc', 'Cyra']);
  // b logs out the usual way (connection close -> roster.remove -> social.onLeave), c just drops.
  b.inWorld = false; w.social.onLeave(b);
  c.inWorld = false;
  w.social.pushPartyUpdates();
  const rows = (w.updates('a').at(-1)!.body.members as Record<string, unknown>[]);
  assert.deepEqual(rows.map((r) => r.name), ['Brannoc', 'Cyra'], 'both offline rows keep their names');
  for (const r of rows) {
    assert.equal(r.playerId, undefined, 'offline: no player id');
    assert.equal(r.cell, undefined, 'offline: no cell (both frames draw "offline")');
  }
  w.social.stop(); w.store.close();
});

test('the server ticks pushPartyUpdates every 2 s with the sim-peer pass', () => {
  const src = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
  // Finding 706: the beat's passes by name, each guarded on its own, in this order.
  const tick = /const simPeerTick = guardedInterval\([^\n]*beat\(\{([\s\S]*?)\n  \}, \[[^\n]*\]\), 2_000\);/.exec(src);
  assert.ok(tick, 'the 2 s sim-peer tick is not where it was');
  srcMatch(tick[1]!, /simPeer: \(\) => simPeerPass\(\), storyLicence: \(\) => pushStoryLicence\(\),\s*calms: \(\) => pushCalms\(\), partyUpdates: \(\) => \{ social\.pushPartyUpdates\(\); \}/);
});
