// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1719 (finding 256): the restore drill checks that items are conserved across players.db and
// world.db. tools/item-census.mjs counts every {id, n} stack (packs, mail escrow, containers and
// their views); --compare fails on a lost or a duplicated item.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error: a plain .mjs tool, no types
import { itemCensus, censusDiff } from '../tools/item-census.mjs';

const SERVER = join(import.meta.dirname, '..');

function seed(root: string, packGold: number) {
  mkdirSync(join(root, 'worlds', 'w1', 'world'), { recursive: true });
  const p = new DatabaseSync(join(root, 'players.db'));
  p.exec('CREATE TABLE players (key TEXT PRIMARY KEY, doc TEXT NOT NULL); CREATE TABLE mail (id INTEGER PRIMARY KEY, escrow TEXT)');
  p.prepare('INSERT INTO players VALUES (?, ?)').run('w1:ava', JSON.stringify({ inventory: [{ id: 'Gold_001', n: packGold }, { id: 'iron dagger', n: 1 }] }));
  p.prepare('INSERT INTO mail (escrow) VALUES (?)').run(JSON.stringify({ items: [{ id: 'iron dagger', n: 2 }] }));
  p.close();
  const w = new DatabaseSync(join(root, 'worlds', 'w1', 'world', 'world.db'));
  w.exec('CREATE TABLE cells (cellKey TEXT PRIMARY KEY, doc TEXT NOT NULL)');
  w.prepare('INSERT INTO cells VALUES (?, ?)').run('seyda neen', JSON.stringify({ containers: { chest: { items: [{ id: 'gold_001', n: 5 }], stateSeq: 1 } } }));
  w.close();
}

test('the census totals every stack across the shared players.db and each world.db', () => {
  const root = mkdtempSync(join(tmpdir(), 'census-'));
  try {
    seed(root, 10);
    assert.deepEqual(itemCensus(root), { gold_001: 15, 'iron dagger': 3 });
    assert.deepEqual(censusDiff({ gold_001: 15 }, { gold_001: 14 }), [{ id: 'gold_001', before: 15, after: 14 }]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('--compare fails when a restore lost an item, passes when it is conserved', () => {
  const root = mkdtempSync(join(tmpdir(), 'census-'));
  try {
    seed(root, 10);
    const before = join(root, 'before.json');
    writeFileSync(before, JSON.stringify({ gold_001: 16, 'iron dagger': 3 }));
    const bad = spawnSync(process.execPath, ['tools/item-census.mjs', '--data', root, '--compare', before], { cwd: SERVER, encoding: 'utf8' });
    assert.equal(bad.status, 1, bad.stderr);
    assert.match(bad.stderr, /not conserved.*gold_001/);
    writeFileSync(before, JSON.stringify({ gold_001: 15, 'iron dagger': 3 }));
    const ok = spawnSync(process.execPath, ['tools/item-census.mjs', '--data', root, '--compare', before], { cwd: SERVER, encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('the restore drill compares the census before the wipe with the one after the restore', { skip: existsSync(join(SERVER, 'scripts', 'restore-drill.sh')) ? false : 'scripts/ is not in the peer image' }, () => {
  const drill = readFileSync(join(SERVER, 'scripts', 'restore-drill.sh'), 'utf8');
  const take = drill.indexOf('tools/item-census.mjs --data "$DATA" > "$CENSUS"');
  const wipe = drill.indexOf('rm -rf "$DATA"');
  const cmp = drill.indexOf('tools/item-census.mjs --data "$DATA" --compare "$CENSUS"');
  assert.ok(take > 0 && take < wipe && wipe < cmp, 'census before the wipe, compare after the restore');
});
