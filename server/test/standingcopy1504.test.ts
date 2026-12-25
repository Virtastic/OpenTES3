// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1504: findings 1533 and 268 together. A quest has taken an NPC to another place for this character
// only (Mehra Milo to Holamayan); for everybody else the shared one stands at home. One's standing is given back where
// one's own copy stands, and the shared one, whom this character does not see, does not take it home with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { setFact } from '../src/phase/facts';

const X = 'c:50:1', PLACE = 'Holamayan Monastery', FAR = 'Balmora, Council Club';
const REFS = { [CELL]: { 'c:50:0': { id: 'mehra milo' } } };
type Said = { cellKey: string; own?: number; personal?: number };
const kept = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.dispositions?.[X];
const taken = (w: GroupWorld, f: Friend) => setFact(w.server.playerStore, f.charId, CELL, X, { t: 'moved', cell: PLACE, pos: [0, 0, 0], rot: [0, 0, 0] });
const wonOver = (w: GroupWorld, f: Friend, cell: string) => w.server.quests.notePersonalDisposition(f.me, { kind: 'ref', key: X, index: 50, contentFile: 1 } as never, cell, 80, 40);
/** The simulator speaks of the shared one, at home. */
const speaks = async (w: GroupWorld, disposition: number) => { w.peer.sendEvent('ActorDisposition', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, disposition }); await settle(300); };
/** What a character who has just come back is told on entering `cell`. */
const told = async (w: GroupWorld, f: Friend, cell: string): Promise<Said[]> => {
  f.c.inbox.events.length = 0;
  await w.walk(f, cell);
  await settle(200);
  return f.c.inbox.events.filter((e) => e.name === 'ActorDisposition' && (e.value as Said).own !== undefined).map((e) => e.value as Said);
};
const again = async (w: GroupWorld, f: Friend): Promise<Friend> => { f.c.close(); await f.c.closed; await settle(300); return w.join(f.name, true); };

test('finding 1504: won over at the place a quest took them to, and still so after a visit to where the others see them', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  let a = await w.join('Avis');
  await w.join('Brannoc');
  taken(w, a);
  a = await again(w, a); // the record as the server reads it at a login
  await w.walk(a, PLACE);
  wonOver(w, a, PLACE);
  await w.walk(a, CELL);
  await settle(2500); // the simulator has been told whose world holds whom
  await speaks(w, 40);
  assert.equal(kept(w, a)?.cellKey, PLACE, 'the shared one is not theirs');
  a = await again(w, a);
  await w.walk(a, FAR);
  assert.deepEqual((await told(w, a, PLACE)).map((s) => s.personal), [40]);
});

test('finding 1504: won over at home, then taken elsewhere by the quest: they know the character there after a login', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  let a = await w.join('Avis');
  wonOver(w, a, CELL);
  taken(w, a);
  a = await again(w, a);
  await w.walk(a, FAR);
  const said = await told(w, a, PLACE);
  assert.deepEqual(said.map((s) => [s.cellKey, s.personal]), [[PLACE, 40]]);
});

test('finding 1504 control: the shared one who has moved is met there as before (1533)', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  wonOver(w, a, FAR);
  await speaks(w, 40);
  assert.equal(kept(w, a)?.cellKey, CELL);
});
