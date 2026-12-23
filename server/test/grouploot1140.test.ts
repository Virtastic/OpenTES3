// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1140: THE BODY OF A PRIVATE FIGHT STAYS WHERE IT FELL. In the game a body lies there for three
// days. The one a party killed in a private fight was on their screens until the next load of the cell, and then
// hidden for good with everything still on it: a friend who stepped out to sell, whose page reloaded, or who
// died to the next enemy never got their share. The loot was kept (finding 069); nothing showed it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldState } from '../src/core/worldstate';
import { TestClient } from './helpers';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', AWAY = '9,9';
const FELL = { x: 4500, y: 4700, z: 12, rotZ: 1 };
const GEAR = [{ id: 'ebony_broadsword', n: 1 }, { id: 'gold_001', n: 100 }];

/** `killers` fight him in a copy of their own, and the copy dies at FELL with GEAR on it. */
async function killed(w: GroupWorld, killers: Friend[]): Promise<void> {
  w.blow(killers[0]!, 50);
  await until(() => w.server.forks.all().length === 1, 'the private fight stands');
  const phase = w.server.forks.all()[0]!.phase;
  w.peer.sendEvent('ActorDeath', { cellKey: GROUP_CELL, epoch: w.epoch, ref: contentRef(50), vphase: phase, deathNo: 1,
    killerPlayerId: killers[0]!.id, killedRecordId: 'townsman', ...FELL });
  await w.peer.waitEvent('ContainerSeedAsk');
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: GROUP_CELL, vphase: phase, contents: GEAR });
  await settle(300);
}
/** The state `f` is sent on walking out and back in. */
async function comesBack(w: GroupWorld, f: Friend): Promise<Body> {
  await w.walk(f, AWAY);
  f.c.inbox.events.length = 0;
  await w.walk(f, GROUP_CELL);
  return stateOf(f);
}
async function stateOf(f: Friend): Promise<Body> {
  const mine = () => eventsOf(f.c, 'WorldCellState').filter((b) => b['cellKey'] === GROUP_CELL);
  await until(() => mine().length > 0, `${f.name} is sent the cell`);
  return mine().pop()!;
}
const has = (b: Body, list: string): boolean => ((b[list] ?? []) as string[]).includes(X);
async function open(f: Friend): Promise<{ id: string; n: number }[] | undefined> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: GROUP_CELL, contents: [] });
  await settle(300);
  return (eventsOf(f.c, 'ContainerState').pop()?.['items'] as { id: string; n: number }[] | undefined)?.map((i) => ({ id: i.id, n: i.n }));
}
let ops = 0;
async function take(f: Friend, itemId: string, n: number): Promise<Body> {
  const opId = ++ops;
  f.c.sendEvent('ContainerOpRequest', { ref: contentRef(50), cellKey: GROUP_CELL, opId, op: 'take', itemId, n });
  await until(() => eventsOf(f.c, 'ContainerOpResult').some((r) => r['opId'] === opId), 'the take is answered');
  return eventsOf(f.c, 'ContainerOpResult').find((r) => r['opId'] === opId)!;
}

test('finding 1140: each of three killers comes back to the body where it fell, with what they left on it', async (t) => {
  const w = await groupWorld(t);
  const [a, b, c] = [await w.join('Avis'), await w.join('Brannoc'), await w.join('Cyra')];
  w.party(a, b, c);
  await settle();
  await killed(w, [a, b, c]);
  assert.equal((await take(a, 'ebony_broadsword', 1))['ok'], true, 'Avis takes the sword before leaving');
  for (const f of [a, b, c]) {
    const s = await comesBack(w, f);
    assert.equal(has(s, 'disabled'), false, `${f.name}: the body is not hidden`);
    assert.equal(has(s, 'deaths'), true, `${f.name}: he lies there dead`);
    assert.deepEqual((s['moved'] as Record<string, unknown>)[X], FELL, `${f.name}: where he fell, not at his own spot`);
  }
  assert.deepEqual(await open(a), [GEAR[1]], 'the gold is still there for Avis');
  assert.deepEqual(await open(b), GEAR, "Brannoc's body is his own");
  assert.equal((await take(b, 'gold_001', 100))['ok'], true);
  assert.deepEqual(await open(c), GEAR, "and Cyra's hers");
});

test('finding 1140: a stranger, and a friend who only came later, see no body of a fight that was not theirs', async (t) => {
  const w = await groupWorld(t);
  const [a, b] = [await w.join('Avis'), await w.join('Brannoc')];
  w.party(a, b);
  await settle();
  await killed(w, [a, b]);
  const s = await w.join('Stranger'), late = await w.join('Dralas');
  const seen = await stateOf(s);
  assert.equal(has(seen, 'deaths') || has(seen, 'disabled') || X in (seen['moved'] as object), false, 'he lives in the shared world');
  w.party(a, late);
  await settle();
  const l = await comesBack(w, late);
  assert.equal(has(l, 'deaths'), false, 'no body Dralas could not open');
  assert.equal(has(l, 'disabled'), true, "in Avis's world he is gone");
});

test('finding 1140: a friend who leaves the party of somebody the man lives for finds the body in the own world again', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis'), lead = await w.join('Brannoc');
  await killed(w, [a]);
  assert.deepEqual((await comesBack(w, a))['deaths'], [X]);
  w.party(lead, a); // Brannoc's world: the man lives in it
  await settle(400);
  const alive = await comesBack(w, a);
  assert.equal(has(alive, 'deaths') || has(alive, 'disabled'), false, "in Brannoc's world he stands");
  a.c.inbox.events.length = 0;
  w.server.social.partyLeave(a.me.accountKey);
  const shown = () => eventsOf(a.c, 'CellSnapshotReplace').filter((b) => b['cellKey'] === GROUP_CELL);
  await until(() => shown().length > 0, 'Avis is sent the room again');
  assert.equal(has(shown().pop()!, 'deaths'), true, 'back in the own world the body lies there');
  assert.deepEqual(await open(a), GEAR);
});

test('finding 1140: after a relog the body lies there, with what was left on it', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  await killed(w, [a]);
  assert.equal((await take(a, 'gold_001', 100))['ok'], true);
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.name === 'Avis'), 'Avis is gone');
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting('Avis');
  c.sendCellChange(GROUP_CELL, 4096, 4096, 0);
  const back = { ...a, c };
  const s = await stateOf(back);
  assert.equal(has(s, 'deaths'), true);
  assert.deepEqual((s['moved'] as Record<string, unknown>)[X], FELL);
  assert.deepEqual(await open(back), [GEAR[0]], 'the sword; the gold was taken');
});

test('finding 1140: a quest script that clears the body away clears it for good', async (t) => {
  const w = await groupWorld(t, {}, { [GROUP_CELL]: { 'c:50:0': { id: 'townsman', ops: ['disable'] } } });
  const a = await w.join('Avis');
  await killed(w, [a]);
  a.c.sendEvent('ObjectEnabled', { ref: contentRef(50), cellKey: GROUP_CELL, enabled: false, script: 'townsmanscript' });
  await settle(300);
  const s = await comesBack(w, a);
  assert.equal(has(s, 'deaths'), false, 'it does not come back');
  assert.equal(has(s, 'disabled'), true);
});

for (const when of ['in the first seconds', 'after the wait']) test(`finding 2364: a quest script clears the body away ${when}, and the simulator answers late: it stays away`, async (t) => {
  const was = WorldState.FORK_CORPSE_WAIT_MS;
  WorldState.FORK_CORPSE_WAIT_MS = 1500;
  t.after(() => { WorldState.FORK_CORPSE_WAIT_MS = was; });
  const w = await groupWorld(t, {}, { [GROUP_CELL]: { 'c:50:0': { id: 'townsman', ops: ['disable'] } } });
  const a = await w.join('Avis');
  w.blow(a, 50);
  await until(() => w.server.forks.all().length === 1, 'the private fight stands');
  const phase = w.server.forks.all()[0]!.phase;
  w.peer.sendEvent('ActorDeath', { cellKey: GROUP_CELL, epoch: w.epoch, ref: contentRef(50), vphase: phase, deathNo: 1, killerPlayerId: a.id, killedRecordId: 'townsman', ...FELL });
  await w.peer.waitEvent('ContainerSeedAsk');
  const clear = async (): Promise<void> => { a.c.sendEvent('ObjectEnabled', { ref: contentRef(50), cellKey: GROUP_CELL, enabled: false, script: 'townsmanscript' }); await settle(200); };
  if (when !== 'after the wait') { assert.equal(w.server.world.forkCorpseAsked(GROUP_CELL, X), true, 'still waiting'); await clear(); }
  await until(() => !w.server.world.forkCorpseAsked(GROUP_CELL, X), 'the ask ran out');
  if (when === 'after the wait') await clear();
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: GROUP_CELL, vphase: phase, contents: GEAR });
  await settle(300);
  const s = await comesBack(w, a);
  assert.deepEqual([has(s, 'deaths'), has(s, 'disabled')], [false, true], 'cleared away for good');
  assert.equal(await open(a), undefined);
});

test('finding 1140: a body too old is gone at the next visit', async (t) => {
  const w = await groupWorld(t);
  const a = await w.join('Avis');
  await killed(w, [a]);
  const doc = await w.server.world['cells'].get(GROUP_CELL);
  doc.forkCorpses![X]!.at -= 7 * 3600_000;
  const s = await comesBack(w, a);
  assert.equal(has(s, 'deaths'), false);
  assert.equal(has(s, 'disabled'), true);
});
