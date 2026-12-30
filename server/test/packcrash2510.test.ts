// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2510: a companion's pack lies on the record of the player they follow. What a friend takes out of it or
// lays into it changes two records, and both are on the disk with the answer: a server killed right after it has the
// thing once. The disk is read as a killed server leaves it; the flush that comes 1.5 s later is put off.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { PlayerDoc } from '../src/persist/playerstore';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const X = 'c:60:1', POTION = 'potion_heal', GEM = 'misc_soulgem_common';
const REFS = { [CELL]: { 'c:60:0': { id: 'hired sword' } } };
const GEAR = [{ id: 'iron_cuirass', n: 1 }];
const ref = contentRef(60);
type Item = { id: string; n: number; st?: { n?: number; soul?: string }[] };

let answers = true; // false: the peer has not said yet what the companion carries
const asks: (() => void)[] = [];
function answerSeeds(w: GroupWorld): void {
  answers = true; asks.length = 0;
  w.peer.ws.on('message', () => {
    for (const e of w.peer.inbox.events.splice(0)) {
      if (e.name !== 'ContainerSeedAsk') continue;
      const v = e.value as Body;
      const say = (): void => w.peer.sendEvent('ContainerOpen', { cellKey: v['cellKey'] as string, ref, ...(v['vphase'] !== undefined ? { vphase: v['vphase'] as string } : {}), contents: GEAR, gold: 0 });
      if (answers) say(); else asks.push(say);
    }
  });
}
const open = (f: Friend): void => { f.c.inbox.events.length = 0; f.c.sendEvent('ContainerOpen', { cellKey: CELL, ref, contents: GEAR, gold: 0 }); };
let op = 0;
function ask(f: Friend, kind: 'put' | 'take', itemId: string, n: number): () => Promise<boolean> {
  const opId = ++op;
  f.c.sendEvent('ContainerOpRequest', { cellKey: CELL, ref, opId, op: kind, itemId, n });
  return async () => ((await f.c.waitEvent('ContainerOpResult', (v) => (v as Body)['opId'] === opId, 6000)).value as Body)['ok'] === true;
}
const move = (f: Friend, kind: 'put' | 'take', itemId: string, n: number): Promise<boolean> => ask(f, kind, itemId, n)();

const onDisk = (w: GroupWorld, f: Friend): PlayerDoc => {
  const db = new DatabaseSync(join(w.dataDir, 'players.db'), { readOnly: true });
  try { return JSON.parse((db.prepare('SELECT doc FROM players WHERE key = ?').get(f.charId) as { doc: string }).doc) as PlayerDoc; } finally { db.close(); }
};
const count = (items: readonly Item[] | undefined, id: string): number => (items ?? []).reduce((n, i) => n + (i.id === id ? i.n : 0), 0);
const has = (w: GroupWorld, f: Friend, id = POTION): number => count(onDisk(w, f).inventory, id);
const pack = (w: GroupWorld, f: Friend): Item[] | undefined => onDisk(w, f).followerPacks?.[X]?.items;

/** Avis leads and has the companion, with five potions in the pack; all of it is on the disk. */
async function walking(t: TestContext): Promise<{ w: GroupWorld; a: Friend; b: Friend }> {
  const w = await groupWorld(t, { persist: { progressFlushMs: 3_600_000 } }, REFS);
  answerSeeds(w);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  await settle();
  w.server.playerStore.update(a.charId, (d) => { d.inventory = [{ id: POTION, n: 5 }]; });
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  open(a);
  await a.c.waitEvent('ContainerState', undefined, 6000);
  assert.equal(await move(a, 'put', POTION, 5), true);
  open(b);
  await b.c.waitEvent('ContainerState', undefined, 6000);
  await w.server.flush();
  assert.deepEqual([has(w, a), has(w, b), count(pack(w, a), POTION)], [0, 0, 5]);
  return { w, a, b };
}

test('finding 2510: a friend takes from the pack: both records are written with the answer', async (t) => {
  const { w, a, b } = await walking(t);
  assert.equal(await move(b, 'take', POTION, 2), true);
  assert.deepEqual([has(w, b), count(pack(w, a), POTION)], [2, 3], 'five in all');
});

test('finding 2510: a friend lays something into the pack: it is in the pack on the disk, not nowhere', async (t) => {
  const { w, a, b } = await walking(t);
  w.server.playerStore.update(b.charId, (d) => { d.inventory = [{ id: 'daedric katana', n: 1 }]; });
  await w.server.flush();
  assert.equal(await move(b, 'put', 'daedric katana', 1), true);
  assert.deepEqual([has(w, b, 'daedric katana'), count(pack(w, a), 'daedric katana')], [0, 1]);
});

test('finding 2510: its owner has just gone: their record is written all the same', async (t) => {
  const { w, a, b } = await walking(t);
  a.c.close();
  await until(() => !w.server.roster.inWorld().some((p) => p.charId === a.charId), 'Avis is gone');
  await w.server.flush();
  assert.equal(await move(b, 'take', POTION, 2), true, 'the companion stands beside them still (finding 741)');
  assert.deepEqual([has(w, b), count(pack(w, a), POTION)], [2, 3]);
});

for (const who of ['its owner', 'the friend whose thing it is'] as const) test(`findings 2510 and 2558: from a dead companion ${who} takes the friend's thing: it is off both bodies on the disk`, async (t) => {
  const { w, a, b } = await walking(t);
  w.server.playerStore.update(b.charId, (d) => { d.inventory = [{ id: 'daedric katana', n: 1 }]; });
  assert.equal(await move(b, 'put', 'daedric katana', 1), true);
  const copy = w.server.world.variants.inCell(CELL).find((v) => v.refKey === X && v.state === 'live')!;
  w.peer.sendEvent('ActorDeath', { ref, cellKey: CELL, epoch: w.epoch, vphase: copy.phase, deathNo: 1, killedRecordId: 'hired sword', x: 4100, y: 4100, z: 0, rotZ: 0 });
  const dead = (f: Friend): boolean => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X]?.t === 'dead';
  await until(() => dead(a) && dead(b), 'it is dead for both');
  await settle(300);
  await w.server.flush();
  assert.deepEqual([count(pack(w, a), 'daedric katana'), count(pack(w, b), 'daedric katana')], [1, 1], 'seen on both bodies');
  const f = who === 'its owner' ? a : b;
  assert.equal(await move(f, 'take', 'daedric katana', 1), true);
  assert.deepEqual([has(w, f, 'daedric katana'), count(pack(w, a), 'daedric katana'), count(pack(w, b), 'daedric katana')], [1, 0, 0]);
});

test('finding 2510: its owner takes: one record, once', async (t) => {
  const { w, a } = await walking(t);
  assert.equal(await move(a, 'take', POTION, 2), true);
  assert.deepEqual([has(w, a), count(pack(w, a), POTION)], [2, 3]);
});

/** Avis lays a filled gem into `ref` while the server still waits for what is in it; then the answer comes. No flush: as a killed server leaves it. */
async function lateGem(w: GroupWorld, a: Friend): Promise<void> {
  w.server.playerStore.update(a.charId, (d) => { d.inventory = [{ id: GEM, n: 1 }]; d.itemStates = { [GEM]: [{ n: 1, soul: 'scamp' }] }; });
  answers = false;
  open(a);
  await until(() => asks.length > 0, 'the peer is asked');
  const put = ask(a, 'put', GEM, 1);
  await settle(300);
  for (const say of asks.splice(0)) say();
  assert.equal(await put(), true);
  assert.equal(has(w, a, GEM), 0);
}
const souls = (items: readonly Item[] | undefined): (string | undefined)[] | undefined => items?.find((i) => i.id === GEM)?.st?.map((s) => s.soul);

test('finding 2510: a filled gem laid in before the pack was known keeps its soul on the disk', async (t) => {
  const w = await groupWorld(t, { persist: { progressFlushMs: 3_600_000 } }, REFS);
  answerSeeds(w);
  const a = await w.join('Avis');
  await settle();
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  await lateGem(w, a);
  assert.deepEqual(souls(pack(w, a)), ['scamp'], 'with the answer');
  await w.server.flush();
  assert.deepEqual(souls(pack(w, a)), ['scamp'], 'and once');
});

test('finding 2510: ...and in a chest whose contents were not known yet', async (t) => {
  const w = await groupWorld(t, { persist: { progressFlushMs: 3_600_000 } });
  answerSeeds(w);
  const a = await w.join('Avis');
  await settle();
  await lateGem(w, a);
  type Row = { items: Item[]; views?: Record<string, { items: Item[] }> };
  const chest = (): (string | undefined)[] | undefined => {
    const db = new DatabaseSync(join(w.dataDir, 'world', 'world.db'), { readOnly: true });
    try {
      const row = (JSON.parse((db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(CELL) as { doc: string }).doc) as { containers: Record<string, Row> }).containers[X]!;
      return souls(row.views?.[a.charId]?.items ?? row.items);
    } finally { db.close(); }
  };
  assert.deepEqual(chest(), ['scamp'], 'with the answer');
  await w.server.flush();
  assert.deepEqual(chest(), ['scamp'], 'and once');
});
