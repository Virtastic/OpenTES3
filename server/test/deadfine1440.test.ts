// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1440: A FINE PAID ON A DEAD LINE. The guard's window is open, the line is dead, the player pays: the gold and the
// stolen goods are gone on their page. The page comes back and says the bounty is paid; the new session knew of no
// conversation, so the server refused it and handed the bounty back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { page, threeOnTheRoad, rec } from './deadline';
import { contentRef, eventsOf, settle, until, GROUP_CELL, type Friend, type GroupWorld } from './partygroup';

const GUARD = 300;
const wanted = async (w: GroupWorld, c: Friend, n = 100): Promise<void> => {
  c.c.sendEvent('CrimeUpdate', { bounty: n, base: 0, kind: 'theft', oseq: 1 });
  await until(() => rec(w, c).bounty === n, 'wanted');
};
const paid = async (w: GroupWorld, c: Friend, base = 100): Promise<void> => {
  c.c.sendEvent('CrimeUpdate', { bounty: 0, base, oseq: 2 });
  await until(() => rec(w, c).bounty === 0 || eventsOf(c.c, 'CrimeUpdate').length > 0, 'an answer');
  assert.equal(rec(w, c).bounty, 0, 'wanted no longer');
  assert.deepEqual(eventsOf(c.c, 'CrimeUpdate'), [], 'and the bounty is not handed back');
};

test('1440: paid in the window of an arrest, the line dead', async (t) => {
  const { w, c, token } = await threeOnTheRoad(t, {});
  await wanted(w, c);
  w.peer.sendEvent('PlayerArrest', { id: c.id, guard: contentRef(GUARD) });
  await c.c.waitEvent('PlayerArrest');
  const hi = await page(w, c, token);
  await page(w, c, hi['sessionToken'] as string); // cut again before a word of it
  await paid(w, c);
  await w.peer.waitEvent('CrimeCleared');
});

test('1440: paid to a guard the player had spoken to', async (t) => {
  const { w, c, token } = await threeOnTheRoad(t, {});
  await wanted(w, c);
  c.c.sendEvent('DialogueLock', { ref: contentRef(GUARD), cellKey: GROUP_CELL, want: true, rid: 'imperial guard' });
  await c.c.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean }).granted);
  await page(w, c, token);
  await paid(w, c);
});

test('1440: paid, let go of the guard, and only then did the line die', async (t) => {
  const { w, c, token } = await threeOnTheRoad(t, {});
  await wanted(w, c);
  const at = { ref: contentRef(GUARD), cellKey: GROUP_CELL };
  c.c.sendEvent('DialogueLock', { ...at, want: true, rid: 'imperial guard' });
  await c.c.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean }).granted);
  c.c.sendEvent('DialogueLock', { ...at, want: false });
  await c.c.waitEvent('DialogueLockResult', (v) => (v as { released?: boolean }).released === true);
  await settle(6_500); // the line is silent: the server notices later than the talk's five seconds
  await page(w, c, token);
  await paid(w, c);
});

test('1440: nobody spoken to: the bounty stays, dropped line or not', async (t) => {
  const { w, c, token } = await threeOnTheRoad(t, {});
  await wanted(w, c);
  await page(w, c, token);
  c.c.sendEvent('CrimeUpdate', { bounty: 0, base: 100, oseq: 2 });
  assert.equal(((await c.c.waitEvent('CrimeUpdate')).value as { bounty: number }).bounty, 100);
  assert.equal(rec(w, c).bounty, 100);
});

test('1440: one conversation pays one bounty', async (t) => {
  const { w, c, token } = await threeOnTheRoad(t, {});
  await wanted(w, c);
  w.peer.sendEvent('PlayerArrest', { id: c.id, guard: contentRef(GUARD) });
  await c.c.waitEvent('PlayerArrest');
  await page(w, c, token);
  await paid(w, c);
  c.c.sendEvent('CrimeUpdate', { bounty: 40, base: 0, kind: 'theft', oseq: 3 });
  await until(() => rec(w, c).bounty === 40, 'wanted again');
  c.c.sendEvent('CrimeUpdate', { bounty: 0, base: 40, oseq: 4 });
  assert.equal(((await c.c.waitEvent('CrimeUpdate')).value as { bounty: number }).bounty, 40);
});
