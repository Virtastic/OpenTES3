// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1958: three lists of a character's record were shorter than the game is long. Counted in the three content
// files: 3,441 people are placed, and 127 kinds of things have a script that remembers something.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, contentRef, until } from './partygroup';

const PEOPLE = 3441, THINGS = 127;

test('finding 1958: who has met everybody and carries everything loses nothing by one more', async (t) => {
  const w = await groupWorld(t), a = await w.join('Avis');
  const key = (i: number): string => `c:${10_000 + i}:1`;
  const items = Array.from({ length: THINGS }, (_, i) => ({ id: `thing_${i}`, n: 1 }));
  w.server.playerStore.update(a.charId, (d) => {
    d.dispositions = Object.fromEntries(Array.from({ length: PEOPLE - 1 }, (_, i) => [key(i), { cellKey: '9,9', d: 90, m: 40 }]));
    d.talkedTo = Array.from({ length: PEOPLE - 1 }, (_, i) => key(i));
    d.inventory = items;
    d.itemVars = Object.fromEntries(items.slice(1).map((i) => [i.id, { doonce: 1 }]));
  });
  const doc = () => w.server.playerStore.getCached(a.charId)!;
  a.c.sendEvent('ScriptDisposition', { ref: contentRef(77), cellKey: '0,0', mod: 20 });
  a.c.sendEvent('PlayerTalkedTo', { list: [{ ref: contentRef(77) }] });
  a.c.sendEvent('ItemScriptVars', { id: 'thing_0', vars: { usering: 1 } });
  await until(() => doc().dispositions?.['c:77:1'] !== undefined && doc().talkedTo!.includes('c:77:1'), 'both are on record');
  const lost = [
    ['what the others think of the character', PEOPLE - Object.keys(doc().dispositions!).length],
    ['who has met them', PEOPLE - doc().talkedTo!.length],
    ['what a thing remembers', THINGS - Object.keys(doc().itemVars!).length],
  ].filter(([, n]) => n !== 0);
  assert.deepEqual(lost, []);
});
