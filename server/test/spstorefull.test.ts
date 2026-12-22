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
const quota = (): Error => Object.assign(new Error('the quota has been exceeded'), { name: 'QuotaExceededError' });

/** The page's code over Emscripten's IDBFS.reconcile: one transaction, taken back as a whole when it does not fit. */
function world(disk: Map<string, Entry>, capacity: number, give?: (bytes: number) => Promise<number>) {
  const mem = new Map<string, Entry>([...disk]), db = {}, box = { capacity }, asked: number[] = [];
  const used = (m: Map<string, Entry>): number => [...m.values()].reduce((n, e) => n + e.size, 0);
  const mount = { mountpoint: ROOT };
  const IDBFS = {
    dbs: {} as Record<string, unknown>,
    getRemoteSet: (_m: unknown, cb: Cb): void => { setTimeout(() => cb(null, { type: 'remote', db, entries: Object.fromEntries([...disk].map(([k, e]) => [k, { timestamp: e.timestamp }])) }), 1); },
    loadRemoteEntry: (_s: unknown, path: string, cb: Cb): void => cb(null, disk.get(path)),
    storeLocalEntry: (path: string, e: Entry, cb: Cb): void => { mem.set(path, e); cb(null); },
    reconcile(src: Set_, dst: Set_, cb: Cb): void {
      assert.ok(dst.type === 'local' || dst.db === db, 'a flush names its database');
      const create = Object.keys(src.entries).filter((k) => src.entries[k]!.timestamp.getTime() !== dst.entries[k]?.timestamp.getTime());
      const remove = Object.keys(dst.entries).filter((k) => !src.entries[k]);
      if (!create.length && !remove.length) return cb(null);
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
  return { mem, load, flush, told, asked };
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
