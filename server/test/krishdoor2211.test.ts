// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2211: THE DOOR THAT OPENS ONLY BESIDE KRISH. Castle Karstaag (BM_FrostGiant1, Bloodmoon's main quest): karstaagdoor2script lets a
// player up from the caverns only while Krish stands within 512 units of them. He goes through with whoever is first. A friend two steps behind stood
// before a door that did nothing and said nothing, and so did whoever had died or cast Recall up there, for good: Krish waited behind that door.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', HALL = 'solstheim, castle karstaag, banquet hall', SKAAL = '9,9', Q = 'bm_frostgiant1';
const refs = (id: string) => ({ [CELL]: { 'c:50:0': { id, stages: [`${Q}:80`, `${Q}:90`] } } });
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const wait = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.escortWaits?.[X];
const sees = (w: GroupWorld, f: Friend, cell: string) => live(w, cell).find((v) => v.phase === w.server.world.avatarPhaseKey(f.me, cell));
const said = (w: GroupWorld, ...fs: Friend[]) => JSON.stringify(fs.map((f) => [f.name, f.me.cellKey, own(w, f), wait(w, f)]));
const upstairs = async (w: GroupWorld, phase: string): Promise<void> => {
  w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.server.world['authority'].currentEpoch(CELL), ref: contentRef(50), vphase: phase, toCellKey: HALL, x: -1780, y: 406, z: -769, rotZ: 0 });
  await until(() => live(w, HALL).some((v) => v.phase === phase) || live(w, HALL).length > 0, 'he is in the hall');
};
/** `n` friends at 80, he follows the first. */
async function castle(t: Parameters<typeof groupWorld>[0], names: string[], id = 'bm_riekling_krish_uniqu'): Promise<{ w: GroupWorld; fs: Friend[]; later(ms: number): void }> {
  const w = await groupWorld(t, {}, refs(id));
  const fs: Friend[] = [];
  for (const n of names) fs.push(await w.join(n));
  for (const f of fs) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 80; }, 'soon');
  if (fs.length > 1) w.party(fs[0]!, ...fs.slice(1));
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(fs[0]!.me, CELL, CELL, X), 'forked');
  await settle(300);
  let on = 0;
  (w.server.escorts as unknown as { deps: { now(): number } }).deps.now = () => Date.now() + on;
  return { w, fs, later: (ms) => { on += ms; } };
}

for (const first of [0, 1]) test(`two friends at the door, ${first ? 'the friend' : 'the leader'} goes up with him: he is back at the door for the other, who comes up too`, async (t) => {
  const { w, fs } = await castle(t, ['Avis', 'Brannoc']);
  const a = fs[first]!, b = fs[1 - first]!;
  const phase = live(w, CELL)[0]!.phase;
  await w.walk(a, HALL);
  await upstairs(w, phase);
  await until(() => sees(w, b, CELL)?.follow === b.id, `he stands at the door for ${b.name} again: ${said(w, a, b)}`, 20_000);
  assert.ok(live(w, HALL).length > 0 && own(w, a)?.t === 'moved', `and is still up there with ${a.name}: ${said(w, a, b)}`);
  const second = sees(w, b, CELL)!.phase;
  await w.walk(b, HALL);
  await upstairs(w, second);
  await settle(4600);
  assert.ok(sees(w, a, HALL) && sees(w, b, HALL), `both have him in the hall: ${said(w, a, b)}`);
  assert.equal(live(w, CELL).length, 0, 'and nobody is left at the door');
});

test('out of the castle again (dead, or by Recall), he waits before the door and not behind it', async (t) => {
  const { w, fs: [a], later } = await castle(t, ['Avis']);
  await w.walk(a!, HALL);
  await upstairs(w, live(w, CELL)[0]!.phase);
  await w.walk(a!, SKAAL);
  await settle(2600);
  later(130_000);
  await until(() => live(w, HALL).length === 0, 'left behind');
  await w.walk(a!, CELL);
  await until(() => sees(w, a!, CELL)?.follow === a!.id, `he follows them from the caverns: ${said(w, a!)}`, 40_000);
});

test('and at once for whoever comes back while a friend is still up there', async (t) => {
  const { w, fs: [a, b] } = await castle(t, ['Avis', 'Brannoc']);
  const phase = live(w, CELL)[0]!.phase;
  for (const f of [a!, b!]) await w.walk(f, HALL);
  await upstairs(w, phase);
  await settle(2600);
  await w.walk(b!, SKAAL);
  await settle(2600);
  await w.walk(b!, CELL);
  await until(() => sees(w, b!, CELL)?.follow === b!.id, `${said(w, a!, b!)}`, 20_000);
  assert.ok(sees(w, a!, HALL), 'the friend up there keeps him');
});

test('anybody else who follows stays with the one who walks on, and waits where they were left', async (t) => {
  const { w, fs: [a, b], later } = await castle(t, ['Avis', 'Brannoc'], 'lost pilgrim');
  await w.walk(a!, HALL);
  await upstairs(w, live(w, CELL)[0]!.phase);
  await settle(6600);
  assert.equal(live(w, CELL).length, 0, `one walk, one pilgrim: ${said(w, a!, b!)}`);
  for (const f of [a!, b!]) await w.walk(f, SKAAL);
  await settle(2600);
  later(130_000);
  await until(() => live(w, HALL).length === 0, 'left behind');
  await settle(2600);
  for (const f of [a!, b!]) assert.equal((own(w, f) as { cell?: string })?.cell, HALL, said(w, f));
});

const KRISH = 'bm_riekling_krish_uniqu';
/** Two parties of two, each leader with a Krish of their own at the same door. */
async function twoParties(t: Parameters<typeof groupWorld>[0]): Promise<{ w: GroupWorld; one: Friend[]; two: Friend[] }> {
  const w = await groupWorld(t, {}, refs(KRISH)), all: Friend[] = [];
  for (const n of ['Avis', 'Brannoc', 'Cyra', 'Dralas']) all.push(await w.join(n));
  for (const f of all) w.server.playerStore.update(f.charId, (d) => { (d.journal ??= {})[Q] = 80; }, 'soon');
  const one = all.slice(0, 2), two = all.slice(2);
  for (const [a, b] of [one, two]) w.party(a!, b!);
  await settle(300);
  for (const [a] of [one, two]) assert.equal(w.server.world.onEscortOrder?.(a!.me, CELL, CELL, X), 'forked');
  await settle(300);
  return { w, one, two };
}

test('two parties at the same door in the same moment: each has its own, and nobody loses theirs to the others', async (t) => {
  const { w, one: [a, b], two: [c, d] } = await twoParties(t);
  const first = sees(w, a!, CELL)!.phase, other = sees(w, c!, CELL)!.phase;
  assert.notEqual(first, other, said(w, a!, b!, c!, d!));
  await Promise.all([w.walk(a!, HALL), w.walk(c!, HALL)]);
  for (const phase of [first, other]) w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.server.world['authority'].currentEpoch(CELL), ref: contentRef(50), vphase: phase, toCellKey: HALL, x: -1780, y: 406, z: -769, rotZ: 0 });
  for (const f of [b!, d!]) await until(() => sees(w, f, CELL)?.follow === f.id, `he is back at the door for ${f.name}: ${said(w, a!, b!, c!, d!)}`, 20_000);
  for (const f of [a!, c!]) assert.equal(sees(w, f, HALL)?.follow, f.id, `and up there with ${f.name}: ${said(w, a!, b!, c!, d!)}`);
  const his = sees(w, b!, CELL)!.phase;
  assert.notEqual(his, sees(w, d!, CELL)!.phase);
  await w.walk(b!, HALL);
  await upstairs(w, his);
  await settle(4600);
  assert.deepEqual([sees(w, d!, CELL)?.follow, live(w, CELL).length], [d!.id, 1], 'the other party\'s stands where he stood');
  for (const f of [a!, b!, c!]) assert.ok(sees(w, f, HALL), `${f.name}: ${said(w, a!, b!, c!, d!)}`);
});

test('a friend who is not on the quest kills him at the door: the one upstairs keeps theirs', async (t) => {
  const { w, fs: [a, b] } = await castle(t, ['Avis', 'Brannoc']);
  const c = await w.join('Cyra');
  w.party(a!, c);
  await w.walk(a!, HALL);
  await upstairs(w, live(w, CELL)[0]!.phase);
  await until(() => sees(w, b!, CELL)?.follow === b!.id, `at the door for Brannoc: ${said(w, a!, b!, c)}`, 20_000);
  w.copyDies(sees(w, b!, CELL)!.phase, 50, c, KRISH);
  await until(() => own(w, b!)?.t === 'dead', `he is dead for Brannoc: ${said(w, a!, b!, c)}`);
  await settle(4600);
  assert.equal(sees(w, a!, HALL)?.follow, a!.id, `and alive with Avis: ${said(w, a!, b!, c)}`);
  assert.equal(own(w, a!)?.t, 'moved');
});

test('a stranger kills the one everybody shares: whoever has theirs at the door keeps him, and whoever is out of the castle finds him again', async (t) => {
  const { w, fs: [a, b], later } = await castle(t, ['Avis', 'Brannoc']);
  const s = await w.join('Stranger');
  await w.walk(a!, HALL);
  await upstairs(w, live(w, CELL)[0]!.phase);
  await until(() => sees(w, b!, CELL)?.follow === b!.id, `at the door for Brannoc: ${said(w, a!, b!)}`, 20_000);
  w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: KRISH, killerPlayerId: s.id, hitters: [s.id] });
  await until(() => own(w, s)?.t === 'dead', 'dead for the stranger');
  await settle(2600);
  assert.equal(sees(w, b!, CELL)?.follow, b!.id, `Brannoc's: ${said(w, a!, b!, s)}`);
  await w.walk(a!, SKAAL);
  await settle(2600);
  later(130_000);
  await until(() => live(w, HALL).length === 0, 'left behind up there', 20_000);
  await w.walk(a!, CELL);
  await until(() => sees(w, a!, CELL)?.follow !== undefined && own(w, s)?.t === 'dead', `Avis walks with him again, now together with Brannoc: ${said(w, a!, b!, s)}`, 40_000);
});
