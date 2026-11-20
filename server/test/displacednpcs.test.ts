// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-876: tools/displaced-npcs.mjs finds the interior actors whose saved snapshot
// (world.db cells.doc.actorOverrides) holds a position OT3-874 pushed out of their room, and with
// --apply puts the content refs back at their ESM placement. Synthetic ESMs + a synthetic world.db.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TOOL = join(import.meta.dirname, '..', 'tools', 'displaced-npcs.mjs');

// ---- a minimal TES3 writer: record = type(4) size(4) 0(4) flags(4) + subrecords name(4) len(4) data
const z = (s: string): Buffer => Buffer.from(s + '\0', 'latin1');
const u32 = (n: number): Buffer => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
function subrec(name: string, data: Buffer): Buffer {
  const h = Buffer.alloc(8); h.write(name, 0, 'latin1'); h.writeUInt32LE(data.length, 4);
  return Buffer.concat([h, data]);
}
function record(type: string, subs: Buffer[]): Buffer {
  const body = Buffer.concat(subs);
  const h = Buffer.alloc(16); h.write(type, 0, 'latin1'); h.writeUInt32LE(body.length, 4);
  return Buffer.concat([h, body]);
}
const cellData = (interior: boolean): Buffer => { const b = Buffer.alloc(12); b.writeUInt32LE(interior ? 1 : 0); return b; };
function refSubs(frmr: number, id: string, x: number, y: number, zz: number): Buffer[] {
  const d = Buffer.alloc(24); d.writeFloatLE(x, 0); d.writeFloatLE(y, 4); d.writeFloatLE(zz, 8);
  return [subrec('FRMR', u32(frmr)), subrec('NAME', z(id)), subrec('DATA', d)];
}
const header = (masters: string[]): Buffer => record('TES3', [subrec('HEDR', Buffer.alloc(300)),
  ...masters.flatMap((m) => [subrec('MAST', z(m)), subrec('DATA', Buffer.alloc(8))])]);
const FG = 'Balmora, Guild of Fighters';

function fixture(): { dir: string; data: string; files: string; db: string } {
  const dir = mkdtempSync(join(tmpdir(), 'displaced-'));
  const files = join(dir, 'Data Files');
  mkdirSync(files);
  writeFileSync(join(files, 'Morrowind.esm'), Buffer.concat([
    header([]),
    record('NPC_', [subrec('NAME', z('eydis fire-eye'))]),
    record('NPC_', [subrec('NAME', z('berwen'))]),
    record('CREA', [subrec('NAME', z('rat'))]),
    record('CELL', [subrec('NAME', z(FG)), subrec('DATA', cellData(true)),
      ...refSubs(1, 'eydis fire-eye', 0, 0, 0), ...refSubs(2, 'furn_chair', 400, 300, 0), ...refSubs(3, 'rat', 50, 50, 0)]),
    record('CELL', [subrec('NAME', z('Suran, Desele\'s House')), subrec('DATA', cellData(true)), ...refSubs(4, 'berwen', 0, 0, 500)]),
  ]));
  // Tribunal: moves Morrowind's ref 1 (FRMR top byte 1 = its first master) and adds its own ref 1.
  writeFileSync(join(files, 'Tribunal.esm'), Buffer.concat([
    header(['Morrowind.esm']),
    record('NPC_', [subrec('NAME', z('trib guard'))]),
    record('CELL', [subrec('NAME', z(FG)), subrec('DATA', cellData(true)),
      ...refSubs((1 << 24) | 1, 'eydis fire-eye', 0, 0, 10), ...refSubs(1, 'trib guard', -200, -100, 0)]),
  ]));
  const data = join(dir, 'data');
  mkdirSync(join(data, 'worlds', 'vvardenfell', 'world'), { recursive: true });
  const dbPath = join(data, 'worlds', 'vvardenfell', 'world', 'world.db');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE cells (cellKey TEXT PRIMARY KEY, doc TEXT NOT NULL)');
  db.exec('CREATE TABLE world_global (id INTEGER PRIMARY KEY CHECK (id = 1), doc TEXT NOT NULL)');
  db.prepare('INSERT INTO world_global VALUES (1, ?)').run(JSON.stringify({ nextNetIdCeiling: 128, content: ['Morrowind.esm', 'Tribunal.esm'] }));
  const ref = (index: number, contentFile: number) => ({ __refnum: { index, contentFile } });
  const fg = {
    placed: {}, deleted: [], moved: {}, locks: {}, doors: {}, containers: {},
    actorOverrides: { actors: [
      { ref: ref(1, 0), x: 3, y: 4, z: -300, rotZ: 1.5, hp: 80, mp: 10, ft: 200, dead: false, disp: 70 }, // below (esm z 10)
      { ref: ref(3, 0), x: 60, y: 40, z: -50, rotZ: 0, hp: 5, dead: false }, // 60 u below: fine
      { ref: ref(1, 1), x: -200, y: -100, z: -5000, rotZ: 0, hp: 50, dead: true }, // below + outside
      { net: 7, x: 99999, y: 0, z: 0, rotZ: 0, hp: 20, dead: false }, // outside, no placement: manual
      { ref: ref(4, 0), x: 0, y: 0, z: -1000, rotZ: 0, hp: 40, dead: false }, // placed in Suran: manual
    ] },
  };
  db.prepare('INSERT INTO cells VALUES (?, ?)').run(FG.toLowerCase(), JSON.stringify(fg));
  db.prepare('INSERT INTO cells VALUES (?, ?)').run('suran, desele\'s house', JSON.stringify({ ...fg, actorOverrides: { actors: [
    { ref: ref(4, 0), x: 1, y: 2, z: 450, rotZ: 0, hp: 40, dead: false }] } }));
  db.prepare('INSERT INTO cells VALUES (?, ?)').run('-3,-2', JSON.stringify({ ...fg })); // exterior: out of scope
  db.close();
  return { dir, data, files, db: dbPath };
}

function run(args: string[]) {
  const r = spawnSync(process.execPath, ['--no-warnings', TOOL, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr, json: r.stdout ? JSON.parse(r.stdout) : undefined };
}
const docOf = (dbPath: string, cellKey: string) => {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try { return JSON.parse((db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cellKey) as { doc: string }).doc); }
  finally { db.close(); }
};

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
    assert.match(r.err, /4 displaced .*dry run, nothing written/);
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
    assert.match(r.err, /-wal is not empty/);
    assert.equal(docOf(f.db, FG.toLowerCase()).actorOverrides.actors[0].z, -300, 'nothing written');
  } finally { rmSync(f.dir, { recursive: true, force: true }); }
});
