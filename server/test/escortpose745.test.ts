// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 745): an NPC who walks with a player and is told to wait, or whose player is gone for a
// moment, stands where it was. The server knew only the door or cell border it last came over, and put it
// back there: at the entrance of the dungeon, or at the other edge of the map square.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';
import { TestClient } from './helpers';

const X = 'c:50:1', NEXT = '0,1';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim' } } };
const SWEEPS = 2600;
type Pos = { x: number; y: number; z: number };
const DOOR = { x: 4096, y: 8300, z: 0 }, THERE = { x: 6000, y: 14000, z: 512 };
const live = (w: GroupWorld, cell: string) => w.server.world.variants.inCell(cell).find((v) => v.refKey === X && v.state === 'live');
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];
const near = (at: Pos | undefined, want: Pos, what: string) => {
  assert.ok(at, `${what}: it has a place`);
  assert.ok(Math.hypot(at.x - want.x, at.y - want.y, at.z - want.z) < 8, `${what}: at ${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z)}, not ${want.x},${want.y},${want.z}`);
};
const placeOf = (w: GroupWorld, f: Friend): Pos | undefined => { const o = own(w, f); return o?.t === 'moved' ? { x: o.pos[0], y: o.pos[1], z: o.pos[2] } : undefined; };

/** The peer's own stream says where the copy stands (a second of it: the server reads one frame in twenty). */
async function stands(w: GroupWorld, cell: string, at: Pos): Promise<void> {
  const tag = w.server.world['phaseStream'].setIdOf(cell, X, live(w, cell)!.phase);
  assert.ok(tag, 'the copy streams under its own tag');
  const epoch = w.server.world['authority'].currentEpoch(cell)! + tag * 2 ** 24;
  for (let i = 0; i < 21; i++) w.peer.sendActorMoveBatch(epoch, [{ ref: { index: 50, contentFile: 1 }, pose: { ...at, yaw: 16384, pitch: 128, flags: 0, animVel: 0, counter: 0 } }]);
  await settle(SWEEPS);
}
/** Hired in CELL and walked with into NEXT, over the border at DOOR. */
async function onTheWay(t: Parameters<typeof groupWorld>[0]): Promise<{ w: GroupWorld; a: Friend }> {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  await w.walk(a, NEXT);
  const K = live(w, CELL)!.phase;
  w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: K, toCellKey: NEXT, ...DOOR, rotZ: 0 });
  await until(() => live(w, NEXT) !== undefined, 'the pilgrim is over the border');
  w.peer.sendCellChange(NEXT, 4096, 12288, 0);
  await until(() => w.server.world.holderOf(NEXT) !== undefined, 'the peer holds the next cell');
  return { w, a };
}
async function back(t: { after(fn: () => unknown): void }, w: GroupWorld, f: Friend, cell: string): Promise<void> {
  const c = await TestClient.connect(w.server.port);
  t.after(() => c.close());
  await c.joinExisting(f.name);
  const [x, y] = cell.split(',').map((n) => Number(n) * 8192 + 4096) as [number, number];
  c.sendCellChange(cell, x, y, 0);
  await c.waitUntil(() => w.server.roster.inWorld().some((p) => p.charId === f.charId && p.cellKey === cell), `${f.name} is back`);
  f.c = c;
  f.me = w.server.roster.inWorld().find((p) => p.charId === f.charId)!;
  f.id = f.me.id;
}

test('finding 745: "wait here": the NPC waits where it stands, not at the door it came in by', async (t) => {
  const { w, a } = await onTheWay(t);
  await stands(w, NEXT, THERE);
  assert.equal(w.server.world.onEscortOrderEnd?.(a.me, X, true), true);
  near(placeOf(w, a), THERE, 'waiting');
});

for (const drop of [false, true]) test(`finding 745: its player ${drop ? 'loses the connection' : 'logs out'} and is back: it goes on from where it was, as hurt as it was`, async (t) => {
  const { w, a } = await onTheWay(t);
  await stands(w, NEXT, THERE);
  w.server.world.variants.noteStats(NEXT, X, live(w, NEXT)!.phase, { hp: { c: 12, b: 60 } });
  if (drop) a.c.ws.terminate(); else a.c.close();
  await until(() => live(w, NEXT) === undefined, 'nobody walks with it');
  await back(t, w, a, NEXT);
  await until(() => live(w, NEXT)?.follow === a.id, 'it follows Avis again', 6000);
  near(live(w, NEXT)!.pose, THERE, 'back');
  assert.equal(live(w, NEXT)!.stats?.hp?.c, 12);
});

test('finding 745: the same in the cell it was hired in', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis');
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  const at = { x: 7000, y: 7000, z: 100 };
  await stands(w, CELL, at);
  a.c.close();
  await until(() => live(w, CELL) === undefined, 'nobody walks with it');
  await back(t, w, a, CELL);
  await until(() => live(w, CELL)?.follow === a.id, 'it follows Avis again', 6000);
  near(live(w, CELL)!.pose, at, 'back');
});

test('finding 745: the sim peer restarts: the new one stands it up where it was', async (t) => {
  const { w } = await onTheWay(t);
  await stands(w, NEXT, THERE);
  w.peer.ws.terminate();
  await settle(SWEEPS);
  const peer = await TestClient.simPeer(w.server.port, 'peer-secret-1', 'simpeer-world-2');
  t.after(() => peer.close());
  peer.sendCellChange(NEXT, 4096, 12288, 0);
  await until(() => w.server.world.holderOf(NEXT) !== undefined, 'the new peer holds the cell');
  await settle(SWEEPS);
  const rows = peer.inbox.events.filter((e) => e.name === 'WorldCellState' && (e.value as { cellKey: string }).cellKey === NEXT)
    .flatMap((e) => (e.value as { variants?: { ref: string; pose?: Pos }[] }).variants ?? []);
  near(rows.pop()?.pose, THERE, 'the row');
});
