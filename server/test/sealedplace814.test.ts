// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 814: a script puts the player into Hircine's maze, Sotha Sil or Magas Volar, where no door leads
// back. The original leaves everybody who follows the player where they stand. The sim peer brought them along: a
// pilgrim on their way to a shrine was dropped among Hircine's hounds, and one who lost sight of the player in there
// could not be reached again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { entersSealedPlace } from '../src/core/questplace';
import { groupWorld, GROUP_CELL } from './partygroup';

type Move = { cellKey: string; id: number; alone?: boolean };

test('finding 814: nobody is brought along into the three places without a door; inside and on the way out they are', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  const move = async (cellKey: string, x = 0, y = 0, z = 0): Promise<boolean> => {
    w.peer.inbox.events.length = 0;
    a.c.sendCellChange(cellKey, x, y, z);
    const e = await w.peer.waitEvent('PlayerCellChange', (v) => (v as Move).id === a.id && (v as Move).cellKey === cellKey);
    return (e.value as Move).alone === true;
  };
  assert.equal(await move('Solstheim, Mortrag Glacier: Entry'), true, 'the hunt begins: the escort stays outside');
  assert.equal(await move('Solstheim, Mortrag Glacier: Outer Ring'), false, 'a door in there');
  assert.equal(await move(GROUP_CELL, 4096, 4096), false, 'the way out: whoever is there comes along');
  assert.equal(await move('Sotha Sil, Outer Flooded Halls'), true);
  assert.equal(await move('Sotha Sil, Inner Flooded Halls'), false);
  assert.equal(await move('Mournhold Temple: High Chapel'), false);
  assert.equal(await move('Magas Volar'), true);
  assert.equal(await move('Tower of Tel Fyr, Hall of Fyr'), false);
  assert.equal(await move('Valenvaryon, Propylon Chamber'), false, 'a propylon chamber has a door: as before');
});

test('finding 814: which moves', () => {
  assert.equal(entersSealedPlace('0,0', 'sotha sil, dome of udok'), true);
  assert.equal(entersSealedPlace('Magas Volar', 'Magas Volar'), false);
  assert.equal(entersSealedPlace('Sotha Sil, Dome of Udok', 'Sotha Sil, Hall of Theuda'), false);
  assert.equal(entersSealedPlace(undefined, 'Magas Volar'), true, 'a login there: nobody is with them yet');
  assert.equal(entersSealedPlace('0,0', 'Solstheim, Gloomy Cave'), false);
});
