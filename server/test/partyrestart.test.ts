// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-536: a party survives a deploy with the SAME leader, as the client sees it. s426 failed
// 'the party leader changed across the deploy' with no handover on the server: Social.wireId
// hashed under a per-process secret, so the restarted world named the same leader differently.
// Now the secret lives in the shared dir (loadWireSecret). Also pinned: a restart (every member
// offline at once) and a brief leader absence never hand the lead over; past the grace it does.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Social, loadWireSecret } from '../src/core/social';
import { SocialStore } from '../src/core/socialstore';
import type { Player, Roster } from '../src/core/players';

const TUNING = { requestTtlMs: 1e9, maxOutstandingRequests: 50, inviteTtlMs: 120_000, presenceGraceMs: 15_000, partyLeadGraceMs: 120_000 };

/** One world process over a (shared) store: its own roster and clock, raw wire events kept. */
function proc(store: SocialStore, secretDir: string | undefined, clock: { t: number }) {
  const players = new Map<string, Player>();
  const party = new Map<string, Record<string, unknown>>(); // acct -> last PartyState body (raw wire)
  const add = (acct: string): Player => {
    const p = {
      id: players.size + 1, name: acct, accountKey: acct, inWorld: true, cellKey: '0,0',
      peer: { sendEvent: (n: string, b: Record<string, unknown>) => { if (n === 'PartyState') party.set(acct, b); } },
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
    store, roster, displayName: (a) => a, resolveName: (n) => (players.has(n) ? n : undefined), now: () => clock.t,
    ...(secretDir !== undefined ? { wireSecret: loadWireSecret(secretDir) } : {}),
  }, TUNING);
  return { social, add, players, party };
}

test('wire secret: minted once in the shared dir (0600), read back the same; unwritable dir falls back', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omw-wire-'));
  try {
    const a = loadWireSecret(dir);
    const b = loadWireSecret(dir);
    assert.equal(a.length, 32);
    assert.ok(a.equals(b), 'a second process reads the same secret');
    assert.equal(statSync(join(dir, 'social-wire-secret')).mode & 0o777, 0o600);
    writeFileSync(join(dir, 'blocker'), 'x');
    const c = loadWireSecret(join(dir, 'blocker', 'sub')); // a file where the dir should be
    assert.equal(c.length, 32, 'a per-process secret instead of a failed boot');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('restart with every member online: same party, same leader, same leader wire id', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omw-wire-'));
  const store = new SocialStore(':memory:');
  const clock = { t: 1_700_000_000_000 };
  try {
    const w1 = proc(store, dir, clock);
    const a = w1.add('a'); const b = w1.add('b');
    assert.equal(w1.social.partyInvite(a, 'b'), 'ok');
    assert.equal(w1.social.partyAccept(b, 'a'), 'ok');
    const before = w1.party.get('a')!;
    assert.equal(before.youLead, true);
    assert.equal(w1.party.get('b')!.leader, before.leader);
    // SIGTERM: everyone drops at once, the process goes away.
    for (const p of w1.players.values()) p.inWorld = false;
    w1.social.sweepAwayLeads();
    w1.social.stop();
    clock.t += 4_000;
    // The new process: B (the member) is back first, A two sweeps later, as in s426.
    const w2 = proc(store, dir, clock);
    w2.add('b');
    assert.equal(w2.social.sweepAwayLeads(), 0);
    clock.t += 2_000;
    assert.equal(w2.social.sweepAwayLeads(), 0);
    w2.add('a');
    clock.t += 2_000;
    assert.equal(w2.social.sweepAwayLeads(), 0);
    assert.equal(store.partyOf('b')?.leader, 'a', 'a restart is not a leader going away');
    // What the client compares: the leader's wire id after the restart.
    assert.equal(w2.social.wireId('a'), before.leader, 'the leader has the same wire id after a restart');
    assert.equal(w2.social.acctIn(String(before.leader)), 'a', 'a pre-restart id still resolves');
    w2.social.stop();
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('without a persisted secret the wire id changes per process (the s426 failure)', () => {
  const store = new SocialStore(':memory:');
  const clock = { t: 0 };
  const w1 = proc(store, undefined, clock); const w2 = proc(store, undefined, clock);
  assert.notEqual(w1.social.wireId('a'), w2.social.wireId('a'));
  w1.social.stop(); w2.social.stop(); store.close();
});

test('after a restart the leader back inside the grace keeps the lead; past it the lead passes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omw-wire-'));
  const store = new SocialStore(':memory:');
  const clock = { t: 1_700_000_000_000 };
  try {
    const w1 = proc(store, dir, clock);
    const a = w1.add('a'); const b = w1.add('b');
    w1.social.partyInvite(a, 'b'); w1.social.partyAccept(b, 'a');
    w1.social.stop();
    // Restart; only B comes back. The leader is away 100 s (inside the 120 s grace) then returns.
    const w2 = proc(store, dir, clock);
    w2.add('b');
    w2.social.sweepAwayLeads();
    clock.t += 100_000;
    assert.equal(w2.social.sweepAwayLeads(), 0);
    const a2 = w2.add('a');
    clock.t += 30_000;
    assert.equal(w2.social.sweepAwayLeads(), 0);
    assert.equal(store.partyOf('b')?.leader, 'a', 'a brief absence keeps the lead');
    // The leader goes for good: past the grace B leads.
    a2.inWorld = false;
    w2.social.sweepAwayLeads();
    clock.t += 121_000;
    assert.equal(w2.social.sweepAwayLeads(), 1);
    assert.equal(store.partyOf('b')?.leader, 'b', 'past the grace the lead passes');
    w2.social.stop();
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});
