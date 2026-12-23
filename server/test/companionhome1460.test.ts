// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1460: YOU COME BACK TO WHERE YOU HIRED HIM BEFORE HE DOES. The leader always arrives first. The home
// cell's state hid the NPC (he is filed as away), the client has one object for him, the one walking with the player, and
// he was gone from the screen for good. The state now says where he is (`elsewhere`); the client's half is in the Lua runner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as HOME, type Body, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const X = 'c:50:1', FAR = '6,6', THIRD = '6,7', NEXT = '0,1', ROOM = 'a cellar';
const REFS = { [HOME]: { 'c:50:0': { id: 'botrir' } } };
const centre = (cell: string) => { const m = /^(-?\d+),(-?\d+)$/.exec(cell); return m ? { x: Number(m[1]) * 8192 + 4096, y: Number(m[2]) * 8192 + 4096 } : { x: 0, y: 0 }; };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const keyOf = (w: GroupWorld, f: Friend, cell: string) => w.server.world.avatarPhaseKey(f.me, cell);
const epochs = new WeakMap<GroupWorld, Map<string, number>>();

/** The peer holds `cell` (once). */
async function held(w: GroupWorld, cell: string): Promise<number> {
  if (cell === HOME) return w.epoch;
  const known = epochs.get(w) ?? new Map<string, number>();
  epochs.set(w, known);
  if (!known.has(cell)) {
    const { x, y } = centre(cell);
    w.peer.sendCellChange(cell, x, y, 0);
    known.set(cell, ((await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === cell)).value as { epoch: number }).epoch);
  }
  return known.get(cell)!;
}
/** The copy `f` sees in `from` walks into `to`. */
async function crosses(w: GroupWorld, f: Friend, from: string, to: string): Promise<void> {
  const epoch = await held(w, from), vphase = keyOf(w, f, from)!, before = live(w, to).length;
  w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch, ref: contentRef(50), vphase, toCellKey: to, ...centre(to), z: 0, rotZ: 0 });
  await until(() => live(w, to).length > before, `he is in ${to}`);
  await settle(150);
}
const hire = (w: GroupWorld, f: Friend) => assert.equal(w.server.world.onEscortOrder?.(f.me, HOME, HOME, X), 'forked');
/** Goes to `cell`; the last state of the home cell sent since, if any. */
async function goes(w: GroupWorld, f: Friend, cell: string): Promise<Body | undefined> {
  f.c.inbox.events.length = 0;
  await w.walk(f, cell);
  await settle(200);
  return eventsOf(f.c, 'WorldCellState').filter((b) => b['cellKey'] === HOME).at(-1);
}
const hidden = (b: Body | undefined) => (b?.['disabled'] as string[]).includes(X);
const elsewhere = (b: Body | undefined) => (b?.['elsewhere'] as Record<string, string> | undefined)?.[X];
/** Moves of him into `cell` that `f` was told since the last goes(). */
const told = (f: Friend, cell: string) => eventsOf(f.c, 'ActorCellChange').filter((b) => b['toCellKey'] === cell && b['phased'] === true).length;

for (const [how, away] of [['over the border or by a strider', FAR], ['through a door', ROOM]] as const) {
  test(`finding 1460: back at his home before he is (${how}): the home says where he is, and he comes after`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis');
    hire(w, a);
    await held(w, away);
    await goes(w, a, away);
    await crosses(w, a, HOME, away);
    const home = await goes(w, a, HOME);
    assert.equal(hidden(home), true, 'he is not at home yet');
    assert.equal(elsewhere(home), away, 'because he is over there: the one who walks with Avis stays');
    await crosses(w, a, away, HOME);
    assert.equal(told(a, HOME), 1, 'Avis is told that he comes in');
    await goes(w, a, away); // he stands at home now: nothing hides him there
    const again = await goes(w, a, HOME);
    assert.equal(hidden(again), false);
    assert.equal(elsewhere(again), undefined);
  });
}

test('finding 1460: he steps over the border into his home before Avis does: nothing hides him', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  hire(w, a);
  await held(w, NEXT);
  await goes(w, a, NEXT);
  await crosses(w, a, HOME, NEXT);
  await goes(w, a, '0,2'); // the home is out of sight, and comes into it again:
  assert.equal(elsewhere(await goes(w, a, NEXT)), NEXT, 'he walks beside Avis and must stay on the screen');
  await crosses(w, a, NEXT, HOME);
  await goes(w, a, '0,2');
  assert.equal(hidden(await goes(w, a, NEXT)), false);
  assert.equal(live(w, HOME).length, 1);
});

test('finding 1460: a friend who waits at his home sees him walk in, also one who logs in there', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  hire(w, a);
  await held(w, FAR);
  await goes(w, a, FAR); await goes(w, b, FAR);
  await crosses(w, a, HOME, FAR);
  // Brannoc's game starts anew at the NPC's home: its object stands there, hidden, and never went anywhere.
  b.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === b.charId), 'Brannoc is gone');
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting('Brannoc');
  c.sendCellChange(HOME, 4096, 4096, 0);
  await c.waitUntil(() => w.server.roster.inWorld().some((p) => p.charId === b.charId && p.cellKey === HOME), 'Brannoc is back');
  b.c = c; b.me = w.server.roster.inWorld().find((p) => p.charId === b.charId)!; b.id = b.me.id; w.awake(b);
  await until(() => eventsOf(c, 'WorldCellState').some((s) => s['cellKey'] === HOME && elsewhere(s) === FAR), 'the home names where he is', 6000);
  await goes(w, a, HOME);
  c.inbox.events.length = 0;
  await crosses(w, a, FAR, HOME);
  assert.equal(told(b, HOME), 1, 'Brannoc is told');
});

test('finding 1460: he goes on to a third cell while Avis is past his home already', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  hire(w, a);
  await held(w, FAR); await held(w, THIRD);
  await goes(w, a, FAR);
  await crosses(w, a, HOME, FAR);
  await goes(w, a, HOME); await goes(w, a, THIRD);
  await crosses(w, a, FAR, THIRD);
  assert.ok(told(a, THIRD) >= 1); // next to each other: said once for each cell
  assert.equal(elsewhere(await goes(w, a, HOME)), THIRD);
});

test('finding 1460: two strangers with the same man: each is told of their own only', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), d = await w.join('Dura');
  hire(w, a); hire(w, d);
  assert.equal(live(w, HOME).length, 2);
  await held(w, FAR);
  await goes(w, a, FAR);
  d.c.inbox.events.length = 0;
  await crosses(w, a, HOME, FAR);
  const home = await goes(w, a, HOME);
  assert.equal(elsewhere(home), FAR);
  await crosses(w, a, FAR, HOME);
  assert.equal(told(a, HOME), 1);
  assert.equal(told(d, FAR) + told(d, HOME), 0, "Dura's own stood beside Dura all the time");
  assert.equal(live(w, HOME).length, 2);
});

test('finding 1460: dead or gone from the story while away: hidden at home, and nobody says "elsewhere"', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), d = await w.join('Dura');
  hire(w, a); hire(w, d);
  await held(w, FAR);
  for (const f of [a, d]) { await goes(w, f, FAR); await crosses(w, f, HOME, FAR); }
  w.peer.sendEvent('ActorDeath', { cellKey: FAR, epoch: await held(w, FAR), ref: contentRef(50), vphase: keyOf(w, a, FAR)!, deathNo: 1, killerPlayerId: a.id, killedRecordId: 'botrir' });
  await until(() => w.server.playerStore.getCached(a.charId)?.facts?.[HOME]?.[X]?.t === 'dead', 'he fell');
  const { setFact } = await import('../src/phase/facts');
  setFact(w.server.playerStore, d.charId, HOME, X, { t: 'disabled' });
  for (const f of [a, d]) {
    const home = await goes(w, f, HOME);
    assert.equal(hidden(home), true, `${f.name}: he does not stand at home`);
    assert.equal(elsewhere(home), undefined, `${f.name}: and no body of his is kept on the screen`);
  }
});

test('finding 1460: told to wait elsewhere, he waits there, not at home; the same for one a quest moved', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), d = await w.join('Dura');
  hire(w, a);
  await held(w, FAR);
  await goes(w, a, FAR);
  await crosses(w, a, HOME, FAR);
  assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X, true), true);
  assert.equal(elsewhere(await goes(w, a, HOME)), FAR);
  const { setFact } = await import('../src/phase/facts');
  setFact(w.server.playerStore, d.charId, HOME, X, { t: 'moved', cell: ROOM, pos: [1, 2, 3], rot: [0, 0, 0] });
  await goes(w, d, FAR);
  assert.equal(elsewhere(await goes(w, d, HOME)), ROOM);
});
