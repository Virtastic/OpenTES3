// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2555: the friend stands on the scaffold of the leader's stronghold, the leader's next stage takes it away, and the
// friend falls (finding 2381 knew only a change of worlds). And whoever comes out of a door on a wall that is not theirs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, contentRef, settle, until, eventsOf, type Friend, type GroupWorld } from './partygroup';

const SCAFFOLD = 21, YARD = '10,1';
const refs = { [YARD]: { [`c:${SCAFFOLD}:0`]: { id: 'ex_de_scaffold_02', ops: ['enable', 'disable'], stages: [] } } };

/** What the avatar lost when `f`'s engine claims a fall of 35 that knocks them down (roofgone2381.test.ts). */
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
  const hp = eventsOf(w.peer, 'AvatarRestore').filter((v) => v['id'] === f.id).map((v) => v['hp'] as { c?: number } | undefined).find((v) => v?.c !== undefined);
  return hp === undefined ? 0 : 90 - hp.c!;
}
async function holds(w: GroupWorld, cellKey: string): Promise<void> {
  const [x, y] = cellKey.split(',').map((n) => Number(n) * 8192 + 4096);
  w.peer.sendCellChange(cellKey, x!, y!, 0);
  await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === cellKey);
}
/** Both in the yard, the scaffold standing for both; the leader's script switches it. */
async function yard(w: GroupWorld, together: boolean): Promise<[Friend, Friend, (on: boolean) => Promise<void>]> {
  await holds(w, YARD);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  a.c.sendEvent('JournalEntry', { questId: 'ht_stronghold', index: 100 });
  await settle(200);
  if (together) w.party(a, b);
  for (const f of [a, b]) { await w.walk(f, '9,1'); await w.walk(f, YARD); }
  if (together) await until(() => eventsOf(b.c, 'PhaseShift').at(-1)?.['viewing'] === 'party', 'they see the leader\'s yard');
  b.me.groundGoneAt = undefined;
  return [a, b, async (on) => {
    a.c.sendEvent('ObjectEnabled', { ref: contentRef(SCAFFOLD), cellKey: YARD, enabled: on, script: 'Strong1_Construct' });
    await until(() => (w.server.playerStore.getCached(a.charId)?.facts?.[YARD]?.[`c:${SCAFFOLD}:1`]?.t === 'disabled') === !on, 'the leader\'s story has switched it');
  }];
}

test('finding 2555: the leader\'s next stage takes the scaffold from under the friend: that fall costs nothing, the next one does', async (t) => {
  const w = await groupWorld(t, {}, refs);
  const [, b, set] = await yard(w, true);
  await set(false);
  assert.equal(await fallCosts(w, b), 0, 'nobody dies of somebody else\'s building');
  assert.equal(await fallCosts(w, b), 35, 'and only that one');
});

test('finding 2555: something set up beside the friend is no reason to fall', async (t) => {
  const w = await groupWorld(t, {}, refs);
  const [, b, set] = await yard(w, true);
  await set(false);
  b.me.groundGoneAt = undefined;
  await set(true);
  assert.equal(await fallCosts(w, b), 35);
});

test('finding 2555: a stranger in the yard sees their own scaffold, which stands: their fall is their own', async (t) => {
  const w = await groupWorld(t, {}, refs);
  const [, b, set] = await yard(w, false);
  await set(false);
  assert.equal(await fallCosts(w, b), 35);
});

test('finding 2555: the one whose story it is pays for a fall, as in the original', async (t) => {
  const w = await groupWorld(t, {}, refs);
  const [a, , set] = await yard(w, true);
  a.me.groundGoneAt = undefined;
  await set(false);
  assert.equal(await fallCosts(w, a), 35);
});

for (const [door, cell] of [['Fort Frostmoth, Curtain Wall', '-22,17'], ['Vivec, Guild of Mages', '-9,4']] as const) {
  test(`finding 2555: they arrive at ${cell} other than on foot, where a wall or a scaffold may stand for somebody else only`, async (t) => {
    const w = await groupWorld(t, {}, refs);
    await holds(w, cell);
    const b = await w.join('Brannoc');
    await w.walk(b, door); await w.walk(b, cell);
    assert.equal(await fallCosts(w, b), 0);
    assert.equal(await fallCosts(w, b), 35, 'and only that one');
  });
}
