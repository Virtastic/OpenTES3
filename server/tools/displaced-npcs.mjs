// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-876: find (and, with --apply, put back) the interior NPCs and creatures whose SAVED actor
// snapshot holds a position pushed out of their room by OT3-874 (fixed in 757a1bc9): the sim peer
// held every occupied interior in one Bullet world, interiors share coordinates, and another held
// room's floors and walls pushed an NPC out through its own floor. The cell's dormant snapshot
// kept that position and the peer teleports the actor back there on the next grant.
//
// WHERE THE SNAPSHOTS LIVE: world.db (per world: <data>/worlds/<id>/world/world.db, or
// <data>/world/world.db for a single-world data dir), table `cells`, column `doc` (JSON), key
// `actorOverrides` = { actors: [ { ref: { __refnum: { index, contentFile } } | net: <netId>,
// x, y, z, rotZ, hp, mp, ft, dead, disp, ai?, travel?, fx? }, ... ] } (worldstate.ts
// foldOverrides, written when a cell goes dormant; actors.lua snapshotCell is the source).
// `contentFile` indexes the world's content list (world_global doc.content) -- the ENGINE's
// numbering, which counts every content file, .omwscripts included (worldimp.cpp
// loadContentFiles: idx++ per file; on retail builtin.omwscripts is 0 and Morrowind.esm 1).
// players.db holds no actor positions. A running server also keeps the last snapshot in memory and folds it back on
// the next dormancy, so --apply needs the server STOPPED (it refuses a world.db with a live -wal).
//
//   node server/tools/displaced-npcs.mjs <data dir | world.db> --data-files <dir with the ESMs>
//        [--content-list <file>] [--encoding win1252] [--threshold 200] [--margin 512]
//        [--refs <cellKey|refKey,...>] [--apply [--backup-dir <dir>]]
//
// THE CONTENT LIST (which file a refKey's <contentFile> names): the world's own, stored in
// world.db world_global `content` (contentSource "world"). A world.db without one (never booted
// with the peer) takes --content-list, every line in order with .omwscripts kept in their place
// ("content-list"), else a GUESS: builtin.omwscripts + the three masters ("guessed"). --apply
// refuses a guessed list: a wrong index would match a different ref.
//
// Flags a snapshot entry in an INTERIOR cell when
//   below    its ESM placement is in this same cell and the saved z is more than --threshold
//            (default 200) units below it;
//   outside  the saved position lies outside the cell's bounds: the box around every ESM ref of
//            the cell, grown by --margin (default 512) on every side.
// A flagged content ref placed in this cell is RESTORED: x, y, z set to the ESM placement; every
// other field (health, disposition, AI, rotation, death) is kept, and a dead entry is never
// teleported by the grant anyway. A flagged entry with no placement in this cell (a net actor, an
// NPC a quest moved here) is listed as `manual` and never changed.
//
// Output: JSON on stdout, a short summary on stderr. Default is a dry run (read-only open).
// --apply first writes <world.db>.pre-displaced-<time> (VACUUM INTO; into --backup-dir when given,
// named <world id>-world.db.pre-displaced-<time>, so the copy stays out of the data dir and its
// hourly backups), then rewrites the flagged docs in one transaction. Undo: stop the server and
// put that file back as world.db.
// --refs limits --apply to the listed refKeys (c:<index>:<contentFile>) or whole cells, comma-
// separated (so a cellKey that has a comma in it cannot be listed: give its refKeys).
// Exit 0 = done (findings or not), 1 = refused, 2 = usage.

import { DatabaseSync } from 'node:sqlite';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRecords, setEncoding, sub, zstr } from './esm-reader.mjs';
import { MASTERS } from './content-args.mjs';

const EXTERIOR_RE = /^(-?\d+),(-?\d+)$/;
const TES3 = /\.(esm|esp|omwaddon|omwgame)$/i;

/** The world.db files a path names: the file itself, or every world under a data dir. */
export function worldDbsOf(path) {
  const st = statSync(path);
  if (st.isFile()) return [path];
  if (!st.isDirectory()) return [];
  const out = [];
  const single = join(path, 'world', 'world.db');
  if (existsSync(single)) out.push(single);
  const worlds = join(path, 'worlds');
  if (existsSync(worlds)) {
    for (const w of readdirSync(worlds).sort()) {
      const f = join(worlds, w, 'world', 'world.db');
      if (existsSync(f)) out.push(f);
    }
  }
  return out;
}

/** Content file names -> absolute paths in `dir` (case-insensitive), TES3 files only. */
function resolveContent(names, dir) {
  const byLower = new Map(readdirSync(dir).map((n) => [n.toLowerCase(), n]));
  return names.map((n) => {
    const name = basename(n);
    const real = byLower.get(name.toLowerCase());
    return { name, path: TES3.test(name) && real ? join(dir, real) : null, tes3: TES3.test(name) };
  });
}

/** OT3-876: every ESM ref of the content list, keyed by refKey `c:<index>:<contentFile>`, as the
 *  engine numbers them (components/esm3/loadcell.cpp adjustRefNum: a FRMR whose top byte is n >
 *  0 names the file's n-th master's ref, else the file's own), the last file's version winning
 *  and DELE removing. Also: which record ids are actors (NPC_, CREA) and every interior cell's
 *  ref bounding box. `files[i]` is content index i: { name, path|null }. */
export function readPlacements(files) {
  const refs = new Map();
  const actorIds = new Set();
  const lowerNames = files.map((f) => f.name.toLowerCase());
  for (const [fileIdx, f] of files.entries()) {
    if (!f.path) continue;
    let parents = [];
    for (const r of readRecords(f.path)) {
      if (r.type === 'TES3') {
        parents = r.subs.filter(([s]) => s === 'MAST').map(([, d]) => lowerNames.indexOf(zstr(d).toLowerCase()));
        continue;
      }
      if (r.type === 'NPC_' || r.type === 'CREA') {
        const id = zstr(sub(r, 'NAME'));
        if (id) actorIds.add(id.toLowerCase());
        continue;
      }
      if (r.type !== 'CELL') continue;
      let name = '', interior = false, i = 0;
      for (; i < r.subs.length; i++) {
        const [s, d] = r.subs[i];
        if (s === 'FRMR' || s === 'MVRF') break;
        if (s === 'NAME') name = zstr(d);
        if (s === 'DATA' && d.length >= 12) interior = (d.readUInt32LE(0) & 1) === 1;
      }
      if (!interior) continue; // exteriors are out of scope (OT3-874 was interiors only)
      const cellKey = name.toLowerCase();
      let cur = null;
      const flush = () => {
        if (!cur) return;
        const key = `c:${cur.index}:${cur.contentFile}`;
        if (cur.deleted) refs.delete(key);
        else if (cur.pos) refs.set(key, { cellKey, cell: name, id: cur.id ?? '', x: cur.pos[0], y: cur.pos[1], z: cur.pos[2] });
        cur = null;
      };
      for (; i < r.subs.length; i++) {
        const [s, d] = r.subs[i];
        if (s === 'FRMR') {
          flush();
          const raw = d.readUInt32LE(0);
          const local = raw >>> 24;
          const master = local && local <= parents.length ? parents[local - 1] : -1;
          cur = master !== undefined && master >= 0
            ? { index: raw & 0x00ffffff, contentFile: master }
            : { index: raw, contentFile: fileIdx };
          continue;
        }
        if (!cur) continue;
        if (s === 'NAME') cur.id = zstr(d);
        else if (s === 'DATA' && d.length === 24) cur.pos = [d.readFloatLE(0), d.readFloatLE(4), d.readFloatLE(8)];
        else if (s === 'DELE') cur.deleted = true;
      }
      flush();
    }
  }
  const bounds = new Map();
  for (const p of refs.values()) {
    p.actor = actorIds.has(p.id.toLowerCase());
    const b = bounds.get(p.cellKey);
    if (!b) bounds.set(p.cellKey, { min: [p.x, p.y, p.z], max: [p.x, p.y, p.z] });
    else {
      b.min = [Math.min(b.min[0], p.x), Math.min(b.min[1], p.y), Math.min(b.min[2], p.z)];
      b.max = [Math.max(b.max[0], p.x), Math.max(b.max[1], p.y), Math.max(b.max[2], p.z)];
    }
  }
  return { refs, bounds };
}

function refKeyOf(a) {
  const rn = a?.ref?.__refnum;
  if (rn && Number.isInteger(rn.index) && Number.isInteger(rn.contentFile)) return `c:${rn.index}:${rn.contentFile}`;
  if (Number.isInteger(a?.net)) return `n:${a.net}`;
  return null;
}

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const r1 = (v) => Math.round(v * 10) / 10;

/** OT3-876: the flagged snapshot entries of one world.db's interior cells. `rows` are
 *  { cellKey, doc } (doc = the stored JSON). Pure: no I/O. */
export function findDisplaced(rows, placements, { threshold = 200, margin = 512 } = {}) {
  const findings = [];
  const stats = { cells: 0, interiorCells: 0, snapshotActors: 0, checked: 0, unknownCells: 0 };
  for (const { cellKey, doc } of rows) {
    stats.cells++;
    if (EXTERIOR_RE.test(cellKey)) continue;
    let parsed;
    try { parsed = JSON.parse(doc); } catch { continue; }
    const actors = parsed?.actorOverrides?.actors;
    if (!Array.isArray(actors) || actors.length === 0) continue;
    stats.interiorCells++;
    const b = placements.bounds.get(cellKey);
    if (!b) stats.unknownCells++;
    for (const [i, a] of actors.entries()) {
      stats.snapshotActors++;
      if (!a || !fin(a.x) || !fin(a.y) || !fin(a.z)) continue;
      const refKey = refKeyOf(a);
      const p = refKey ? placements.refs.get(refKey) : undefined;
      const here = p && p.cellKey === cellKey ? p : undefined;
      const reasons = [];
      if (here && a.z < here.z - threshold) reasons.push('below');
      if (b && (a.x < b.min[0] - margin || a.x > b.max[0] + margin || a.y < b.min[1] - margin
        || a.y > b.max[1] + margin || a.z < b.min[2] - margin || a.z > b.max[2] + margin)) reasons.push('outside');
      if (here || b) stats.checked++;
      if (reasons.length === 0) continue;
      findings.push({
        cellKey, refKey, index: i, id: p?.id ?? null, reasons,
        saved: { x: r1(a.x), y: r1(a.y), z: r1(a.z) },
        esm: here ? { x: r1(here.x), y: r1(here.y), z: r1(here.z) } : null,
        drop: here ? r1(here.z - a.z) : null,
        dead: a.dead === true,
        action: here ? 'restore' : 'manual',
        ...(p && !here ? { esmCell: p.cell } : {}),
      });
    }
  }
  return { findings, stats };
}

/** OT3-876: the docs `findings` rewrite (restore entries only, filtered by `only`), as
 *  cellKey -> new doc JSON. Each entry is checked again against the stored doc (same refKey at
 *  the same index), so a doc changed since the scan is left alone. */
export function resetDocs(rows, findings, placements, only) {
  const want = (f) => f.action === 'restore' && (!only || only.has(f.refKey) || only.has(f.cellKey));
  const byCell = new Map();
  for (const f of findings) if (want(f)) (byCell.get(f.cellKey) ?? byCell.set(f.cellKey, []).get(f.cellKey)).push(f);
  const out = new Map();
  let restored = 0;
  for (const { cellKey, doc } of rows) {
    const fs = byCell.get(cellKey);
    if (!fs) continue;
    const parsed = JSON.parse(doc);
    const actors = parsed.actorOverrides.actors;
    let n = 0;
    for (const f of fs) {
      const a = actors[f.index];
      const p = placements.refs.get(f.refKey);
      if (!a || refKeyOf(a) !== f.refKey || !p || p.cellKey !== cellKey) continue;
      a.x = p.x; a.y = p.y; a.z = p.z;
      n++;
    }
    if (n) { out.set(cellKey, JSON.stringify(parsed)); restored += n; }
  }
  return { docs: out, restored };
}

/** A --content-list file -> every entry's file NAME in order, .omwscripts kept in their place (the
 *  engine numbers them too; content-args.mjs readContentList drops them, which is right for the
 *  table scanners and wrong for refKeys). Same format: one per line or a JSON array, '#' comments. */
export function contentNamesOf(file) {
  const text = readFileSync(file, 'utf8');
  let entries;
  try { const j = JSON.parse(text); entries = Array.isArray(j) ? j.map((e) => (typeof e === 'string' ? e : e?.path ?? e?.name)) : undefined; }
  catch { entries = undefined; }
  entries ??= text.split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean);
  return entries.filter((e) => typeof e === 'string' && e !== '').map((e) => basename(e.replace(/^content=/, '')));
}

/** OT3-876: what the engine's list is without the world's own: builtin.omwscripts, then the masters. */
export const GUESSED_CONTENT = ['builtin.omwscripts', ...MASTERS];

function contentOf(db) {
  try {
    const row = db.prepare('SELECT doc FROM world_global WHERE id = 1').get();
    const c = row ? JSON.parse(row.doc).content : undefined;
    return Array.isArray(c) && c.every((s) => typeof s === 'string') ? c : undefined;
  } catch { return undefined; }
}

function usage(msg) {
  if (msg) console.error(msg);
  console.error('usage: displaced-npcs.mjs <data dir | world.db> --data-files <dir> [--content-list f] [--encoding e] [--threshold 200] [--margin 512] [--refs k,...] [--apply [--backup-dir d]]');
  return 2;
}

export function main(argv) {
  const opts = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') opts.apply = true;
    else if (a.startsWith('--')) { if (i + 1 >= argv.length) return usage(`${a} needs a value`); opts[a.slice(2)] = argv[++i]; }
    else pos.push(a);
  }
  if (pos.length !== 1) return usage('give exactly one path: a copy of the data dir, or a world.db');
  if (!opts['data-files']) return usage('--data-files <dir with Morrowind.esm, Tribunal.esm, Bloodmoon.esm> is required');
  const threshold = Number(opts.threshold ?? 200), margin = Number(opts.margin ?? 512);
  if (!(threshold > 0) || !(margin >= 0)) return usage('--threshold must be > 0 and --margin >= 0');
  if (opts.encoding) setEncoding(opts.encoding);
  // Only a path on disk the operator typed: no default, no URI, no :memory:.
  const target = pos[0];
  if (target === ':memory:' || /^file:/i.test(target) || !existsSync(target)) {
    console.error(`refused: ${target} is not an existing file or directory`);
    return 1;
  }
  const dbs = worldDbsOf(resolve(target));
  if (dbs.length === 0) { console.error(`refused: no world.db at or under ${target}`); return 1; }
  if (opts['backup-dir'] && !opts.apply) return usage('--backup-dir only goes with --apply');
  if (!existsSync(opts['data-files']) || !statSync(opts['data-files']).isDirectory()) {
    console.error(`refused: --data-files ${opts['data-files']} is not a directory`);
    return 1;
  }
  const only = opts.refs ? new Set(String(opts.refs).split(',').map((s) => s.trim()).filter(Boolean)) : undefined;
  const report = { threshold, margin, apply: opts.apply === true, worlds: [] };
  const placementsByList = new Map();
  let refused = false;
  for (const dbPath of dbs) {
    if (opts.apply) {
      if (lstatSync(dbPath).isSymbolicLink()) { console.error(`refused: ${dbPath} is a symbolic link`); refused = true; continue; }
      const wal = `${dbPath}-wal`;
      if (existsSync(wal) && statSync(wal).size > 0) {
        console.error(`refused: ${wal} is not empty -- a server is running on it, or did not stop cleanly. Stop it (a clean stop checkpoints the WAL), or work on a copy (tools/backup-sqlite.mjs)`);
        refused = true;
        continue;
      }
    }
    const db = new DatabaseSync(dbPath, { readOnly: !opts.apply });
    try {
      const own = contentOf(db);
      const contentSource = own ? 'world' : opts['content-list'] ? 'content-list' : 'guessed';
      const names = own ?? (opts['content-list'] ? contentNamesOf(opts['content-list']) : GUESSED_CONTENT);
      if (opts.apply && contentSource === 'guessed') {
        console.error(`refused: ${dbPath} stores no content list (world_global content) and no --content-list was given; `
          + 'a guessed list can name the wrong ref, so --apply will not run on it');
        refused = true;
        continue;
      }
      const files = resolveContent(names, opts['data-files']);
      const missing = files.filter((f) => f.tes3 && !f.path).map((f) => f.name);
      const listKey = files.map((f) => f.path ?? '-').join('\n');
      let placements = placementsByList.get(listKey);
      if (!placements) { placements = readPlacements(files); placementsByList.set(listKey, placements); }
      const rows = db.prepare("SELECT cellKey, doc FROM cells WHERE json_type(doc, '$.actorOverrides.actors') = 'array'").all();
      const { findings, stats } = findDisplaced(rows, placements, { threshold, margin });
      const world = { db: dbPath, contentSource, content: files.map((f) => f.name), missingContent: missing, stats, findings };
      if (opts.apply) {
        const { docs, restored } = resetDocs(rows, findings, placements, only);
        if (docs.size) {
          const at = new Date().toISOString().replace(/[:.]/g, '-');
          let backup = `${dbPath}.pre-displaced-${at}`;
          if (opts['backup-dir']) {
            mkdirSync(opts['backup-dir'], { recursive: true, mode: 0o700 });
            // <data>/worlds/<id>/world/world.db -> <id>; a bare world.db -> "world".
            const id = basename(resolve(dbPath, '..', '..')) || 'world';
            backup = join(resolve(opts['backup-dir']), `${id}-world.db.pre-displaced-${at}`);
          }
          db.prepare('VACUUM INTO ?').run(backup);
          const upd = db.prepare('UPDATE cells SET doc = ? WHERE cellKey = ?');
          db.exec('BEGIN IMMEDIATE');
          try {
            for (const [cellKey, doc] of docs) upd.run(doc, cellKey);
            db.exec('COMMIT');
          } catch (e) { db.exec('ROLLBACK'); throw e; }
          world.backup = backup;
        }
        world.restored = restored;
        world.restoredCells = docs.size;
      }
      report.worlds.push(world);
      const by = (r) => findings.filter((f) => f.reasons.includes(r)).length;
      console.error(`${dbPath}: ${stats.interiorCells} interior snapshots, ${stats.snapshotActors} actors, `
        + `${findings.length} displaced (below ${by('below')}, outside ${by('outside')}; `
        + `restorable ${findings.filter((f) => f.action === 'restore').length}, manual ${findings.filter((f) => f.action === 'manual').length})`
        + (missing.length ? `; content not found: ${missing.join(', ')}` : '')
        + (contentSource === 'guessed' ? '; CONTENT LIST GUESSED (the world stores none): refKeys may be off, --apply refuses' : '')
        + (opts.apply ? `; RESTORED ${world.restored} in ${world.restoredCells} cells${world.backup ? `, backup ${world.backup}` : ''}` : '; dry run, nothing written'));
      for (const f of findings.slice(0, 20)) {
        console.error(`  ${f.cellKey}  ${f.id ?? f.refKey}  ${f.reasons.join('+')}  saved z ${f.saved.z}${f.esm ? `, esm z ${f.esm.z}` : ''}  ${f.action}`);
      }
      if (findings.length > 20) console.error(`  ... ${findings.length - 20} more in the JSON`);
    } finally {
      db.close();
    }
  }
  process.stdout.write(JSON.stringify(report, null, 1) + '\n');
  return refused ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
