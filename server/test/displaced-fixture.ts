// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-876: a synthetic world for tools/displaced-npcs.mjs -- two tiny ESMs and a world.db whose
// interior snapshots hold displaced actors. Shared by displacednpcs.test.ts (the tool) and
// deploy-displaced.test.ts (deploy-compose.sh step 5b running it on the host).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
export const FG = 'Balmora, Guild of Fighters';

// content: what world_global stores (null = no row, as a world never booted with the peer).
// off: the engine index of Morrowind.esm in that list (1 on retail: builtin.omwscripts is 0).
export function fixture(content: string[] | null = ['Morrowind.esm', 'Tribunal.esm'], off = 0): { dir: string; data: string; files: string; db: string } {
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
  if (content) db.prepare('INSERT INTO world_global VALUES (1, ?)').run(JSON.stringify({ nextNetIdCeiling: 128, content }));
  const ref = (index: number, contentFile: number) => ({ __refnum: { index, contentFile: contentFile + off } });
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

/** One cell doc of a world.db, parsed. */
export const docOf = (dbPath: string, cellKey: string) => {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try { return JSON.parse((db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cellKey) as { doc: string }).doc); }
  finally { db.close(); }
};

/** The world content list as the engine numbers it on retail (builtin.omwscripts = 0). */
export const RETAIL = ['builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm', 'mp.omwscripts'];
