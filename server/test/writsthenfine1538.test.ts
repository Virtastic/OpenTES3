// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1538: WRITS PRESENTED, THEN THE REST PAID. The Morag Tong's way out of an arrest takes two steps: the writs
// lower the bounty to what they do not cover, and the guard then asks for that (Morrowind.esm, BILL_MT_redeem_writs). The first
// step ended the arrest on the server, so the second was refused.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { page, threeOnTheRoad, rec } from './deadline';
import { contentRef, eventsOf, settle, until, type Friend, type GroupWorld } from './partygroup';

async function writsShown(t: TestContext): Promise<{ w: GroupWorld; c: Friend; token: string }> {
  const { w, c, token } = await threeOnTheRoad(t, {});
  const real = Date.now;
  let ahead = 0;
  Date.now = () => real() + ahead;
  t.after(() => { Date.now = real; });
  c.c.sendEvent('CrimeUpdate', { bounty: 1120, base: 0, oseq: 1 });
  await until(() => rec(w, c).bounty === 1120, 'wanted');
  w.peer.sendEvent('PlayerArrest', { id: c.id, guard: contentRef(300) });
  await c.c.waitEvent('PlayerArrest');
  c.c.sendEvent('UiBusy', { busy: true });
  c.c.sendEvent('CrimeUpdate', { bounty: 40, base: 1120, oseq: 2 });
  await until(() => rec(w, c).bounty === 40, 'the writs count');
  await settle(100);
  ahead = 20_000; // the guard's next line is read
  c.c.sendEvent('UiBusy', { busy: true });
  await settle(100);
  return { w, c, token };
}
const restPaid = async (w: GroupWorld, c: Friend): Promise<void> => {
  c.c.sendEvent('CrimeUpdate', { bounty: 0, base: 40, oseq: 3 });
  await until(() => rec(w, c).bounty === 0 || eventsOf(c.c, 'CrimeUpdate').length > 0, 'an answer');
  assert.equal(rec(w, c).bounty, 0, 'wanted no longer');
};

test('1538: writs first, then the fine for the rest', async (t) => {
  const { w, c } = await writsShown(t);
  await restPaid(w, c);
  assert.deepEqual(eventsOf(c.c, 'CrimeUpdate'), [], 'and the rest is not handed back');
  await w.peer.waitEvent('CrimeCleared');
  c.c.sendEvent('CrimeUpdate', { bounty: 35, base: 0, kind: 'theft', oseq: 4 });
  await until(() => rec(w, c).bounty === 35, 'wanted again');
  c.c.sendEvent('CrimeUpdate', { bounty: 0, base: 35, oseq: 5 });
  assert.equal(((await c.c.waitEvent('CrimeUpdate')).value as { bounty: number }).bounty, 35, 'one arrest settles its own bounty only');
});

test('1538: the line dies between the two', async (t) => {
  const { w, c, token } = await writsShown(t);
  await page(w, c, token);
  await restPaid(w, c);
});
