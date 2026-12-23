// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1468: A QUEST TARGET LURED INTO THE NEXT CELL AND KILLED THERE. Its killer's `dead` fact was filed under the cell
// where it fell. After the reset it rises at home, and there nothing said it was dead for them: it stood alive again for its killer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, PEER_PASS, R, evs, questWorld, settle, type Body } from './questmpworld';
import { TestClient } from './helpers';

const N = 71, ID = 'bandit_boss';
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

/** Two simulators: one has the target's home, the other the cell it is lured into. `a` and `b` stand in the second. */
async function lured(t: test.TestContext, cell: string, { broughtBy }: { broughtBy?: 'a' } = {}) {
  const w = await questWorld(t, { [N]: ID }, { storyKills: { [ID]: [{ quest: 'tq', index: 10 }] },
    tables: { ...(broughtBy ? { 'phase-refs.json': { [CELL]: { [`c:${N}:0`]: { id: ID, ops: ['enable'], stages: ['tq:5'] } } } } : {}),
      'actor-homes.json': { [CELL]: { [`c:${N}:0`]: 1 } }, 'script-classes.json': { bossdeath: { run: 'client' } } }, config: { sharing: { scriptClasses: true } } });
  const a = await w.join('Ana'), b = await w.join('Bo');
  const east = await TestClient.simPeer(w.server.port, PEER_PASS, 'PeerEast');
  t.after(() => east.close());
  east.sendCellChange(cell, 8300, 100, 0);
  const { epoch } = (await east.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === cell)).value as { epoch: number };
  const go = async (p: Who, to: string): Promise<void> => { p.c.sendCellChange(to, to === CELL ? 100 : 8300, 100, 0); await settle(300); };
  if (broughtBy) {
    (await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL)).enabled = { [K(N)]: false };
    a.c.sendEvent('ObjectEnabled', { ref: R(N), cellKey: CELL, enabled: true, script: '@dialogue:giver' });
    await a.c.waitUntil(() => w.fact(a, N)?.t === 'enabled', 'brought in');
  }
  await go(a, cell); await go(b, cell);
  w.peer.sendEvent('ActorCellChange', { ref: R(N), cellKey: CELL, epoch: w.epoch, toCellKey: cell, x: 8300, y: 100, z: 0, rotZ: 0 });
  await settle(300);
  const at = { ref: R(N), cellKey: cell, epoch };
  const factOf = (p: Who, where: string) => w.server.playerStore.getCached(p.charId)?.facts?.[where]?.[K(N)]?.t;
  /** The target as `p` is told of it on coming home. */
  const atHome = async (p: Who): Promise<string> => {
    await go(p, '60,60');
    p.c.inbox.events.length = 0;
    await go(p, CELL);
    const s = evs(p.c, 'WorldCellState').filter((v) => v['cellKey'] === CELL).at(-1);
    assert.ok(s, `${p.name} is sent the home cell`);
    return ((s['disabled'] as string[] | undefined) ?? []).includes(K(N)) || ((s['deaths'] as string[] | undefined) ?? []).includes(K(N)) ? 'gone' : 'stands';
  };
  return { ...w, a, b, east, epoch, at, go, factOf, atHome };
}

for (const cell of ['1,0', '30,30', 'some cave']) test(`killed in ${cell}, away from home: dead for its killer at home as well, and for nobody else`, async (t) => {
  const w = await lured(t, cell);
  w.east.sendEvent('ActorHitBy', { ...w.at, by: w.a.id });
  w.east.sendEvent('ActorDeath', { ...w.at, deathNo: 1, killedRecordId: ID, killerPlayerId: w.east.playerId, hitters: [w.a.id], x: 8400, y: 120, z: 5, rotZ: 1 });
  await w.a.c.waitEvent('WorldKillCount', (v) => (v as Body)['refId'] === ID);
  await settle(300);
  assert.equal(evs(w.a.c, 'ActorDeath').length, 1, 'the killer sees one death');
  assert.equal(evs(w.a.c, 'ActorOnDeath').length, 1, 'and reads it once');
  assert.equal(evs(w.a.c, 'ObjectEnabled').filter((v) => v['enabled'] === false).length, 0, 'the body is not taken from under their eyes');
  // The body is theirs to search where it fell.
  w.a.c.sendEvent('ContainerOpen', { ref: R(N), cellKey: cell, contents: [{ id: 'iron dagger', n: 2 }] });
  await w.east.waitEvent('ContainerSeedAsk', undefined, 2_000).then(() => w.east.sendEvent('ContainerOpen', { ref: R(N), cellKey: cell, contents: [{ id: 'iron dagger', n: 2 }] }), () => undefined);
  await settle(200);
  w.a.c.sendEvent('ContainerOpRequest', { ref: R(N), cellKey: cell, opId: 7, op: 'take', itemId: 'iron dagger', n: 1 });
  assert.equal(((await w.a.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === 7)).value as Body)['ok'], true, 'the killer searches the body');
  // Two hours later it stands at home again.
  (w.server.world as unknown as { cells: { worldM7(): { time: { day: number } } } }).cells.worldM7().time.day += 1;
  await w.go(w.b, '60,60'); await w.go(w.b, cell);
  await w.east.waitEvent('ActorRevive');
  w.east.sendEvent('ActorRevive', w.at);
  w.east.sendEvent('ActorCellChange', { ...w.at, toCellKey: CELL, x: 100, y: 100, z: 0, rotZ: 0 });
  await settle(300);
  // Finding 1720: what the killer had left on it lies there for them, now that it lives again for the others.
  const frame = async (p: Who, at: string): Promise<Body> => { // what `p` is told on coming there from far away
    await w.go(p, '60,60');
    p.c.inbox.events.length = 0;
    await w.go(p, at);
    return evs(p.c, 'WorldCellState').filter((v) => v['cellKey'] === at).at(-1)!;
  };
  const there = await frame(w.a, cell);
  // Finding 1723: and the page is told so. It has ONE object for them, whose place is at home, often next door.
  assert.deepEqual((there['foreign'] as Record<string, Body> | undefined)?.[K(N)], { from: CELL, x: 8400, y: 120, z: 5, rotZ: 1 }, 'the body is brought there from home');
  assert.ok((there['deaths'] as string[]).includes(K(N)), 'as a body');
  w.a.c.sendEvent('ContainerOpRequest', { ref: R(N), cellKey: cell, opId: 8, op: 'take', itemId: 'iron dagger', n: 1 });
  assert.equal(((await w.a.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === 8)).value as Body)['ok'], true, 'the rest is still on the body');
  assert.equal(((await frame(w.a, CELL))['elsewhere'] as Record<string, string> | undefined)?.[K(N)], cell, 'their home does not take the body off the screen');
  const other = await frame(w.b, cell);
  assert.deepEqual([(other['foreign'] as Body | undefined)?.[K(N)], (other['deaths'] as string[]).includes(K(N))], [undefined, false], 'who only looked on has no body there');
  await w.go(w.a, cell);
  assert.equal(await w.atHome(w.a), 'gone', 'the one they killed is not at home for its killer');
  assert.equal(await w.atHome(w.b), 'stands', 'who only looked on finds it there');
  assert.equal(w.factOf(w.b, CELL), undefined);
});

test('a private fight begun away from home: the same', async (t) => {
  const w = await lured(t, '1,0');
  w.east.sendEvent('ActorForkRequest', { ...w.at, recordId: ID, playerId: w.a.id, hp: { c: 70, b: 100 }, token: 1 });
  const res = (await w.east.waitEvent('ActorForkResult')).value as Body;
  assert.equal(res['why'], 'forked', `a copy of their own (${JSON.stringify(res)})`);
  const vphase = w.server.phases.keyOf(w.a.charId, '1,0')!;
  w.east.sendEvent('ActorDeath', { ...w.at, vphase, deathNo: 1, killedRecordId: ID, killerPlayerId: w.a.id, hitters: [w.a.id] });
  await w.a.c.waitEvent('WorldKillCount', (v) => (v as Body)['refId'] === ID);
  await settle(300);
  assert.equal(w.factOf(w.a, CELL), 'dead', 'dead at home for who killed it');
  assert.equal(w.factOf(w.b, CELL), undefined);
});

// Brought in by the killer's own quest: hidden in the shared world, a copy only in theirs. It chases them over the border and dies there.
for (const cell of ['1,0', '30,30', 'some cave']) test(`one a quest brought in, killed in ${cell}: once, and gone at home too; a stranger's own stands`, async (t) => {
  const w = await lured(t, cell, { broughtBy: 'a' });
  w.east.sendEvent('ActorHitBy', { ...w.at, by: w.a.id });
  w.east.sendEvent('ActorDeath', { ...w.at, deathNo: 1, killedRecordId: ID, killerPlayerId: w.east.playerId, hitters: [w.a.id] });
  await w.a.c.waitEvent('WorldKillCount', (v) => (v as Body)['refId'] === ID);
  await settle(400);
  assert.equal(evs(w.a.c, 'ActorDeath').length, 1, 'the killer sees one death');
  assert.equal(evs(w.a.c, 'ActorOnDeath').length, 1, 'and reads it once');
  assert.equal(w.factOf(w.a, CELL), 'dead', 'dead at home for its killer');
  assert.equal(evs(w.b.c, 'WorldKillCount').filter((v) => v['refId'] === ID).length, 0);
  // Bo's quest brings its own.
  await w.go(w.b, CELL);
  w.b.c.sendEvent('ObjectEnabled', { ref: R(N), cellKey: CELL, enabled: true, script: '@dialogue:giver' });
  await w.b.c.waitUntil(() => w.factOf(w.b, CELL) === 'enabled', 'brought in for Bo');
  assert.equal(await w.atHome(w.a), 'gone');
  assert.equal(await w.atHome(w.b), 'stands');
});

test('a shared quest target in a crowd: who gets the stage, the count and the death, once each', async (t) => {
  const ids = [81, 82, 83, 84, 85];
  const w = await questWorld(t, Object.fromEntries(ids.map((i) => [i, `boss_${i}`])), { storyKills: Object.fromEntries(ids.map((i) => [`boss_${i}`, [{ quest: 'tq', index: i }]])),
    tables: { 'script-classes.json': { bossdeath: { run: 'client' } } }, config: { sharing: { scriptClasses: true } } });
  const a = await w.join('Ana'), b = await w.join('Bo'); // no party
  const dies = async (i: number, by: Who[]): Promise<string[]> => {
    const seen = [a, b].map((p) => evs(p.c, 'ActorOnDeath').length);
    const at = { ref: R(i), cellKey: CELL, epoch: w.epoch };
    for (const p of by) w.peer.sendEvent('ActorHitBy', { ...at, by: p.id });
    w.peer.sendEvent('ActorDeath', { ...at, deathNo: 1, killedRecordId: `boss_${i}`, killerPlayerId: w.peer.playerId, ...(by.length ? { hitters: by.map((p) => p.id) } : {}) });
    await settle(400);
    return [a, b].map((p, n) => [w.fact(p, i)?.t ?? '-', evs(p.c, 'WorldKillCount').filter((v) => v['refId'] === `boss_${i}`).length, evs(p.c, 'ActorOnDeath').length - seen[n]!].join(' '));
  };
  assert.deepEqual(await dies(81, [a, b]), ['dead 1 1', 'dead 1 1'], 'both struck: both, once each');
  assert.deepEqual(await dies(82, [b]), ['- 0 0', 'dead 1 1'], 'a stranger alone: Ana, who looked on, keeps hers');
  assert.deepEqual(await dies(83, []), ['dead 1 1', 'dead 1 1'], 'a guard or a fall: whoever saw it');
  a.c.sendCellChange('20,20', 164_000, 164_000, 0);
  await settle(300);
  assert.deepEqual(await dies(84, [a, b]), ['- 0 0', 'dead 1 1'], 'Ana struck and left, Bo finishes: Bo, and hers stands again');
  assert.deepEqual(await dies(85, [a]), ['- 0 0', '- 0 0'], 'Ana struck and left, her poison kills: nobody, and it stands again for both');
});
