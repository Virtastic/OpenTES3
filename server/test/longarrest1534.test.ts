// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1534: THE ARREST WINDOW LEFT OPEN FOR MORE THAN TWO MINUTES. The server held an arrest open for 120 s;
// who took longer to choose paid the guard, lost the stolen goods, and was still wanted; who resisted was not fought.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { page, threeOnTheRoad, rec } from './deadline';
import { contentRef, eventsOf, settle, until, type Friend, type GroupWorld } from './partygroup';

const GUARD = 300;

async function arrested(t: TestContext): Promise<{ w: GroupWorld; c: Friend; token: string; later: (s: number, open: boolean) => Promise<void> }> {
  const { w, c, token } = await threeOnTheRoad(t, {});
  const real = Date.now;
  let ahead = 0;
  Date.now = () => real() + ahead;
  t.after(() => { Date.now = real; });
  c.c.sendEvent('CrimeUpdate', { bounty: 100, base: 0, kind: 'theft', oseq: 1 });
  await until(() => rec(w, c).bounty === 100, 'wanted');
  w.peer.sendEvent('PlayerArrest', { id: c.id, guard: contentRef(GUARD) });
  await c.c.waitEvent('PlayerArrest');
  c.c.sendEvent('UiBusy', { busy: true });
  await settle(100);
  // The page says every 20 s that a window is open, and once that none is (player.lua uiModeMirrorTick).
  const later = async (s: number, open: boolean): Promise<void> => {
    if (!open) c.c.sendEvent('UiBusy', { busy: false });
    for (let i = 0; i < s / 20; i++) {
      await settle(60);
      ahead += 20_000;
      if (open) c.c.sendEvent('UiBusy', { busy: true });
    }
    await settle(60);
  };
  return { w, c, token, later };
}

test('1534: a fine paid after three minutes in the arrest window is paid', async (t) => {
  const { w, c, later } = await arrested(t);
  await later(180, true);
  c.c.sendEvent('CrimeUpdate', { bounty: 0, base: 100, oseq: 2 });
  await until(() => rec(w, c).bounty === 0 || eventsOf(c.c, 'CrimeUpdate').length > 0, 'an answer');
  assert.equal(rec(w, c).bounty, 0, 'wanted no longer');
  assert.deepEqual(eventsOf(c.c, 'CrimeUpdate'), [], 'and the bounty is not handed back');
  await w.peer.waitEvent('CrimeCleared');
});

test('1534: resisting after three minutes is a fight with that guard, and nobody else', async (t) => {
  const { w, c, later } = await arrested(t);
  const guard = c.me.arrestBy!.key;
  await later(180, true);
  // The gate a "this NPC now fights me" claim passes (worldstate.ts), and a party teleport is held back by.
  assert.equal(w.server.world.talkingTo!(guard, c.id), true, 'he is still the one they talk to');
  assert.equal(w.server.world.talkingTo!('somebody else', c.id), false);
  await later(20, false);
  assert.equal(w.server.world.talkingTo!(guard, c.id), false, 'the window is closed: over');
});

test('1534: the line dies in that window: what was paid in it still counts', async (t) => {
  const { w, c, token, later } = await arrested(t);
  await later(180, true);
  await page(w, c, token);
  c.c.sendEvent('CrimeUpdate', { bounty: 0, base: 100, oseq: 2 });
  await until(() => rec(w, c).bounty === 0 || eventsOf(c.c, 'CrimeUpdate').length > 0, 'an answer');
  assert.equal(rec(w, c).bounty, 0, 'wanted no longer');
});

test('1534: the window closed three minutes ago pays nothing', async (t) => {
  const { w, c, later } = await arrested(t);
  await later(180, false);
  c.c.sendEvent('CrimeUpdate', { bounty: 0, base: 100, oseq: 2 });
  assert.equal(((await c.c.waitEvent('CrimeUpdate')).value as { bounty: number }).bounty, 100);
  assert.equal(rec(w, c).bounty, 100);
});
