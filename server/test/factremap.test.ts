// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-265: per-character content-ref keys (facts, memberVars, dispositions, talkedTo) follow a
// world content-list change by file name, as the cell docs do (backlog 298), online and offline.

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { PlayerStore, readFullDoc, type PlayerDoc } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import { WorldState } from '../src/core/worldstate';
import { Roster } from '../src/core/players';
import { tmpDataDir } from './helpers';

const K = (i: number, f: number): string => `c:${i}:${f}`;
const OLD = ['builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm'];

function seedDoc(): PlayerDoc {
  return {
    facts: { cellA: { [K(1, 1)]: { t: 'dead' }, [K(2, 2)]: { t: 'disabled' } }, cellT: { [K(3, 2)]: { t: 'enabled' } } },
    memberVars: { cellA: { [K(4, 1)]: { v: 1 }, [K(5, 2)]: { w: 2 } } },
    dispositions: { [K(6, 1)]: { cellKey: 'cellA', d: 10 }, [K(7, 2)]: { cellKey: 'cellA', d: 20 } },
    talkedTo: [K(8, 1), K(9, 2), 'n:3'],
    unheard: { [K(8, 1)]: 'ritual' }, // finding 2272
    escortWaits: { [K(10, 1)]: { home: 'cellA' } }, // OT3-1063 finding 414
    walkOrders: { [K(10, 1)]: { cell: 'cellA', args: { package: 'travel', x: 1, y: 2, z: 3 } } }, // finding 1476
  };
}

function rawDoc(dir: string, key: string, table = 'players'): PlayerDoc {
  const db = new DatabaseSync(join(dir, 'players.db'));
  try {
    const row = db.prepare(`SELECT doc FROM ${table} WHERE key = ? LIMIT 1`).get(key) as { doc: string };
    // OT3-278: a players row keeps its facts in player_facts; a snapshot is whole.
    return table === 'players' ? readFullDoc(db, key, row.doc) : JSON.parse(row.doc) as PlayerDoc;
  } finally { db.close(); }
}

async function seeded(dir: string, keys: string[]): Promise<void> {
  const s = new PlayerStore(dir);
  s.adoptContentList(OLD);
  for (const k of keys) s.update(k, (d) => Object.assign(d, seedDoc()));
  await s.close();
}

test('a file inserted before Morrowind.esm shifts every character key, offline and online', async () => {
  const dir = tmpDataDir();
  await seeded(dir, ['off', 'on']);
  const store = new PlayerStore(dir);
  store.adoptContentList(OLD, OLD); // boot: same list
  const online = (await store.get('on'))!;
  const NEW = ['builtin.omwscripts', 'Patch.esp', 'Morrowind.esm', 'Tribunal.esm'];
  const r = store.adoptContentList(NEW, OLD);
  assert.deepEqual(r.chars.sort(), ['off', 'on']);
  for (const doc of [online, rawDoc(dir, 'off')]) {
    assert.deepEqual(Object.keys(doc.facts!.cellA!), [K(1, 2), K(2, 3)]);
    assert.deepEqual(Object.keys(doc.facts!.cellT!), [K(3, 3)]);
    assert.deepEqual(Object.keys(doc.memberVars!.cellA!), [K(4, 2), K(5, 3)]);
    assert.deepEqual(Object.keys(doc.dispositions!), [K(6, 2), K(7, 3)]);
    assert.deepEqual(doc.talkedTo, [K(8, 2), K(9, 3), 'n:3']);
    assert.deepEqual(doc.unheard, { [K(8, 2)]: 'ritual' });
    assert.deepEqual(doc.escortWaits, { [K(10, 2)]: { home: 'cellA' } });
    assert.deepEqual(Object.keys(doc.walkOrders ?? {}), [K(10, 2)]);
    assert.deepEqual(doc.keyspace, NEW);
  }
  await store.close();
  // Flushed whole, the online doc is on disk in the new space too, and a rerun is a no-op.
  assert.deepEqual(Object.keys(rawDoc(dir, 'on').facts!.cellA!), [K(1, 2), K(2, 3)]);
  const again = new PlayerStore(dir);
  assert.deepEqual(again.adoptContentList(NEW, OLD), { chars: [], changed: 0, dropped: 0 }, 'stamped: never remapped twice');
  assert.deepEqual(Object.keys((await again.get('off'))!.facts!.cellA!), [K(1, 2), K(2, 3)]);
  await again.close();
});

test('a removed file drops its keys; empty cells are pruned', async () => {
  const dir = tmpDataDir();
  await seeded(dir, ['a']);
  const store = new PlayerStore(dir);
  const r = store.adoptContentList(['builtin.omwscripts', 'Morrowind.esm'], OLD);
  const doc = (await store.get('a'))!;
  assert.deepEqual(doc.facts, { cellA: { [K(1, 1)]: { t: 'dead' } } });
  assert.deepEqual(doc.memberVars, { cellA: { [K(4, 1)]: { v: 1 } } });
  assert.deepEqual(Object.keys(doc.dispositions!), [K(6, 1)]);
  assert.deepEqual(doc.talkedTo, [K(8, 1), 'n:3']);
  assert.deepEqual(r, { chars: ['a'], changed: 0, dropped: 5 });
  await store.close();
});

test('an unchanged list (any case) is a no-op', async () => {
  const dir = tmpDataDir();
  await seeded(dir, ['a']);
  const store = new PlayerStore(dir);
  assert.deepEqual(store.adoptContentList(OLD.map((n) => n.toUpperCase()), OLD), { chars: [], changed: 0, dropped: 0 });
  assert.deepEqual(Object.keys((await store.get('a'))!.facts!.cellA!), [K(1, 1), K(2, 2)]);
  await store.close();
});

test('unstamped docs are taken as written under the previous list; snapshots follow; a stale-stamped row is remapped on load', async () => {
  const dir = tmpDataDir();
  { const s = new PlayerStore(dir); s.update('legacy', (d) => Object.assign(d, seedDoc())); await s.close(); }
  assert.equal(rawDoc(dir, 'legacy').keyspace, undefined);
  assert.ok(rawDoc(dir, 'legacy', 'snapshots'));
  const NEW = ['builtin.omwscripts', 'X.esp', 'Morrowind.esm', 'Tribunal.esm'];
  const store = new PlayerStore(dir);
  store.adoptContentList(NEW, OLD);
  assert.deepEqual(Object.keys(rawDoc(dir, 'legacy').facts!.cellA!), [K(1, 2), K(2, 3)]);
  const snap = rawDoc(dir, 'legacy', 'snapshots');
  assert.deepEqual(Object.keys(snap.facts!.cellA!), [K(1, 2), K(2, 3)]);
  assert.deepEqual(snap.keyspace, NEW);
  await store.close();
  // Another process wrote a row under OLD after this one adopted NEW: read, it is brought over.
  const s2 = new PlayerStore(dir);
  s2.adoptContentList(NEW, NEW); // boot after the change
  const db = new DatabaseSync(join(dir, 'players.db'));
  db.prepare('INSERT OR REPLACE INTO players (key, doc) VALUES (?, ?)').run('late', JSON.stringify({ ...seedDoc(), keyspace: OLD }));
  db.close();
  assert.deepEqual(Object.keys((await s2.get('late'))!.facts!.cellA!), [K(1, 2), K(2, 3)]);
  await s2.close();
});

test('WorldState.adoptContentList remaps characters before the cell docs, from the cells\' stamp', async () => {
  const dir = tmpDataDir();
  const cells = new CellStore(dir);
  await cells.ready();
  cells.setContentList(OLD);
  const world = new WorldState(new Roster(), cells);
  const calls: [string[], string[] | undefined, string[] | undefined][] = [];
  world.onCharacterContentList = (names, prev) => calls.push([names, prev, cells.contentList()]);
  world.adoptContentList([{ name: 'Morrowind.esm', idx: 1 }, { name: 'builtin.omwscripts', idx: 0 }]);
  assert.deepEqual(calls, [[['builtin.omwscripts', 'Morrowind.esm'], OLD, OLD]], 'cells still on the old stamp when characters move');
  assert.deepEqual(cells.contentList(), ['builtin.omwscripts', 'Morrowind.esm']);
  await cells.close();
});

// OT3-265: facts keyed under builtin.omwscripts (index 0) can only be the phase scanner's
// numbering; the server says so loudly at boot, naming the repair tool.
test('boot warns about facts provably in the scanner key space, and only those', async () => {
  const { provablyMiskeyedFacts } = await import('../src/persist/playerstore');
  assert.equal(provablyMiskeyedFacts({ facts: { a: { [K(1, 0)]: { t: 'dead' }, [K(2, 1)]: { t: 'dead' }, [K(3, 9)]: { t: 'dead' } } } }, OLD), 2,
    'index 0 and an index past the list count; a Morrowind.esm key does not');
  assert.equal(provablyMiskeyedFacts({}, OLD), 0);
  const dir = tmpDataDir();
  const s = new PlayerStore(dir);
  s.adoptContentList(OLD);
  s.update('clean', (d) => Object.assign(d, seedDoc()));
  s.update('legacy', (d) => Object.assign(d, { facts: { cellA: { [K(10, 0)]: { t: 'dead' }, [K(11, 0)]: { t: 'dead' } } } }));
  await s.close();
  const lines: string[] = [];
  const orig = process.stdout.write.bind(process.stdout);
  const s2 = new PlayerStore(dir);
  (process.stdout as { write: unknown }).write = (c: string | Uint8Array, ...rest: unknown[]) => { lines.push(String(c)); return (orig as (...a: unknown[]) => boolean)(c, ...rest); };
  let r;
  try { r = s2.warnMiskeyedFacts(OLD); } finally { (process.stdout as { write: unknown }).write = orig; }
  assert.deepEqual(r, { chars: 1, facts: 2, pastList: { chars: 0, facts: 0 } });
  const warn = lines.find((l) => l.includes('players.facts_in_scanner_keyspace'));
  assert.ok(warn && warn.includes('repair-fact-keys'), `no loud warning naming the tool: ${lines.join('')}`);
  await s2.close();
});

// OT3-305: a key past the end of the list (a removed plugin's) is not scanner space and the repair
// tool cannot place it: counted apart, so the scanner warning clears once the repair has run.
test('a fact keyed past the end of the content list is reported apart from the scanner-space warning', async () => {
  const { pastListFacts } = await import('../src/persist/playerstore');
  assert.equal(pastListFacts({ facts: { a: { [K(1, 0)]: { t: 'dead' }, [K(3, 9)]: { t: 'dead' } } } }, OLD), 1);
  const dir = tmpDataDir();
  const s = new PlayerStore(dir);
  s.adoptContentList(OLD);
  s.update('stale', (d) => Object.assign(d, { facts: { cellA: { [K(12, 7)]: { t: 'disabled' } } } }));
  await s.close();
  const s2 = new PlayerStore(dir);
  assert.deepEqual(s2.warnMiskeyedFacts(OLD), { chars: 0, facts: 0, pastList: { chars: 1, facts: 1 } });
  await s2.close();
});
