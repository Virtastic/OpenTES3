// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2912 (OT3-3830): THE BODY OF YOUR OWN KILL, CLICKED AT ONCE, AND DISPOSED OF. Seen live: the first
// click on it was dropped (ObjectActivated, absent_in_phase). And "Dispose of Corpse" takes everything and hides the
// body in one frame: the page told the server that it was gone, the killers' row went, and what had been taken was
// refused, which takes it out of the pack again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, eventsOf, contentRef, GROUP_CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', AWAY = '9,9';
const FELL = { x: 4500, y: 4700, z: 12, rotZ: 1 };
const GEAR = ['iron dagger', 'common_shirt_01', 'common_pants_01', 'common_shoes_01', 'ingred_bread_01', 'misc_com_bottle_01'].map((id, i) => ({ id, n: i + 1 }));
const TABLES = { [GROUP_CELL]: { 'c:50:0': { id: 'townsman', ops: ['disable'] } } };

/** Everything the server logs while `act` runs. */
async function logged(act: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [], was = { log: console.log, out: process.stdout.write.bind(process.stdout) };
  process.stdout.write = ((s: string | Uint8Array, ...rest: unknown[]) => { lines.push(String(s)); return (was.out as (...a: unknown[]) => boolean)(s, ...rest); }) as typeof process.stdout.write;
  try { await act(); } finally { process.stdout.write = was.out; }
  return lines.join('').split('\n');
}
const refusals = (lines: string[]): string[] => lines.filter((l) => /phase\.refused|absent_in_phase/.test(l));

/** `killers` fight him in a copy of their own; it dies, and the simulator has not answered for the body yet. */
async function struckDown(w: GroupWorld, killers: Friend[]): Promise<{ answer: () => Promise<void> }> {
  w.blow(killers[0]!, 50);
  await until(() => w.server.forks.all().length === 1, 'the private fight stands');
  const phase = w.server.forks.all()[0]!.phase;
  w.peer.sendEvent('ActorDeath', { cellKey: GROUP_CELL, epoch: w.epoch, ref: contentRef(50), vphase: phase, deathNo: 1,
    killerPlayerId: killers[0]!.id, killedRecordId: 'townsman', ...FELL });
  await w.peer.waitEvent('ContainerSeedAsk');
  await until(() => w.server.playerStore.getCached(killers[0]!.charId)?.facts?.[GROUP_CELL]?.[X]?.t === 'dead', 'he is dead for his killers');
  return { answer: async () => {
    w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: GROUP_CELL, vphase: phase, contents: GEAR });
    await until(() => w.server.world['cells'].getCached(GROUP_CELL)?.forkCorpses?.[X] !== undefined, 'the body is theirs');
    await settle(100);
  } };
}
const click = async (f: Friend): Promise<void> => { f.c.sendEvent('ObjectActivated', { ref: contentRef(50), cellKey: GROUP_CELL, rid: 'townsman' }); await settle(150); };
async function open(f: Friend, wait = 300): Promise<string[] | undefined> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: GROUP_CELL, contents: [] });
  await settle(wait);
  return (eventsOf(f.c, 'ContainerState').pop()?.['items'] as { id: string; n: number }[] | undefined)?.map((i) => i.id);
}
let ops = 0;
const send = (f: Friend, itemId: string, n: number): number => {
  const opId = ++ops;
  f.c.sendEvent('ContainerOpRequest', { ref: contentRef(50), cellKey: GROUP_CELL, opId, op: 'take', itemId, n });
  return opId;
};
const answers = async (f: Friend, ids: number[]): Promise<unknown[]> => {
  const of = (id: number): Body | undefined => eventsOf(f.c, 'ContainerOpResult').find((r) => r['opId'] === id);
  await until(() => ids.every((id) => of(id)), 'the takes are answered');
  return ids.map((id) => of(id)!['ok'] === true ? 'ok' : of(id)!['reason']);
};
/** What the page says when a body is hidden on it with no script behind it. */
const disposes = (f: Friend): void => f.c.sendEvent('ObjectEnabled', { ref: contentRef(50), cellKey: GROUP_CELL, enabled: false });
const packed = (w: GroupWorld, f: Friend): Record<string, number> => Object.fromEntries((w.server.playerStore.getCached(f.charId)?.inventory ?? []).map((i) => [i.id, i.n]));

test('finding 2912: six things taken in the frame the body is disposed of stay in the pack', async (t) => {
  const w = await groupWorld(t, {}, TABLES);
  const a = await w.join('Avis');
  const { answer } = await struckDown(w, [a]);
  await answer();
  assert.equal((await open(a))?.length, 6);
  disposes(a);
  const ids = GEAR.map((g) => send(a, g.id, g.n));
  assert.deepEqual(await answers(a, ids), GEAR.map(() => 'ok'));
  await settle(200);
  const has = packed(w, a);
  for (const g of GEAR) assert.equal(has[g.id], g.n, `${g.id} is on the record`);
  assert.deepEqual(await answers(a, [send(a, GEAR[0]!.id, 1)]), ['gone'], 'each thing once');
});

test('finding 2912: whoever disposes of their body leaves the friends\' bodies alone, and nobody else gets at one', async (t) => {
  const w = await groupWorld(t, {}, TABLES);
  const [a, b, c] = [await w.join('Avis'), await w.join('Brannoc'), await w.join('Cyra')];
  w.party(a, b);
  await settle();
  const { answer } = await struckDown(w, [a, b]);
  await answer();
  await open(a);
  disposes(a);
  disposes(c); // no killer: a word about a body that is not there for them
  await settle(200);
  assert.deepEqual(await open(b), GEAR.map((g) => g.id), 'the friend searches theirs');
  assert.deepEqual(await answers(b, [send(b, GEAR[0]!.id, 1)]), ['ok']);
  assert.notDeepEqual(await answers(c, [send(c, GEAR[0]!.id, 1)]), ['ok'], 'the bystander has nothing of it');
  assert.equal(w.server.playerStore.getCached(b.charId)?.facts?.[GROUP_CELL]?.[X]?.t, 'dead');
});

for (const who of ['its killer', 'somebody who came by']) test(`finding 2912: a body everybody shares, disposed of by ${who}, is hidden in nobody's world and gives what was taken`, async (t) => {
  const w = await groupWorld(t, {}, TABLES);
  const [a, b] = [await w.join('Avis'), await w.join('Brannoc')];
  w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: GROUP_CELL, contents: GEAR });
  w.peer.sendEvent('ActorDeath', { cellKey: GROUP_CELL, epoch: w.epoch, ref: contentRef(50), deathNo: 1, killerPlayerId: a.id, killedRecordId: 'townsman', ...FELL });
  await until(() => w.server.world['cells'].getCached(GROUP_CELL)?.actorDeaths?.[X] !== undefined, 'dead for everybody');
  await settle(200);
  const facts = (): string[] => [a, b].map((f) => JSON.stringify(w.server.playerStore.getCached(f.charId)?.facts?.[GROUP_CELL]?.[X] ?? null));
  const [me, friend] = who === 'its killer' ? [a, b] : [b, a], before = facts();
  assert.equal((await open(me))?.length, 6);
  disposes(me);
  const ids = GEAR.map((g) => send(me, g.id, g.n));
  assert.deepEqual(await answers(me, ids), GEAR.map(() => 'ok'));
  await settle(200);
  assert.deepEqual(facts(), before, 'nobody\'s world changed');
  assert.deepEqual(await open(friend), GEAR.map((g) => g.id), 'the other\'s copy is whole');
});

test('finding 2912: the body clicked before the simulator has answered: heard once, opened with the answer, and a take made meanwhile counts', async (t) => {
  const w = await groupWorld(t, {}, TABLES);
  const [a, c] = [await w.join('Avis'), await w.join('Cyra')];
  const { answer } = await struckDown(w, [a]);
  let id = 0;
  const lines = await logged(async () => {
    a.me.questTriggerAt = undefined;
    await click(a);
    assert.ok(a.me.questTriggerAt, 'the quest code heard of it');
    assert.equal(await open(a), undefined, 'it waits');
    id = send(a, GEAR[0]!.id, 1);
    await settle(200);
    assert.equal(eventsOf(a.c, 'ContainerOpResult').some((r) => r['opId'] === id), false, 'so does the take');
    await answer();
  });
  assert.deepEqual(refusals(lines), []);
  assert.equal(eventsOf(a.c, 'ContainerState').length, 1, 'opened once');
  assert.deepEqual(await answers(a, [id]), ['ok']);
  // A bystander, for whom he lives: their click is no click on a body, and their page gets nothing of it.
  assert.notDeepEqual(await answers(c, [send(c, GEAR[1]!.id, 1)]), ['ok']);
});

test('finding 2912: the body clicked once the copy is gone and before it is opened: heard once', async (t) => {
  const w = await groupWorld(t, {}, TABLES);
  const a = await w.join('Avis');
  const { answer } = await struckDown(w, [a]);
  await answer();
  await until(() => w.server.forks.all().length === 0, 'the fight is over');
  assert.equal(w.server.world.refPresentFor(a.me, GROUP_CELL, X), false, 'he is out of the killer\'s phase');
  const touched: number[] = [], quests = w.server.quests as unknown as { activated(p: unknown, b: unknown): void };
  const was = quests.activated.bind(quests);
  quests.activated = (p, b) => { touched.push((p as { id: number }).id); was(p, b); };
  const lines = await logged(async () => { await click(a); assert.equal((await open(a))?.length, 6); });
  assert.deepEqual(refusals(lines), []);
  assert.deepEqual(touched, [a.id], 'once');
  // The right to talk to him is another matter, and a body somebody never had is refused as before.
  a.c.sendEvent('DialogueLock', { ref: contentRef(50), cellKey: GROUP_CELL, want: true });
  assert.equal(((await a.c.waitEvent('DialogueLockResult')).value as Body)['granted'], false);
  w.server.world['cells'].getCached(GROUP_CELL)!.forkCorpses![X]!.chars = [];
  assert.equal(refusals(await logged(() => click(a))).length > 0, true, 'no body of theirs: refused');
});

test('finding 2912: a quest\'s script that clears the body away still clears it (finding 1140)', async (t) => {
  const w = await groupWorld(t, {}, TABLES);
  const a = await w.join('Avis');
  const { answer } = await struckDown(w, [a]);
  await answer();
  a.c.sendEvent('ObjectEnabled', { ref: contentRef(50), cellKey: GROUP_CELL, enabled: false, script: 'townsmanscript' });
  await settle(300);
  assert.equal(await open(a), undefined);
  await w.walk(a, AWAY);
  a.c.inbox.events.length = 0;
  await w.walk(a, GROUP_CELL);
  await until(() => eventsOf(a.c, 'WorldCellState').some((b) => b['cellKey'] === GROUP_CELL), 'the cell');
  const s = eventsOf(a.c, 'WorldCellState').filter((b) => b['cellKey'] === GROUP_CELL).pop()!;
  assert.equal(((s['deaths'] ?? []) as string[]).includes(X), false);
});
