// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1087: with the browser's storage full, deleting old saves in the game did not make room. A flush
// is one transaction: the new save did not fit, so the browser took back the whole of it, the deletes too,
// and every later flush failed the same way until the tab was closed, with all it had saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const opts = html ? {} : { skip: 'play/ is not part of the server image' };
const ROOT = '/omwsp/mw', SAVE = (n: string): string => `${ROOT}/saves/a/${n}.omwsave`, CFG = `${ROOT}/config/openmw/settings.cfg`;
type Entry = { timestamp: Date; size: number };
type Set_ = { type: 'local' | 'remote'; db?: unknown; entries: Record<string, { timestamp: Date }> };
type Cb = (err: unknown, v?: unknown) => void;
const closing = (): Error => Object.assign(new Error("Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing."), { name: 'InvalidStateError' });
const quota = (): Error => Object.assign(new Error('the quota has been exceeded'), { name: 'QuotaExceededError' });

/** The page's code over Emscripten's IDBFS.reconcile: one transaction, taken back as a whole when it does not fit. */
function world(disk: Map<string, Entry>, capacity: number, give?: (bytes: number) => Promise<number>) {
  const mem = new Map<string, Entry>([...disk]), dead = new Set<unknown>(), box = { capacity, throwAt: [] as number[], writes: 0, refuse: false }, asked: number[] = [];
  const used = (m: Map<string, Entry>): number => [...m.values()].reduce((n, e) => n + e.size, 0);
  const mount = { mountpoint: ROOT };
  const IDBFS = {
    dbs: {} as Record<string, unknown>, // a connection is kept until the page lets it go, also a dead one
    getRemoteSet: (_m: unknown, cb: Cb): void => { const db = (IDBFS.dbs[ROOT] ??= {}); setTimeout(() => cb(null, { type: 'remote', db, entries: Object.fromEntries([...disk].map(([k, e]) => [k, { timestamp: e.timestamp }])) }), 1); },
    loadRemoteEntry: (_s: unknown, path: string, cb: Cb): void => cb(null, disk.get(path)),
    storeLocalEntry: (path: string, e: Entry, cb: Cb): void => { mem.set(path, e); cb(null); },
    reconcile(src: Set_, dst: Set_, cb: Cb): void {
      const db = dst.type === 'local' ? src.db : dst.db;
      assert.ok(db && db === IDBFS.dbs[ROOT], 'a flush names its database');
      const create = Object.keys(src.entries).filter((k) => src.entries[k]!.timestamp.getTime() !== dst.entries[k]?.timestamp.getTime());
      const remove = Object.keys(dst.entries).filter((k) => !src.entries[k]);
      if (!create.length && !remove.length) return cb(null);
      if (box.throwAt.includes(++box.writes)) dead.add(db);
      if (dead.has(db)) throw closing(); // db.transaction, outside every callback
      setTimeout(() => {
        const next = new Map(disk);
        for (const k of create) next.set(k, mem.get(k)!);
        for (const k of remove) next.delete(k);
        if (create.length && used(next) > box.capacity) return cb(quota());
        disk.clear(); for (const [k, e] of next) disk.set(k, e);
        cb(null);
      }, 1);
    },
  };
  const FS = {
    filesystems: { IDBFS }, stat: (p: string) => ({ size: mem.get(p)?.size ?? 0 }),
    analyzePath: (p: string) => ({ exists: mem.has(p) }),
    syncfs(populate: boolean, cb: Cb): void {
      if (box.refuse) throw new Error('no store');
      const local: Set_ = { type: 'local', entries: Object.fromEntries([...mem].map(([k, e]) => [k, { timestamp: e.timestamp }])) };
      IDBFS.getRemoteSet(mount, (err, remote) => { if (err) cb(err); else IDBFS.reconcile(...((populate ? [remote, local] : [local, remote]) as [Set_, Set_]), cb); });
    },
  };
  const cut = (n: string): string => new RegExp(`/\\*${n}\\*/([\\s\\S]*?)/\\*END ${n}\\*/`).exec(html)![1]!;
  const told: unknown[] = [];
  const win = { __omwSyncFailed: (e: unknown) => told.push(e), StreamFS: give && { giveRoom: (n: number) => { asked.push(n); return give(n).then((v) => { box.capacity += v; return v; }); } } } as never as
    { __omwSyncfs(): void; __omwSyncIdle(ms: number): Promise<boolean> };
  new Function('window', 'FS', 'append', cut('SYNCFS'))(win, FS, () => {});
  const load = new Promise((res) => { new Function('window', 'FS', 'append', 'root', 'done', `${cut('STOREGUARD')}\n__loadUserStore(root, done);`)(win, FS, () => {}, ROOT, res); });
  const flush = async (): Promise<void> => { win.__omwSyncfs(); assert.equal(await win.__omwSyncIdle(5000), true); };
  return { mem, load, flush, told, asked, box };
}
let t = 1000;
const file = (size: number): Entry => ({ timestamp: new Date(++t), size });
const names = (m: Map<string, Entry>): string[] => [...m.keys()].map((k) => k.slice(k.lastIndexOf('/') + 1).replace('.omwsave', '')).sort();

test('1087: a save that does not fit takes neither the deletes nor the settings with it', opts, async () => {
  const disk = new Map([[SAVE('1'), file(40)], [SAVE('2'), file(40)], [CFG, file(1)]]);
  const w = world(disk, 100);
  await w.load;
  w.mem.set(SAVE('3'), file(40));
  w.mem.set(CFG, file(2));
  await w.flush();
  assert.deepEqual(names(disk), ['1', '2', 'settings.cfg'], 'the new save does not fit');
  assert.equal(disk.get(CFG)!.size, 2, 'the settings are stored');
  assert.equal((w.told.at(-1) as Error).name, 'QuotaExceededError', 'and the player is told about the save');
  w.mem.delete(SAVE('1')); // the player makes room, as the page asked
  await w.flush();
  assert.deepEqual(names(disk), ['2', '3', 'settings.cfg']);
  assert.equal(w.told.at(-1), null);
});

test('1087: with room for one of two, the newest save is the one that is kept', opts, async () => {
  const disk = new Map([[SAVE('1'), file(40)]]);
  const w = world(disk, 90);
  await w.load;
  w.mem.set(SAVE('b-older'), file(40));
  w.mem.set(SAVE('a-newer'), file(40));
  await w.flush();
  assert.deepEqual(names(disk), ['1', 'a-newer']);
});

test('1087: the game files kept for the next visit make room for a save', opts, async () => {
  const disk = new Map([[SAVE('1'), file(40)]]);
  const w = world(disk, 50, async (n) => n);
  await w.load;
  w.mem.set(SAVE('2'), file(40));
  await w.flush();
  assert.deepEqual(names(disk), ['1', '2']);
  assert.equal(w.asked.length, 1);
  assert.ok(w.asked[0]! >= 40, 'at least what the save needs');
  assert.deepEqual(w.told.filter(Boolean), [], 'nothing to tell');
});

test('1087: nothing left to give: the player is told, and the page does not ask for ever', opts, async () => {
  const disk = new Map([[SAVE('1'), file(40)]]);
  const w = world(disk, 50, async () => 0);
  await w.load;
  w.mem.set(SAVE('2'), file(40));
  await w.flush();
  assert.deepEqual([names(disk), w.asked.length], [['1'], 1]);
  assert.equal((w.told.at(-1) as Error).name, 'QuotaExceededError');
});

// Finding 2920 (OT3-3834), live on 26 December: the browser closed the store while a flush was about to write.
for (const [what, size, at] of [['the first write', 100, [1]], ['the write in parts after a full store', 60, [2]]] as const) {
  test(`2920: ${what} meets a store that is closing: the flush ends, asks again, and the save is stored`, opts, async () => {
    const disk = new Map([[SAVE('1'), file(40)]]), w = world(disk, size);
    await w.load;
    w.mem.set(SAVE('2'), file(40));
    w.box.throwAt = at.map((n) => w.box.writes + n);
    if (size === 60) { w.mem.set(CFG, file(1)); }
    await w.flush();
    assert.ok(names(disk).includes(size === 60 ? 'settings.cfg' : '2'), names(disk).join());
    w.mem.delete(SAVE('1')); // and the flushes after it work too
    w.mem.set(SAVE('3'), file(10));
    await w.flush();
    assert.deepEqual(names(disk), size === 60 ? ['2', '3', 'settings.cfg'] : ['2', '3']);
  });
}

// Its open end: the connection opened anew closes too. It stayed in Emscripten's hands, and no flush after it could store anything.
test('2920: the store closes twice in a row: that flush gives up and says so, the next one stores the save', opts, async () => {
  const disk = new Map([[SAVE('1'), file(40)]]), w = world(disk, 200);
  await w.load;
  w.mem.set(SAVE('2'), file(40));
  w.box.throwAt = [w.box.writes + 1, w.box.writes + 2];
  await w.flush();
  assert.deepEqual(names(disk), ['1']);
  assert.equal((w.told.at(-1) as Error).name, 'InvalidStateError');
  const writes = w.box.writes;
  await w.flush();
  assert.deepEqual(names(disk), ['1', '2']);
  assert.equal(w.told.at(-1), null);
  assert.ok(w.box.writes <= writes + 1, 'asked once');
});

test('2920: a flush that cannot even begin does not keep the ones after it from running', opts, async () => {
  const disk = new Map([[SAVE('1'), file(40)]]), w = world(disk, 200);
  await w.load;
  w.mem.set(SAVE('2'), file(40));
  w.box.refuse = true;
  await w.flush();
  assert.deepEqual(names(disk), ['1']);
  w.box.refuse = false;
  await w.flush();
  assert.deepEqual(names(disk), ['1', '2']);
});
