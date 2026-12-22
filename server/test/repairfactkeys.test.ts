// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-265: tools/repair-fact-keys.ts finds facts written in the scanner's key space and, only
// with --apply (after a backup), rewrites them; a fact valid as-is is never touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repairFactKeys, formatRepairReport } from '../tools/repair-fact-keys';
import { LiveStoreError } from '../tools/migrate-quest-facts';
import { tmpDataDir } from './helpers';

const CELL = 'Balmora';
const WORLD = ['builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm'];

function fixture(chars: Record<string, unknown>, stamp = true): { dir: string; tables: string } {
  const dir = tmpDataDir();
  const tables = join(dir, 'tables');
  mkdirSync(tables, { recursive: true });
  mkdirSync(join(dir, 'world'), { recursive: true });
  // Scanner keys: Morrowind.esm = 0, Tribunal.esm = 1.
  writeFileSync(join(tables, 'phase-refs.json'), JSON.stringify({
    [CELL]: { 'c:10:0': { id: 'npc_a' }, 'c:11:0': { id: 'npc_b' }, 'c:12:1': { id: 'npc_t' }, 'c:13:0': { id: 'npc_c' }, 'c:20:1': { id: 'npc_m' } },
  }));
  writeFileSync(join(tables, 'phase-load-order.json'), JSON.stringify(['Morrowind.esm', 'Tribunal.esm']));
  const p = new DatabaseSync(join(dir, 'players.db'));
  p.exec('CREATE TABLE players (key TEXT PRIMARY KEY, doc TEXT NOT NULL)');
  for (const [k, d] of Object.entries(chars)) p.prepare('INSERT INTO players VALUES (?, ?)').run(k, JSON.stringify(d));
  p.close();
  const w = new DatabaseSync(join(dir, 'world', 'world.db'));
  w.exec('CREATE TABLE world_global (id INTEGER PRIMARY KEY CHECK (id = 1), doc TEXT NOT NULL)');
  if (stamp) w.prepare('INSERT INTO world_global VALUES (1, ?)').run(JSON.stringify({ nextNetIdCeiling: 0, content: WORLD }));
  w.close();
  return { dir, tables };
}
function facts(dir: string, key: string): Record<string, Record<string, unknown>> {
  const p = new DatabaseSync(join(dir, 'players.db'));
  try { return (JSON.parse((p.prepare('SELECT doc FROM players WHERE key = ?').get(key) as { doc: string }).doc) as { facts: Record<string, Record<string, unknown>> }).facts; }
  finally { p.close(); }
}

const CHARS = {
  // Legacy: scanner keys. c:10:0 -> c:10:1 (Morrowind) is provable (index 0 is
  // builtin.omwscripts, which holds no refs). c:12:1 would map to c:12:2 (Tribunal) but index 1 IS
  // Morrowind.esm: it may be a valid fact on a Morrowind ref the tables do not list -> ambiguous.
  legacy: { facts: { [CELL]: { 'c:10:0': { t: 'dead' }, 'c:12:1': { t: 'disabled' } } } },
  // THE REVIEW CASE: a real fact on Morrowind.esm ref 20 (not phase-relevant), while the scanner's
  // file 1 (Tribunal) has a phase ref 20 in the same cell. Must never become c:20:2.
  real: { facts: { [CELL]: { 'c:20:1': { t: 'dead' } } } },
  // An index past the end of the world's list is provably not a world key either.
  pastEnd: { facts: { [CELL]: { 'c:10:7': { t: 'dead' } } } },
  // Valid as-is: c:11:1 and c:13:1 are the world keys of scanner c:11:0 / c:13:0. Never touched.
  modern: { keyspace: WORLD, facts: { [CELL]: { 'c:11:1': { t: 'dead' }, 'c:13:1': { t: 'enabled' } } } },
  // Both the scanner key and its world key: conflict, left alone.
  both: { facts: { [CELL]: { 'c:13:0': { t: 'dead' }, 'c:13:1': { t: 'disabled' } } } },
  // A builtin.omwscripts key the tables cannot place: reported only. A non-table key: not judged.
  odd: { facts: { [CELL]: { 'c:99:0': { t: 'dead' }, 'c:77:1': { t: 'dead' } } } },
  // OT3-305: the scanner key AND the same fact under its world key (kill credit, then /quest set): the copy goes.
  dup: { facts: { [CELL]: { 'c:10:0': { t: 'dead' }, 'c:10:1': { t: 'dead' } } } },
  // Stamped with another list: skipped.
  other: { keyspace: ['builtin.omwscripts', 'X.esp', 'Morrowind.esm'], facts: { [CELL]: { 'c:10:0': { t: 'dead' } } } },
};

test('dry run reports, writes nothing; findings are conservative', () => {
  const { dir, tables } = fixture(CHARS);
  const r = repairFactKeys({ data: dir, tables });
  assert.equal(r.mode, 'dry-run');
  const got = r.findings.map((f) => `${f.charId} ${f.refKey} ${f.outcome}${f.to ? ' ' + f.to : ''}`).sort();
  assert.deepEqual(got, [
    'both c:13:0 conflict c:13:1',
    'dup c:10:0 duplicate c:10:1',
    'legacy c:10:0 rewrite c:10:1',
    'legacy c:12:1 ambiguous c:12:2',
    'odd c:99:0 unresolved',
    'pastEnd c:10:7 unresolved',
    'real c:20:1 ambiguous c:20:2',
  ]);
  assert.deepEqual(r.skippedStamped, ['other']);
  assert.deepEqual(Object.keys(facts(dir, 'legacy')[CELL]!), ['c:10:0', 'c:12:1'], 'dry run wrote nothing');
  srcMatch(formatRepairReport(r), /rewrite 1, duplicate 1, conflict 1, ambiguous 2, unresolved 2, skipped 1/);
});

test('--apply needs a backup dir, writes a verified backup, rewrites only the legacy keys, and is idempotent', () => {
  const { dir, tables } = fixture(CHARS);
  assert.throws(() => repairFactKeys({ data: dir, tables, apply: true }), /backup-dir/);
  const backupDir = join(dir, 'backups');
  const r = repairFactKeys({ data: dir, tables, apply: true, backupDir });
  assert.ok(r.backup && existsSync(r.backup));
  assert.deepEqual(r.applied, { keysRewritten: 1, duplicatesDropped: 1, charactersWritten: 2 });
  assert.deepEqual(facts(dir, 'dup')[CELL], { 'c:10:1': { t: 'dead' } }, 'the redundant scanner copy is dropped');
  assert.deepEqual(facts(dir, 'legacy')[CELL], { 'c:10:1': { t: 'dead' }, 'c:12:1': { t: 'disabled' } }, 'the ambiguous key stays');
  assert.deepEqual(facts(dir, 'real')[CELL], CHARS.real.facts[CELL], 'a valid Morrowind.esm fact is never rewritten');
  assert.deepEqual(facts(dir, 'pastEnd')[CELL], CHARS.pastEnd.facts[CELL]);
  assert.deepEqual(facts(dir, 'modern')[CELL], CHARS.modern.facts[CELL]);
  assert.deepEqual(facts(dir, 'both')[CELL], CHARS.both.facts[CELL]);
  assert.deepEqual(facts(dir, 'odd')[CELL], CHARS.odd.facts[CELL]);
  assert.deepEqual(facts(dir, 'other')[CELL], CHARS.other.facts[CELL]);
  // The backup holds the original.
  const b = new DatabaseSync(r.backup!, { readOnly: true });
  assert.ok('c:10:0' in (JSON.parse((b.prepare("SELECT doc FROM players WHERE key = 'legacy'").get() as { doc: string }).doc) as { facts: Record<string, object> }).facts[CELL]!);
  b.close();
  const again = repairFactKeys({ data: dir, tables, apply: true, backupDir });
  assert.equal(again.findings.filter((f) => f.outcome === 'rewrite' || f.outcome === 'duplicate').length, 0);
  assert.equal(again.applied, undefined, 'nothing to write: no second backup, no transaction');
});

test('no stamped list and none given: refuses; --content-list stands in', () => {
  const { dir, tables } = fixture({ legacy: CHARS.legacy }, false);
  assert.throws(() => repairFactKeys({ data: dir, tables }), /no content list/);
  const r = repairFactKeys({ data: dir, tables, contentList: WORLD });
  assert.equal(r.findings.length, 2);
});

test('a players.db held open by another process is refused', () => {
  const { dir, tables } = fixture({ legacy: CHARS.legacy });
  const live = new DatabaseSync(join(dir, 'players.db'));
  live.exec('PRAGMA locking_mode = EXCLUSIVE');
  live.exec('BEGIN EXCLUSIVE');
  try {
    assert.throws(() => repairFactKeys({ data: dir, tables }), LiveStoreError);
  } finally { live.exec('COMMIT'); live.close(); }
});
