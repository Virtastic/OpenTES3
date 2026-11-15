// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-399: container copies of long-idle characters and orphaned levelled-actor loot rows are pruned.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { emptyCellDoc, pruneIdleViews, pruneOrphanNetRows, CellStore } from '../src/persist/cellstore';
import { PlayerStore } from '../src/persist/playerstore';
import { tmpDataDir } from './helpers';

const view = (n: number) => ({ items: [{ id: 'gold_001', n }], stateSeq: 1 });
const gold = (n: number) => [{ id: 'gold_001', n }];

test('pruneIdleViews drops the copies of idle characters, never a stash or a player-placed container', () => {
  const doc = emptyCellDoc();
  doc.containers['c:1:0'] = { items: gold(10), stateSeq: 0, views: { old: view(1), live: view(2) } };
  doc.containers['c:2:0'] = { items: gold(10), stateSeq: 0, stash: true, views: { old: view(3) } };
  doc.placed['n:9'] = { netId: 9, recordId: 'com_chest_01', cellKey: 'x', x: 0, y: 0, z: 0, rotZ: 0, count: 1 } as never;
  doc.containers['n:9'] = { items: gold(10), stateSeq: 0, views: { old: view(4) } };
  doc.containers['c:3:0'] = { items: gold(10), stateSeq: 0, views: { old: view(5) } };
  assert.equal(pruneIdleViews(doc, (id) => id === 'old'), 2);
  assert.deepEqual(Object.keys(doc.containers['c:1:0']!.views!), ['live']);
  assert.ok(doc.containers['c:2:0']!.views!['old'], 'a stash is the character\'s belongings');
  assert.ok(doc.containers['n:9']!.views!['old'], 'so is a container a player placed');
  assert.equal(doc.containers['c:3:0']!.views, undefined, 'an emptied views map is removed');
});

test('pruneIdleViews keeps an idle character\'s copy that holds what they put there', () => {
  const doc = emptyCellDoc();
  doc.containers['c:1:0'] = {
    items: [{ id: 'gold_001', n: 10 }, { id: 'iron dagger', n: 1, cond: 50 } as never], stateSeq: 0,
    views: {
      took: { items: [{ id: 'Gold_001', n: 4 }], stateSeq: 2 }, // only took: goes
      putMore: { items: [{ id: 'gold_001', n: 11 }], stateSeq: 2 }, // one gold more than the row: stays
      putNew: { items: [{ id: 'gold_001', n: 10 }, { id: 'ebony shield', n: 1 }], stateSeq: 2 }, // stays
      stateDiffers: { items: [{ id: 'iron dagger', n: 1, cond: 90 } as never], stateSeq: 2 }, // a different item: stays
      sameState: { items: [{ id: 'iron dagger', n: 1, cond: 50 } as never], stateSeq: 2 }, // goes
      bad: { items: 'junk' as never, stateSeq: 2 }, // unreadable: stays
    },
  };
  assert.equal(pruneIdleViews(doc, () => true), 2);
  assert.deepEqual(Object.keys(doc.containers['c:1:0']!.views!).sort(), ['bad', 'putMore', 'putNew', 'stateDiffers']);
});

test('pruneOrphanNetRows drops a levelled actor\'s loot row once the actor is neither placed nor dead', () => {
  const doc = emptyCellDoc();
  doc.containers['n:1'] = { items: [], stateSeq: 0 };
  doc.containers['n:2'] = { items: [], stateSeq: 0 };
  doc.containers['n:3'] = { items: [], stateSeq: 0 };
  doc.containers['c:4:0'] = { items: [], stateSeq: 0 };
  doc.placed['n:2'] = { netId: 2, recordId: 'x', cellKey: 'x', x: 0, y: 0, z: 0, rotZ: 0, count: 1 } as never;
  doc.actorDeaths = { 'n:3': { deathNo: 1, atH: 5 } };
  assert.equal(pruneOrphanNetRows(doc), 1);
  assert.deepEqual(Object.keys(doc.containers).sort(), ['c:4:0', 'n:2', 'n:3']);
});

test('PlayerStore.idleSince reads the last-written stamp; unknown is never idle', () => {
  const dir = tmpDataDir();
  const store = new PlayerStore(dir);
  const db = new DatabaseSync(join(dir, 'players.db'));
  const day = 86_400_000, now = Date.now();
  const put = (key: string, at: number | undefined) => db.prepare('INSERT INTO players (key, doc) VALUES (?, ?)').run(key,
    JSON.stringify(at === undefined ? {} : { positions: { default: { cellKey: 'a', x: 0, y: 0, z: 0, at: new Date(at).toISOString() } } }));
  put('old', now - 90 * day); put('fresh', now - 2 * day); put('nostamp', undefined);
  db.close();
  assert.equal(store.idleSince('old', 60), true);
  assert.equal(store.idleSince('fresh', 60), false);
  assert.equal(store.idleSince('nostamp', 60), false);
  assert.equal(store.idleSince('nobody', 60), false);
  assert.equal(store.idleSince('old', 0), false, '0 = off');
});

test('a cell load applies the idle and orphan prune', async () => {
  const dir = tmpDataDir();
  const cells = new CellStore(dir);
  const doc = emptyCellDoc();
  doc.containers['c:1:0'] = { items: gold(5), stateSeq: 0, views: { gone: view(1), here: view(2) } };
  doc.containers['n:7'] = { items: [], stateSeq: 0 };
  const db = new DatabaseSync(join(dir, 'world', 'world.db'));
  db.prepare('INSERT INTO cells (cellKey, doc) VALUES (?, ?)').run('town', JSON.stringify(doc));
  db.close();
  cells.setCharacterIdle((id) => id === 'gone');
  const got = await cells.get('town');
  assert.deepEqual(Object.keys(got.containers), ['c:1:0']);
  assert.deepEqual(Object.keys(got.containers['c:1:0']!.views!), ['here']);
  await cells.close();
});
