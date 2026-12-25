// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1081: the page's store in memory is written back over IndexedDB, and what memory lacks is
// deleted there. A load that did not bring everything into memory therefore deleted the player's saves:
// one entry the browser could not read, a store that did not open, or a flush while the load still ran.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const have = existsSync(indexUrl);
const opts = have ? {} : { skip: 'play/ is not part of the server image' };
const html = have ? readFileSync(indexUrl, 'utf8') : '';
const ROOT = '/omwsp/mw';
type Entry = { timestamp: number; contents: string };
type Cb = (err: unknown, v?: unknown) => void;
type RemoteSet = { type: 'remote'; entries: Record<string, { timestamp: number }> };

/** Emscripten 6.0.1's FS.syncfs / IDBFS.reconcile over a fake IndexedDB, each request one tick. */
function world(disk: Map<string, Entry>, o: { unreadable?: string[]; openFails?: number } = {}) {
  const mem = new Map<string, Entry>();
  let fails = o.openFails ?? 0;
  const mount = { mountpoint: ROOT };
  const IDBFS = {
    dbs: {} as Record<string, unknown>,
    getRemoteSet(_m: unknown, cb: Cb): void {
      setTimeout(() => {
        if (fails > 0) { fails--; cb(new Error('UnknownError: Internal error opening backing store')); return; }
        cb(null, { type: 'remote', entries: Object.fromEntries([...disk].map(([k, e]) => [k, { timestamp: e.timestamp }])) });
      }, 1);
    },
    loadRemoteEntry(_s: unknown, path: string, cb: Cb): void {
      if ((o.unreadable ?? []).includes(path)) cb(new Error('Failed to read large IndexedDB value')); else cb(null, disk.get(path));
    },
    storeLocalEntry(path: string, e: Entry, cb: Cb): void { mem.set(path, e); cb(null); },
    reconcile(from: RemoteSet | string[], to: RemoteSet | string[], cb: Cb): void {
      const populate = Array.isArray(to), remote = (populate ? from : to) as RemoteSet, local = (populate ? to : from) as string[];
      const src = populate ? Object.keys(remote.entries) : local, dst = populate ? local : Object.keys(remote.entries);
      const stamp = (k: string): boolean => mem.get(k)?.timestamp === remote.entries[k]?.timestamp;
      const create = src.filter((k) => !dst.includes(k) || !stamp(k)).sort(), remove = dst.filter((k) => !src.includes(k));
      let errored = false;
      const done: Cb = (err) => { if (err && !errored) { errored = true; cb(err); } };
      const step = (i: number): void => {
        if (i === create.length) {
          for (const k of remove) { if (populate) mem.delete(k); else disk.delete(k); }
          if (!errored) cb(null);
          return;
        }
        const k = create[i]!;
        if (populate) IDBFS.loadRemoteEntry(null, k, (err, e) => { if (err) return done(err); IDBFS.storeLocalEntry(k, e as Entry, done); });
        else disk.set(k, mem.get(k)!);
        setTimeout(() => step(i + 1), 1);
      };
      setTimeout(() => step(0), 1);
    },
  };
  const FS = {
    filesystems: { IDBFS },
    analyzePath: (p: string) => ({ exists: mem.has(p) }),
    syncfs(populate: boolean, cb: Cb): void {
      const local = [...mem.keys()];
      IDBFS.getRemoteSet(mount, (err, remote) => { if (err) cb(err); else if (populate) IDBFS.reconcile(remote as RemoteSet, local, cb); else IDBFS.reconcile(local, remote as RemoteSet, cb); });
    },
  };
  const cut = (n: string): string => {
    const m = new RegExp(`/\\*${n}\\*/([\\s\\S]*?)/\\*END ${n}\\*/`).exec(html);
    assert.ok(m, `the ${n} block is in play/index.html`);
    return m[1]!;
  };
  const win = {} as { __omwSyncfs(): void; __omwSyncIdle(ms: number): Promise<boolean>; __omwSyncStats: { started: number } };
  new Function('window', 'FS', 'append', cut('SYNCFS'))(win, FS, () => {});
  const load = (): Promise<{ failed: boolean; unread: string[] }> => new Promise((res) => {
    new Function('window', 'FS', 'append', 'root', 'done', `${cut('STOREGUARD')}\n__loadUserStore(root, done);`)(win, FS, () => {}, ROOT, res);
  });
  const flush = async (): Promise<void> => { win.__omwSyncfs(); assert.equal(await win.__omwSyncIdle(5000), true); };
  return { mem, win, load, flush };
}
const save = (n: number): Entry => ({ timestamp: n, contents: `save ${n}` });
const three = (): Map<string, Entry> => new Map([1, 2, 3].map((n) => [`${ROOT}/saves/a/${n}.omwsave`, save(n)]));

test('1081: one save the browser cannot read costs neither the others nor itself', opts, async () => {
  const disk = three();
  const bad = `${ROOT}/saves/a/1.omwsave`;
  const w = world(disk, { unreadable: [bad] });
  const r = await w.load();
  assert.deepEqual([r.failed, r.unread], [false, [bad]]);
  assert.deepEqual([...w.mem.keys()].sort(), [2, 3].map((n) => `${ROOT}/saves/a/${n}.omwsave`), 'the others are in the game');
  await w.flush();
  assert.equal(disk.size, 3, 'and nothing was deleted');
  w.mem.delete(`${ROOT}/saves/a/2.omwsave`);
  await w.flush();
  assert.deepEqual([...disk.keys()].sort(), [bad, `${ROOT}/saves/a/3.omwsave`], 'a save the player deletes still goes');
  w.mem.set(bad, save(9));
  await w.flush();
  assert.equal(disk.get(bad)!.timestamp, 9, 'a new save under the same name replaces the unreadable one');
});

test('1081: a store that did not open at first is read again', opts, async () => {
  const w = world(three(), { openFails: 1 });
  const r = await w.load();
  assert.equal(r.failed, false);
  assert.equal(w.mem.size, 3);
});

test('1081: a store that never opened during the start loses nothing when it opens later', opts, async () => {
  const disk = three();
  const w = world(disk, { openFails: 3 });
  assert.equal((await w.load()).failed, true);
  w.mem.set(`${ROOT}/saves/a/4.omwsave`, save(4));
  await w.flush();
  assert.equal(disk.size, 4, 'the old saves are there and the new one is added');
});

test('1081: a flush while the load runs (tab hidden, the 15 s timer) waits for it', opts, async () => {
  const disk = three();
  const w = world(disk);
  const loading = w.load();
  w.win.__omwSyncfs();
  assert.equal(w.win.__omwSyncStats.started, 0, 'no flush of a half-filled memory');
  await loading;
  await w.flush();
  assert.equal(disk.size, 3);
});

test('1081: the page mounts its store through the guard, and nothing else loads it', opts, () => {
  assert.match(html, /__loadUserStore\(__userRoot, function/);
  assert.equal(html.match(/FS\.syncfs\(true/g)?.length, 1);
});
