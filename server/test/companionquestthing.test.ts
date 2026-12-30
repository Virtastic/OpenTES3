// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: a quest's thing on its way from one friend to the other in a companion's pack or on a pack rat, and
// the companion dies, is dismissed, stays behind a door, or its owner goes. Counted each time over the whole
// server: the thing is there once, and somebody of the two can take it out. The helpers are companionpack740's.
// Finding 2558: what the friend had laid in was on the dead companion for its owner only.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { FollowerPacks, type FollowerPack } from '../src/phase/followerpack';
import type { PlayerDoc } from '../src/persist/playerstore';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:60:1', NEXT = '0,1', THING = 'bk_ashland_hymns', BOUND = 'misc_dwrv_artifact00';
const REFS = { [CELL]: { 'c:60:0': { id: 'hired sword' } } };
const REFS_Q = { [CELL]: { 'c:60:0': { id: 'hired sword', stages: ['pilgrimage:10'] } } };
const GEAR = [{ id: 'iron_cuirass', n: 1 }];
type Item = { id: string; n: number };
const ref = contentRef(60);
const epochs = new Map<string, number>();
const told: Body[] = [];
function answerSeeds(w: GroupWorld): void {
  epochs.clear(); epochs.set(CELL, w.epoch); told.length = 0;
  w.peer.ws.on('message', () => {
    for (const e of w.peer.inbox.events.splice(0)) {
      const v = e.value as Body;
      if (e.name === 'ActorAuthorityGrant') epochs.set(v['cellKey'] as string, v['epoch'] as number);
      if (e.name === 'WorldCellState') told.push(v);
      if (e.name === 'ContainerSeedAsk') w.peer.sendEvent('ContainerOpen', { cellKey: v['cellKey'] as string, ref, ...(v['vphase'] !== undefined ? { vphase: v['vphase'] as string } : {}), contents: GEAR, gold: 0 });
    }
  });
}
async function look(f: Friend, cell: string, at: Body = { ref }): Promise<Record<string, number> | undefined> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { cellKey: cell, ...at, contents: [], gold: 0 });
  const st = await f.c.waitEvent('ContainerState', undefined, 3000).catch(() => undefined);
  return st && Object.fromEntries((st.value as { items: Item[] }).items.map((i) => [i.id, i.n]));
}
let op = 0;
async function move(f: Friend, cell: string, kind: 'put' | 'take', itemId: string, n = 1, at: Body = { ref }): Promise<boolean> {
  const opId = ++op;
  f.c.sendEvent('ContainerOpRequest', { cellKey: cell, ...at, opId, op: kind, itemId, n });
  return ((await f.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId, 6000)).value as Body)['ok'] === true;
}
const has = (w: GroupWorld, f: Friend, id = THING) => (w.server.playerStore.getCached(f.charId)?.inventory ?? []).filter((i) => i.id === id).reduce((n, i) => n + i.n, 0);
const gets = (w: GroupWorld, f: Friend, ...ids: string[]) => w.server.playerStore.update(f.charId, (d) => { d.inventory = ids.map((id) => ({ id, n: 1 })); });
const copyOf = (w: GroupWorld, f: Friend, cell: string) => w.server.world.variants.inCell(cell)
  .find((v) => v.refKey === X && v.state === 'live' && v.phase === w.server.world.avatarPhaseKey(f.me, cell));
const hires = async (w: GroupWorld, f: Friend) => { assert.equal(w.server.world.onEscortOrder?.(f.me, CELL, CELL, X), 'forked'); await settle(300); };
const holds = async (w: GroupWorld, cell: string) => { if (!epochs.has(cell)) { w.peer.sendCellChange(cell, 4096, 12288, 0); await until(() => epochs.has(cell), `the peer holds ${cell}`); } };
const cross = async (w: GroupWorld, f: Friend, from: string, to: string) => {
  const K = copyOf(w, f, from)!.phase;
  await holds(w, from);
  await w.walk(f, to);
  w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch: epochs.get(from)!, ref, vphase: K, toCellKey: to, x: 4096, y: 12000, z: 0, rotZ: 0 });
  await until(() => copyOf(w, f, to) !== undefined, `${f.name}'s companion in ${to}`);
};
const dismisses = async (w: GroupWorld, f: Friend) => { assert.equal(w.server.world.onEscortOrderEnd?.(f.me, X, true), true); await settle(300); };
/** Two friends; Avis leads and has the companion; Brannoc's thing lies in its pack. `late`: they are a party only once he follows. */
async function given(t: TestContext, quest = false, late = false): Promise<{ w: GroupWorld; a: Friend; b: Friend }> {
  const w = await groupWorld(t, {}, quest ? REFS_Q : REFS, { 'content-table.json': { storyActors: {}, questItems: [BOUND] } });
  answerSeeds(w);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  if (quest) w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 10; }, 'soon');
  if (late) await hires(w, a);
  w.party(a, b);
  await settle();
  gets(w, b, THING);
  if (!late) await hires(w, a);
  await look(b, CELL);
  assert.equal(await move(b, CELL, 'put', THING), true, 'laid into the friend\'s companion');
  assert.deepEqual([has(w, a), has(w, b)], [0, 0]);
  return { w, a, b };
}

test('through a companion\'s pack: the other one takes it, once, and it is on their record for the quest at once', async (t) => {
  const { w, a, b } = await given(t);
  assert.equal((await look(a, CELL))?.[THING], 1);
  assert.equal(await move(a, CELL, 'take', THING), true);
  assert.deepEqual([has(w, a), has(w, b)], [1, 0]);
  assert.equal(await move(b, CELL, 'take', THING), false, 'not there a second time');
  assert.equal(await move(a, CELL, 'take', THING), false);
});

const dies = async (w: GroupWorld, f: Friend, cell = CELL, killer?: Friend) => {
  await holds(w, cell);
  w.peer.sendEvent('ActorDeath', { ref, cellKey: cell, epoch: epochs.get(cell)!, vphase: copyOf(w, f, cell)!.phase, deathNo: 1, killedRecordId: 'hired sword', x: 4100, y: cell === NEXT ? 12100 : 4100, z: 0, rotZ: 0, ...(killer ? { killerPlayerId: killer.id } : {}) });
};
const isDead = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t === 'dead';
const goes = async (w: GroupWorld, f: Friend) => {
  f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === f.charId), `${f.name} is gone`);
  await settle(2600);
};
const returns = async (t: TestContext, w: GroupWorld, f: Friend) => {
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  c.sendCellChange(CELL, 4096, 4096, 0);
  await c.waitUntil(() => w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === CELL), `${f.name} is back`);
  f.c = c; f.me = w.server.roster.inWorld().find((p) => p.charId === f.charId)!; f.id = f.me.id;
  await settle(2600);
};

for (const who of ['its owner', 'the friend whose thing it is'] as const) for (const quest of [false, true]) {
  test(`finding 2558: ${quest ? 'one only its owner\'s quest names' : 'a hireling'} dies on the way: both find the thing on the body, ${who} takes it, and it is there once`, async (t) => {
    const { w, a, b } = await given(t, quest);
    await dies(w, a);
    await until(() => isDead(w, a), 'it is dead');
    await settle(300);
    const f = who === 'its owner' ? a : b, o = f === a ? b : a;
    assert.equal((await look(a, CELL))?.[THING], 1, 'its owner sees it');
    const seen = await look(b, CELL);
    assert.equal(seen?.[THING], 1, 'and so does whose thing it is');
    if (quest) assert.deepEqual(seen, { [THING]: 1 }, 'of a quest\'s NPC nothing else (finding 496)');
    assert.equal(await move(f, CELL, 'take', THING), true);
    await o.c.waitEvent('ContainerUpdate', (v) => ((v as Body)['delta'] as Body | undefined)?.['itemId'] === THING && ((v as Body)['delta'] as Body)['dn'] === -1, 3000);
    assert.equal(await move(o, CELL, 'take', THING), false, 'not a second time');
    assert.equal(await move(f, CELL, 'take', THING), false);
    assert.equal((await look(o, CELL))?.[THING], undefined);
    assert.deepEqual([has(w, f), has(w, o)], [1, 0]);
  });
}

// Finding 2516: s2380 on 26 December: the friend had joined after he was hired, or had no part in the fight with one told to wait. The body lay
// before them, and every take of it was refused.
for (const how of ['joined after he was hired', 'had no part in the fight'] as const) for (const quest of [false, true]) {
  test(`finding 2516: a friend who ${how}${quest ? ' (one only its owner\'s quest names)' : ''} finds what they laid in on the body, once, and has him alive again when they have left`, async (t) => {
    const late = how === 'joined after he was hired', { w, a, b } = await given(t, quest, late);
    gets(w, a, 'daedric katana');
    assert.equal(await move(a, CELL, 'put', 'daedric katana'), true);
    if (!late) {
      await dismisses(w, a);
      w.peer.sendEvent('ActorForkRequest', { cellKey: CELL, epoch: w.epoch, ref, recordId: 'hired sword', playerId: a.id, hp: { c: 70, b: 100 } });
      await until(() => w.server.playerStore.getCached(a.charId)?.facts?.[CELL]?.[X]?.t === 'forked', 'Avis fights it');
      await settle(300);
      w.server.world.variantSpared = (p) => p.charId === b.charId; // finding 1180: their story with him goes on
    }
    await dies(w, a, CELL, a);
    await until(() => isDead(w, a), 'it is dead');
    await settle(300);
    assert.deepEqual(await look(a, CELL), { iron_cuirass: 1, [THING]: 1, 'daedric katana': 1 });
    assert.deepEqual(await look(b, CELL), { [THING]: 1 }, 'theirs, and nothing of what is his or his owner\'s');
    assert.equal(await move(b, CELL, 'take', 'daedric katana'), false);
    assert.equal(await move(b, CELL, 'take', THING), true);
    assert.equal(await move(a, CELL, 'take', THING), false, 'not a second time');
    assert.equal(await move(a, CELL, 'take', 'daedric katana'), true);
    assert.deepEqual([has(w, a), has(w, b), has(w, a, 'daedric katana'), has(w, b, 'daedric katana')], [0, 1, 1, 0]);
    await w.walk(b, '5,5');
    await until(() => w.server.playerStore.getCached(b.charId)?.facts?.[CELL]?.[X] === undefined, 'alive for the friend who has left', 8000);
    assert.equal(w.server.playerStore.getCached(b.charId)?.followerPacks?.[X], undefined);
    assert.equal(isDead(w, a), true);
  });
}
test('finding 2516: the friend leaves the body as it is: what they laid in is on the owner\'s, once', async (t) => {
  const { w, a, b } = await given(t, false, true);
  await dies(w, a, CELL, a);
  await until(() => isDead(w, a), 'it is dead');
  await settle(300);
  assert.deepEqual(await look(b, CELL), { [THING]: 1 });
  await w.walk(b, '5,5');
  await until(() => w.server.playerStore.getCached(b.charId)?.followerPacks?.[X] === undefined, 'the friend has left', 8000);
  await w.walk(b, CELL);
  await settle(300);
  assert.equal(await move(b, CELL, 'take', THING), false);
  assert.equal((await look(a, CELL))?.[THING], 1);
  assert.equal(await move(a, CELL, 'take', THING), true);
  assert.deepEqual([has(w, a), has(w, b)], [1, 0]);
});

// Findings 2516 and 2265: who is on the walk is no bystander: felled at home by a stranger, for the two nobody died.
for (const quest of [false, true]) test(`finding 2516: a stranger fells ${quest ? 'one only its owner\'s quest names' : 'a hireling'} on the way and the walk goes on: the guest walks on too, and their thing is in the pack, once`, async (t) => {
  const { w, a, b } = await given(t, quest), c = await w.join('Corvin');
  const fact = (f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t, before = [fact(a), fact(b)];
  assert.deepEqual(before, ['forked', 'forked'], 'both are on the walk, in his home cell');
  w.server.world.variantSpared = (p) => (p.charId === a.charId || p.charId === b.charId ? 'walks' : false);
  const walk = () => w.server.playerStore.getCached(a.charId)?.facts?.[CELL]?.[X] as { id?: string } | undefined, was = walk()?.id;
  await dies(w, a, CELL, c);
  await until(() => copyOf(w, a, CELL) !== undefined && walk()?.id !== undefined && walk()!.id !== was, 'he fell, and walks on');
  await settle(2600);
  assert.deepEqual([fact(a), fact(b)], before, 'dead for neither of them');
  assert.equal(w.server.playerStore.getCached(b.charId)?.escortGuests?.[X]?.died, undefined, 'the guest saw no death of theirs');
  assert.equal(w.server.playerStore.getCached(b.charId)?.followerPacks?.[X], undefined, 'and no body is kept for them');
  assert.equal((await look(b, CELL))?.[THING], 1);
  assert.equal(await move(b, CELL, 'take', THING), true);
  assert.equal(await move(a, CELL, 'take', THING), false, 'not a second time');
  assert.deepEqual([has(w, a), has(w, b)], [0, 1]);
});

test('finding 2558: both had laid in some of the same: on the body the friend finds theirs, and all together there are no more than went in', async (t) => {
  const { w, a, b } = await given(t);
  const gives = async (f: Friend, n: number): Promise<void> => {
    w.server.playerStore.update(f.charId, (d) => { d.inventory = [{ id: 'potion_heal', n }]; });
    assert.equal(await move(f, CELL, 'put', 'potion_heal', n), true);
  };
  await gives(b, 4); await gives(a, 2);
  assert.equal(await move(b, CELL, 'take', 'potion_heal', 1), true, 'one of their own back');
  await dies(w, a);
  await until(() => isDead(w, a), 'it is dead');
  await settle(300);
  assert.equal((await look(a, CELL))?.['potion_heal'], 5);
  assert.equal((await look(b, CELL))?.['potion_heal'], 3, 'three of theirs were left in it');
  assert.equal(await move(a, CELL, 'take', 'potion_heal', 3), true);
  assert.equal((await look(b, CELL))?.['potion_heal'], 2);
  assert.equal(await move(b, CELL, 'take', 'potion_heal', 2), true);
  assert.equal((await look(a, CELL))?.['potion_heal'], undefined);
  assert.equal(has(w, a, 'potion_heal') + has(w, b, 'potion_heal'), 6);
});

test('finding 2558: its owner was away when it died beside the friend: the friend finds their thing, and its owner none when they are back', async (t) => {
  const { w, a, b } = await given(t);
  await goes(w, a);
  await dies(w, b);
  await until(() => isDead(w, b), 'it is dead');
  await settle(300);
  assert.equal((await look(b, CELL))?.[THING], 1);
  assert.equal(await move(b, CELL, 'take', THING), true);
  await returns(t, w, a);
  assert.equal((await look(a, CELL))?.[THING], undefined);
  assert.equal(await move(a, CELL, 'take', THING), false);
  assert.deepEqual([has(w, a), has(w, b)], [0, 1]);
});

for (const who of ['its owner', 'the friend whose thing it is'] as const) test(`dismissed far from its home: ${who} takes it out where it stands`, async (t) => {
  const { w, a, b } = await given(t);
  await cross(w, a, CELL, NEXT);
  await w.walk(b, NEXT);
  await settle(300);
  await dismisses(w, a);
  const f = who === 'its owner' ? a : b, o = f === a ? b : a;
  assert.equal((await look(f, NEXT))?.[THING], 1);
  assert.equal(await move(f, NEXT, 'take', THING), true);
  assert.equal(await move(o, NEXT, 'take', THING), false);
  assert.deepEqual([has(w, f), has(w, o)], [1, 0]);
});

test('its owner goes through a door without it: the friend who stayed takes it out, or its owner when they come back', async (t) => {
  const { w, a, b } = await given(t);
  await w.walk(a, NEXT);
  await settle(300);
  const seen = (await look(b, CELL))?.[THING];
  assert.equal(seen, 1, 'the friend beside it');
  await w.walk(a, CELL);
  assert.equal((await look(a, CELL))?.[THING], 1, 'its owner, back again');
  assert.equal(await move(b, CELL, 'take', THING), true);
  assert.deepEqual([has(w, a), has(w, b)], [0, 1]);
});

for (const takes of [true, false]) test(`its owner logs out with the friend's thing in the pack: ${takes ? 'the friend who stayed takes it out, and it is not there again' : 'it is there when they are back, once'}`, async (t) => {
  const { w, a, b } = await given(t);
  await goes(w, a);
  if (takes) assert.equal(await move(b, CELL, 'take', THING), true, 'the companion stands beside them still (finding 741)');
  await returns(t, w, a);
  assert.equal((await look(a, CELL))?.[THING], takes ? undefined : 1);
  assert.equal(await move(a, CELL, 'take', THING), !takes);
  assert.deepEqual([has(w, a), has(w, b)], takes ? [0, 1] : [1, 0]);
});

test('dismissed at its own home, its share shut: the thing waits in the pack for the next hire, and is on it when it is killed there', async (t) => {
  const { w, a } = await given(t);
  await dismisses(w, a);
  assert.equal(w.server.playerStore.getCached(a.charId)?.followerPacks?.[X]?.items.find((i) => i.id === THING)?.n, 1, 'kept');
  w.peer.sendEvent('ActorForkRequest', { cellKey: CELL, epoch: w.epoch, ref, recordId: 'hired sword', playerId: a.id, hp: { c: 70, b: 100 } });
  await until(() => w.server.playerStore.getCached(a.charId)?.facts?.[CELL]?.[X]?.t === 'forked', 'Avis fights it');
  await settle(300);
  told.length = 0;
  w.peer.sendEvent('ResyncRequest', { cellKey: CELL });
  await until(() => told.some((v) => v['cellKey'] === CELL), 'the simulator reads the cell again');
  const rows = told.flatMap((v) => (v['variants'] as { ref: string; pack?: Record<string, number> }[] | undefined) ?? []);
  assert.equal(rows.find((r) => r.pack)?.pack?.[THING], 1, `the copy that is fought carries it: ${JSON.stringify(rows)}`);
});

for (const where of ['told to wait far from home', 'sent home, and fought there'] as const) for (const reload of [false, true]) {
  test(`finding 2559: ${where} and killed${reload ? ', after a reload' : ''}: what its owner gave it is on the body, and the friend's thing for both, once`, async (t) => {
    const { w, a, b } = await given(t), far = where === 'told to wait far from home', at = far ? NEXT : CELL;
    gets(w, a, 'daedric katana');
    assert.equal(await move(a, CELL, 'put', 'daedric katana'), true);
    if (far) { await cross(w, a, CELL, NEXT); await w.walk(b, NEXT); await settle(300); }
    await dismisses(w, a);
    if (!far) {
      w.peer.sendEvent('ActorForkRequest', { cellKey: CELL, epoch: w.epoch, ref, recordId: 'hired sword', playerId: a.id, hp: { c: 70, b: 100 } });
      await until(() => w.server.playerStore.getCached(a.charId)?.facts?.[CELL]?.[X]?.t === 'forked', 'Avis fights it');
      await settle(300);
    }
    await dies(w, a, at, a);
    await until(() => isDead(w, a) && isDead(w, b), 'it is dead for both');
    await settle(300);
    if (reload) {
      await goes(w, a);
      const c = await TestClient.connect(w.server.port);
      t.after(() => c.close());
      await c.joinExisting('Avis');
      c.sendCellChange(at, 4096, at === NEXT ? 12288 : 4096, 0);
      const st = await c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === at);
      a.c = c; a.me = w.server.roster.inWorld().find((p) => p.charId === a.charId)!; a.id = a.me.id;
      assert.equal(((st.value as { deaths?: string[] }).deaths ?? []).includes(X), true, 'the page is told that it lies there');
    }
    assert.deepEqual(await look(a, at), { iron_cuirass: 1, [THING]: 1, 'daedric katana': 1 });
    assert.deepEqual(await look(b, at), { iron_cuirass: 1, [THING]: 1 }, 'nothing of what its owner gave it');
    assert.equal(await move(b, at, 'take', 'daedric katana'), false);
    assert.equal(await move(b, at, 'take', THING), true);
    assert.equal(await move(a, at, 'take', THING), false);
    assert.equal(await move(a, at, 'take', 'daedric katana'), true);
    assert.deepEqual([has(w, a), has(w, b), has(w, a, 'daedric katana'), has(w, b, 'daedric katana')], [0, 1, 1, 0]);
  });
}

/** Two characters and the packs they have on one NPC, without a server: who gets which body. */
function packs(at: Record<string, { items: Item[]; laid?: FollowerPack['laid'] }>, leads = 'b') {
  const home = CELL, docs = new Map<string, PlayerDoc>(['a', 'b'].map((c) => [c, { facts: { [home]: {} },
    ...(at[c] ? { followerPacks: { [X]: { home, stateSeq: 1, origin: GEAR.map((i) => ({ ...i })), items: at[c]!.items.map((i) => ({ ...i })), ...(at[c]!.laid ? { laid: at[c]!.laid } : {}) } } } : {}) } as PlayerDoc]));
  const online = ['a', 'b'].map((charId, id) => ({ id, charId, cellKey: home }));
  const all = new FollowerPacks({ walkOf: () => undefined, walks: () => [], worldOf: () => leads, phaseOf: () => 'k', online: () => online, near: () => true, doc: (c) => docs.get(c), update: (c, fn) => fn(docs.get(c)!), questItem: () => false });
  return { all, on: (c: string) => Object.fromEntries((all.row(c, X)?.items ?? []).map((i) => [i.id, i.n])), dead: (...cs: string[]) => { for (const c of cs) docs.get(c)!.facts![home]![X] = { t: 'dead' }; }, alive: (c: string) => { delete docs.get(c)!.facts![home]![X]; }, walks: (c: string, id: string) => { docs.get(c)!.facts![home]![X] = { t: 'forked', id }; } };
}
test('finding 2559: killed in the world of a friend who never had it: whose companion it was finds their things all the same, the friend asks for theirs', () => {
  const p = packs({ a: { items: [...GEAR, { id: THING, n: 1 }] } }), r = p.all.resting(CELL, X, 'k', CELL, ['a', 'b']);
  assert.deepEqual([...r.chars], ['a']);
  p.dead('a', 'b');
  r.bury();
  assert.deepEqual(p.on('a'), { iron_cuirass: 1, [THING]: 1 });
  assert.equal(p.all.row('a', X)!.dead, CELL);
  assert.equal(p.all.row('b', X), undefined);
});
test('finding 2559: each has had it as their companion: on each body their own things', () => {
  const p = packs({ a: { items: [...GEAR, { id: THING, n: 1 }] }, b: { items: [{ id: 'potion_heal', n: 3 }] } }), r = p.all.resting(CELL, X, 'k', CELL, ['a', 'b']);
  p.dead('a', 'b');
  r.bury();
  assert.deepEqual(p.on('a'), { iron_cuirass: 1, [THING]: 1 });
  assert.deepEqual(p.on('b'), { potion_heal: 3 });
});
test('finding 2559: who was not there when it died has it alive, with its pack', () => {
  const p = packs({ a: { items: [...GEAR, { id: THING, n: 1 }] }, b: { items: [...GEAR] } }), r = p.all.resting(CELL, X, 'k', CELL, ['a', 'b']);
  p.dead('b');
  r.bury();
  assert.equal(p.all.row('a', X)!.dead, undefined);
  assert.deepEqual(p.on('a'), { iron_cuirass: 1, [THING]: 1 });
});
test('finding 2559: a friend\'s hireling dies beside somebody who has had it too: their own pack is there again when it is alive for them', () => {
  const p = packs({ a: { items: [...GEAR] }, b: { items: [...GEAR, { id: THING, n: 1 }] } });
  assert.equal(p.all.bury({ owner: 'a', home: CELL, refKey: X, members: ['a', 'b'], beside: ['b'] }, CELL), true);
  p.dead('a', 'b');
  assert.deepEqual(p.on('b'), { iron_cuirass: 1 }, 'the body of the friend\'s');
  p.alive('b');
  p.all.leave('b', X);
  assert.equal(p.all.row('b', X)!.dead, undefined);
  assert.deepEqual(p.on('b'), { iron_cuirass: 1, [THING]: 1 });
});

for (const walk of ['the same walk', 'a walk of their own with it'] as const) test(`finding 2558: a companion dies with a friend's thing in it, and the friend is on ${walk}`, () => {
  const p = packs({ a: { items: [...GEAR, { id: THING, n: 1 }], laid: { b: { [THING]: 1 } } }, b: { items: [...GEAR, { id: 'potion_heal', n: 3 }] } }), same = walk === 'the same walk';
  p.walks('a', 'w1'); p.walks('b', same ? 'w1' : 'w2');
  assert.equal(p.all.bury({ id: 'w1', owner: 'a', home: CELL, refKey: X, members: ['a'] }, CELL), true);
  p.dead('a', ...(same ? ['b'] : []));
  assert.deepEqual(p.on('a'), { iron_cuirass: 1, [THING]: 1 });
  assert.deepEqual(p.on('b'), same ? { [THING]: 1 } : { iron_cuirass: 1, potion_heal: 3 });
  assert.equal(p.all.row('b', X)!.dead, same ? CELL : undefined, same ? 'their thing on the body' : 'their own lives, and carries what it had');
});
for (const who of ['the friend, from the body', 'its owner, from the living one'] as const) test(`finding 2558: dead for the friend only, whose thing it carried: ${who} takes it, and it is nowhere else`, () => {
  const p = packs({}, 'a'), friend = who === 'the friend, from the body';
  p.all.seed('a', X, { home: CELL, stateSeq: 1, items: [...GEAR.map((i) => ({ ...i })), { id: THING, n: 1 }], origin: GEAR.map((i) => ({ ...i })), laid: { b: { [THING]: 1 } } });
  const r = p.all.resting(CELL, X, 'k', CELL, ['b']); // its owner is through a door
  p.dead('b');
  r.bury();
  assert.deepEqual([p.on('a')[THING], p.on('b')[THING], p.all.row('a', X)!.dead, p.all.row('b', X)!.dead], [1, 1, undefined, CELL]);
  const [by, other] = friend ? ['b', 'a'] : ['a', 'b'], pack = p.all.row(by!, X)!;
  pack.items = pack.items.filter((i) => i.id !== THING); // taken out
  assert.deepEqual(p.all.handled(by!, X, by!, 'take', THING, 1).map((o) => [o.charId, o.n]), [[other, 1]]);
  assert.deepEqual([p.on('a')[THING], p.on('b')[THING]], [undefined, undefined]);
});
test('finding 2558: the friend\'s thing in the owner\'s next companion has nothing to do with the body of the one before', () => {
  const p = packs({ a: { items: [...GEAR, { id: THING, n: 1 }], laid: { b: { [THING]: 1 } } } });
  p.walks('a', 'w1'); p.walks('b', 'w1');
  p.all.bury({ id: 'w1', owner: 'a', home: CELL, refKey: X, members: ['a'] }, CELL);
  p.dead('a', 'b');
  p.walks('a', 'w2'); // it stands again for its owner, and walks with them
  p.all.seed('a', X, { home: CELL, stateSeq: 9, items: [...GEAR, { id: THING, n: 1 }], origin: [...GEAR], laid: { b: { [THING]: 1 } } });
  p.all.row('a', X)!.items = [...GEAR]; // the owner took it out
  assert.deepEqual(p.all.handled('a', X, 'a', 'take', THING, 1), []);
  assert.deepEqual(p.on('b'), { [THING]: 1 }, 'the first one still lies on the first body');
});

test('what is bound: refused from the friend\'s hand and kept in theirs; the owner\'s own is no friend\'s to take, and is on the body for its owner', async (t) => {
  const { w, a, b } = await given(t);
  gets(w, b, BOUND);
  assert.equal(await move(b, CELL, 'put', BOUND), false);
  assert.equal(has(w, b, BOUND), 1, 'still theirs');
  gets(w, a, BOUND);
  assert.equal(await move(a, CELL, 'put', BOUND), true);
  assert.equal(await move(b, CELL, 'take', BOUND), false);
  assert.equal(has(w, b, BOUND), 1);
  await dies(w, a);
  await until(() => isDead(w, a), 'it is dead');
  await settle(300);
  assert.equal((await look(b, CELL))?.[BOUND], undefined);
  await look(a, CELL);
  assert.equal(await move(a, CELL, 'take', BOUND), true);
  assert.equal(has(w, a, BOUND), 1);
});

const ask = { tempId: 0, actor: true, recordId: 'rat_pack_rerlas', cellKey: CELL, x: 10, y: 0, z: 0, rotZ: 0, count: 1 };
for (const end of ['walks beside them', 'is told to stay', 'is killed'] as const) for (const leads of ['its owner', 'the friend'] as const) {
  test(`a pack rat that ${end}, ${leads} leads the party: the thing goes to one of the two, once`, async (t) => {
    const w = await groupWorld(t);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    if (leads === 'its owner') w.party(a, b); else w.party(b, a);
    await settle(400);
    w.peer.ws.on('message', () => {
      for (const e of w.peer.inbox.events.filter((x) => x.name === 'ContainerSeedAsk')) w.peer.sendEvent('ContainerOpen', { cellKey: (e.value as Body)['cellKey'] as string, net: (e.value as Body)['net'] as number, contents: [], gold: 0 });
      w.peer.inbox.events = w.peer.inbox.events.filter((e) => e.name !== 'ContainerSeedAsk');
    });
    a.c.sendEvent('ObjectSpawnRequest', ask);
    await w.peer.waitEvent('QuestSpawn');
    w.peer.sendEvent('ObjectSpawnRequest', { ...ask, tempId: 7, forId: a.id });
    const net = ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as Body)['tempId'] === 7)).value as { netId: number }).netId, at = { net };
    a.c.sendEvent('ActorAI', { cellKey: CELL, net, follow: a.id });
    await until(() => w.server.world['followedBy'].get(`n:${net}`)?.charId === a.charId, 'it follows', 3000);
    gets(w, a, THING);
    assert.deepEqual(await look(a, CELL, at), {});
    assert.equal(await move(a, CELL, 'put', THING, 1, at), true);
    if (end === 'is told to stay') { a.c.sendEvent('ActorAI', { cellKey: CELL, net }); await until(() => w.server.world['followedBy'].get(`n:${net}`) === undefined, 'it stays', 3000); }
    if (end === 'is killed') {
      w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, net, deathNo: 1, killedRecordId: 'rat_pack_rerlas' });
      await until(() => w.server.world['cells'].getCached(CELL)?.actorDeaths?.[`n:${net}`] !== undefined, 'it is dead', 3000);
      await settle(300);
    }
    assert.equal((await look(b, CELL, at))?.[THING], 1, 'the friend sees it');
    assert.equal(await move(b, CELL, 'take', THING, 1, at), true);
    assert.equal(await move(a, CELL, 'take', THING, 1, at), false, 'gone for its owner');
    assert.deepEqual([has(w, a), has(w, b)], [0, 1]);
  });
}
