// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2676 (OT3-3676, changes OT3-167 indoors): in a room the hundred-and-first thing somebody laid down threw out the cheapest of
// theirs. A house in town is a store for a whole game: what is too much is refused and stays in the pack, and what lies there stays.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_LITTER_PER_ACCOUNT, MAX_LITTER_PER_CELL, MAX_LITTER_PER_ROOM } from '../src/core/worldstate';
import type { CellDoc, CellStore } from '../src/persist/cellstore';
import { onLog, type LogEntry } from '../src/log';
import { settle } from './partygroup';
import { GOLD, HOUSE, Mover, SHIELD, everywhere, play, start, sum } from './everyplace';

const BOTTLE = 'misc_com_bottle_01', NOTE = 'the_only_note';
const PACK = () => [{ id: GOLD, n: 100 }, { id: SHIELD, n: 3 }, { id: NOTE, n: 2 }];

/** Somebody in a house in town, with `mine` bottles of theirs on its floor and those of `others`. */
async function room(t: TestContext, mine: number, others: Record<string, number> = {}) {
  const m = await start(t, 'Anna', { warmMoves: true, opFirst: true }, { pack: PACK(), chest: [] });
  await play(t, m, 'go house');
  const world = m.w.server.world as unknown as { cells: CellStore; onlyOne: (id: string) => boolean };
  world.onlyOne = (id) => id === NOTE;
  const doc = await world.cells.get(HOUSE);
  const put = (account: string): string => {
    const netId = world.cells.allocNetId();
    doc.placed[`n:${netId}`] = { netId, recordId: BOTTLE, cellKey: HOUSE, x: 1, y: 1, z: 0, rotZ: 0, count: 1, byId: 0, byAccount: account } as CellDoc['placed'][string];
    return `n:${netId}`;
  };
  const account = m.w.server.roster.inWorld().find((p) => p.name === 'Anna')!.accountKey;
  const lay = (who: string, n: number): string[] => Array.from({ length: n }, () => put(who));
  const own = lay(account, mine), theirs = Object.fromEntries(Object.entries(others).map(([who, n]) => [who, lay(who, n)]));
  world.cells.markDirty(HOUSE);
  await m.w.server.flush();
  return { m, doc, own, theirs, left: (rows: string[]) => rows.filter((k) => k in doc.placed).length };
}
const refused = (m: Mover): string[] => m.log.filter((l) => l.startsWith('refused drop'));

test('finding 2676: the hundred-and-first thing in a room is refused and is back in the pack; nothing that lies there goes', async (t) => {
  const { m, doc, own, left } = await room(t, MAX_LITTER_PER_ACCOUNT - 1);
  await play(t, m, `drop ${SHIELD} 1; declare`);
  assert.deepEqual(refused(m), [], 'the hundredth lies there');
  await play(t, m, `drop ${SHIELD} 1; declare`);
  assert.deepEqual(refused(m), [`refused drop ${SHIELD}: cell_full`]);
  assert.equal(left(own), own.length, 'nothing went');
  assert.equal(Object.keys(doc.placed).length, MAX_LITTER_PER_ACCOUNT);
  const at = (await everywhere(m, [SHIELD]))[SHIELD]!;
  assert.deepEqual([m.have(SHIELD), at['pack'], sum(at)], [2, 2, 3], 'the page, the record, and all of them');
});

for (const n of [1, 3]) for (const way of ['back token', 'back', 'back new']) {
  test(`finding 2676: the line dies after any message of a drop of ${n} (${way}): each is there once`, async (t) => {
    const { m, own, left } = await room(t, MAX_LITTER_PER_ACCOUNT);
    for (let heard = 0; heard < 4; heard++) {
      m.log.length = 0;
      await play(t, m, `left ${heard}; drop ${SHIELD} ${n}; lose; ${way}; settle; declare; declare`);
      const at = (await everywhere(m, [SHIELD]))[SHIELD]!;
      assert.deepEqual([m.have(SHIELD), at['pack'], sum(at)], [3, 3, 3], `after ${heard} messages; ${m.log.join('; ')}`);
      assert.equal(left(own), own.length, `after ${heard} messages`);
    }
  });
}

test('finding 2676: a stack is refused whole and comes back whole, also when the refusal is reported late, and is taken once there is room', async (t) => {
  const { m, doc, own, left } = await room(t, MAX_LITTER_PER_ACCOUNT);
  for (const late of [false, true]) {
    m.slowNo = late; m.log.length = 0;
    await play(t, m, `drop ${SHIELD} 3; settle; declare`);
    assert.deepEqual(refused(m), [`refused drop ${SHIELD}: cell_full`], 'said once');
    const at = (await everywhere(m, [SHIELD]))[SHIELD]!;
    assert.deepEqual([m.have(SHIELD), at['pack'], sum(at), left(own)], [3, 3, 3, own.length], late ? 'late' : 'at once');
  }
  m.slowNo = false;
  delete doc.placed[own[0]!];
  await play(t, m, `drop ${SHIELD} 3; declare`);
  const at = (await everywhere(m, [SHIELD]))[SHIELD]!;
  assert.deepEqual([m.have(SHIELD), at['pack'], sum(at)], [0, 0, 3], 'what had come back can be laid down, once');
  assert.equal(left(own), own.length - 1);
});

// Finding 1559: with a window open the game has it in the pack again before any answer; objects.lua then moves nothing back.
for (const end of ['settle', 'lose; back token', 'lose; back new'])
  test(`finding 2676: laid down, picked up again before the refusal comes (${end}): it is there once`, async (t) => {
    const { m, own, left } = await room(t, MAX_LITTER_PER_ACCOUNT);
    m.rush = true;
    await m.drop(SHIELD, 1);
    m.add(SHIELD, 1); m.one('PlayerItemAcquired', { id: SHIELD, n: 1 }); m.declare();
    m.temp.clear();
    m.rush = false;
    await m.answers();
    await play(t, m, `${end}; declare; declare`);
    const at = (await everywhere(m, [SHIELD]))[SHIELD]!;
    assert.deepEqual([m.have(SHIELD), at['pack'], sum(at), left(own)], [3, 3, 3, own.length]);
  });

// A thing taken off the paper doll goes the way of every other (the game takes it off, and a thing of its own lies there): what is
// particular is what it is worth: its wear, its charge.
test('finding 2676: a worn thing refused keeps its wear and its charge in the record', async (t) => {
  const { m, own, left } = await room(t, MAX_LITTER_PER_ACCOUNT);
  const items = [...PACK(), { id: 'iron_longsword', n: 2 }], itemStates = { iron_longsword: [{ n: 1, condition: 37, charge: 12 }, { n: 1, condition: 90 }] };
  m.c.sendEvent('PlayerInventory', { items, itemStates, isrc: 1 } as never);
  await m.answers(); await settle(150);
  const states = (): string => JSON.stringify(m.rec()?.itemStates?.['iron_longsword']);
  const before = states();
  assert.match(before, /"condition":37/, 'SETUP: the record knows the wear');
  m.c.sendEvent('ObjectSpawnRequest', { tempId: 9002, recordId: 'iron_longsword', cellKey: HOUSE, x: m.x, y: 4096, z: 0, rotZ: 0, count: 1, fromInventory: true, state: { condition: 37, charge: 12 } } as never);
  const no = await m.c.waitEvent('ObjectSpawnRefused', (v) => (v as { tempId: number }).tempId === 9002);
  assert.equal((no.value as { reason: string }).reason, 'cell_full');
  m.c.sendEvent('PlayerInventory', { items, itemStates, isrc: 1 } as never);
  await m.answers(); await settle(150);
  assert.equal(states(), before);
  assert.deepEqual([(await everywhere(m, ['iron_longsword']))['iron_longsword']!['pack'], left(own)], [2, own.length]);
});

test('finding 2676: a friend in the same room has a hundred of their own, and nothing of either goes', async (t) => {
  const { m, doc, own, left } = await room(t, MAX_LITTER_PER_ACCOUNT);
  const bea = new Mover(m.w, 'Bea', m.rules);
  await bea.first(PACK());
  await play(t, bea, `go house; drop ${SHIELD} 2; declare`);
  assert.deepEqual(refused(bea), [], 'the friend lays theirs down in a room that is full for the other');
  await play(t, m, `drop ${SHIELD} 1; declare`);
  assert.deepEqual(refused(m), [`refused drop ${SHIELD}: cell_full`]);
  assert.deepEqual([m.have(SHIELD), bea.have(SHIELD), left(own)], [3, 1, own.length]);
  assert.equal(Object.values(doc.placed).filter((p) => p.recordId === SHIELD).reduce((n, p) => n + (p.count ?? 1), 0), 2, 'the two of the friend');
});

test('finding 2676: a thing there is one of, and what a script lays down, are not refused by the hundred', async (t) => {
  const { m, doc, own, left } = await room(t, MAX_LITTER_PER_ACCOUNT);
  await play(t, m, `drop ${NOTE} 1; declare`);
  assert.deepEqual(refused(m), []);
  const script = async (tempId: number): Promise<string> => {
    m.c.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'a_thing_of_a_script', cellKey: HOUSE, x: m.x, y: 4096, z: 0, rotZ: 0, count: 1 });
    return Promise.race(['ObjectSpawnAck', 'ObjectSpawnRefused'].map((e) => m.c.waitEvent(e, (v) => (v as { tempId: number }).tempId === tempId).then(() => e)));
  };
  assert.equal(await script(9001), 'ObjectSpawnAck');
  assert.deepEqual([left(own), Object.keys(doc.placed).length], [own.length, MAX_LITTER_PER_ACCOUNT + 2]);
  const more = (to: number): void => { for (let i = Object.keys(doc.placed).length; i < to; i++) doc.placed[`n:${900_000 + i}`] = { ...doc.placed[own[0]!]!, netId: 900_000 + i }; };
  more(2 * MAX_LITTER_PER_ACCOUNT - 1);
  assert.equal(await script(9003), 'ObjectSpawnAck', 'nor by a hundred and ninety-nine');
  assert.equal(await script(9004), 'ObjectSpawnRefused', 'two hundred by one account is no game');
  assert.equal(left(own), own.length);
});

test('finding 2676: whoever has more than a hundred there already keeps them all, and lays something down again once there is room', async (t) => {
  const { m, doc, own, left } = await room(t, MAX_LITTER_PER_ACCOUNT + 30);
  await play(t, m, `drop ${SHIELD} 1; declare`);
  assert.equal(refused(m).length, 1);
  assert.equal(left(own), own.length);
  for (const k of own.slice(0, 31)) delete doc.placed[k];
  await play(t, m, `drop ${SHIELD} 1; declare`);
  assert.equal(refused(m).length, 1, 'the second one lies there');
  assert.equal(left(own), own.length - 31);
});

const four = Object.fromEntries(['b', 'c', 'd', 'e'].map((k) => [k, MAX_LITTER_PER_ACCOUNT]));
test('finding 2676: a room others have filled takes a thing from whoever has little there, and nothing of anybody goes', async (t) => {
  const { m, doc, own, theirs, left } = await room(t, 1, { ...four, f: MAX_LITTER_PER_ACCOUNT - 1 });
  assert.equal(Object.keys(doc.placed).length, MAX_LITTER_PER_CELL);
  await play(t, m, `drop ${SHIELD} 1; declare`);
  assert.deepEqual(refused(m), []);
  assert.equal(Object.keys(doc.placed).length, MAX_LITTER_PER_CELL + 1);
  assert.deepEqual([left(own), ...Object.values(theirs).map(left)], [1, ...Object.values(theirs).map((l) => l.length)]);
});

test('finding 2676: ...and refuses who has their share of it', async (t) => {
  const { m, doc, own, left } = await room(t, MAX_LITTER_PER_ACCOUNT - 1, { ...four, f: 1 });
  await play(t, m, `drop ${SHIELD} 1; declare`);
  assert.equal(refused(m).length, 1);
  assert.deepEqual([Object.keys(doc.placed).length, left(own), m.have(SHIELD)], [MAX_LITTER_PER_CELL, own.length, 3]);
});

test('finding 2676: a room that is past 500 already keeps all of it with the next drop', async (t) => {
  const { m, doc, own, theirs, left } = await room(t, 20, { b: 2 * MAX_LITTER_PER_ACCOUNT, c: 2 * MAX_LITTER_PER_ACCOUNT, d: MAX_LITTER_PER_ACCOUNT });
  await play(t, m, `drop ${SHIELD} 1; declare`);
  assert.deepEqual(refused(m), []);
  assert.equal(Object.keys(doc.placed).length, MAX_LITTER_PER_CELL + 21);
  assert.deepEqual([left(own), ...Object.values(theirs).map(left)], [own.length, ...Object.values(theirs).map((l) => l.length)]);
});

test('finding 2676: a room many have filled takes nothing more by hand, but still what a quest and a script lay down', async (t) => {
  const { m, doc, own, theirs, left } = await room(t, 1, Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`x${i}`, i ? 40 : 39])));
  assert.equal(Object.keys(doc.placed).length, MAX_LITTER_PER_ROOM);
  const said: LogEntry[] = [];
  t.after(onLog((e) => { if (e.event === 'world.room_filling') said.push(e); }));
  await play(t, m, `drop ${SHIELD} 1; declare`);
  assert.deepEqual([refused(m), m.have(SHIELD)], [[`refused drop ${SHIELD}: cell_full`], 3]);
  assert.deepEqual(said.map((l) => [l['cellKey'], l['things'], l['people']]), [[HOUSE, MAX_LITTER_PER_ROOM, 31]], 'the staff hears of it once');
  await play(t, m, `drop ${NOTE} 1; declare`);
  assert.equal(refused(m).length, 1);
  m.c.sendEvent('ObjectSpawnRequest', { tempId: 9005, recordId: 'a_thing_of_a_script', cellKey: HOUSE, x: m.x, y: 4096, z: 0, rotZ: 0, count: 1 });
  await m.c.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 9005);
  assert.deepEqual([left(own), ...Object.values(theirs).map(left)], [1, ...Object.values(theirs).map((l) => l.length)]);
  // Cleared up, and filled again before the next restart: said again.
  const away = Object.entries(doc.placed).slice(0, 400);
  for (const [k] of away) delete doc.placed[k];
  await play(t, m, `drop ${SHIELD} 1; declare`);
  assert.equal(said.length, 1);
  for (const [k, p] of away) doc.placed[k] = p;
  await play(t, m, `drop ${NOTE} 1; declare`);
  assert.equal(said.length, 2);
});
