// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1563: the server starts again (a release) and every page loads a new engine. The leader's took longer than the two
// minutes a leader may be away: the lead went to whoever was there first, for good, and the party's world became another one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { groupWorld, lastPlayed, settle, until } from './partygroup';

const config = { limits: { harness: false, maxConnsPerIp: 32, loginPerMinPerIp: 600, partyLeadGraceSec: 1 } };
/** Avis leads Cael; the server stops and starts; Cael is back first, and four seconds pass. */
const caelFirst = async (t: Parameters<typeof groupWorld>[0], was: 'playing' | 'crashed' | 'gone') => {
  const w = await groupWorld(t, config);
  const a = await w.join('Avis'), c = await w.join('Cael');
  w.party(a, c);
  await w.stop();
  if (was !== 'playing') writeFileSync(join(w.dataDir, 'resume-tickets.json'), '[]');
  if (was === 'gone') lastPlayed(w.dataDir, a.charId, 3);
  const w2 = await groupWorld(t, config, undefined, {}, w.dataDir);
  const c2 = await w2.join('Cael', true);
  const leader = () => (w2.server.social as unknown as { d: { store: { partyOf(a: string): { leader: string } | undefined } } }).d.store.partyOf(c2.me.accountKey)?.leader;
  return { w: w2, leader, avis: a.me.accountKey, cael: c2.me.accountKey };
};

test('1563: a leader who was playing as the server stopped keeps the lead while their page loads', async (t) => {
  const { w, leader, avis, cael } = await caelFirst(t, 'playing');
  await settle(6000);
  assert.equal(leader(), avis);
  // Back, and gone again: from now on they are away like anybody.
  const a = await w.join('Avis', true);
  await settle(2500);
  a.c.close();
  await until(() => leader() === cael, 'the lead passes');
});

test('1564: and as the server crashed', async (t) => {
  const { leader, avis } = await caelFirst(t, 'crashed');
  await settle(4000);
  assert.equal(leader(), avis);
});

test('1563: one who had not been there hands it over as before', async (t) => {
  const { leader, cael } = await caelFirst(t, 'gone');
  await until(() => leader() === cael, 'the lead passes');
});
