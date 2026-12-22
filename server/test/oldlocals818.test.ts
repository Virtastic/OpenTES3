// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 818: WHAT THE SAVED WORLD ALREADY HOLDS. The place a script moved a thing to was never saved, but the
// script's memory of it was: Shishi's skull (doOnce 2, a timer past its end), a trader's bar door (open 1). Such values
// are not filed any more (finding 187), and a character's own old ones are not replayed. The shared world's old ones
// were, to every sim peer that starts: a dead skull under a slab that is shut.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { CellDoc } from '../src/persist/cellstore';
import { groupWorld, type Body } from './partygroup';

const SKULL = 84600, GUARD = 84588;
const TABLE = { shishi: { [`c:${SKULL}:0`]: { doonce: [1, 2], timer: ['*'] } } };

test('finding 818: a sim peer is not told the old "already moved" of a skull; other saved memories stay', async (t) => {
  const w = await groupWorld(t, {}, undefined, { 'menu-locals.json': TABLE });
  const a = await w.join('Avis');
  const k = (i: number) => `c:${i}:1`;
  const cells = (w.server.world as unknown as { cells: { get(k: string): Promise<CellDoc>; markDirty(k: string): void } }).cells;
  const doc = await cells.get('shishi');
  doc.memberVars = { [k(SKULL)]: { doonce: 2, timer: 5.02 }, [k(GUARD)]: { state: 3 } };
  cells.markDirty('shishi');
  w.peer.sendCellChange('shishi', 0, 0, 0);
  const seen = async (c: typeof a.c) => ((await c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === 'shishi')).value as Body)['memberVars'] as Record<string, unknown>;
  const forPeer = await seen(w.peer);
  assert.deepEqual(Object.keys(forPeer[k(SKULL)] ?? {}), [], 'the skull works');
  assert.deepEqual(forPeer[k(GUARD)], { state: 3 });
  await w.walk(a, 'shishi');
  assert.deepEqual(Object.keys((await seen(a.c))[k(SKULL)] ?? {}), [], 'for a player\'s own game too');
});
