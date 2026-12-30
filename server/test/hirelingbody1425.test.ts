// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 1425): a friend's hireling dies beside me. No quest names it, so I only walked along (750) and
// it is alive for me again once I leave; while I stand there its body must answer me, with its own gear (743).
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:60:1', FAR = '6,6';
const REFS = { [CELL]: { 'c:60:0': { id: 'hired sword' } } };
const REFS_Q = { [CELL]: { 'c:60:0': { id: 'hired sword', stages: ['pilgrimage:10'] } } };
const GEAR = [{ id: 'iron_cuirass', n: 1 }, { id: 'steel longsword', n: 1 }];
type Item = { id: string; n: number };
const ref = contentRef(60);
const bag = (items: Item[]) => Object.fromEntries(items.map((i) => [i.id, i.n]));
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId);
const fact = (w: GroupWorld, f: Friend) => doc(w, f)?.facts?.[CELL]?.[X]?.t;

/** The peer reads a body as it stands there. `hold` = its answers wait for release(). */
function answers(w: GroupWorld, onBody: () => Item[], hold = false): { release(): void; asked(): number } {
  const kept: (() => void)[] = [];
  w.peer.ws.on('message', () => {
    for (const e of w.peer.inbox.events.splice(0)) {
      const v = e.value as Body;
      if (e.name === 'ActorAuthorityGrant' && v['cellKey'] === CELL) w.epoch = v['epoch'] as number;
      if (e.name !== 'ContainerSeedAsk') continue;
      const say = (): void => w.peer.sendEvent('ContainerOpen', { cellKey: v['cellKey'] as string, ref, ...(v['vphase'] !== undefined ? { vphase: v['vphase'] as string } : {}), ...(v['corpse'] !== undefined ? { corpse: v['corpse'] as number } : {}), contents: onBody() });
      if (hold) kept.push(say); else say();
    }
  });
  return { release: () => { for (const s of kept.splice(0)) s(); }, asked: () => kept.length };
}
async function search(f: Friend): Promise<Record<string, number> | undefined> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { cellKey: CELL, ref, contents: GEAR });
  const st = await f.c.waitEvent('ContainerState', undefined, 4000).catch(() => undefined);
  return st && bag((st.value as { items: Item[] }).items);
}
let op = 0;
async function take(f: Friend, itemId: string): Promise<boolean> {
  const opId = ++op;
  f.c.sendEvent('ContainerOpRequest', { cellKey: CELL, ref, opId, op: 'take', itemId, n: 1 });
  return ((await f.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId, 6000)).value as Body)['ok'] === true;
}
const hire = async (w: GroupWorld, f: Friend) => {
  await until(() => w.server.world.onEscortOrder?.(f.me, CELL, CELL, X) === 'forked', `${f.name} hires it`);
  await settle(300);
};
const dies = async (w: GroupWorld, owner: Friend) => {
  const v = w.server.world.variants.inCell(CELL).find((x) => x.refKey === X && x.state === 'live' && x.phase === w.server.world.avatarPhaseKey(owner.me, CELL));
  assert.ok(v, 'the copy that walks');
  w.peer.sendEvent('ActorDeath', { ref, cellKey: CELL, epoch: w.epoch, vphase: v.phase, deathNo: 1, killedRecordId: 'hired sword' });
  await until(() => fact(w, owner) === 'dead', 'dead for its owner');
  await settle(300);
};

for (const lead of ['the owner', 'the friend'] as const) {
  test(`finding 1425: nobody had looked into it, ${lead} leads: the friend finds its gear, and has it alive when they come back`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    let body = GEAR;
    answers(w, () => body);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    if (lead === 'the owner') w.party(a, b); else w.party(b, a);
    await settle(300);
    await hire(w, a);
    await dies(w, a);
    assert.deepEqual(await search(b), bag(GEAR), 'the friend');
    assert.equal(await take(b, 'steel longsword'), true);
    assert.deepEqual(await search(b), { iron_cuirass: 1 }, 'once');
    assert.deepEqual(await search(a), bag(GEAR), 'the owner has a body of their own');
    for (const f of [a, b]) await w.walk(f, FAR);
    await until(() => fact(w, b) === undefined, 'it is home again for the friend', 25_000);
    assert.equal(fact(w, a), 'dead', 'not for its owner');
    assert.equal(doc(w, b)?.followerPacks?.[X], undefined, 'and the old body is off their record');
    // They hire it themselves and lose it: that body, not the one from before.
    await w.walk(b, CELL);
    body = [{ id: 'iron dagger', n: 1 }];
    await hire(w, b);
    await dies(w, b);
    assert.deepEqual(await search(b), { 'iron dagger': 1 });
  });
}

test('finding 1425: who opens the body before the simulator has answered is answered too; who has left by then keeps nothing', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const peer = answers(w, () => GEAR, true);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.party(a, b, c);
  await settle(300);
  await hire(w, a);
  await dies(w, a);
  await until(() => peer.asked() > 0, 'the simulator is asked');
  await w.walk(c, FAR);
  await until(() => fact(w, c) === undefined, 'Cyra left', 7000);
  const looked = search(b);
  await settle(200);
  peer.release();
  assert.deepEqual(await looked, bag(GEAR));
  assert.equal(doc(w, c)?.followerPacks?.[X], undefined);
});

test('finding 1425: no quest item is paid to a friend, nor lies on the body', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  answers(w, () => [...GEAR, { id: 'sealed letter', n: 1 }]);
  w.server.world.isQuestItem = (id) => id === 'sealed letter';
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle(300);
  await hire(w, a);
  await dies(w, a);
  assert.deepEqual(await search(b), bag(GEAR));
  assert.equal((doc(w, b)?.inventory ?? []).some((i) => i.id === 'sealed letter'), false);
});

test('finding 1425: a quest names the NPC and the friend has not got it: nothing for the friend (496)', async (t) => {
  const w = await groupWorld(t, {}, REFS_Q);
  answers(w, () => GEAR);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 10; }, 'soon');
  w.party(a, b);
  await settle(300);
  await hire(w, a);
  await dies(w, a);
  assert.deepEqual(await search(a), bag(GEAR));
  assert.equal(doc(w, b)?.followerPacks?.[X], undefined);
});

test('OT3-2641: their page is told that the body is not theirs to search, and gets no list that would undress it', async (t) => {
  const w = await groupWorld(t, {}, REFS_Q);
  answers(w, () => GEAR);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 10; }, 'soon');
  w.party(a, b);
  await settle(300);
  await hire(w, a);
  await dies(w, a);
  const looks = async (f: Friend): Promise<string[]> => {
    f.c.inbox.events.length = 0;
    f.c.sendEvent('ContainerOpen', { cellKey: CELL, ref, contents: GEAR });
    const heard = (): string[] => f.c.inbox.events.filter((e) => /^Container(State|NotYours)$/.test(e.name)).map((e) => e.name);
    await until(() => heard().length > 0, `${f.name} is answered`, 4000);
    await settle(300);
    return heard();
  };
  assert.deepEqual(await looks(b), ['ContainerNotYours'], 'the friend');
  assert.deepEqual(await looks(a), ['ContainerState'], 'whose quest it is');
});

test('OT3-2641: the right to the body is written a moment after the friend has opened it: its things come unasked, once', async (t) => {
  const w = await groupWorld(t, {}, REFS_Q);
  answers(w, () => GEAR);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 10; }, 'soon');
  w.party(a, b);
  await settle(300);
  await hire(w, a);
  await dies(w, a);
  b.c.inbox.events.length = 0;
  b.c.sendEvent('ContainerOpen', { cellKey: CELL, ref, contents: GEAR });
  await b.c.waitEvent('ContainerNotYours', undefined, 4000);
  const states = (): Body[] => b.c.inbox.events.filter((e) => e.name === 'ContainerState').map((e) => e.value as Body);
  await settle(300);
  assert.equal(states().length, 0, 'nothing for them yet');
  // As a death that is credited to them late: a body of their own, and their own word that he is dead.
  w.server.world['seedCopyCorpse'](CELL, X, [b.charId], 'hired sword');
  assert.ok(w.server.world.writeFact!(b.charId, CELL, X, { t: 'dead' }));
  await until(() => states().length > 0, 'the window hears of it', 4000);
  await settle(300);
  assert.equal(states().length, 1, 'once');
  assert.deepEqual(bag(states()[0]!['items'] as Item[]), bag(GEAR));
});
