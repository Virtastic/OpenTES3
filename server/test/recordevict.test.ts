// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-377: unreferenced custom records are evicted near the ceiling; referenced and the newest stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { RecordStore, type CustomRecord } from '../src/persist/recordstore';
import { evictUnreferenced, namedInDbs, pickEvictable, scanFiles } from '../src/core/recordevict';
import { WorldM7 } from '../src/core/m7';
import { startServer } from '../src/server';
import { onLog } from '../src/log';
import { TestClient, tmpDataDir } from './helpers';

test('pickEvictable: oldest unreferenced first, the newest are protected, stops at the target', () => {
  const all = Array.from({ length: 10 }, (_, i) => ({ recordNetId: `mp_misc_${i + 1}`, kind: 'misc' as const, data: {} }));
  const ref = new Set(['mp_misc_1', 'mp_misc_3']);
  assert.deepEqual(pickEvictable(all, ref, 6, 2), ['mp_misc_2', 'mp_misc_4', 'mp_misc_5', 'mp_misc_6']);
  assert.deepEqual(pickEvictable(all, ref, 9, 0), ['mp_misc_2'], 'only as many as needed');
  assert.deepEqual(pickEvictable(all, ref, 20, 0), [], 'under the target: nothing');
  assert.deepEqual(pickEvictable(all, new Set(), 0, 9), ['mp_misc_1'], 'the protected tail stays whatever the target');
});

test('evictUnreferenced removes what no stored row names, keeps what a character, a cell or a trade holds', async () => {
  const dir = tmpDataDir();
  const store = new RecordStore(dir);
  const ids: string[] = [];
  for (let i = 0; i < 8; i++) ids.push((await store.create('potion', { name: `p${i}`, value: i }, i < 4 ? 'alice' : 'bob')).recordNetId);
  // players.db: a character holds ids[0]; world.db: a cell holds ids[1] in a container; trades.db: ids[2].
  const put = (file: string, table: string, col: string, text: string) => {
    const db = new DatabaseSync(file);
    db.exec(`CREATE TABLE IF NOT EXISTS ${table} (k INTEGER PRIMARY KEY, ${col} TEXT)`);
    db.prepare(`INSERT INTO ${table} (${col}) VALUES (?)`).run(text);
    db.close();
  };
  put(join(dir, 'players.db'), 'players', 'doc', JSON.stringify({ inventory: [{ id: ids[0], n: 1 }] }));
  const { mkdirSync } = await import('node:fs');
  mkdirSync(join(dir, 'world'), { recursive: true });
  put(join(dir, 'world', 'world.db'), 'cells', 'doc', JSON.stringify({ containers: { 'c:1:0': { items: [{ id: ids[1], n: 2 }] } } }));
  put(join(dir, 'trades.db'), 'trades', 'doc', `{"gave":"${ids[2]}"}`);

  assert.deepEqual([...(await namedInDbs([join(dir, 'players.db'), join(dir, 'missing.db')]))!], [ids[0]]);

  const files = scanFiles(dir, dir);
  const r = await evictUnreferenced(store, { target: 3, protectNewest: 2, files });
  assert.equal(r.ok, true);
  // 8 records, target 3: 5 must go, but only ids[3], ids[4], ids[5] are unreferenced and outside the newest 2.
  assert.equal(r.evicted, 3);
  assert.deepEqual(store.all().map((x) => x.recordNetId), [ids[0], ids[1], ids[2], ids[6], ids[7]]);
  assert.ok(!store.all().some((x) => x.recordNetId === ids[3]), 'gone'); // not get(): finding 2767 brings back what is named
  assert.equal(store.countBy('alice'), 3, 'the quota counts follow');
  assert.equal(store.countBy('bob'), 2);
  assert.equal(store.findByContent('potion', JSON.stringify({ name: 'p3', value: 3 })), undefined, 'a re-brew mints a fresh record');
  const fresh = await store.create('potion', { name: 'p3', value: 3 }, 'alice');
  assert.ok(Number(fresh.recordNetId.split('_').pop()) > 8, 'ids are never reused');
  await store.flush();
  // An unreadable store means nothing is evicted.
  const bad = join(dir, 'bad.db');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(bad, 'not a database at all, just text long enough to be read as a bad header........');
  const none = await evictUnreferenced(store, { target: 0, protectNewest: 0, files: [bad] });
  assert.deepEqual([none.ok, none.evicted], [false, 0]);
});

/** Three databases with something to read in them, and a store of ten brews of ann's, oldest first. */
async function busy(): Promise<{ store: RecordStore; ids: string[]; files: string[]; put(file: number, text: string): void; clear(file: number, text: string): void }> {
  const dir = tmpDataDir(), store = new RecordStore(dir), ids: string[] = [];
  for (let i = 0; i < 10; i++) ids.push((await store.create('potion', { value: i }, 'ann')).recordNetId);
  const files = ['a.db', 'b.db', 'c.db'].map((f) => join(dir, f));
  const dbs = files.map((f) => {
    const db = new DatabaseSync(f);
    db.exec('PRAGMA journal_mode = WAL; CREATE TABLE t (k INTEGER PRIMARY KEY, doc TEXT)');
    db.exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 800) INSERT INTO t (doc) SELECT printf('mp_misc_9%05d ', i) || printf('%.*c', 30000, 'x') FROM n");
    return db;
  });
  return { store, ids, files, put: (f, x) => { dbs[f]!.prepare('INSERT INTO t (doc) VALUES (?)').run(x); }, clear: (f, x) => { dbs[f]!.prepare('DELETE FROM t WHERE doc = ?').run(x); } };
}

test('finding 2811: the game goes on while the databases are read', async () => {
  const w = await busy();
  w.put(0, w.ids[0]!);
  let flushed = false, turns = 0;
  const beat = setInterval(() => { if (flushed) turns++; }, 1);
  const r = await evictUnreferenced(w.store, { target: 0, protectNewest: 0, files: w.files, flush: async () => { flushed = true; } });
  clearInterval(beat);
  assert.deepEqual([r.ok, r.evicted], [true, 9]);
  assert.ok(turns >= 3, `${turns} turns of the event loop between the flush and the end`);
});

test('finding 2811: what is carried from one database to another, asked for or made while they are read stays', async () => {
  const w = await busy(), [inC, asked, brewed, unused] = [w.ids[0]!, w.ids[1]!, w.ids[2]!, w.ids[3]!];
  w.put(2, inC);
  let made: Promise<CustomRecord> | undefined;
  const r = await evictUnreferenced(w.store, { target: 0, protectNewest: 0, files: w.files, flush: async () => {
    // The first turn after the reading thread has its view: the last database is not read yet, the first one is or will be.
    setImmediate(() => {
      w.put(0, inC); w.clear(2, inC); // and gone from where it was
      assert.ok(w.store.get(asked));
      assert.equal(w.store.findByContent('potion', JSON.stringify({ value: 2 }), 'ann')!.recordNetId, brewed);
      made = w.store.create('potion', { value: 77 }, 'ann');
    });
  } });
  const last = (await made!).recordNetId;
  assert.equal(r.ok, true);
  assert.deepEqual(w.store.all().map((x) => x.recordNetId), [inC, asked, brewed, last]);
  assert.ok(!w.store.all().some((x) => x.recordNetId === unused));
  // The next clean-up knows nothing of what was only asked for during this one.
  const again = await evictUnreferenced(w.store, { target: 0, protectNewest: 0, files: w.files });
  assert.deepEqual([again.evicted, w.store.all().map((x) => x.recordNetId)], [3, [inC]]);
});

test('finding 2811: what is asked for after the choice, while the rows are being deleted, is stored again', async () => {
  const w = await busy(), remove = w.store.remove.bind(w.store);
  w.store.remove = (ids) => { const p = remove(ids); assert.ok(w.store.get(w.ids[4]!)); return p; };
  const r = await evictUnreferenced(w.store, { target: 0, protectNewest: 0, files: w.files });
  assert.deepEqual([r.ok, r.evicted, w.store.all().map((x) => x.recordNetId)], [true, 9, [w.ids[4]]]);
});

test('finding 2811: the server stops: the reading ends, nothing is cleared, and nothing holds the databases any more', async () => {
  const w = await busy(), stop = new AbortController();
  for (let i = 0; i < 3; i++) w.put(i, w.ids[i]!); // something for each checkpoint to fold back
  const r = await evictUnreferenced(w.store, { target: 0, protectNewest: 0, files: w.files, stop: stop.signal,
    flush: async () => { setImmediate(() => stop.abort()); } }); // the first turn after the thread has its view
  assert.deepEqual([r.ok, r.evicted, w.store.count()], [false, 0, 10]);
  for (const f of w.files) {
    const db = new DatabaseSync(f);
    assert.equal((db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as { busy: number }).busy, 0, f); // no busy_timeout: a reader would show at once
    db.close();
  }
});

test('finding 2811: the world stops in the middle of a clean-up: it ends first, who waited is answered, and none begins after it', async () => {
  const store = new RecordStore(tmpDataDir()), said: string[] = [];
  await store.ready();
  for (let i = 0; i < 1000; i++) await store.create('potion', { value: i }, 'full');
  const p = { id: 1, accountKey: 'full', name: 'full', charId: 'full', system: true, peer: { sendEvent: (name: string) => { said.push(name); } } };
  let asked = 0, ended = false;
  const m7 = new WorldM7({
    cells: { worldM7: () => ({ time: {}, weather: {}, resets: {} }), saveShared: () => {} }, records: store, roster: { get: () => p, inWorld: () => [] },
    evictRecords: (_t: number, _a: unknown, _k: unknown, stop: AbortSignal) => { asked++; return new Promise((r) => { stop.addEventListener('abort', () => { ended = true; r({ evicted: 0, ok: false }); }); }); },
  } as never);
  const brew = (n: number): void => {
    (m7 as unknown as { recordCreate(p: unknown, b: unknown): void }).recordCreate(p, new Map<string, unknown>([['tempId', n], ['kind', 'potion'], ['data', new Map([['value', 1500 + n]])]]));
  };
  brew(1);
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual([asked, ended, said], [1, false, []]);
  await m7.stop();
  assert.deepEqual([asked, ended, said], [1, true, ['RecordCreateRefused']]);
  (m7 as unknown as { accountEvictAt: Map<string, number> }).accountEvictAt.clear();
  brew(2);
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.equal(asked, 1);
});

test('finding 2811: the real server closes in the middle of a clean-up over large databases well under five seconds', async (t) => {
  const dataDir = tmpDataDir(), fill = new RecordStore(dataDir);
  await fill.ready();
  for (let i = 0; i < 1000; i++) await fill.create('potion', { value: i }, 'brewer');
  await fill.close();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } as never });
  let closed = false;
  t.after(async () => { if (!closed) await server.close(); });
  const big = new DatabaseSync(join(dataDir, 'world', 'world.db')); // 120 MB, and twelve million names in it: seconds of reading
  big.exec("PRAGMA busy_timeout = 5000; CREATE TABLE big (k INTEGER PRIMARY KEY, doc TEXT); WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 4000) INSERT INTO big (doc) SELECT replace(printf('%.*c', 3000, 'x'), 'x', 'mp_misc_9 ') FROM n");
  big.close();
  const why: string[] = [];
  t.after(onLog((e) => { if (e.event === 'records.evict_scan_failed') why.push(String((e as unknown as { error?: unknown }).error)); }));
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Brewer');
  const begun = new Promise<void>((r) => { // the clean-up starts by noting what is asked for
    const note = RecordStore.prototype.noteNamed;
    RecordStore.prototype.noteNamed = function (this: RecordStore) { RecordStore.prototype.noteNamed = note; r(); return note.call(this); };
    t.after(() => { RecordStore.prototype.noteNamed = note; });
  });
  c.sendEvent('RecordCreate', { tempId: 7, kind: 'potion', data: { name: 'the thousand and first' } } as never);
  await begun;
  const t0 = Date.now();
  await server.close(); closed = true;
  assert.ok(Date.now() - t0 < 5_000, `${Date.now() - t0} ms`);
  assert.deepEqual(why, ['the server stops']);
});

test('finding 2811: a flush that fails, and nothing is cleared', async () => {
  const w = await busy();
  const r = await evictUnreferenced(w.store, { target: 0, protectNewest: 0, files: w.files, flush: async () => { throw new Error('disk is full'); } });
  assert.deepEqual([r.ok, r.evicted, w.store.count()], [false, 0, 10]);
});

test('finding 2811: a clean-up is asked for in good time and holds nobody else up; the one at the limit waits, and not for ever', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = new RecordStore(tmpDataDir()), mine: string[] = [];
  await store.ready();
  for (let i = 0; i < 1000; i++) mine.push((await store.create('potion', { value: i }, 'full')).recordNetId);
  for (let i = 0; i < 950; i++) await store.create('potion', { value: i, weight: 1 }, 'nearly');
  const asked: string[] = [], said: string[] = [];
  let done = (): void => {};
  const page = (id: number, accountKey: string) => ({ id, accountKey, name: accountKey, charId: accountKey, system: true,
    peer: { sendEvent: (name: string, v: { tempId: number }) => { said.push(`${accountKey} ${v.tempId} ${name}`); } } });
  const pages = [page(1, 'full'), page(2, 'nearly'), page(3, 'other')];
  const m7 = new WorldM7({
    cells: { worldM7: () => ({ time: {}, weather: {}, resets: {} }), saveShared: () => {} }, records: store,
    roster: { get: (id: number) => pages[id - 1], inWorld: () => [] },
    evictRecords: (_target: number, account?: { key: string }) => { asked.push(account!.key); return new Promise((r) => { done = () => r({ evicted: 0, ok: true }); }); },
  } as never);
  const brew = (who: number, tempId: number): void => {
    (m7 as unknown as { recordCreate(p: unknown, b: unknown): void }).recordCreate(pages[who - 1], new Map<string, unknown>([['tempId', tempId], ['kind', 'potion'], ['data', new Map([['value', 1500 + tempId]])]]));
  };
  const turns = async (): Promise<void> => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  // Nearly full: the clean-up is asked for, and the brew is stored at once.
  brew(2, 1); await turns();
  assert.deepEqual([asked.splice(0), said.splice(0)], [['nearly'], ['nearly 1 RecordCreateAck']]);
  done(); await turns();
  // Full: two brews wait for one clean-up, and somebody else's goes past them.
  brew(1, 2); brew(1, 3); brew(3, 4); await turns();
  assert.deepEqual([asked.splice(0), said.splice(0)], [['full'], ['other 4 RecordCreateAck']]);
  await store.remove(mine.slice(0, 200)); done(); await turns();
  assert.deepEqual(said.splice(0), ['full 2 RecordCreateAck', 'full 3 RecordCreateAck']);
  // Full again, and the reading takes too long: refused while the page still listens.
  for (let i = store.countBy('full'); i < 1000; i++) await store.create('potion', { value: i, weight: 2 }, 'full');
  (m7 as unknown as { accountEvictAt: Map<string, number> }).accountEvictAt.clear();
  brew(1, 5); await turns();
  assert.deepEqual([asked.splice(0), said.splice(0)], [['full'], []]);
  t.mock.timers.tick(8_000); await turns();
  assert.deepEqual(said.splice(0), ['full 5 RecordCreateRefused']);
  done();
});

test('finding 2811: while characters cannot be saved, the real server clears nothing', async (t) => {
  const dataDir = tmpDataDir(), fill = new RecordStore(dataDir), ids: string[] = [];
  await fill.ready();
  for (let i = 0; i < 1000; i++) ids.push((await fill.create('potion', { value: i }, 'brewer')).recordNetId);
  await fill.close();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } as never });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Brewer');
  const db = new DatabaseSync(join(dataDir, 'players.db'));
  db.exec("PRAGMA busy_timeout = 5000; CREATE TRIGGER no_room BEFORE INSERT ON players BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END;");
  try {
    // The oldest brew is in the pack now, and only the server's memory knows it.
    c.sendEvent('PlayerInventory', { items: [{ id: ids[0]!, n: 1 }, { id: 'gold_001', n: 3 }] });
    c.sendEvent('RecordCreate', { tempId: 7, kind: 'potion', data: { name: 'the thousand and first' } } as never);
    const answer = (e: { name: string }): boolean => /^RecordCreate(Ack|Refused)$/.test(e.name);
    await c.waitUntil(() => c.inbox.events.some(answer), 'an answer');
    assert.equal(c.inbox.events.find(answer)!.name, 'RecordCreateRefused');
  } finally { db.exec('DROP TRIGGER no_room'); db.close(); }
  const records = new DatabaseSync(join(dataDir, 'world', 'records.db'), { readOnly: true });
  assert.equal((records.prepare('SELECT COUNT(*) AS n FROM records').get() as { n: number }).n, 1000);
  records.close();
});
