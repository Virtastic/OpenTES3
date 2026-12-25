// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-63: a backup of the data dir with a consistent snapshot of every SQLite database in it,
// safe to take while the server writes. Other files (chat logs, JSON stores) are copied as-is. Every DB is copied as of ONE instant (OT3-1718, tools/snapshot-dbs.mjs: SQLite's backup API on read snapshots pinned together; no
// SIGUSR1, no torn WAL trio), each copy must pass PRAGMA integrity_check, and the set is tarred
// into one archive. --ship runs an operator command on that archive to move it OFF the box
// (rclone, aws s3 cp, scp...): its credentials live in the operator's own config, never here.
//
// On success it writes <data>/backup-status.json; the server exports its age as
// omwmp_backup_age_seconds (alert at > 7200).
//
// Usage (hourly cron, inside the container or on the host):
//   node server/tools/backup-sqlite.mjs --data /data --out /data/backups \
//        [--keep 48] [--ship 'rclone copy {} offsite:openmw-backups/']
// Finding 1810: navmesh.db and the simulator's log are left out. The navmesh was 97 % of the databases' size, and the
// simulator does not wait for a lock: a write that meets the backup's makes it stop keeping new tiles until it is
// started again. It computes what is missing.
// `{}` in --ship is replaced by the archive path. Exit nonzero = no good backup this hour.
//
// OT3-397: is the newest archive OFF the box recent enough?
//   node server/tools/backup-sqlite.mjs --verify-ship 'rclone lsf offsite:openmw-backups/' [--max-age-hours 2]
// Runs your own listing command (same credentials as --ship), reads the sqlite-<time>.tar.gz
// names it prints and takes the newest. Exit 0 = it is at most --max-age-hours old; exit 1 = it
// is older, or the listing shows no archive, or the command failed. It reads names only: that an
// archive restores is what tools/restore-sqlite.mjs and scripts/restore-drill.sh --from prove.
// Restore: tools/restore-sqlite.mjs.

import { DatabaseSync } from 'node:sqlite';
import { statfsSync, readdirSync, mkdirSync, rmSync, writeFileSync, statSync, existsSync, copyFileSync, chmodSync, lstatSync, renameSync } from 'node:fs';
import { join, relative, dirname, resolve, basename } from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import { snapshotDbs } from './snapshot-dbs.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i === -1 ? d : args[i + 1]; };
const data = resolve(opt('--data', ''));
const out = resolve(opt('--out', join(data, 'backups')));
const keep = Number(opt('--keep', '48'));
const ship = opt('--ship', '');
// OT3-1710 (finding 253): MB that must stay free on the --out filesystem AFTER the staging copies
// and the archive (the box runs near full; a backup that fills it starves the live worlds' writes).
const minFreeMb = Number(opt('--min-free-mb', '256'));

const ARCHIVE_NAME = /sqlite-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z\.tar\.gz/g;
if (args.includes('--verify-ship')) {
  const list = opt('--verify-ship', '');
  const maxHours = Number(opt('--max-age-hours', '2'));
  if (!list || list.startsWith('--') || !(maxHours > 0)) { console.error("usage: backup-sqlite.mjs --verify-ship '<command that lists the off-box archives>' [--max-age-hours N]"); process.exit(2); }
  let listing;
  try { listing = execSync(list, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }); }
  catch (err) { console.error(`verify-ship FAIL: the listing command failed (${err.status ?? err.message})`); process.exit(1); }
  const times = [...listing.matchAll(ARCHIVE_NAME)].map((m) => Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`)).filter(Number.isFinite);
  if (times.length === 0) { console.error('verify-ship FAIL: the listing names no sqlite-<time>.tar.gz archive'); process.exit(1); }
  const newest = Math.max(...times);
  const ageHours = (Date.now() - newest) / 3_600_000;
  const line = `newest of ${times.length} off-box archive(s) is from ${new Date(newest).toISOString()}, ${ageHours.toFixed(1)} h ago (limit ${maxHours} h)`;
  if (ageHours > maxHours) { console.error(`verify-ship FAIL: ${line}`); process.exit(1); }
  console.log(`verify-ship ok: ${line}`);
  process.exit(0);
}
if (!opt('--data')) { console.error('usage: backup-sqlite.mjs --data <dir> [--out <dir>] [--keep N] [--ship <cmd {}>]'); process.exit(2); }

// gamedata is the operator's own Morrowind files; the backup dir must not back itself up.
// -wal/-shm are folded into the snapshot copy, so they are not copied.
// OT3-305: social.sqlite is a WAL database like the .db files; it was copied raw (main file and
// -wal at two different instants, no integrity check) and its -wal/-shm went into the archive.
// OT3-322: symbolic links are skipped, never followed (a link to /etc/shadow or to a dir outside
// the data dir would otherwise be copied into the archive), and so is anything not a plain file.
// readdir's Dirent reports the link itself (lstat), not its target.
function walk(dir) {
  const found = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isSymbolicLink()) { console.warn(`skipped symlink ${relative(data, p)}`); continue; }
    if (!e.isDirectory() && !e.isFile()) continue;
    // Finding 1810: what the simulator can make again, and its log.
    if (e.isFile() && (e.name === 'navmesh.db' || /^openmw[.]log([.]1)?$/.test(e.name))) continue;
    // pre-restore-*: the data a restore moved aside (tools/restore-sqlite.mjs); .restore-*: its staging dir.
    if (e.isDirectory()) { if (e.name !== 'gamedata' && resolve(p) !== out && !(dir === data && /^(pre-restore-|[.]restore-)/.test(e.name))) found.push(...walk(p)); }
    else if (!/[.](db|sqlite)-(wal|shm|journal)$/.test(e.name) && e.name !== 'backup-status.json' && e.name !== 'erasures.jsonl') found.push(p); // OT3-396: shipped on its own
  }
  return found;
}

// OT3-322: the backup holds accounts (TOTP secrets) and config.toml (the gateway token): owner-only.
process.umask(0o077);
mkdirSync(out, { recursive: true, mode: 0o700 });
chmodSync(out, 0o700);

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const stage = join(out, `snap-${stamp}`);
const archive = join(out, `sqlite-${stamp}.tar.gz`);
const part = `${archive}.part`;
// Finding 1816: a backup that was killed (the container restarted, the machine went down) left its copy of all data here
// for ever. Nothing of ours takes two hours.
for (const f of readdirSync(out)) {
  if (!/^(snap-.*Z|sqlite-.*Z[.]tar[.]gz[.]part)$/.test(f) || Date.now() - lstatSync(join(out, f)).mtimeMs < 2 * 3_600_000) continue;
  rmSync(join(out, f), { recursive: true, force: true }); console.warn(`removed ${f}, left by a backup that did not finish`);
}
// OT3-1710 (finding 253): the backup stages a snapshot copy of every database, then a tarball,
// on the same disk the live worlds write to. Hourly, on a nearly full box, that took the last free
// space and the worlds' own writes then failed (SQLITE_FULL). Refuse first: no good backup this
// hour (exit 1, backup-status.json not refreshed, so the age alert fires), the players keep playing.
{
  const files = walk(data);
  const bytes = files.reduce((n, f) => n + statSync(f).size, 0);
  const fs = statfsSync(out);
  const free = Number(fs.bavail) * Number(fs.bsize);
  const need = 2 * bytes + minFreeMb * 1024 * 1024;
  if (free < need) {
    console.error(`backup REFUSED: ${(free / 1048576).toFixed(0)} MB free on ${out}, need ${(need / 1048576).toFixed(0)} MB (2 x ${(bytes / 1048576).toFixed(0)} MB of data + --min-free-mb ${minFreeMb}); free disk space or point --out at another disk`);
    process.exit(1);
  }
}
mkdirSync(stage, { recursive: true });
try {
  const files = walk(data);
  const isDb = (f) => /[.](db|sqlite)$/.test(f);
  const dbs = files.filter(isDb);
  if (dbs.length === 0) throw new Error(`no .db / .sqlite files under ${data}`);
  for (const src of files) {
    const dst = join(stage, relative(data, src));
    // Never write outside the staging dir under --out.
    if (relative(stage, dst).startsWith('..') || lstatSync(src).isSymbolicLink()) throw new Error(`refusing ${src}`);
    mkdirSync(dirname(dst), { recursive: true });
    if (!isDb(src)) copyFileSync(src, dst);
  }
  // OT3-1715 (finding 255): every database as of ONE instant (tools/snapshot-dbs.mjs). Copied one
  // by one, a container take/put could land between the players.db and the world.db copies and
  // the restore duplicated or lost the item.
  await snapshotDbs(dbs, (src) => join(stage, relative(data, src)));
  for (const src of dbs) {
    const dst = join(stage, relative(data, src));
    const snap = new DatabaseSync(dst, { readOnly: true });
    const ok = snap.prepare('PRAGMA integrity_check').get();
    snap.close();
    if (Object.values(ok)[0] !== 'ok') throw new Error(`${relative(data, src)}: integrity_check ${JSON.stringify(ok)}`);
  }
  // Relative paths: GNU tar reads "C:..." as a remote host.
  // Finding 1816: under its own name only when it is whole: half an archive counted as the newest good one.
  execFileSync('tar', ['czf', basename(part), '-C', basename(stage), '.'], { cwd: out });
  chmodSync(part, 0o600);
  renameSync(part, archive);
  if (ship) execSync(ship.replaceAll('{}', JSON.stringify(archive)), { stdio: 'inherit' });
  // OT3-396: the erasure log travels apart from the archives (see persist/erase.ts), shipped
  // under a fixed name so the newest copy overwrites the last; a restore replays it.
  if (ship && existsSync(join(data, 'erasures.jsonl'))) {
    execSync(ship.replaceAll('{}', JSON.stringify(join(data, 'erasures.jsonl'))), { stdio: 'inherit' });
  }
  writeFileSync(join(data, 'backup-status.json'), JSON.stringify({ at: new Date().toISOString(), archive, dbs: dbs.length, shipped: !!ship }) + '\n');
  console.log(`backup ok: ${dbs.length} dbs -> ${archive} (${statSync(archive).size} bytes)${ship ? ', shipped' : ''}`);
} finally {
  rmSync(stage, { recursive: true, force: true });
  rmSync(part, { force: true });
}

// Retention: newest `keep` archives stay locally; off-box retention is the bucket's lifecycle rule.
const old = readdirSync(out).filter((f) => /^sqlite-.*\.tar\.gz$/.test(f)).sort().reverse().slice(keep);
for (const f of old) rmSync(join(out, f));
