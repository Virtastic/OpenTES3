// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1798): friends who form a party invite each other at the same moment, and both press Join.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld } from './partygroup';

test('finding 1798: two who invited each other both press Join: nobody is told to leave the party they are in together', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  const s = w.server.social;
  assert.equal(s.partyInvite(a.me, b.me.accountKey), 'ok');
  assert.equal(s.partyInvite(b.me, a.me.accountKey), 'ok');
  assert.equal(s.partyInvite(c.me, a.me.accountKey), 'ok');
  assert.equal(s.partyAccept(b.me, a.me.accountKey), 'ok');
  assert.equal(s.partyAccept(a.me, b.me.accountKey), 'ok');
  assert.equal(s.partyAccept(a.me, b.me.accountKey), 'no_request', 'the invitation is used up');
  assert.equal(s.partyAccept(a.me, c.me.accountKey), 'in_party', 'somebody else\'s is still refused');
});
