// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 747): a friend's own companion beside the party leader. A party stands in its leader's
// world. After a login beside a leader who has nothing to do with the NPC the companion was gone, for as long
// as they played together; where the leader has a story of their own about it (their own copy, or their
// quest with it is done), it was left behind at the first door.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const X = 'c:50:1', NEXT = '0,1', THIRD = '0,2', FAR = '6,6', ref = contentRef(50);
const REFS = { [CELL]: { 'c:50:0': { id: 'hired sword' } } };
const SWEEPS = 2600, HURT = { hp: { c: 12, b: 80 } };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const sees = (w: GroupWorld, f: Friend, cell: string) => live(w, cell).find((v) => v.phase === w.server.world.avatarPhaseKey(f.me, cell));
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];

async function world(t: Parameters<typeof groupWorld>[0]): Promise<GroupWorld> {
  const w = await groupWorld(t, {}, REFS);
  w.peer.ws.on('message', () => {
    for (const e of w.peer.inbox.events.filter((x) => x.name === 'ContainerSeedAsk')) w.peer.sendEvent('ContainerOpen', { ...(e.value as object), contents: [], gold: 0 } as never);
    w.peer.inbox.events = w.peer.inbox.events.filter((e) => e.name !== 'ContainerSeedAsk');
  });
  return w;
}
const hires = async (w: GroupWorld, f: Friend): Promise<void> => {
  assert.equal(w.server.world.onEscortOrder?.(f.me, CELL, CELL, X), 'forked');
  await settle(300);
};
let op = 0;
async function opens(f: Friend, cell: string): Promise<Record<string, number> | undefined> {
  f.c.inbox.events.length = 0;
  f.c.sendEvent('ContainerOpen', { cellKey: cell, ref, contents: [], gold: 0 });
  const st = await f.c.waitEvent('ContainerState', undefined, 2000).catch(() => undefined);
  return st && Object.fromEntries((st.value as { items: { id: string; n: number }[] }).items.map((i) => [i.id, i.n]));
}
async function gives(w: GroupWorld, f: Friend, cell: string, id: string): Promise<void> {
  w.server.playerStore.update(f.charId, (d) => { d.inventory = [{ id, n: 1 }]; });
  await opens(f, cell);
  f.c.sendEvent('ContainerOpRequest', { cellKey: cell, ref, opId: ++op, op: 'put', itemId: id, n: 1 });
  assert.equal(((await f.c.waitEvent('ContainerOpResult')).value as Body)['ok'], true);
}
/** They all go from one cell into the next, and the peer says so of every copy that follows one of them. */
async function go(w: GroupWorld, from: string, to: string, ...who: Friend[]): Promise<void> {
  for (const f of who) await w.walk(f, to);
  const [x, y] = to.split(',').map(Number) as [number, number];
  w.peer.sendCellChange(to, x * 8192 + 4096, y * 8192 + 4096, 0);
  const epoch = w.server.world['authority'].currentEpoch(from);
  for (const v of live(w, from).filter((c) => who.some((f) => f.id === c.follow))) {
    w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch, ref, vphase: v.phase, toCellKey: to, x: x * 8192 + 4096, y: y * 8192 + 100, z: 0, rotZ: 0 });
  }
  await until(() => w.server.world.holderOf(to) !== undefined, `the peer holds ${to}`);
  await settle(SWEEPS);
}
async function relog(t: { after(fn: () => unknown): void }, w: GroupWorld, f: Friend, cell: string, meanwhile: () => Promise<void>): Promise<void> {
  f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === f.charId), `${f.name} is gone`);
  await settle(SWEEPS);
  await meanwhile();
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  const [x, y] = cell.split(',').map((n) => Number(n) * 8192 + 4096) as [number, number];
  c.sendCellChange(cell, x, y, 0);
  await c.waitUntil(() => w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === cell), `${f.name} is back`);
  f.c = c;
  f.me = w.server.roster.inWorld().find((p) => p.charId === f.charId)!;
  f.id = f.me.id;
  w.awake(f);
}

test('finding 747: a friend logs in beside the party leader: their own companion is with them, for both to see', async (t) => {
  const w = await world(t);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  await w.walk(a, FAR);
  w.party(a, b); // Avis leads, far away
  await settle(400);
  await hires(w, b);
  await go(w, CELL, NEXT, b);
  await relog(t, w, b, NEXT, () => w.walk(a, NEXT));
  await until(() => live(w, NEXT).some((v) => v.follow === b.id), 'it follows Brannoc', 9000);
  assert.ok(sees(w, b, NEXT), 'Brannoc sees it');
  assert.ok(sees(w, a, NEXT), 'and Avis');
  await w.walk(a, FAR); // they part: it is Brannoc's, and none of Avis's
  await settle(SWEEPS);
  assert.equal(sees(w, b, NEXT)?.follow, b.id);
  assert.equal(own(w, a), undefined);
});

for (const [what, leaders] of [
  ['has hired the same one', async (w: GroupWorld, a: Friend) => { await hires(w, a); await gives(w, a, CELL, 'amulet_a'); }],
  ['has lost him in a quest long ago', async (w: GroupWorld, a: Friend) => { w.server.phaseFacts.set(a.charId, CELL, X, { t: 'dead' }); }],
] as [string, (w: GroupWorld, a: Friend) => Promise<void>][]) {
  test(`finding 747: the leader ${what}: a friend's own comes along, and is there when they part`, async (t) => {
    const w = await world(t);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    await leaders(w, a);
    await hires(w, b);
    await gives(w, b, CELL, 'ring_b');
    sees(w, b, CELL)!.stats = HURT;
    w.party(a, b);
    await settle(SWEEPS);
    await go(w, CELL, NEXT, a, b);
    await go(w, NEXT, THIRD, a, b);
    assert.equal(w.server.playerStore.getCached(b.charId)?.escortWaits?.[X]?.aside, true, "Brannoc's own is with them, out of sight");
    await relog(t, w, b, THIRD, async () => {});
    await settle(SWEEPS);
    assert.equal(live(w, THIRD).some((v) => v.follow === b.id), false, 'no copy that nobody can see');
    assert.deepEqual(own(w, a)?.t, what.includes('hired') ? 'moved' : 'dead', "Avis's own story is untouched");
    await w.walk(a, FAR);
    await until(() => live(w, THIRD).some((v) => v.follow === b.id), "Brannoc's own is with them", 9000);
    assert.equal(sees(w, b, THIRD)?.follow, b.id);
    assert.deepEqual(await opens(b, THIRD), { ring_b: 1 }, 'with what they gave it');
    assert.deepEqual(sees(w, b, THIRD)?.stats, HURT, 'as wounded as it was');
    assert.equal(live(w, NEXT).length + live(w, CELL).length, 0, 'and nowhere else');
  });
}
