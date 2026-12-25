// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-954: no fsync on the world's event loop, and an item move still lands exactly once.
//
// s463 (OT3-953): the world's loop stood still ~14 s at a drop -- the drop's commitTogether ran
// world.db's intent commit synchronous FULL, an fsync on the loop, on a loaded disk -- and every
// client and the sim peer timed out together. Now nothing in the persist layer syncs on the loop:
// both commits are synchronous NORMAL, the write-ahead record is kept on BOTH sides (the intent in
// world.db, the cell redo in players.db) and dropped only after the disk worker has synced both
// files; checkpoints run on that worker too (persist/sqlite.ts).
//
//  - The slow disk: an LD_PRELOAD shim makes every fsync/fdatasync take 400 ms and logs which
//    thread made it. A busy world's persist work (item moves, both sweeps) under it: the loop is
//    never more than 250 ms late and the main thread makes no sync at all. Old code: 15 syncs on
//    the main thread, the loop 1.6 s late, commitTogether 0.8-1.2 s (persist.slow_commit).
//  - A power cut can take back the tail of either file alone. world.db's (the commit's cell side
//    gone, its character side on disk): the boot writes the cell rows back from the redo record --
//    the old code duplicated the item. players.db's: the intent replays, as before.
//  - The records go only once both files are synced, and stay if the sync fails.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { PlayerStore, readFullDoc, type PlayerDoc } from '../src/persist/playerstore';
import { CellStore } from '../src/persist/cellstore';
import { Atomic } from '../src/persist/atomic';
import { CHECKPOINT_BYTES, checkpointSoon, openDb, syncDbs, syncDbsNow } from '../src/persist/sqlite';
import { onLog } from '../src/log';
import { tmpDataDir } from './helpers';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const SERVER = join(HERE, '..');
const CELL = 'Seyda Neen';
const CHEST = 'c:100:1';

const SHIM = `#define _GNU_SOURCE
#include <dlfcn.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>
static int (*real_fsync)(int); static int (*real_fdatasync)(int);
static void slow(const char *what, int fd) {
  const char *ms = getenv("OMW_SLOW_SYNC_MS"); long d = ms ? atol(ms) : 0;
  int main_thread = syscall(SYS_gettid) == getpid();
  const char *logp = getenv("OMW_SYNC_LOG");
  if (logp) {
    char path[512] = "?"; char link[64]; snprintf(link, sizeof link, "/proc/self/fd/%d", fd);
    ssize_t n = readlink(link, path, sizeof path - 1); if (n > 0) path[n] = 0;
    int f = open(logp, O_WRONLY | O_APPEND | O_CREAT, 0600);
    if (f >= 0) { char line[700]; int k = snprintf(line, sizeof line, "%s %s %s\\n", main_thread ? "main" : "off", what, path); if (write(f, line, k) < 0) {} close(f); }
  }
  if (d > 0) { struct timespec t = { d / 1000, (d % 1000) * 1000000L }; nanosleep(&t, 0); }
}
int fsync(int fd) { if (!real_fsync) real_fsync = dlsym(RTLD_NEXT, "fsync"); slow("fsync", fd); return real_fsync(fd); }
int fdatasync(int fd) { if (!real_fdatasync) real_fdatasync = dlsym(RTLD_NEXT, "fdatasync"); slow("fdatasync", fd); return real_fdatasync(fd); }
`;

/** Builds the slow-disk shim, or says why it cannot (not Linux, no C compiler: the image's build
 *  stage has none, so the test skips there and runs on the laptop). */
function buildShim(): { so?: string; why?: string } {
  if (process.platform !== 'linux') return { why: 'LD_PRELOAD shim: Linux only' };
  const dir = tmpDataDir();
  const src = join(dir, 'slowsync.c');
  const so = join(dir, 'slowsync.so');
  writeFileSync(src, SHIM);
  for (const cc of ['cc', 'gcc', 'clang']) {
    const r = spawnSync(cc, ['-shared', '-fPIC', '-O2', '-o', so, src, '-ldl'], { encoding: 'utf8' });
    if (r.status === 0 && existsSync(so)) return { so };
  }
  return { why: 'no C compiler for the slow-disk shim' };
}
const shim = buildShim();

test('a slow disk never stalls the event loop: item moves and both sweeps make no sync on the main thread', { skip: shim.why ?? false }, () => {
  const dir = tmpDataDir();
  const syncLog = join(tmpDataDir(), 'sync.log');
  const r = spawnSync(process.execPath, ['--import', 'tsx', join(HERE, 'fixtures', 'stall-workload.ts'), dir], {
    cwd: SERVER, encoding: 'utf8', timeout: 120_000,
    env: { ...process.env, LD_PRELOAD: shim.so!, OMW_SLOW_SYNC_MS: '400', OMW_SYNC_LOG: syncLog },
  });
  const line = r.stdout.split('\n').reverse().find((l) => l.startsWith('{"maxLateMs"'));
  assert.ok(line, `the workload reported (status ${r.status}): ${r.stderr.slice(-2000)}`);
  const out = JSON.parse(line) as { maxLateMs: number; mainSyncs: string[]; offSyncs: number; pack: number; chest: number; intents: number; redo: number };
  assert.deepEqual(out.mainSyncs, [], 'no fsync/fdatasync on the event loop while the world works');
  assert.ok(out.maxLateMs < 250, `the loop was at most 250 ms late with 400 ms syncs (was ${out.maxLateMs} ms)`);
  assert.ok(out.offSyncs > 0, 'the durability work happened, on the disk worker');
  assert.deepEqual({ pack: out.pack, chest: out.chest }, { pack: 0, chest: 8 }, 'every move landed, once');
  assert.deepEqual({ intents: out.intents, redo: out.redo }, { intents: 0, redo: 0 }, 'and its records went once both files were synced');
});

// ---- power cuts --------------------------------------------------------------------------------

function rawPlayer(dir: string, key: string): PlayerDoc | undefined {
  const db = new DatabaseSync(join(dir, 'players.db'));
  try {
    const r = db.prepare('SELECT doc FROM players WHERE key = ?').get(key) as { doc: string } | undefined;
    return r ? readFullDoc(db, key, r.doc) : undefined;
  } finally { db.close(); }
}
function rawCell(dir: string): { containers: Record<string, { items: { id: string; n: number }[] }> } | undefined {
  const db = new DatabaseSync(join(dir, 'world', 'world.db'));
  try {
    const r = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(CELL) as { doc: string } | undefined;
    return r ? JSON.parse(r.doc) : undefined;
  } finally { db.close(); }
}
const held = (inv: { id: string; n: number }[] | undefined, id: string): number => inv?.find((i) => i.id === id)?.n ?? 0;
const count = (dir: string, file: string, table: string): number => {
  const db = new DatabaseSync(join(dir, file));
  try { return (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n; } finally { db.close(); }
};
function copyDb(from: string, to: string, file: string): void {
  mkdirSync(join(to, file, '..'), { recursive: true });
  for (const ext of ['', '-wal', '-shm']) {
    const f = join(from, file + ext);
    rmSync(join(to, file + ext), { force: true });
    if (existsSync(f)) cpSync(f, join(to, file + ext));
  }
}

/** A take of one shield from a chest through commitTogether. `cut` names the file a power cut
 *  takes back to its state before the commit (WAL files lose a suffix): the data dir is
 *  assembled from that file as it was before and the other as it was after, then booted. */
async function takeWithPowerCut(cut: 'world' | 'players'): Promise<{ inPack: number; inChest: number; replayed: number; nextNetId: number; ceilingBefore: number; logs: string[] }> {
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
  await c.ready();
  await p.get('hero');
  const a = new Atomic(p, c);
  let release!: () => void;
  a.durable = () => new Promise<void>((r) => { release = r; }); // the records stay: the cut comes first
  const before = join(tmpDataDir(), 'before');
  copyDb(dir, before, 'players.db'); copyDb(dir, before, join('world', 'world.db'));
  // Ids handed out after the snapshot: the cut takes their ceiling write back with world.db.
  const ceilingBefore = c.netIdCeilingNow;
  let last = 0;
  while (c.netIdCeilingNow === ceilingBefore) last = c.allocNetId();
  const cell = await c.get(CELL);
  cell.containers[CHEST]!.items = [];
  c.markDirty(CELL);
  p.update('hero', (d) => { d.inventory!.push({ id: 'ebony_shield', n: 1 }); }, 'sweep');
  a.commitTogether({ players: ['hero'], cells: [CELL], why: 'test' });
  await new Promise((r) => setTimeout(r, 20)); // let the queued ceiling write land (it does, in memory order)
  const crashed = join(tmpDataDir(), 'crashed');
  copyDb(dir, crashed, 'players.db'); copyDb(dir, crashed, join('world', 'world.db'));
  copyDb(before, crashed, cut === 'world' ? join('world', 'world.db') : 'players.db');
  release();
  const logs: string[] = [];
  const off = onLog((e) => { if (e.event.startsWith('persist.')) logs.push(e.event); });
  let replayed: number;
  let nextNetId: number;
  try {
    const p2 = new PlayerStore(crashed); const c2 = new CellStore(crashed);
    replayed = new Atomic(p2, c2).replay();
    await c2.ready();
    nextNetId = c2.allocNetId();
    await p2.close(); await c2.close();
  } finally { off(); }
  assert.ok(nextNetId > last, `no netId handed out before the cut is reused (${nextNetId} after ${last})`);
  return { inPack: held(rawPlayer(crashed, 'hero')?.inventory, 'ebony_shield'), inChest: held(rawCell(crashed)?.containers[CHEST]?.items, 'ebony_shield'), replayed, nextNetId, ceilingBefore, logs };
}

test('a power cut that takes the commit back from world.db alone: the boot writes the cell side back from players.db', async () => {
  const r = await takeWithPowerCut('world');
  assert.deepEqual({ inPack: r.inPack, inChest: r.inChest }, { inPack: 1, inChest: 0 }, 'the shield exists once (the old code: in the pack AND the chest)');
  assert.equal(r.replayed, 1);
  assert.ok(r.logs.includes('persist.redo_applied'), r.logs.join(','));
});

test('a power cut that takes the commit back from players.db alone: the intent replays the character side', async () => {
  const r = await takeWithPowerCut('players');
  assert.deepEqual({ inPack: r.inPack, inChest: r.inChest }, { inPack: 1, inChest: 0 });
  assert.equal(r.replayed, 1);
  assert.ok(r.logs.includes('persist.intent_replayed') && !r.logs.includes('persist.redo_applied'), r.logs.join(','));
});

test('the records of a move go only once both files are synced; a failed sync keeps them for the boot', async () => {
  const dir = tmpDataDir();
  const p = new PlayerStore(dir); const c = new CellStore(dir);
  await c.ready();
  p.update('hero', (d) => { d.inventory = [{ id: 'x', n: 1 }]; }, 'now');
  const a = new Atomic(p, c);
  let release!: (ok: boolean) => void;
  let syncs = 0;
  a.durable = () => { syncs++; return new Promise<void>((res, rej) => { release = (ok) => (ok ? res() : rej(new Error('EIO'))); }); };
  const move = async (n: number): Promise<void> => {
    const cell = await c.get(CELL);
    cell.containers[CHEST] = { items: [{ id: 'x', n }], stateSeq: n };
    c.markDirty(CELL);
    p.update('hero', (d) => { d.inventory = [{ id: 'x', n: 1 - n }]; }, 'sweep');
    a.commitTogether({ players: ['hero'], cells: [CELL], why: 'test' });
  };
  await move(1);
  assert.equal(count(dir, 'world/world.db', 'intent'), 1, 'the intent is kept while the sync runs');
  assert.equal(count(dir, 'players.db', 'cell_redo'), 1, 'and so is the redo');
  await move(0); // written while the first sync runs: it needs a sync of its own
  release(true);
  await new Promise((r) => setImmediate(r));
  assert.equal(syncs, 2, 'the second move waits for a sync that started after it');
  assert.equal(count(dir, 'world/world.db', 'intent'), 1);
  release(false); // EIO
  await a.drain();
  assert.equal(count(dir, 'world/world.db', 'intent'), 1, 'a failed sync drops nothing');
  assert.equal(count(dir, 'players.db', 'cell_redo'), 1);
  await move(1);
  release(true);
  await new Promise((r) => setImmediate(r));
  release(true);
  await a.drain();
  assert.equal(count(dir, 'world/world.db', 'intent'), 0, 'the next good sync drops both');
  assert.equal(count(dir, 'players.db', 'cell_redo'), 0);
  await p.close(); await c.close();
});

test('the disk worker checkpoints a database opened on the loop; the loop never does (wal_autocheckpoint 0)', async () => {
  const dir = tmpDataDir();
  const db = openDb(join(dir, 'x.db'), [{ name: '001', up: (d) => { d.exec('CREATE TABLE t (v TEXT)'); } }]);
  assert.equal((db.prepare('PRAGMA wal_autocheckpoint').get() as { wal_autocheckpoint: number }).wal_autocheckpoint, 0);
  const ins = db.prepare('INSERT INTO t VALUES (?)');
  for (let i = 0; i < 50; i++) ins.run('y'.repeat(4000));
  assert.equal(await checkpointSoon(db), undefined, 'under the size threshold: left alone');
  const r = await checkpointSoon(db, true);
  assert.ok(r && r.log > 0 && r.checkpointed === r.log && r.busy === 0, `every frame folded back, off the loop: ${JSON.stringify(r)}`);
  ins.run('after'); // the loop keeps writing (the WAL restarts)
  assert.equal((db.prepare('SELECT count(*) AS n FROM t').get() as { n: number }).n, 51);
  db.close();
});

test('one checkpoint per CHECKPOINT_BYTES written, not one per flush for ever after the -wal has once reached that size (OT3-3571)', async () => {
  // SQLite starts the -wal over after a complete checkpoint and never shortens the file (journal_size_limit is 64 MB), so the
  // file's size says how long it once was. Each needless checkpoint costs the event loop a sync: the new WAL header.
  const dir = tmpDataDir();
  const db = openDb(join(dir, 'x.db'), [{ name: '001', up: (d) => { d.exec('CREATE TABLE t (v TEXT)'); } }]);
  const ins = db.prepare('INSERT INTO t VALUES (?)');
  const fill = (): void => { db.exec('BEGIN'); for (let i = 0; i < 1200; i++) ins.run('y'.repeat(4000)); db.exec('COMMIT'); };
  fill();
  const first = await checkpointSoon(db);
  assert.ok(first && first.checkpointed === first.log && first.size > CHECKPOINT_BYTES, `over the size: folded back: ${JSON.stringify(first)}`);
  let again = 0;
  for (let i = 0; i < 5; i++) { ins.run('one small save'); if (await checkpointSoon(db)) again++; }
  assert.equal(again, 0, 'five small saves on the -wal that was started over: left alone');
  fill();
  const next = await checkpointSoon(db);
  assert.ok(next && next.checkpointed === next.log && next.log > 1000, `the next CHECKPOINT_BYTES of writes are folded back: ${JSON.stringify(next)}`);
  assert.equal((db.prepare('SELECT count(*) AS n FROM t').get() as { n: number }).n, 2405);
  db.close();
});

test('the server keeps SQLite\'s lock on a .db whose files it has synced (OT3-3570)', async (t) => {
  // Closing any descriptor of a file drops the process's POSIX locks on it: a .db opened for a sync stays open.
  for (const [how, sync] of [['on the disk worker', (db: DatabaseSync) => syncDbs([db])], ['at the boot', async (db: DatabaseSync) => syncDbsNow([db])]] as const) {
    const file = join(tmpDataDir(), 'x.db');
    const db = openDb(file, [{ name: '001', up: (d) => { d.exec('CREATE TABLE t (v TEXT)'); } }]);
    db.prepare('INSERT INTO t VALUES (?)').run('a');
    const locks = (): number => readFileSync('/proc/locks', 'utf8').split('\n').filter((l) => l.includes(` ${process.pid} `) && l.includes(`:${statSync(file).ino} `)).length;
    if (!existsSync('/proc/locks') || locks() === 0) { db.close(); t.skip('the kernel\'s lock table does not show this file here'); return; }
    await sync(db);
    assert.ok(locks() > 0, `after a sync ${how}`);
    await sync(db);
    assert.ok(locks() > 0, `after a second sync ${how}`);
    db.close();
  }
});

test('commitWithIntent no longer switches the connection to synchronous FULL', () => {
  const dir = tmpDataDir();
  const c = new CellStore(dir);
  const db = (c as unknown as { db: DatabaseSync }).db;
  const saw: string[] = [];
  const exec = db.exec.bind(db);
  db.exec = (sql: string) => { if (/synchronous/i.test(sql)) saw.push(sql); return exec(sql); };
  c.commitWithIntent([], 'test', '[]');
  assert.deepEqual(saw, [], 'no PRAGMA synchronous around the intent commit');
  void c.close();
});
