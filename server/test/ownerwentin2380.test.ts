// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2380: "COME AND SEE MY HOUSE". The owner leads, both stand in the yard, the owner opens the front door
// and goes in. The friend is some steps behind: the house, its door with it, must still be there when they reach it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, contentRef, settle, until, eventsOf, type Friend } from './partygroup';

const DOOR = 20, KEY = 'c:20:1';
const refs = (cell: string) => ({ [cell]: { [`c:${DOOR}:0`]: { id: 'front_door', ops: ['enable', 'disable'], stages: [] } } });
const HOUSES = [['a stronghold', 'hh_stronghold', '-5,-5', 'Rethan Manor'], ['Raven Rock', 'co_1', '-25,19', "Raven Rock, Factor's Estate"]] as const;
/** How the door stands on `f`'s screen after the last word about it. */
const shown = (f: Friend, cell: string, was: boolean): boolean => {
  let on = was;
  for (const e of f.c.inbox.events) {
    const v = e.value as Record<string, unknown>;
    if (v?.['cellKey'] !== cell) continue;
    if (e.name === 'ObjectEnabled') on = v['enabled'] === true;
    if (e.name === 'WorldCellState' || e.name === 'CellSnapshotReplace') on = !((v['disabled'] as string[] | undefined) ?? []).includes(KEY);
  }
  return on;
};

const shifts = (f: Friend): unknown[] => eventsOf(f.c, 'PhaseShift').map((v) => v['viewing']);

for (const [what, quest, yard, hall] of HOUSES) {
  test(`finding 2380: the owner goes in first, and the front door stays for the friend behind them (${what})`, async (t) => {
    const w = await groupWorld(t, {}, refs(yard));
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    a.c.sendEvent('JournalEntry', { questId: quest, index: 100 });
    await w.walk(b, yard);
    b.c.sendEvent('ObjectEnabled', { ref: contentRef(DOOR), cellKey: yard, enabled: false, script: 'Strong1_Complete' }); // Brannoc has built nothing
    await settle(250);
    await w.walk(b, '60,60');
    w.party(a, b); // Avis leads
    await w.walk(a, yard);
    b.c.inbox.events.length = 0;
    await w.walk(b, yard);
    await settle(600);
    assert.equal(shown(b, yard, false), true, 'in the yard together Brannoc sees the house');
    await w.walk(a, hall);
    await settle(8000); // a look at the garden first
    assert.equal(shown(b, yard, true), true, 'Avis is inside: the door is still there for Brannoc');
  });
}

test('finding 2380: a shop in town is no such place: with nothing built for one of them only, the friend in the street is in their own world', async (t) => {
  const w = await groupWorld(t, {}, refs('-3,-2'));
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await w.walk(a, '-3,-2'); await w.walk(b, '-3,-2');
  await until(() => shifts(b).at(-1) === 'party', 'together in the street');
  await w.walk(a, 'Balmora, Council Club');
  await until(() => shifts(b).at(-1) === 'own', 'on their own again');
});

test('finding 2380: it ends when the owner is outdoors somewhere else, or gone', async (t) => {
  const [, quest, yard, hall] = HOUSES[0];
  const w = await groupWorld(t, {}, refs(yard));
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  a.c.sendEvent('JournalEntry', { questId: quest, index: 100 });
  await w.walk(b, yard);
  b.c.sendEvent('ObjectEnabled', { ref: contentRef(DOOR), cellKey: yard, enabled: false, script: 'Strong1_Complete' });
  await settle(250);
  w.party(a, b);
  await w.walk(a, yard);
  await until(() => shifts(b).at(-1) === 'party', 'together in the yard');
  await w.walk(a, hall);
  await settle(5000);
  assert.equal(shifts(b).at(-1), 'party');
  await w.walk(a, '60,60');
  await until(() => shifts(b).at(-1) === 'own', 'Avis has gone far away');
  assert.equal(shown(b, yard, true), false);
  // Avis waits indoors, Brannoc comes to the hill later: the house is there to walk into.
  await w.walk(b, '61,-61'); await w.walk(a, yard); await w.walk(a, hall);
  await w.walk(b, yard);
  await until(() => shown(b, yard, false), 'the house of the one who waits inside');
  await a.c.close();
  await until(() => shifts(b).at(-1) === 'own', 'Avis has signed out');
});

for (const inside of [true, false]) {
  test(`finding 2380: whom the friend kills alone in the yard stays dead for them (the leader ${inside ? 'indoors' : 'beside them'})`, async (t) => {
    const yard = '0,0', boss = 'c:50:1';
    const w = await groupWorld(t, {}, { [yard]: { ...refs(yard)[yard], 'c:50:0': { id: 'boss', ops: ['enable', 'disable'], stages: ['tg_job:10'] } } },
      { 'story-kills.json': { boss: [{ quest: 'fg_kill', index: 100, source: 't' }] } });
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    b.c.sendEvent('ObjectEnabled', { ref: contentRef(DOOR), cellKey: yard, enabled: false, script: 'Strong1_Complete' });
    await settle(250);
    w.party(a, b);
    await until(() => shifts(b).at(-1) === 'party', 'together');
    b.c.sendEvent('JournalEntry', { questId: 'fg_kill', index: 10 });
    await settle(300);
    if (inside) { await w.walk(a, 'Rethan Manor'); await settle(3500); }
    assert.equal(shifts(b).at(-1), 'party');
    for (const f of [a, b]) w.awake(f);
    w.blow(b, 50, 'boss');
    await until(() => w.server.forks.all().length === 1, 'a fight of their own');
    await settle(400);
    assert.equal(w.server.forks.all().length, 1, 'the fight goes on');
    assert.equal(shifts(b).at(-1), inside ? 'own' : 'party', 'and in whose world');
    const mark = b.c.inbox.events.length;
    w.copyDies(w.server.forks.all()[0]!.phase, 50, b, 'boss');
    const facts = (f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[yard]?.[boss];
    await until(() => facts(b)?.t === 'dead', 'dead for Brannoc');
    await settle(300);
    assert.equal(facts(a)?.t, inside ? undefined : 'dead');
    assert.equal(shifts(b).at(-1), inside ? 'own' : 'party', 'in the world where he is dead');
    await settle(2600);
    assert.equal(shifts(b).at(-1), inside ? 'own' : 'party', 'and it stays that way');
    const up = b.c.inbox.events.slice(mark).filter((e) => { const v = e.value as { ref?: { __refnum?: { index: number } }; enabled?: boolean }; return e.name === 'ObjectEnabled' && v.enabled === true && v.ref?.__refnum?.index === 50; });
    assert.equal(up.length, 0, 'nobody stands him up again');
  });
}

// Finding 2206: ...but not into a world where the leader has killed somebody a quest of the friend still needs.
for (const [what, tables, own] of [
  ['whose death a quest of the friend still asks for', { 'story-kills.json': { foreman: [{ quest: 'co_x', index: 50, source: 't' }] }, 'story-talk.json': {} }, true],
  ['who still has a word to say in a quest of the friend', { 'story-kills.json': {}, 'story-talk.json': { foreman: [['co_x', 10, 40]] } }, true],
  ['nobody asks for', { 'story-kills.json': {}, 'story-talk.json': {} }, false],
] as const) {
  test(`finding 2206: the owner has gone in, and in the yard lies somebody only they have killed, ${what}: the friend sees ${own ? 'their own world' : 'the owner\'s, with the house'}`, async (t) => {
    const yard = '-5,-5';
    const w = await groupWorld(t, {}, { [yard]: { ...refs(yard)[yard], 'c:50:0': { id: 'foreman', ops: ['disable'], stages: [] } } } as never, { ...tables, 'actor-homes.json': { [yard]: { 'c:50:0': 1 } } });
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    b.c.sendEvent('JournalEntry', { questId: 'co_x', index: 10 });
    await w.walk(b, yard);
    b.c.sendEvent('ObjectEnabled', { ref: contentRef(DOOR), cellKey: yard, enabled: false, script: 'Strong1_Complete' });
    await settle(250);
    await w.walk(b, '60,60');
    w.party(a, b);
    await w.walk(a, yard);
    w.server.phaseFacts.set(a.charId, yard, 'c:50:1', { t: 'dead' });
    await w.walk(a, 'Rethan Manor'); await w.walk(b, yard);
    await settle(3000);
    assert.equal(w.server.partyPhase.worldOf(b.me, yard), own ? b.charId : a.charId);
  });
}

test('finding 2206: ...nor when he was brought there by the friend\'s own quest, and the owner has killed him long ago', async (t) => {
  const yard = '-5,-5', home = '40,40', HIM = 'c:60:1';
  const w = await groupWorld(t, {}, { ...refs(yard), [home]: { 'c:60:0': { id: 'foreman', ops: ['position'], stages: [] } } } as never, { 'story-kills.json': { foreman: [{ quest: 'co_x', index: 50, source: 't' }] },
    'actor-homes.json': { [home]: { 'c:60:0': 1 } }, 'victim-refs.json': { [home]: { 'c:60:0': 'foreman' } } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  b.c.sendEvent('JournalEntry', { questId: 'co_x', index: 10 });
  w.server.phaseFacts.set(b.charId, home, HIM, { t: 'moved', cell: yard, pos: [-36864, -36864, 0], rot: [0, 0, 0] } as never);
  w.server.phaseFacts.set(a.charId, home, HIM, { t: 'dead' });
  await w.walk(b, yard);
  b.c.sendEvent('ObjectEnabled', { ref: contentRef(DOOR), cellKey: yard, enabled: false, script: 'Strong1_Complete' });
  await settle(250);
  await w.walk(b, '60,60');
  w.party(a, b);
  await w.walk(a, yard); await w.walk(a, 'Rethan Manor'); await w.walk(b, yard);
  await settle(3000);
  assert.equal(w.server.partyPhase.worldOf(b.me, yard), b.charId);
});

test('finding 2206: indoors a notice on the wall is no way in: with the leader one room on, the friend is in their own world', async (t) => {
  const inn = 'balmora, eight plates', room = 'balmora, cellar';
  const w = await groupWorld(t, {}, { [inn]: { 'c:20:0': { id: 'bk_nerevarinenotice', ops: ['enable', 'disable'], stages: [] } } }, { 'door-links.json': { links: { [inn]: [room], [room]: [inn] }, travel: [] } });
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await w.walk(b, '60,60'); await w.walk(a, inn);
  w.server.phaseFacts.set(a.charId, inn, KEY, { t: 'disabled' });
  await w.walk(b, inn); await until(() => w.server.partyPhase.worldOf(b.me, inn) === a.charId, 'together in the inn');
  await w.walk(a, room);
  await settle(6000);
  assert.equal(w.server.partyPhase.worldOf(b.me, inn), b.charId);
});
