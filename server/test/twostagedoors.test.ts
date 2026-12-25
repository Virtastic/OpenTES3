// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (rooms lane): A DOOR THAT A PERSON'S SCRIPT, A LINE OR A GLOBAL SCRIPT CHANGES, with two parties at
// different stages in front of it. In the retail game all of them are changed by the player's own scripts (steam816.test.ts). Each party has
// its own door: what one's quest locks, opens or takes away is nothing to the other, now and at the next visit.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const LOCKED = 70, GONE = 71; // Velas Manor's and Ignatius's kind of door; Rigmor's and Thirsk's
const REFS = { [CELL]: { [`c:${LOCKED}:0`]: { id: 'quest door', ops: ['lock', 'unlock'] }, [`c:${GONE}:0`]: { id: 'other door', ops: ['enable', 'disable'] } } };
const key = (i: number): string => `c:${i}:1`;

async function two(t: TestContext) {
  const w = await groupWorld(t, { limits: { harness: true, maxConnsPerIp: 32, loginPerMinPerIp: 60 } }, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra'), d = await w.join('Dralas');
  w.party(a, b);
  w.party(c, d);
  await settle();
  return { w, a, b, c, d };
}
const script = (f: Friend, index: number, kind: string, args: Record<string, number> = {}): void =>
  f.c.sendEvent('ScriptEffect', { ref: contentRef(index), cellKey: CELL, kind, args, script: 'questscript' });
const shows = (f: Friend, enabled: boolean): void => f.c.sendEvent('ObjectEnabled', { ref: contentRef(GONE), cellKey: CELL, enabled });
/** What `f`'s screen was told about the two doors since the last look. */
const told = (f: Friend): string[] => {
  const out = f.c.inbox.events.filter((e) => ['ObjectLock', 'ObjectEnabled'].includes(e.name)).map((e) => {
    const v = e.value as { ref?: { __refnum?: { index?: number } }; lockLevel?: number; enabled?: boolean };
    return `${v.ref?.__refnum?.index} ${e.name === 'ObjectLock' ? `lock ${v.lockLevel ?? 'off'}` : `shows ${String(v.enabled)}`}`;
  });
  f.c.inbox.events.length = 0;
  return out;
};
/** The two doors as `f` finds them on coming back into the cell. */
async function finds(w: GroupWorld, f: Friend): Promise<{ lock: unknown; hidden: boolean }> {
  await w.walk(f, '9,9');
  f.c.inbox.events.length = 0;
  await w.walk(f, CELL);
  await settle(300);
  const doc = f.c.inbox.events.filter((e) => e.name === 'WorldCellState' && (e.value as Body)['cellKey'] === CELL).map((e) => e.value as Body).at(-1) ?? {};
  const row = (m: unknown, i: number): unknown => (m as Record<string, unknown> | undefined)?.[key(i)];
  return { lock: (row(doc['locks'], LOCKED) as { lockLevel?: number } | undefined)?.lockLevel, hidden: ((doc['disabled'] ?? []) as string[]).includes(key(GONE)) };
}

test('one party\'s quest locks a door: the other\'s stays as it was, and opening theirs does not open the first', async (t) => {
  const { w, a, b, c, d } = await two(t);
  for (const f of [a, b, c, d]) told(f);
  script(a, LOCKED, 'lock', { level: 100 });
  await settle(400);
  assert.ok(told(b).includes(`${LOCKED} lock 100`), 'the friend beside Avis has it too');
  for (const f of [c, d]) assert.deepEqual(told(f), [], `${f.name} was told nothing`);
  assert.equal((await finds(w, c)).lock, undefined);
  for (const f of [a, b]) told(f);
  script(c, LOCKED, 'unlock');
  await settle(400);
  for (const f of [a, b]) assert.deepEqual(told(f), [], `${f.name}'s door was not opened`);
  assert.equal((await finds(w, b)).lock, 100, 'locked at the next visit');
  assert.notEqual((await finds(w, d)).lock, 100);
});

test('one party\'s quest takes a door away: the other\'s stands, now and at the next visit', async (t) => {
  const { w, a, b, c, d } = await two(t);
  for (const f of [a, b, c, d]) told(f);
  shows(a, false);
  await settle(400);
  assert.ok(told(b).includes(`${GONE} shows false`), 'gone for the friend beside Avis');
  for (const f of [c, d]) assert.deepEqual(told(f), [], `${f.name} was told nothing`);
  assert.equal((await finds(w, b)).hidden, true, 'still gone at the next visit');
  assert.equal((await finds(w, d)).hidden, false);
  for (const f of [a, b]) told(f);
  shows(c, true);
  await settle(400);
  for (const f of [a, b]) assert.deepEqual(told(f), [], `${f.name} did not get it back`);
});
