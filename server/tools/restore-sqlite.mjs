// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-397: put a tools/backup-sqlite.mjs archive back as the data dir.
//
//   node server/tools/restore-sqlite.mjs --archive <sqlite-*.tar.gz> --data <dir> [--apply]
//
// Without --apply it only checks the archive and changes nothing in the data dir's files: it
// unpacks into <data>/.restore-<time>/, refuses links and paths that leave that directory, runs
// PRAGMA integrity_check on every .db / .sqlite, prints what it found and removes the unpacked
// copy. Safe while the server runs.
//
// With --apply (THE SERVER MUST BE STOPPED: a running server keeps writing to the files this
// moves) it does the same checks and then:
//   1. moves everything now in the data dir into <data>/pre-restore-<time>/, databases together
//      with their -wal/-shm files;
//   2. moves the archive's files into the data dir.
// So the data dir afterwards holds exactly the archive's files. Untarring over the old files
// instead would leave an old -wal next to a restored database, and every file made after the
// backup. Left where they are: gamedata/ (your game files; never in a backup), backups/,
// backup-status.json, earlier pre-restore-* directories and symbolic links at the top level
// (the backup skips links).
//
// Undo: stop the server, move the restored files out and the contents of pre-restore-<time>/
// back. Delete pre-restore-<time>/ by hand once the restored server has proven good; backups
// skip it.
//
// Exit 0 = archive good (and, with --apply, restored). 1 = refused, nothing in the data dir was
// replaced. 2 = usage.

import { DatabaseSync } from 'node:sqlite';
import { existsSync, lchownSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i === -1 ? '' : (args[i + 1] ?? ''); };
const apply = args.includes('--apply');
if (!opt('--archive') || !opt('--data')) { console.error('usage: restore-sqlite.mjs --archive <sqlite-*.tar.gz> --data <dir> [--apply]'); process.exit(2); }
const archive = resolve(opt('--archive'));
const data = resolve(opt('--data'));
const fail = (why) => { console.error(`restore FAIL: ${why}`); process.exit(1); };
if (!existsSync(archive) || !lstatSync(archive).isFile()) fail(`no such archive: ${archive}`);
if (!existsSync(data) || !lstatSync(data).isDirectory()) fail(`no such data dir: ${data}`);

// The archive holds accounts and config.toml: owner-only, as the backup writes it.
process.umask(0o077);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const stage = join(data, `.restore-${stamp}`);
const aside = join(data, `pre-restore-${stamp}`);
const isDb = (f) => /[.](db|sqlite)$/.test(f);

/** Every file under `dir`; anything that is not a plain file or directory refuses the archive. */
function walk(dir) {
  const found = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) found.push(...walk(p));
    else if (e.isFile()) found.push(p);
    else throw new Error(`the archive holds ${relative(stage, p)}, which is not a plain file`);
  }
  return found;
}

let moved = 0, restored = 0, dbs = 0, files = 0;
try {
  // Names first: nothing is unpacked from an archive that names a path outside the staging dir.
  const names = execFileSync('tar', ['tzf', archive], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).split('\n').filter(Boolean);
  const bad = names.find((n) => n.startsWith('/') || n.split('/').includes('..'));
  if (bad !== undefined) throw new Error(`the archive names a path outside the data dir: ${bad}`);
  mkdirSync(stage, { mode: 0o700 });
  execFileSync('tar', ['xzf', archive, '-C', stage]);
  const found = walk(stage);
  files = found.length;
  for (const f of found.filter(isDb)) {
    const db = new DatabaseSync(f, { readOnly: true });
    let ok;
    try { ok = db.prepare('PRAGMA integrity_check').get(); } finally { db.close(); }
    if (Object.values(ok)[0] !== 'ok') throw new Error(`${relative(stage, f)}: integrity_check ${JSON.stringify(ok)}`);
    dbs++;
  }
  if (dbs === 0) throw new Error('the archive holds no .db / .sqlite file: not a backup-sqlite.mjs archive');
  // A read-only open can still leave -wal/-shm files behind on some builds; never restore those.
  for (const f of walk(stage)) if (/[.](db|sqlite)-(wal|shm|journal)$/.test(f)) rmSync(f);

  if (apply) {
    // Finding 1815: `docker run --entrypoint node` is root, and so is the hourly backup, whose archive says so. The
    // server runs as the data dir's owner and could not open one database of what was put back.
    const owner = lstatSync(data);
    if (process.getuid?.() === 0 && owner.uid !== 0) {
      const give = (p) => { lchownSync(p, owner.uid, owner.gid); if (lstatSync(p).isDirectory()) for (const n of readdirSync(p)) give(join(p, n)); };
      give(stage);
    }
    const incoming = readdirSync(stage);
    // backups/ is in an archive only when the backup's --out was somewhere else; then it is
    // ordinary data and is replaced like the rest.
    const stays = (e) => e.name === 'gamedata' || (e.name === 'backups' && !incoming.includes('backups')) || e.name === 'backup-status.json'
      || /^(pre-restore-|[.]restore-)/.test(e.name) || e.isSymbolicLink();
    const current = readdirSync(data, { withFileTypes: true }).filter((e) => !stays(e));
    const blocked = incoming.find((n) => existsSync(join(data, n)) && !current.some((e) => e.name === n));
    if (blocked !== undefined) throw new Error(`the archive holds ${blocked}, which this tool leaves in place in the data dir`);
    mkdirSync(aside, { mode: 0o700 });
    for (const e of current) { renameSync(join(data, e.name), join(aside, e.name)); moved++; }
    for (const n of incoming) { renameSync(join(stage, n), join(data, n)); restored++; }
    // Finding 1810: the simulator's navmesh is in no backup; what it had computed is still right, so it goes back.
    for (const w of existsSync(join(aside, 'worlds')) ? readdirSync(join(aside, 'worlds')) : []) {
      const from = join(aside, 'worlds', w, 'peer-userdata', 'navmesh.db'), to = join(data, 'worlds', w, 'peer-userdata', 'navmesh.db');
      if (!existsSync(join(data, 'worlds', w)) || !existsSync(from) || existsSync(to)) continue;
      const dir = join(data, 'worlds', w, 'peer-userdata');
      if (!existsSync(dir)) { mkdirSync(dir); if (process.getuid?.() === 0) lchownSync(dir, owner.uid, owner.gid); }
      renameSync(from, to);
    }
  }
} catch (err) {
  // Before the first move nothing in the data dir has changed. After it, say exactly where things are.
  if (moved > 0) console.error(`restore FAIL part-way: ${moved} entries are in ${aside}, ${restored} archive entries are in ${data}, the rest of the archive is in ${stage}. Nothing was deleted.`);
  else rmSync(stage, { recursive: true, force: true });
  fail(err.message);
}
rmSync(stage, { recursive: true, force: true });

if (!apply) console.log(`archive ok: ${dbs} dbs, ${files} files in ${archive}. Nothing restored; stop the server and add --apply to restore.`);
else console.log(`restore ok: ${dbs} dbs, ${files} files from ${archive} are now ${data}; the previous data (${moved} entries) is in ${aside}`);
