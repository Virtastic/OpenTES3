// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2381: a friend stands on the owner's tower, the owner signs out (or leaves, or goes far away). The tower goes with
// them, and the friend's engine reports the fall: it was nobody's fault and costs nothing. Any other fall costs what it did.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, contentRef, settle, until, eventsOf, type Friend, type GroupWorld } from './partygroup';

const TOWER = 20, YARD = '10,1';
const refs = { [YARD]: { [`c:${TOWER}:0`]: { id: 'ex_t_pc_hold_tower', ops: ['enable', 'disable'], stages: [] } } };

/** What the avatar lost when `f`'s engine claims a fall of 35 that knocks them down. */
async function fallCosts(w: GroupWorld, f: Friend): Promise<number> {
  const bars = { hp: { c: 90, b: 100 }, mp: { c: 50, b: 50 }, ft: { c: 100, b: 100 } };
  f.c.inbox.events.length = 0; w.peer.inbox.events.length = 0;
  const say = (): void => w.peer.sendEvent('AvatarStatsBatch', { entries: [{ id: f.id, ...bars }] });
  say();
  const timer = setInterval(say, 150);
  try {
    await until(() => eventsOf(f.c, 'SelfStats').some((v) => (v['hp'] as { c?: number } | undefined)?.c === 90), 'the bars of the simulator');
    w.peer.inbox.events.length = 0;
    f.c.sendEvent('PlayerStatsDynamic', { hp: { c: 90, b: 100, fall: 35, kd: true } });
    await settle(500);
  } finally { clearInterval(timer); }
  const got = eventsOf(w.peer, 'AvatarRestore').filter((v) => v['id'] === f.id);
  const kd = got.some((v) => v['kd'] === true), hp = got.map((v) => v['hp'] as { c?: number } | undefined).find((v) => v?.c !== undefined);
  assert.equal(kd, hp !== undefined, 'laid flat by the falls that hurt, and by no other');
  return hp === undefined ? 0 : 90 - hp.c!;
}
async function onTheTower(w: GroupWorld): Promise<[Friend, Friend]> {
  w.peer.sendCellChange(YARD, 10 * 8192 + 4096, 8192 + 4096, 0);
  await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === YARD);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  a.c.sendEvent('JournalEntry', { questId: 'ht_stronghold', index: 100 });
  await w.walk(b, '9,1'); await w.walk(b, YARD);
  b.c.sendEvent('ObjectEnabled', { ref: contentRef(TOWER), cellKey: YARD, enabled: false, script: 'Strong1_Complete' });
  await settle(250);
  w.party(a, b);
  await w.walk(a, YARD);
  await until(() => eventsOf(b.c, 'PhaseShift').at(-1)?.['viewing'] === 'party', 'they see the tower');
  b.me.groundGoneAt = undefined; // the way here is long ago
  return [a, b];
}

test('finding 2381: a fall is a fall while the tower stands', async (t) => {
  const w = await groupWorld(t, {}, refs);
  const [, b] = await onTheTower(w);
  assert.equal(await fallCosts(w, b), 35);
});

test('finding 2381: the owner signs out, and the tower goes from under the friend: that fall costs nothing, the next one does', async (t) => {
  const w = await groupWorld(t, {}, refs);
  const [a, b] = await onTheTower(w);
  await a.c.close();
  await until(() => eventsOf(b.c, 'PhaseShift').at(-1)?.['viewing'] === 'own', 'in their own world');
  assert.equal(await fallCosts(w, b), 0, 'nobody dies of somebody else\'s log-out');
  assert.equal(await fallCosts(w, b), 35, 'and only that one: the next jump hurts again');
});

test('finding 2381: out of the upper door of a tower that does not stand for them; walking there changes nothing', async (t) => {
  const w = await groupWorld(t, {}, refs);
  const [, b] = await onTheTower(w);
  await w.walk(b, 'Tel Uvirith, Tower Upper'); await w.walk(b, YARD);
  assert.equal(await fallCosts(w, b), 0);
  b.me.groundGoneAt = undefined;
  await w.walk(b, '9,1'); await w.walk(b, YARD);
  assert.equal(await fallCosts(w, b), 35);
});

test('finding 2381: ten seconds later a fall is their own', async (t) => {
  const w = await groupWorld(t, {}, refs);
  const [a, b] = await onTheTower(w);
  await a.c.close();
  await until(() => eventsOf(b.c, 'PhaseShift').at(-1)?.['viewing'] === 'own', 'in their own world');
  b.me.groundGoneAt! -= 10_000;
  assert.equal(await fallCosts(w, b), 35);
});

for (const [what, far] of [['at a stronghold', false], ['anywhere else', true]] as const) {
  test(`finding 2381: the connection goes in the middle of that fall, and they come back to the end of it (${what})`, async (t) => {
    const w = await groupWorld(t, {}, refs);
    const [a, b] = await onTheTower(w);
    await a.c.close();
    await until(() => eventsOf(b.c, 'PhaseShift').at(-1)?.['viewing'] === 'own', 'in their own world');
    assert.notEqual(b.me.groundGoneAt, undefined);
    await b.c.close();
    await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Brannoc'), 'gone');
    if (far) w.peer.sendCellChange('0,0', 4096, 4096, 0);
    const again = await w.join('Brannoc', true); // lands in 0,0, where nobody builds
    if (!far) await w.walk(again, YARD);
    assert.equal(await fallCosts(w, again), 0);
    assert.equal(await fallCosts(w, again), 35, 'and only that one');
  });
}
