// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: WHO WALKS WITH A PLAYER GOES ON THEIR TRIPS. Silt strider and boat (outdoors to far outdoors), guild
// guide (room to room), Recall and the Interventions (left behind, as in the original), alone and beside a party
// leader. The sim peer's half (who is within reach of the leader and carried) is in the Lua runner; this is the
// server's: what the peer is told, where the companion is on record afterwards, and for whom.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const X = 'c:50:1';
const HALL = 'balmora, guild of mages', AWAY_HALL = "ald-ruhn, guild of mages";
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim' } } };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === X && v.state === 'live');
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const tag = (w: GroupWorld, f: Friend, cell: string) => w.server.world.avatarPhaseKey(f.me, cell);
const spot = (cell: string) => /^-?\d+,-?\d+$/.test(cell) ? { x: Number(cell.split(',')[0]) * 8192 + 4000, y: Number(cell.split(',')[1]) * 8192 + 4000, z: 64 } : { x: 100, y: 200, z: 0 };

/** The sim peer holds `cell` too, and carried the companion there with its owner. */
async function carried(w: GroupWorld, from: string, to: string): Promise<void> {
  const K = live(w, from)[0]!.phase;
  w.peer.sendEvent('ActorCellChange', { cellKey: from, epoch: w.server.world['authority'].currentEpoch(from)!, ref: contentRef(50), vphase: K, toCellKey: to, ...spot(to), rotZ: 0 });
  await until(() => live(w, to).length === 1, `the companion is in ${to}`);
}
async function holds(w: GroupWorld, cell: string): Promise<void> {
  const p = spot(cell);
  w.peer.sendCellChange(cell, p.x, p.y, p.z);
  await until(() => w.server.world.holderOf(cell) !== undefined, `the peer holds ${cell}`);
}
async function relog(t: { after(fn: () => unknown): void }, w: GroupWorld, f: Friend, cell: string): Promise<void> {
  f.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === f.charId), `${f.name} is gone`);
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  const p = spot(cell);
  c.sendCellChange(cell, p.x, p.y, p.z);
  await c.waitUntil(() => w.server.roster.inWorld().some((q) => q.charId === f.charId && q.cellKey === cell), `${f.name} is back`);
  f.c = c;
  f.me = w.server.roster.inWorld().find((q) => q.charId === f.charId)!;
  f.id = f.me.id;
}

// Finding 2104: the simulator says it a moment after the place was taken from it, since its leader was the only one in there.
test('alone through a door: the companion the simulator reports after the old place was let go is still its owner\'s', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  await settle(300);
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  await w.walk(a, HALL);
  await carried(w, CELL, HALL);
  await holds(w, HALL);
  const epoch = w.server.world['authority'].currentEpoch(HALL)!, K = live(w, HALL)[0]!.phase;
  await w.walk(a, AWAY_HALL);
  await holds(w, AWAY_HALL); // the peer's body went with its leader: nobody is in HALL
  assert.equal(w.server.world.holderOf(HALL), undefined, 'the old place is let go');
  w.peer.sendEvent('ActorCellChange', { cellKey: HALL, epoch, ref: contentRef(50), vphase: K, toCellKey: AWAY_HALL, ...spot(AWAY_HALL), rotZ: 0 });
  await until(() => live(w, AWAY_HALL).length === 1, 'he is on record in the next room');
  await settle(2300);
  assert.equal(live(w, AWAY_HALL)[0]!.follow, a.id, 'he follows his own player');
  assert.equal(live(w, HALL).length, 0, 'nobody is left behind');
  assert.equal(tag(w, a, AWAY_HALL), live(w, AWAY_HALL)[0]!.phase, 'who sees him');
});

const TRIPS = [
  { by: 'silt strider', from: CELL, to: '-3,6' },
  { by: 'boat', from: CELL, to: '20,-10' },
  { by: 'guild guide', from: HALL, to: AWAY_HALL },
];
for (const trip of TRIPS) for (const party of [false, true]) {
  test(`${trip.by}, ${party ? 'beside the party\'s leader' : 'alone'}: the companion comes along, is there after a relog, and nobody else has it`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    if (party) w.party(b, a); // Brannoc leads: Avis stands in Brannoc's world
    const travellers = party ? [b, a] : [a];
    await settle(300);
    assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
    await settle(300);
    if (trip.from !== CELL) {
      for (const f of travellers) await w.walk(f, trip.from);
      await carried(w, CELL, trip.from);
      await holds(w, trip.from);
    }
    w.peer.inbox.events.length = 0;
    for (const f of travellers) await w.walk(f, trip.to);
    const told = () => eventsOf(w.peer, 'PlayerCellChange').filter((e) => e['id'] === a.id && e['cellKey'] === trip.to);
    await until(() => told().length > 0, 'the peer is told of the trip');
    const heard = told();
    assert.ok(heard.every((e) => e['alone'] === undefined), 'as one that carries followers');
    await carried(w, trip.from, trip.to);
    await settle(2300);
    const [copy, ...more] = live(w, trip.to);
    assert.equal(more.length, 0, 'one of it');
    assert.equal(copy?.follow, a.id, 'it follows its own player');
    for (const f of travellers) assert.equal(tag(w, f, trip.to), copy!.phase, `${f.name} sees it`);
    const fact = own(w, a);
    assert.ok(fact?.t === 'moved' && fact.cell === trip.to, 'on record where the trip ended');
    if (!party) assert.equal(own(w, b), undefined, 'who stayed behind still has it at home');

    await holds(w, trip.to);
    await relog(t, w, a, trip.to);
    await until(() => live(w, trip.to)[0]?.follow === a.id, 'back after a relog it follows them again', 25_000);
    assert.equal(live(w, trip.to).length, 1);
    if (party) {
      // They part, and Avis leaves it there: Brannoc's own stands at home (finding 750).
      assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X, true), true);
      await w.walk(b, '6,6');
      await until(() => own(w, b) === undefined, 'nothing of it on Brannoc\'s record', 25_000);
      assert.equal(own(w, a)?.t, 'moved');
    }
  });
}

for (const party of [false, true]) {
  test(`Recall or an Intervention, ${party ? 'beside the party\'s leader' : 'alone'}: the companion stays where it stood, and follows again when its player is back`, async (t) => {
    const w = await groupWorld(t, {}, REFS);
    const a = await w.join('Avis'), b = await w.join('Brannoc');
    if (party) w.party(b, a);
    await settle(300);
    assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
    await w.walk(a, '0,1');
    if (party) await w.walk(b, '0,1');
    await carried(w, CELL, '0,1');
    await holds(w, '0,1');
    w.peer.inbox.events.length = 0;
    a.c.sendEvent('PlayerCellChange', { cellKey: '-3,6', ...spot('-3,6'), alone: true });
    await until(() => a.me.cellKey === '-3,6', 'Avis is away');
    w.awake(a);
    await until(() => eventsOf(w.peer, 'PlayerCellChange').some((e) => e['id'] === a.id && e['cellKey'] === '-3,6'), 'the peer heard');
    assert.equal(eventsOf(w.peer, 'PlayerCellChange').find((e) => e['id'] === a.id && e['cellKey'] === '-3,6')!['alone'], true, 'and leaves the followers');
    await settle(1000);
    assert.equal(live(w, '0,1').length, 1, 'it stands where it stood');
    await w.walk(a, '0,1');
    await until(() => live(w, '0,1')[0]?.follow === a.id, 'it follows its player again', 25_000);
    assert.equal(live(w, '0,1').length, 1);
  });
}
