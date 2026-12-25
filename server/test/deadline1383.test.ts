// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1383: CURED ON A DEAD LINE. A friend beside you is given the cure of Corprus, or casts Cure Common
// Disease on you, and your line is dead. The page comes back with its own book (finding 556), the disease in it, and says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { page, threeOnTheRoad, rec, stage, type Json } from './deadline';
import { until } from './partygroup';

const tables = {
  'phase-quests.json': { fyr: { name: 'F', stages: [10, 50], spells: { 50: { add: ['corprus immunity'], remove: ['corprus'] } } } },
  'phase-ref-effects.json': { stages: {}, writers: { 'fyr:50': ['info:1'] } },
};
const gone = (hi: Json) => ((hi['playerRecord'] as Json)['spellsGone'] ?? []) as string[];

test('1383: a cure given into the dead line is named to the page that comes back, until the page has taken it', async (t) => {
  const { w, a, c, token } = await threeOnTheRoad(t, tables);
  c.c.sendEvent('PlayerSpellbook', { add: ['corprus', 'fireball'], remove: [] });
  await until(() => rec(w, c).spells?.includes('corprus') === true, 'ill');
  await stage(w, c, 'fyr', 10); await stage(w, a, 'fyr', 10); await stage(w, a, 'fyr', 50);
  await until(() => rec(w, c).journal?.['fyr'] === 50, 'credited');
  const first = await page(w, c, token);
  assert.deepEqual((first['playerRecord'] as Json)['spells'], ['fireball', 'corprus immunity']);
  assert.deepEqual(gone(first), ['corprus']);
  const second = await page(w, c, first['sessionToken'] as string); // again before a word of it
  assert.deepEqual(gone(second), ['corprus']);
  c.c.sendEvent('PlayerSpellbook', { add: [], remove: ['corprus'] });
  await until(() => rec(w, c).spellsGone === undefined, 'the page has taken it off');
  assert.deepEqual(gone(await page(w, c, second['sessionToken'] as string)), []);
});

test('1383: caught again after the cure: it is no cure any more', async (t) => {
  const { w, a, c, token } = await threeOnTheRoad(t, tables);
  c.c.sendEvent('PlayerSpellbook', { add: ['corprus'], remove: [] });
  await until(() => rec(w, c).spells?.includes('corprus') === true, 'ill');
  await stage(w, c, 'fyr', 10); await stage(w, a, 'fyr', 10); await stage(w, a, 'fyr', 50);
  await until(() => rec(w, c).spellsGone?.includes('corprus') === true, 'cured');
  c.c.sendEvent('PlayerSpellbook', { add: ['corprus'], remove: [] });
  await until(() => rec(w, c).spells?.includes('corprus') === true, 'ill again');
  assert.deepEqual(gone(await page(w, c, token)), []);
});
