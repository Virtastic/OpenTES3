// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-876: tools/displaced-npcs.mjs finds the interior actors whose saved snapshot
// (world.db cells.doc.actorOverrides) holds a position OT3-874 pushed out of their room, and with
// --apply puts the content refs back at their ESM placement. Synthetic ESMs + a synthetic world.db.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FG, RETAIL, docOf, fixture } from './displaced-fixture';

const TOOL = join(import.meta.dirname, '..', 'tools', 'displaced-npcs.mjs');

function run(args: string[]) {
  const r = spawnSync(process.execPath, ['--no-warnings', TOOL, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr, json: r.stdout ? JSON.parse(r.stdout) : undefined };
}

test('the dry run lists the displaced interior actors and writes nothing', () => {
  const f = fixture();
  try {
    const before = docOf(f.db, FG.toLowerCase());
    const r = run([f.data, '--data-files', f.files]);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.json.apply, false);
    assert.equal(r.json.worlds.length, 1);
    const w = r.json.worlds[0];
    const by = new Map<string, any>(w.findings.map((x: any) => [x.refKey, x]));
    assert.deepEqual([...by.keys()].sort(), ['c:1:0', 'c:1:1', 'c:4:0', 'n:7']);
    assert.deepEqual(by.get('c:1:0').reasons, ['below'], 'Tribunal moved ref 1 to z 10: 310 below');
    assert.equal(by.get('c:1:0').drop, 310);
    assert.equal(by.get('c:1:0').id, 'eydis fire-eye');
    assert.equal(by.get('c:1:0').action, 'restore');
    assert.deepEqual(by.get('c:1:1').reasons, ['below', 'outside'], 'Tribunal\'s own ref 1 is c:1:1');
    assert.equal(by.get('n:7').action, 'manual');
    assert.deepEqual(by.get('n:7').reasons, ['outside']);
    assert.equal(by.get('c:4:0').action, 'manual', 'placed in another cell: never moved by the tool');
    assert.equal(by.get('c:4:0').esmCell, 'Suran, Desele\'s House');
    assert.ok(!w.findings.some((x: any) => x.cellKey === '-3,-2'), 'exteriors are skipped');
    assert.ok(!w.findings.some((x: any) => x.cellKey.startsWith('suran')), 'Berwen 50 u below her own spot is fine');
    srcMatch(r.err, /4 displaced .*dry run, nothing written/);
    assert.deepEqual(docOf(f.db, FG.toLowerCase()), before);
    assert.deepEqual(readdirSync(join(f.data, 'worlds', 'vvardenfell', 'world')).filter((n) => n.includes('pre-displaced')), []);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('--apply restores the content refs placed in the cell, keeps everything else, backs up first', () => {
  const f = fixture();
  try {
    const r = run([f.db, '--data-files', f.files, '--apply']);
    assert.equal(r.code, 0, r.err);
    const w = r.json.worlds[0];
    assert.equal(w.restored, 2);
    assert.ok(existsSync(w.backup), 'VACUUM INTO backup written');
    const a = docOf(f.db, FG.toLowerCase()).actorOverrides.actors;
    assert.deepEqual([a[0].x, a[0].y, a[0].z], [0, 0, 10]);
    assert.equal(a[0].hp, 80); assert.equal(a[0].disp, 70); assert.equal(a[0].rotZ, 1.5);
    assert.deepEqual([a[2].x, a[2].y, a[2].z], [-200, -100, 0]);
    assert.equal(a[2].dead, true);
    assert.equal(a[1].z, -50, 'the unflagged rat is untouched');
    assert.equal(a[3].x, 99999, 'manual: the net actor is untouched');
    assert.equal(a[4].z, -1000, 'manual: the moved NPC is untouched');
    // The backup still holds the old doc.
    assert.equal(docOf(w.backup, FG.toLowerCase()).actorOverrides.actors[0].z, -300);
    // A second scan finds only the manual ones.
    const again = run([f.db, '--data-files', f.files]);
    assert.deepEqual(again.json.worlds[0].findings.map((x: any) => x.action), ['manual', 'manual']);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('--refs limits --apply to the listed refs', () => {
  const f = fixture();
  try {
    const r = run([f.db, '--data-files', f.files, '--apply', '--refs', 'c:1:1']);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.json.worlds[0].restored, 1);
    const a = docOf(f.db, FG.toLowerCase()).actorOverrides.actors;
    assert.equal(a[0].z, -300);
    assert.equal(a[2].z, 0);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('refuses what is not an operator-given path, and a live WAL under --apply', () => {
  const f = fixture();
  try {
    assert.equal(run(['--data-files', f.files]).code, 2, 'no path: usage');
    assert.equal(run([f.db]).code, 2, 'no --data-files: usage');
    assert.equal(run([':memory:', '--data-files', f.files]).code, 1);
    assert.equal(run(['file:' + f.db, '--data-files', f.files]).code, 1);
    assert.equal(run([join(f.dir, 'nope.db'), '--data-files', f.files]).code, 1);
    writeFileSync(`${f.db}-wal`, 'x');
    const r = run([f.db, '--data-files', f.files, '--apply']);
    assert.equal(r.code, 1);
    srcMatch(r.err, /-wal is not empty/);
    assert.equal(docOf(f.db, FG.toLowerCase()).actorOverrides.actors[0].z, -300, 'nothing written');
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

// The engine counts EVERY content file (worldimp.cpp loadContentFiles idx++), .omwscripts too:
// on retail builtin.omwscripts is 0, Morrowind.esm 1, Tribunal.esm 2, and mp.omwscripts last (RETAIL).

test('engine numbering: .omwscripts in the world content list keep their index (Morrowind.esm = 1)', () => {
  const f = fixture(RETAIL, 1);
  try {
    const r = run([f.data, '--data-files', f.files]);
    assert.equal(r.code, 0, r.err);
    const w = r.json.worlds[0];
    assert.equal(w.contentSource, 'world');
    const by = new Map<string, any>(w.findings.map((x: any) => [x.refKey, x]));
    assert.deepEqual([...by.keys()].sort(), ['c:1:1', 'c:1:2', 'c:4:1', 'n:7']);
    assert.equal(by.get('c:1:1').id, 'eydis fire-eye', 'Morrowind.esm is content file 1');
    assert.equal(by.get('c:1:1').drop, 310, 'Tribunal (file 2) moved it, its MAST resolves to file 1');
    assert.equal(by.get('c:1:2').id, 'trib guard');
    const a = run([f.db, '--data-files', f.files, '--apply']);
    assert.equal(a.code, 0, a.err);
    assert.equal(a.json.worlds[0].restored, 2);
    const doc = docOf(f.db, FG.toLowerCase()).actorOverrides.actors;
    assert.deepEqual([doc[0].x, doc[0].y, doc[0].z], [0, 0, 10]);
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('no stored content list: the dry run guesses (and says so), --apply refuses; --content-list keeps .omwscripts in place', () => {
  const f = fixture(null, 1);
  try {
    const dry = run([f.data, '--data-files', f.files]);
    assert.equal(dry.code, 0, dry.err);
    assert.equal(dry.json.worlds[0].contentSource, 'guessed');
    assert.deepEqual(dry.json.worlds[0].content.slice(0, 2), ['builtin.omwscripts', 'Morrowind.esm']);
    srcMatch(dry.err, /CONTENT LIST GUESSED/);
    const before = docOf(f.db, FG.toLowerCase());
    const refused = run([f.db, '--data-files', f.files, '--apply']);
    assert.equal(refused.code, 1);
    srcMatch(refused.err, /stores no content list .* --apply will not run/);
    assert.deepEqual(docOf(f.db, FG.toLowerCase()), before, 'nothing written');
    // The operator's list, as openmw.cfg content= lines, .omwscripts included.
    const list = join(f.dir, 'content.txt');
    writeFileSync(list, RETAIL.map((n) => `content=${n}`).join('\n') + '\n');
    const ok = run([f.db, '--data-files', f.files, '--content-list', list, '--apply']);
    assert.equal(ok.code, 0, ok.err);
    assert.equal(ok.json.worlds[0].contentSource, 'content-list');
    assert.equal(ok.json.worlds[0].restored, 2, 'the same two refs as with the stored list');
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});

test('--backup-dir puts the pre-apply copy outside the data dir; it needs --apply', () => {
  const f = fixture(RETAIL, 1);
  try {
    assert.equal(run([f.db, '--data-files', f.files, '--backup-dir', join(f.dir, 'b')]).code, 2, 'usage without --apply');
    const out = join(f.dir, 'backups', 'displaced');
    const r = run([f.data, '--data-files', f.files, '--apply', '--backup-dir', out]);
    assert.equal(r.code, 0, r.err);
    const w = r.json.worlds[0];
    assert.ok(w.backup.startsWith(out + '/vvardenfell-world.db.pre-displaced-'), w.backup);
    assert.equal(docOf(w.backup, FG.toLowerCase()).actorOverrides.actors[0].z, -300, 'the copy holds the old doc');
    assert.deepEqual(readdirSync(join(f.data, 'worlds', 'vvardenfell', 'world')).filter((n) => n.includes('pre-displaced')), [], 'nothing beside world.db');
    assert.equal(run([f.db, '--data-files', join(f.dir, 'nope')]).code, 1, 'a missing --data-files dir is refused');
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});
