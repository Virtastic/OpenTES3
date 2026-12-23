// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1881: a hatch or ladder that leads a few steps on in the same room. The page says it was a door, and
// the sim peer must hear that, or it takes the short move for walking and leaves the player's companion a floor below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, GROUP_CELL } from './partygroup';

type Move = { cellKey: string; id: number; door?: boolean };

test('finding 1881: the sim peer is told that a short move in one room was a door', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  const move = async (body: { cellKey: string; x: number; y: number; z: number; door?: boolean }): Promise<boolean> => {
    w.peer.inbox.events.length = 0;
    a.c.sendEvent('PlayerCellChange', body);
    const e = await w.peer.waitEvent('PlayerCellChange', (v) => (v as Move).id === a.id && (v as Move).cellKey === body.cellKey);
    return (e.value as Move).door === true;
  };
  const hall = 'Balmora, Guild of Fighters';
  assert.equal(await move({ cellKey: hall, x: 0, y: 0, z: 0, door: true }), false, 'into the room: a door by its cell already');
  assert.equal(await move({ cellKey: hall, x: 0, y: 50, z: 160, door: true }), true, 'through the hatch');
  assert.equal(await move({ cellKey: hall, x: 0, y: 90, z: 160 }), false, 'any other declared move');
  assert.equal(await move({ cellKey: GROUP_CELL, x: 4096, y: 4096, z: 0 }), false);
});
