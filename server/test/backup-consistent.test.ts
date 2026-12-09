// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1715 (finding 255): the backup copies every database as of ONE instant. Two databases (a
// world.db container, the shared players.db pack), one item; a container take commits on both
// sides between the two copies. Copied one after the other (the old VACUUM INTO loop) the archive
// holds the item nowhere; the coordinated snapshot holds it exactly once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error: a plain .mjs tool, no types
import { snapshotDbs } from '../tools/snapshot-dbs.mjs';

function seed(dir: string) {
  const players = join(dir, 'players.db');
  const world = join(dir, 'world.db');
  for (const [p, table] of [[players, 'pack'], [world, 'container']] as const) {
    const d = new DatabaseSync(p);
    d.exec(`PRAGMA journal_mode = WAL; CREATE TABLE ${table} (id TEXT PRIMARY KEY, n INTEGER NOT NULL)`);
    d.prepare(`INSERT INTO ${table} VALUES ('gold_001', ?)`).run(table === 'container' ? 1 : 0);
    d.close();
  }
  return { players, world };
}

/** The take, the way persist/atomic.ts lands it: world.db first, then players.db. */
function take(world: string, players: string) {
  const w = new DatabaseSync(world); w.exec("UPDATE container SET n = n - 1 WHERE id = 'gold_001'"); w.close();
  const p = new DatabaseSync(players); p.exec("UPDATE pack SET n = n + 1 WHERE id = 'gold_001'"); p.close();
}

const count = (p: string, table: string) => {
  const d = new DatabaseSync(p, { readOnly: true });
  const n = (d.prepare(`SELECT n FROM ${table}`).get() as { n: number }).n;
  d.close();
  return n;
};

test('one item stays one item across a take that lands between the copies', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bk1715-'));
  try {
    const { players, world } = seed(dir);
    const dst = (src: string) => src.replace(/\.db$/, '.snap.db');
    // players.db is copied first; the take commits on both files before world.db is copied.
    await snapshotDbs([players, world], dst, { afterCopy: (i: number) => { if (i === 0) take(world, players); } });
    const total = count(dst(players), 'pack') + count(dst(world), 'container');
    assert.equal(total, 1, 'the archive holds the item exactly once');
    // The live files moved on, as the server would.
    assert.equal(count(players, 'pack'), 1);
    assert.equal(count(world, 'container'), 0);
    // A snapshot file packs alone: no WAL flag left on it.
    assert.equal(readFileSync(dst(world))[18], 1, 'rollback-journal header');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the old per-file copy loses that item (why the snapshot is coordinated)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bk1715-'));
  try {
    const { players, world } = seed(dir);
    const vac = (src: string) => { const d = new DatabaseSync(src); d.prepare('VACUUM INTO ?').run(src + '.old'); d.close(); };
    vac(players); take(world, players); vac(world);
    assert.equal(count(players + '.old', 'pack') + count(world + '.old', 'container'), 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('backup-sqlite takes its databases through snapshotDbs', () => {
  const src = readFileSync(join(import.meta.dirname, '..', 'tools', 'backup-sqlite.mjs'), 'utf8');
  assert.match(src, /await snapshotDbs\(dbs,/);
  assert.doesNotMatch(src, /prepare\('VACUUM INTO \?'\)/);
});
