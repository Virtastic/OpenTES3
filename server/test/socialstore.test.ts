// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase C store. These target the rules whose failure modes are SILENT — a friendship that
// half-exists, a block that only works one way, a request that outlives its TTL — rather
// than the happy path, which any smoke test would catch.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { SocialStore } from '../src/core/socialstore';

const T0 = 1_700_000_000_000;

test('social store: friendship is symmetric and stored once, whichever order it is added', () => {
  const s = new SocialStore(':memory:');
  s.addFriend('bob', 'alice', T0); // deliberately not alphabetical
  assert.ok(s.areFriends('alice', 'bob'));
  assert.ok(s.areFriends('bob', 'alice'), 'friendship must read the same from both sides');
  assert.deepEqual(s.friendsOf('alice').map((f) => f.account), ['bob']);
  assert.deepEqual(s.friendsOf('bob').map((f) => f.account), ['alice']);

  // Adding again in the other order must not create a second row — two rows for one pair
  // is how the two directions get to disagree later.
  s.addFriend('alice', 'bob', T0 + 5);
  assert.equal(s.friendsOf('alice').length, 1, 'duplicate pair inserted');

  s.removeFriend('bob', 'alice');
  assert.equal(s.areFriends('alice', 'bob'), false);
  assert.equal(s.friendsOf('bob').length, 0, 'removal must clear it from both sides');
  s.close();
});

test('social store: self-friendship is refused rather than corrupting the pair invariant', () => {
  const s = new SocialStore(':memory:');
  s.addFriend('alice', 'alice', T0); // would violate CHECK(a < b) if it reached SQL
  assert.equal(s.friendsOf('alice').length, 0);
  s.close();
});

test('social store: a block applies in BOTH directions', () => {
  const s = new SocialStore(':memory:');
  s.addBlock('alice', 'mallory', T0);
  // The direction that matters and is easy to miss: mallory must not be able to reach
  // alice EITHER. A one-way check leaves the blocked party still able to invite.
  assert.ok(s.blockedEitherWay('alice', 'mallory'));
  assert.ok(s.blockedEitherWay('mallory', 'alice'));
  assert.equal(s.blockedEitherWay('alice', 'bob'), false);

  // Only the blocker can undo it: mallory removing "their" block is a no-op, because the
  // row is keyed (blocker, blocked) and mallory blocked nobody.
  s.removeBlock('mallory', 'alice');
  assert.ok(s.blockedEitherWay('alice', 'mallory'), 'the blocked party must not clear the block');
  s.removeBlock('alice', 'mallory');
  assert.equal(s.blockedEitherWay('alice', 'mallory'), false);
  s.close();
});

test('social store: requests expire on read, not only when the sweep runs', () => {
  const s = new SocialStore(':memory:');
  s.addRequest('alice', 'bob', T0, 1000);
  assert.ok(s.hasRequest('alice', 'bob', T0 + 999));
  // Past the TTL it must be unacceptable IMMEDIATELY. If expiry only happened in the
  // sweep, a request would stay acceptable for however long the sweep interval is.
  assert.equal(s.hasRequest('alice', 'bob', T0 + 1001), false, 'expired request still acceptable');
  assert.deepEqual(s.pendingFor('bob', T0 + 1001), [], 'expired request still listed');
  assert.equal(s.outstandingFrom('alice', T0 + 1001), 0, 'expired request still counted against the cap');

  assert.equal(s.sweepExpired(T0 + 1001), 1);
  assert.equal(s.sweepExpired(T0 + 1001), 0, 'sweep must be idempotent');
  s.close();
});

test('social store: re-sending a request refreshes it rather than stacking duplicates', () => {
  const s = new SocialStore(':memory:');
  s.addRequest('alice', 'bob', T0, 1000);
  s.addRequest('alice', 'bob', T0 + 500, 1000);
  assert.equal(s.outstandingFrom('alice', T0 + 600), 1, 'duplicate requests must collapse');
  // The refreshed TTL is the later one.
  assert.ok(s.hasRequest('alice', 'bob', T0 + 1400));
  s.close();
});

test('social store: the graph survives a reopen', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = tmpDir('omw-social-');
  try {
    const a = new SocialStore(dir);
    a.addFriend('alice', 'bob', T0);
    a.addBlock('alice', 'mallory', T0);
    a.close();

    // The entire reason for using a database rather than memory: a restart must not
    // silently unfriend everyone.
    const b = new SocialStore(dir);
    assert.ok(b.areFriends('alice', 'bob'), 'friendship did not survive a restart');
    assert.ok(b.blockedEitherWay('alice', 'mallory'), 'block did not survive a restart');
    b.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// OT3-525: partyOf answers are kept between reads; a party write through this store, or a commit by
// ANY other connection to the same file (the gateway, another layer's world), is seen from the next
// turn on: the other process can only be asked about once per turn, not once per read.
const nextTurn = () => new Promise<void>((r) => { setImmediate(r); });
test('social store: partyOf is kept, and never stale after a write here or on another connection', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = tmpDir('social-party-');
  const a = new SocialStore(dir), b = new SocialStore(dir);
  try {
    assert.equal(a.partyOf('alice'), undefined);
    const id = a.createParty('alice', T0);
    assert.deepEqual(a.partyOf('alice')?.members, ['alice'], 'our own write clears the kept answer');
    const got = a.partyOf('alice')!;
    got.members.push('mallory');
    assert.deepEqual(a.partyOf('alice')?.members, ['alice'], 'callers get a copy');
    a.addFriend('alice', 'carol', T0); // an unrelated write of ours keeps it
    b.addPartyMember(id, 'bob', T0 + 1); // another connection
    await nextTurn();
    assert.deepEqual(a.partyOf('alice')?.members, ['alice', 'bob']);
    assert.deepEqual(a.partyOf('bob')?.members, ['alice', 'bob']);
    b.setPartyAnchor(id, 'bob');
    await nextTurn();
    assert.equal(a.partyOf('alice')?.anchor, 'bob');
    b.disbandParty(id);
    await nextTurn();
    assert.equal(a.partyOf('alice'), undefined);
    assert.equal(a.partyOf('bob'), undefined);
  } finally {
    a.close(); b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('social store: a mute or a block counts at once, from another connection the next turn, and a timed mute ends on time', async () => {
  const { rmSync } = await import('node:fs');
  const dir = tmpDir('social-mute-');
  const a = new SocialStore(dir), b = new SocialStore(dir);
  try {
    assert.equal(a.isMuted('alice', 'mallory', T0), false);
    assert.equal(a.blockedEitherWay('alice', 'mallory'), false);
    a.addMute('alice', 'mallory', T0, T0 + 1000);
    a.addBlock('mallory', 'alice', T0);
    assert.equal(a.isMuted('alice', 'mallory', T0), true, 'our own write is seen at once');
    assert.equal(a.isMuted('bob', 'mallory', T0), false, "alice's mute is hers alone");
    assert.equal(a.isMuted('alice', 'mallory', T0 + 1000), false, 'a timed mute ends though the answer is kept');
    assert.ok(a.blockedEitherWay('alice', 'mallory') && a.blockedEitherWay('mallory', 'alice'), 'either way round');
    a.removeBlock('mallory', 'alice');
    assert.equal(a.blockedEitherWay('alice', 'mallory'), false);
    b.addMute(SocialStore.SERVER_MUTER, 'mallory', T0);
    b.addBlock('alice', 'mallory', T0);
    await nextTurn();
    assert.equal(a.isMuted('bob', 'mallory', T0 + 5000), true, "a moderator's mute on another connection counts for everyone");
    assert.equal(a.blockedEitherWay('mallory', 'alice'), true);
    b.removeMute(SocialStore.SERVER_MUTER, 'mallory');
    await nextTurn();
    assert.equal(a.isMuted('bob', 'mallory', T0 + 5000), false);
  } finally {
    a.close(); b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('social store: a crowd hearing a crowd does not ask the database once per listener per line', () => {
  const s = new SocialStore(':memory:');
  let queries = 0;
  const inner = s as unknown as { read(sql: string): unknown };
  const read = inner.read.bind(s);
  inner.read = (sql: string) => { queries++; return read(sql); };
  for (let speaker = 0; speaker < 50; speaker++) {
    for (let listener = 0; listener < 50; listener++) {
      s.isMuted(`p${listener}`, `p${speaker}`, T0);
      s.blockedEitherWay(`p${listener}`, `p${speaker}`);
      s.partyOf(`p${listener}`);
    }
  }
  s.close();
  assert.ok(queries <= 50 * 4 + 1, `${queries} queries for 50 people hearing 50 people`);
});
