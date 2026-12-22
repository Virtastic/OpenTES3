// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 689): friends who break off a private fight and come back to it within the five
// minutes its wounds are kept: whoever strikes first, the opponent is as wounded as they left him.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', Z = 'c:51:1', FAR = '6,6';
const live = (w: GroupWorld, ref = X) => w.server.world.variants.inCell(CELL).filter((v) => v.refKey === ref && v.state === 'live');
const hp = (w: GroupWorld, ref = X) => live(w, ref)[0]?.stats?.hp?.c;
const wound = async (w: GroupWorld, c: number, index = 50) => {
  const ref = `c:${index}:1`;
  w.peer.sendEvent('ActorStatsDynamic', { ref: contentRef(index), cellKey: CELL, epoch: w.epoch, vphase: live(w, ref)[0]!.phase, hp: { c, b: 100 }, mp: { c: 0, b: 0 }, ft: { c: 1, b: 1 } });
  await until(() => hp(w, ref) === c, 'the wound is known');
};
/** They fight X down to `left` and all walk off; the fight is dropped. */
async function brokenOff(w: GroupWorld, fighters: Friend[], left: number, atOnce = false): Promise<void> {
  w.blow(fighters[0]!, 50);
  await until(() => live(w).length === 1, 'the fight');
  await wound(w, left);
  if (!atOnce) await settle(2300); // the 2 s pass reads his health
  for (const f of fighters) await w.walk(f, FAR);
  await until(() => live(w).length === 0 && w.server.forks.size === 0, 'the fight is dropped');
}

test('finding 689: the friend who comes back with them strikes first', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  await w.walk(c, FAR);
  w.party(a, b, c);
  await brokenOff(w, [a, b], 20);
  for (const f of [a, b, c]) await w.walk(f, CELL);
  w.blow(c, 50); // the blow itself left him 70 of 100
  await until(() => live(w).length === 1, 'they fight him again');
  assert.equal(hp(w), 20, 'he is as wounded as they left him');
});

test('finding 689: in the middle of another fight, struck by the friend who had not fought him', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  await w.walk(c, FAR);
  w.party(a, b, c);
  await brokenOff(w, [a, b], 20);
  for (const f of [a, b, c]) await w.walk(f, CELL);
  w.blow(c, 51);
  await until(() => live(w, Z).length === 1, 'a fight with his neighbour');
  w.blow(c, 50);
  await until(() => live(w).length === 1, 'and he comes into it');
  assert.equal(hp(w), 20);
});

test('finding 689: the blows of the last two seconds before they left count too', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  await brokenOff(w, [a], 20, true);
  await w.walk(a, CELL);
  w.blow(a, 50);
  await until(() => live(w).length === 1, 'the fight goes on');
  assert.equal(hp(w), 20);
});

test('finding 689: a stranger to that fight still meets him whole', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), c = await w.join('Cyra');
  await brokenOff(w, [a], 20);
  w.blow(c, 50);
  await until(() => live(w).length === 1, 'their own fight');
  assert.equal(hp(w), 70);
});
