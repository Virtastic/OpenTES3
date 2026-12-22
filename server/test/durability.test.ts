// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: durability of the persist layer. Crash injection (a throw at each step of a
// cross-database commit, then reopen from the files as they are), the facts table and its
// migration, the boot integrity check, and the write-path costs as tests with generous bounds.

import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { cpSync, readdirSync, writeFileSync, openSync, writeSync, closeSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PlayerStore, readFullDoc, type PlayerDoc } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import { Atomic } from '../src/persist/atomic';
import { openDb } from '../src/persist/sqlite';
import { tmpDataDir } from './helpers';

const CELL = 'Seyda Neen';
const CHEST = 'c:100:1';

function rawPlayer(dir: string, key: string): PlayerDoc | undefined {
  const db = new DatabaseSync(join(dir, 'players.db'));
  try {
    const r = db.prepare('SELECT doc FROM players WHERE key = ?').get(key) as { doc: string } | undefined;
    return r ? readFullDoc(db, key, r.doc) : undefined;
  } finally { db.close(); }
}

function rawCell(dir: string, cellKey: string): { containers: Record<string, { items: { id: string; n: number }[] }> } | undefined {
  const db = new DatabaseSync(join(dir, 'world', 'world.db'));
  try {
    const r = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cellKey) as { doc: string } | undefined;
    return r ? JSON.parse(r.doc) : undefined;
  } finally { db.close(); }
}

const held = (inv: { id: string; n: number }[] | undefined, id: string): number => inv?.find((i) => i.id === id)?.n ?? 0;

/** A take of one shield from a chest, committed through the intent journal, with a crash
 *  thrown at `step`. The data dir is copied at the instant of the crash (what a kill -9 leaves),
 *  reopened, replayed, and the shield must exist exactly once. */
async function takeWithCrash(step: 'none' | 'afterIntent' | 'afterPlayers' | 'beforeCommit'): Promise<{ inPack: number; inChest: number }> {
  const dir = tmpDataDir();
  {
    const p = new PlayerStore(dir); const c = new CellStore(dir);
    p.update('hero', (d) => { d.inventory = [{ id: 'gold_001', n: 5 }]; });
    const doc = await c.get(CELL);
    doc.containers[CHEST] = { items: [{ id: 'ebony_shield', n: 1 }], stateSeq: 1 };
    c.markDirty(CELL);
    await p.close(); await c.close();
  }
  const p = new PlayerStore(dir); const c = new CellStore(dir);
  await p.get('hero');
  const a = new Atomic(p, c);
  const crashed = join(tmpDataDir(), 'copy');
  a.crashAt = (s) => { if (s === step) { cpSync(dir, crashed, { recursive: true }); throw new Error('crash'); } };
  // The move, as worldstate + server.ts make it: both sides in memory, then one commit.
  const cell = await c.get(CELL);
  cell.containers[CHEST]!.items = [];
  c.markDirty(CELL);
  p.update('hero', (d) => { d.inventory!.push({ id: 'ebony_shield', n: 1 }); }, 'sweep');
  if (step === 'beforeCommit') cpSync(dir, crashed, { recursive: true });
  else {
    try { a.commitTogether({ players: ['hero'], cells: [CELL], why: 'test' }); } catch { /* the crash */ }
    if (step === 'none') cpSync(dir, crashed, { recursive: true });
  }
  // The process is gone: nothing else is flushed. Reopen the copy and replay.
  const p2 = new PlayerStore(crashed); const c2 = new CellStore(crashed);
  new Atomic(p2, c2).replay();
  await p2.close(); await c2.close();
  return { inPack: held(rawPlayer(crashed, 'hero')?.inventory, 'ebony_shield'), inChest: held(rawCell(crashed, CELL)?.containers[CHEST]?.items, 'ebony_shield') };
}

for (const step of ['beforeCommit', 'afterIntent', 'afterPlayers', 'none'] as const) {
  test(`a crash ${step === 'none' ? 'after the commit' : `at ${step}`} neither duplicates nor loses the item`, async () => {
    const r = await takeWithCrash(step);
    assert.equal(r.inPack + r.inChest, 1, JSON.stringify(r));
    if (step !== 'beforeCommit') assert.deepEqual(r, { inPack: 1, inChest: 0 }, 'committed once the intent is down');
  });
}

test('the boot replay never writes an older image over a doc another world wrote since', async () => {
  const dir = tmpDataDir();
  const p = new PlayerStore(dir); const c = new CellStore(dir);
  p.update('hero', (d) => { d.inventory = [{ id: 'a', n: 1 }]; }, 'sweep');
  const a = new Atomic(p, c);
  a.crashAt = (s) => { if (s === 'afterIntent') throw new Error('crash'); };
  const doc = await c.get(CELL); doc.containers[CHEST] = { items: [], stateSeq: 1 }; c.markDirty(CELL);
  try { a.commitTogether({ players: ['hero'], cells: [CELL], why: 'test' }); } catch { /* crash */ }
  // Another world (a fresh store on the shared players.db) writes the character later.
  await new Promise((r) => setTimeout(r, 5));
  const other = new PlayerStore(dir);
  other.update('hero', (d) => { d.inventory = [{ id: 'b', n: 7 }]; }, 'now');
  await other.close();
  assert.equal(new Atomic(p, c).replay(), 1);
  assert.deepEqual(rawPlayer(dir, 'hero')?.inventory, [{ id: 'b', n: 7 }]);
  await p.close(); await c.close();
});

test('a trade (two characters) is one transaction: a failure lands neither side', async () => {
  const dir = tmpDataDir();
  const p = new PlayerStore(dir);
  p.update('a', (d) => { d.inventory = [{ id: 'x', n: 1 }]; }, 'now');
  p.update('b', (d) => { d.inventory = []; }, 'now');
  const db = new DatabaseSync(join(dir, 'players.db'));
  // A trigger that fails the SECOND doc's write, as a crash between the two would.
  db.exec("CREATE TRIGGER boom BEFORE INSERT ON player_rev WHEN NEW.key = 'b' BEGIN SELECT RAISE(ABORT, 'crash'); END");
  db.close();
  p.batch(() => {
    p.update('a', (d) => { d.inventory = []; }, 'now');
    p.update('b', (d) => { d.inventory = [{ id: 'x', n: 1 }]; }, 'now');
  });
  assert.deepEqual(rawPlayer(dir, 'a')?.inventory, [{ id: 'x', n: 1 }], 'rolled back together');
  assert.deepEqual(rawPlayer(dir, 'b')?.inventory, []);
  const db2 = new DatabaseSync(join(dir, 'players.db')); db2.exec('DROP TRIGGER boom'); db2.close();
  await p.close(); // both are dirty again and land at the next flush
  assert.deepEqual(rawPlayer(dir, 'a')?.inventory, []);
  assert.deepEqual(rawPlayer(dir, 'b')?.inventory, [{ id: 'x', n: 1 }]);
});

test('facts are rows: a flush writes only the cell that changed, and erase removes them', async () => {
  const dir = tmpDataDir();
  const p = new PlayerStore(dir);
  p.update('hero', (d) => { d.facts = { A: { 'c:1:1': { t: 'dead' } }, B: { 'c:2:1': { t: 'enabled' } } }; }, 'now');
  const db = new DatabaseSync(join(dir, 'players.db'));
  const rows = () => db.prepare('SELECT cell, facts FROM player_facts WHERE key = ? ORDER BY cell').all('hero') as { cell: string; facts: string }[];
  assert.deepEqual(rows().map((r) => r.cell), ['A', 'B']);
  assert.ok(!('facts' in JSON.parse((db.prepare('SELECT doc FROM players').get() as { doc: string }).doc)), 'not inline');
  db.exec("CREATE TEMP TABLE seen (cell TEXT)");
  db.exec("CREATE TRIGGER temp.w AFTER INSERT ON main.player_facts BEGIN INSERT INTO seen VALUES (NEW.cell); END");
  db.close();
  p.touchFacts('hero', 'B');
  p.update('hero', (d) => { d.facts!.B!['c:3:1'] = { t: 'disabled' }; }, 'now');
  const doc = rawPlayer(dir, 'hero')!;
  assert.deepEqual(Object.keys(doc.facts!.B!), ['c:2:1', 'c:3:1']);
  await p.erase('hero');
  const db3 = new DatabaseSync(join(dir, 'players.db'));
  assert.equal((db3.prepare('SELECT count(*) AS n FROM player_facts').get() as { n: number }).n, 0);
  db3.close();
  await p.close();
});

test('an inline-facts doc (older build, tool, snapshot restore) wins over its rows and is split at its next write', async () => {
  const dir = tmpDataDir();
  { const p = new PlayerStore(dir); p.update('h', (d) => { d.facts = { A: { k: { t: 'dead' } } }; }, 'now'); await p.close(); }
  const db = new DatabaseSync(join(dir, 'players.db'));
  db.prepare('UPDATE players SET doc = ? WHERE key = ?').run(JSON.stringify({ facts: { Z: { q: { t: 'enabled' } } } }), 'h');
  db.close();
  const p = new PlayerStore(dir);
  assert.deepEqual((await p.get('h'))!.facts, { Z: { q: { t: 'enabled' } } });
  await p.close();
  const d2 = new DatabaseSync(join(dir, 'players.db'));
  assert.deepEqual((d2.prepare('SELECT cell FROM player_facts WHERE key = ?').all('h') as { cell: string }[]).map((r) => r.cell), ['Z']);
  d2.close();
});

/** players.db as the build before OT3-278 left it: migrations 001-004, facts inline. */
function oldSchemaDb(dir: string, chars: number, cellsPer: number, factsPerCell: number): void {
  const db = new DatabaseSync(join(dir, 'players.db'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, appliedAt TEXT NOT NULL)');
  db.exec('CREATE TABLE players (key TEXT PRIMARY KEY, doc TEXT NOT NULL)');
  db.exec('CREATE TABLE erased (key TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  db.exec('CREATE TABLE snapshots (key TEXT NOT NULL, ts INTEGER NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (key, ts))');
  for (const m of ['001-players', '002-erased', '003-one-world-positions', '004-snapshots']) db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(m, 'x');
  const put = db.prepare('INSERT INTO players VALUES (?, ?)');
  db.exec('BEGIN');
  for (let i = 0; i < chars; i++) {
    const facts: Record<string, Record<string, unknown>> = {};
    for (let c = 0; c < cellsPer; c++) { const f: Record<string, unknown> = {}; for (let k = 0; k < factsPerCell; k++) f[`c:${k}:1`] = { t: 'dead' }; facts[`cell ${c}`] = f; }
    put.run(`char${i}`, JSON.stringify({ inventory: [{ id: 'gold_001', n: i }], journal: { a: 10 }, ...(i % 3 ? { facts } : {}) }));
  }
  db.exec('COMMIT');
  db.close();
}

test('migration 005 on 3,000 synthetic characters: idempotent, backed up first, nothing lost (timed)', () => {
  const dir = tmpDataDir();
  oldSchemaDb(dir, 3000, 8, 10);
  const t0 = performance.now();
  const db = openDb(join(dir, 'players.db'), []); // the boot check alone, timed separately
  const tCheck = performance.now() - t0;
  db.close();
  const t1 = performance.now();
  const p = new PlayerStore(dir);
  const tMig = performance.now() - t1;
  console.log(`durability: quick_check ${tCheck.toFixed(0)} ms, migration 005 on 3000 chars ${tMig.toFixed(0)} ms`);
  assert.ok(tMig < 30_000, `migration took ${tMig} ms`);
  const raw = p.database;
  assert.equal((raw.prepare("SELECT count(*) AS n FROM players WHERE json_type(doc, '$.facts') IS NOT NULL").get() as { n: number }).n, 0);
  assert.equal((raw.prepare('SELECT count(*) AS n FROM player_facts').get() as { n: number }).n, 2000 * 8);
  const one = readFullDoc(raw, 'char1', (raw.prepare("SELECT doc FROM players WHERE key = 'char1'").get() as { doc: string }).doc);
  assert.equal(Object.keys(one.facts!).length, 8);
  assert.deepEqual(one.inventory, [{ id: 'gold_001', n: 1 }]);
  void p.close();
  // The backup holds the pre-migration file; a second open migrates nothing.
  const backup = readdirSync(dir).find((f) => f.startsWith('players.db.pre-005-'));
  assert.ok(backup, 'pre-migration backup written');
  const b = new DatabaseSync(join(dir, backup!), { readOnly: true });
  assert.equal((b.prepare("SELECT count(*) AS n FROM players WHERE json_type(doc, '$.facts') = 'object'").get() as { n: number }).n, 2000);
  b.close();
  const again = new PlayerStore(dir);
  assert.equal((again.database.prepare("SELECT count(*) AS n FROM schema_migrations WHERE name = '005-player-facts'").get() as { n: number }).n, 1);
  void again.close();
});

test('a corrupt database is refused at boot with the restore steps', () => {
  const dir = tmpDataDir();
  { const p = openDb(join(dir, 'x.db'), [{ name: '001', up: (d) => { d.exec('CREATE TABLE t (a TEXT)'); const s = d.prepare('INSERT INTO t VALUES (?)'); for (let i = 0; i < 2000; i++) s.run('y'.repeat(200)); } }]); p.exec('PRAGMA wal_checkpoint(TRUNCATE)'); p.close(); }
  const f = join(dir, 'x.db');
  const fd = openSync(f, 'r+');
  const junk = Buffer.alloc(4096, 0x5a);
  for (let off = 8192; off < statSync(f).size - 4096; off += 16384) writeSync(fd, junk, 0, junk.length, off);
  closeSync(fd);
  assert.throws(() => openDb(f, []), /quick_check.*Refusing to start.*backup-sqlite/s);
  writeFileSync(join(dir, 'unused'), '');
});

test('write-path costs at realistic sizes (generous bounds; numbers logged)', async () => {
  const dir = tmpDataDir();
  const p = new PlayerStore(dir);
  const factsOf = (bytes: number) => { const f: Record<string, Record<string, { t: 'dead' }>> = {}; for (let i = 0; i * 20 < bytes; i++) (f[`cell ${i % 500}`] ??= {})[`c:${i}:1`] = { t: 'dead' }; return f; };
  const base = { inventory: Array.from({ length: 200 }, (_, i) => ({ id: `item_${i}`, n: 1 })), journal: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`q${i}`, 10])) };
  for (const bytes of [50e3, 1e6, 15e6]) {
    p.update(`k${bytes}`, (d) => Object.assign(d, base, { facts: factsOf(bytes) }), 'sweep');
    let t = performance.now(); await p.flushKey(`k${bytes}`); const first = performance.now() - t;
    p.touchFacts(`k${bytes}`, 'cell 1');
    p.update(`k${bytes}`, (d) => { d.facts!['cell 1']!['c:new:1'] = { t: 'dead' }; d.inventory!.push({ id: 'x', n: 1 }); }, 'sweep');
    t = performance.now(); await p.flushKey(`k${bytes}`); const next = performance.now() - t;
    console.log(`durability: ${bytes / 1e3} KB of facts: first write ${first.toFixed(1)} ms, one-fact change ${next.toFixed(1)} ms`);
    assert.ok(next < 250, `an incremental write of a ${bytes} B doc took ${next} ms`);
  }
  // 100 dirty docs in one sweep: sliced, so no single loop turn is long.
  for (let i = 0; i < 100; i++) p.update(`m${i}`, (d) => Object.assign(d, base, { facts: factsOf(50e3) }), 'sweep');
  // The probe's worst gap also counts the machine's own stalls (preemption by a parallel engine compile
  // in the same image build, GC). Measure that over an idle window as long as the sweep and allow it on
  // top: the sweep's own slicing is what is bounded.
  const probeFor = async (work: () => Promise<void>): Promise<number> => {
    let worst = 0; let last = performance.now();
    const probe = setInterval(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; }, 1);
    await work();
    clearInterval(probe);
    return Math.max(worst, performance.now() - last);
  };
  let total = 0;
  const worst = await probeFor(async () => { const t = performance.now(); await p.flushAll(); total = performance.now() - t; });
  const idle = await probeFor(() => new Promise((r) => setTimeout(r, Math.max(50, total))));
  console.log(`durability: 100 dirty docs: sweep ${total.toFixed(0)} ms, longest loop stall ${worst.toFixed(0)} ms (idle window ${idle.toFixed(0)} ms)`);
  assert.ok(worst < 250 + idle, `the sweep held the loop ${worst} ms (an idle window of the same length stalled ${idle} ms)`);
  await p.close();
});
