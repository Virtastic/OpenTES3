// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2200, the reader's cases: a page that closes and comes back while steps wait at a door.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quests } from '../src/core/quests';
import { rec, stage } from './deadline';
import { groupWorld, settle, until, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
const HALL = 'balmora, guild';
const tables = { 'phase-quests.json': { fg_x: { name: 'X', stages: [10, 20, 30, 40] }, fg_y: { name: 'Y', stages: [10, 20, 30] } }, 'phase-ref-effects.json': { stages: {}, writers: {} } };
type T = Parameters<typeof groupWorld>[0];
const at = (w: GroupWorld, f: Friend, q = 'fg_x') => rec(w, f).journal?.[q];
const door = (f: Friend) => f.c.sendEvent('UiBusy', { busy: true, kind: 'loading' });
const times = (t: T, o: Partial<Record<'DOOR_KEPT_MS' | 'LEFT_MS' | 'MISSED_AFTER_MS', number>>) => { const q = Quests as unknown as Record<string, number>; for (const [k, v] of Object.entries(o)) { const had = q[k]!; q[k] = v; t.after(() => { q[k] = had; }); } };
const two = async (t: T) => {
  const w = await groupWorld(t, {}, undefined, tables);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  for (const f of [b, a]) for (const q of ['fg_x', 'fg_y']) await stage(w, f, q, 10);
  await settle();
  return { w, a, b };
};
const gone = (w: GroupWorld, b: Friend) => until(() => !w.server.roster.inWorld().some((p) => p.charId === b.charId), 'gone');

test('2200: a page that closed at the door and came back: the old step\'s timer does not take the new one\'s wait', async (t) => {
  times(t, { DOOR_KEPT_MS: 6_000, LEFT_MS: 5_000, MISSED_AFTER_MS: 300 });
  const { w, a, b } = await two(t);
  await w.walk(a, HALL); door(b); await settle();
  await stage(w, a, 'fg_y', 20); const from = Date.now();
  b.c.close(); await gone(w, b);
  const b2 = await w.join('Brannoc', true); await settle(700);
  door(b2); await settle();
  await stage(w, a, 'fg_x', 20);
  await settle(Math.max(0, 5_300 - (Date.now() - from)));
  await w.walk(b2, HALL);
  await settle(500);
  assert.equal(at(w, b2), 20);
});

test('2200: a step taken beside each other while an older one still waits is not lost with the page', async (t) => {
  times(t, { MISSED_AFTER_MS: 300 });
  const { w, a, b } = await two(t);
  await w.walk(a, HALL); door(b); await settle();
  await stage(w, a, 'fg_y', 20);
  await w.walk(b, 'balmora, a shop'); await w.walk(a, CELL); await w.walk(b, CELL);
  await stage(w, a, 'fg_x', 20); await settle(500);
  b.c.close(); await gone(w, b);
  const b2 = await w.join('Brannoc', true); await settle(1_500);
  assert.equal(at(w, b2), 20);
});

test('2200: a step of another quest, taken side by side, does not wait behind the door', async (t) => {
  const { w, a, b } = await two(t);
  await w.walk(a, HALL); door(b); await settle();
  await stage(w, a, 'fg_y', 20);
  await w.walk(b, 'balmora, a shop'); await w.walk(a, CELL); await w.walk(b, CELL);
  await stage(w, a, 'fg_x', 20);
  await until(() => at(w, b) === 20, 'at once', 2_000);
});
