// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 778: A FRIEND JOINS WITH TWO OPPONENTS, AND ONE OF THEM IS SOMEBODY A QUEST HAS SET DOWN ELSEWHERE IN
// THE LEADER'S GAME. The fight comes along (finding 682), but not for him: he stands where the leader's quest put him.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const THUG = 80, GUIDE = 81, PLACE = 4300;
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

const HOMES = { 'actor-homes.json': { [CELL]: { [`c:${THUG}:0`]: 1, [`c:${GUIDE}:0`]: 1 } } };
/** `p`'s quest sets the guide down. */
async function setDown(w: World, p: Who, x = PLACE): Promise<void> {
  p.c.sendEvent('ActorAI', { ref: R(GUIDE), cellKey: CELL, epoch: w.epoch, position: { x, y: 4300, z: 10, rotZ: 0 } });
  p.c.sendEvent('ScriptEffect', { ref: R(GUIDE), cellKey: CELL, kind: 'move', args: { x, y: 4300, z: 10, rotZ: 0 }, script: '@dialogue:guide' });
  await p.c.waitUntil(() => w.fact(p, GUIDE)?.t === 'moved', 'the guide is set down');
}
async function scene(t: test.TestContext): Promise<{ w: World; ada: Who; bo: Who }> {
  const w = await questWorld(t, { [THUG]: 'thug', [GUIDE]: 'guide' }, { tables: HOMES });
  const ada = await w.join('Ada'), bo = await w.join('Bo');
  await setDown(w, bo);
  assert.equal(await w.blow(ada, THUG), 'forked');
  assert.equal(await w.blow(ada, GUIDE), 'forked');
  await settle(300);
  return { w, ada, bo };
}
/** The guide's bodies in the world `p` sees: the kind of each and where it stands. */
async function guide(w: World, p: Who): Promise<unknown[]> {
  const state = (await w.reread())!, k = w.server.world.avatarPhaseKey(w.server.roster.get(p.id)!, CELL);
  return ((state['variants'] ?? []) as Body[]).filter((v) => v['ref'] === K(GUIDE) && v['phase'] === k)
    .map((v) => [w.server.world.variants.get(CELL, K(GUIDE), String(k))?.kind, (v['pose'] as Body | undefined)?.['x']]);
}

test('finding 778: the leader\'s guide stays where the quest put him, for both', async (t) => {
  const { w, ada, bo } = await scene(t);
  assert.deepEqual(await guide(w, bo), [['rest', PLACE]], 'before');
  await w.party(bo, ada);
  await settle(2500);
  assert.equal(w.fact(bo, GUIDE)?.t, 'moved');
  assert.deepEqual(await guide(w, bo), [['rest', PLACE]], 'the leader');
  assert.deepEqual(await guide(w, ada), [['rest', PLACE]], 'the friend, who sees the leader\'s world');
  assert.equal(w.fact(bo, THUG)?.t, 'forked', 'the thug fights them both');
});

test('finding 778: and when the friend walks off at once', async (t) => {
  const { w, ada, bo } = await scene(t);
  await w.party(bo, ada);
  ada.c.sendCellChange('40,40', 4096, 4096, 0);
  await settle(4500);
  assert.deepEqual(await guide(w, bo), [['rest', PLACE]]);
});

test('finding 778: he falls in the leader\'s world: the leader\'s guide is dead, once', async (t) => {
  const { w, ada, bo } = await scene(t);
  await w.party(bo, ada);
  await settle(2500);
  const vphase = w.server.world.avatarPhaseKey(w.server.roster.get(bo.id)!, CELL)!;
  w.peer.sendEvent('ActorHitBy', { ref: R(GUIDE), cellKey: CELL, epoch: w.epoch, vphase, by: bo.id });
  await settle(100);
  w.peer.sendEvent('ActorDeath', { ref: R(GUIDE), cellKey: CELL, epoch: w.epoch, vphase, deathNo: 1, killedRecordId: 'guide', killerPlayerId: bo.id, hitters: [bo.id] });
  await bo.c.waitUntil(() => evs(bo.c, 'ActorDeath').length > 0, 'they see him fall');
  await settle(500);
  assert.equal(w.fact(bo, GUIDE)?.t, 'dead');
  assert.equal((w.server.playerStore.getCached(bo.charId) as { kills?: Record<string, number> }).kills?.['guide'], 1);
});

test('finding 778: the leader has killed him already, or their quest has sent him away: he does not come along either', async (t) => {
  for (const how of ['dead', 'gone'] as const) await t.test(how, async (t2) => {
    const w = await questWorld(t2, { [THUG]: 'thug', [GUIDE]: 'guide' });
    const ada = await w.join('Ada'), bo = await w.join('Bo');
    if (how === 'gone') bo.c.sendEvent('ObjectEnabled', { ref: R(GUIDE), cellKey: CELL, enabled: false, script: '@dialogue:guide' });
    else {
      assert.equal(await w.blow(bo, GUIDE), 'forked');
      const vphase = w.server.world.avatarPhaseKey(w.server.roster.get(bo.id)!, CELL)!;
      w.peer.sendEvent('ActorHitBy', { ref: R(GUIDE), cellKey: CELL, epoch: w.epoch, vphase, by: bo.id });
      w.peer.sendEvent('ActorDeath', { ref: R(GUIDE), cellKey: CELL, epoch: w.epoch, vphase, deathNo: 1, killedRecordId: 'guide', killerPlayerId: bo.id, hitters: [bo.id] });
    }
    await bo.c.waitUntil(() => w.fact(bo, GUIDE)?.t === (how === 'gone' ? 'disabled' : 'dead'), 'he is out of their game');
    assert.equal(await w.blow(ada, THUG), 'forked');
    assert.equal(await w.blow(ada, GUIDE), 'forked');
    await w.party(bo, ada);
    await settle(2500);
    assert.deepEqual(await guide(w, bo), [], 'nobody in the leader\'s world');
    assert.equal(w.fact(ada, GUIDE), undefined, 'and he is back in the friend\'s own');
    assert.equal(w.fact(bo, THUG)?.t, 'forked', 'the thug fights them both');
  });
});

test('finding 778: the leader kills hers while the friend\'s own quest has him elsewhere: he still stands there for the friend', async (t) => {
  for (const [name, two, by] of [['alone', false, 'ada'], ['with another opponent', true, 'ada'], ['the friend strikes the leader\'s one down', false, 'bo']] as const) await t.test(name, async (t2) => {
    const w = await questWorld(t2, { [THUG]: 'thug', [GUIDE]: 'guide' }, { tables: HOMES });
    const ada = await w.join('Ada'), bo = await w.join('Bo');
    await setDown(w, bo);
    await w.party(ada, bo);
    await settle(300);
    const killer = by === 'ada' ? ada : bo;
    if (two) assert.equal(await w.blow(ada, THUG), 'forked');
    assert.equal(await w.blow(killer, GUIDE), 'forked');
    const vphase = w.server.world.avatarPhaseKey(w.server.roster.get(ada.id)!, CELL)!;
    for (const i of two ? [GUIDE, THUG] : [GUIDE]) {
      w.peer.sendEvent('ActorHitBy', { ref: R(i), cellKey: CELL, epoch: w.epoch, vphase, by: killer.id });
      await settle(100);
      w.peer.sendEvent('ActorDeath', { ref: R(i), cellKey: CELL, epoch: w.epoch, vphase, deathNo: i, killedRecordId: i === GUIDE ? 'guide' : 'thug', killerPlayerId: killer.id, hitters: [killer.id] });
    }
    await ada.c.waitUntil(() => w.fact(ada, GUIDE)?.t === 'dead', 'he is dead for her');
    await settle(300);
    assert.ok(evs(bo.c, 'ActorDeath').some((v) => JSON.stringify(v['ref']) === JSON.stringify(R(GUIDE))), 'the friend saw him fall');
    assert.equal(w.fact(bo, GUIDE)?.t, 'moved');
    const kills = (p: Who, id: string) => (w.server.playerStore.getCached(p.charId) as { kills?: Record<string, number> }).kills?.[id] ?? 0;
    assert.deepEqual([kills(ada, 'guide'), kills(bo, 'guide')], [1, 0]);
    if (two) assert.equal(w.fact(bo, THUG)?.t, 'dead', 'the other one was his fight too');
    assert.equal(w.server.social.partyLeave(w.server.roster.get(bo.id)!.accountKey), 'ok');
    await settle(2500);
    assert.deepEqual(await guide(w, bo), [['rest', PLACE]]);
  });
});

test('finding 778: both their quests have set him down, at different places: whose he is, is by the place', async (t) => {
  const w = await questWorld(t, { [THUG]: 'thug', [GUIDE]: 'guide' }, { tables: HOMES });
  const ada = await w.join('Ada'), bo = await w.join('Bo'), cy = await w.join('Cy');
  await setDown(w, ada); await setDown(w, bo, PLACE - 100); await setDown(w, cy);
  await w.party(ada, bo); await w.party(ada, cy);
  await settle(2500);
  assert.deepEqual(await guide(w, ada), [['rest', PLACE]]);
  for (const p of [ada, bo, cy]) w.server.roster.get(p.id)!.lastActivityAt = Date.now(); // at the keyboard, or they share no kill
  const vphase = w.server.world.avatarPhaseKey(w.server.roster.get(ada.id)!, CELL)!;
  w.peer.sendEvent('ActorHitBy', { ref: R(GUIDE), cellKey: CELL, epoch: w.epoch, vphase, by: ada.id });
  await settle(100);
  w.peer.sendEvent('ActorDeath', { ref: R(GUIDE), cellKey: CELL, epoch: w.epoch, vphase, deathNo: 1, killedRecordId: 'guide', killerPlayerId: ada.id, hitters: [ada.id] });
  await ada.c.waitUntil(() => w.fact(ada, GUIDE)?.t === 'dead', 'he is dead for her');
  await settle(300);
  assert.deepEqual([bo, cy].map((p) => w.fact(p, GUIDE)?.t), ['moved', 'dead']);
});
