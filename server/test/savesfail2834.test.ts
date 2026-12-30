// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2834: SAVES FAIL (the disk is full, a database is locked), somebody leaves or is sent away, and comes back. What is theirs is
// kept in memory until it is written, and is there again (true before as well: this holds it fast). A world that STOPS meanwhile loses it; a page
// that was still open says again what it was never told is saved.
// Findings 2835 and 2836 (red without their mends): coming back while saves fail, and a character finished while saves fail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join as path } from 'node:path';
import { startServer, type RunningServer } from '../src/server';
import { AccountStore, type Account } from '../src/core/accounts';
import { PlayerStore } from '../src/persist/playerstore';
import { TestClient, MANIFEST, tmpDataDir, readPlayerDoc } from './helpers';
import { fullDisk } from './fulldisk';
import { desk } from './desk';

type Json = Record<string, unknown>;
const boot = (dataDir: string): Promise<RunningServer> => startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });

async function enter(port: number, auth: (c: TestClient) => void): Promise<{ c: TestClient; w: Json; key: string; told: Json }> {
  const c = await TestClient.connect(port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  auth(c);
  const w = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  // The stages come in a message of their own; the record a page gets does not repeat them (finding 2672).
  const journal = ((await c.waitEvent('JournalSync')).value as Json)['quests'];
  return { c, w, key: w['characterId'] as string, told: { ...(w['playerRecord'] as Json | null), journal } };
}
const oseq = (w: Json): unknown => (w['flags'] as Json)['oseq'];
const has = (doc: unknown, onDisk = true): unknown[] => {
  // What somebody who is here has just picked up stands in `gains` on the disk until they log in again (finding 557); the record a page gets has it in the pack.
  const d = (doc ?? {}) as { journal?: Record<string, number>; inventory?: { id: string; n: number }[]; gains?: { id: string; n: number }[] };
  const n = (id: string): number => [...(d.inventory ?? []), ...(onDisk ? d.gains ?? [] : [])].reduce((sum, i) => sum + (i.id === id ? i.n : 0), 0);
  return [d.journal?.['du_q'], n('gold_001'), n('misc_spoon_01')];
};
const SAVED = [10, 0, 1], DONE = [20, 7, 1];

/** In the world with something saved; then nothing can be saved, and more is done. */
async function untilFull(server: RunningServer, dataDir: string) {
  const a = await enter(server.port, (c) => c.register('Away', 'hunter22'));
  a.c.sendEvent('PlayerInventory', { items: [{ id: 'misc_spoon_01', n: 1 }] });
  a.c.sendEvent('JournalEntry', { questId: 'du_q', index: 10, oseq: 1 });
  await a.c.waitUntil(() => a.c.inbox.json.some((m) => m.t === 'Ack' && m['seq'] === 1), 'saved, and told so');
  await server.flush();
  const room = fullDisk(dataDir);
  const more = (c: TestClient): void => {
    c.sendEvent('JournalEntry', { questId: 'du_q', index: 20, oseq: 2 });
    c.sendEvent('PlayerItemAcquired', { id: 'gold_001', n: 7, oseq: 3 });
  };
  more(a.c);
  await a.c.waitUntil(() => server.roster.activeForChar(a.key)?.oseqApplied === 3, 'the server has heard it');
  await server.flush(); // tries, and cannot
  assert.ok(!a.c.inbox.json.some((m) => m.t === 'Ack' && (m['seq'] as number) > 1), 'the page is not told that it is saved');
  return { ...a, room, more };
}

test('2834, 2835: nothing can be saved, somebody leaves, comes back meanwhile and again after it works: all is there', async (t) => {
  const dataDir = tmpDataDir(t), server = await boot(dataDir);
  t.after(() => server.close());
  const a = await untilFull(server, dataDir);
  a.c.close(); await a.c.closed;
  await server.flush();
  assert.deepEqual(has(readPlayerDoc(dataDir, a.key)), SAVED, 'the disk has the old state only');
  const lost = async (): Promise<{ characters: number }> =>
    (await (await fetch(`http://127.0.0.1:${server.port}/status`)).json() as { unsaved: { characters: number; places: number } }).unsaved;
  assert.equal((await lost()).characters, 1, 'OT3-3767: whoever wants to stop the world can ask');
  // 2835: the line is back, the disk still full. The way back in was spent and the join refused, for the date of the last game, or (this
  // character has no such mark yet, and a journal) for the mark that its creation is over.
  const b = await enter(server.port, (c) => c.sendJson({ t: 'SessionResume', token: a.w['sessionToken'] as string }));
  assert.equal(b.key, a.key);
  assert.deepEqual([oseq(b.w), has(b.told, false)], [3, DONE], 'read from what is kept, not from the old row');
  b.c.close(); await b.c.closed;
  a.room();
  await server.flush(); // the sweep, 45 s at most
  assert.deepEqual(has(readPlayerDoc(dataDir, a.key)), DONE, 'written although they are not here');
  assert.deepEqual(await lost(), { characters: 0, places: 0 });
  const d = await enter(server.port, (c) => c.login('Away', 'hunter22'));
  assert.equal(oseq(d.w), 3);
  d.c.close(); await d.c.closed;
  // (A login sends no record to a character without a face, a resume does.)
  const e = await enter(server.port, (c) => c.sendJson({ t: 'SessionResume', token: d.w['sessionToken'] as string }));
  assert.deepEqual([oseq(e.w), has(e.told, false)], [3, DONE], 'in the pack, once');
  e.c.close(); await e.c.closed;
});

test('2834: the world stops while nothing can be saved: that is gone, and an open page says again what it was never told is saved', async (t) => {
  const dataDir = tmpDataDir(t);
  const first = await boot(dataDir);
  const a = await untilFull(first, dataDir);
  await first.close(); // even the careful way
  a.room();
  assert.deepEqual(has(readPlayerDoc(dataDir, a.key)), SAVED, 'so: never a restart while saves fail');
  const second = await boot(dataDir);
  t.after(() => second.close());
  const b = await enter(second.port, (c) => c.login('Away', 'hunter22'));
  assert.equal(oseq(b.w), 1, 'the page sees that 2 and 3 are not kept');
  a.more(b.c);
  await b.c.waitUntil(() => b.c.inbox.json.some((m) => m.t === 'Ack' && m['seq'] === 3), 'saved now');
  assert.deepEqual(has(readPlayerDoc(dataDir, a.key)), DONE);
  b.c.close(); await b.c.closed;
});

test('2836: a character finished while nothing can be saved is on the account at once, keeps its record at a new login, and is written afterwards', async (t) => {
  const dataDir = tmpDataDir(t), server = await boot(dataDir), id = 'c' + 'ab'.repeat(12);
  t.after(() => server.close());
  const a = await enter(server.port, (c) => c.register('Newbie', 'hunter22', { characterId: id }));
  const onDisk = (): string[] => {
    const db = new DatabaseSync(path(dataDir, 'accounts.db'));
    try {
      const row = db.prepare("SELECT doc FROM accounts WHERE key = 'newbie'").get() as { doc: string };
      return ((JSON.parse(row.doc) as { characters?: { id: string }[] }).characters ?? []).map((c) => c.id);
    } finally { db.close(); }
  };
  assert.deepEqual(onDisk(), [], 'still in creation');
  const room = fullDisk(dataDir);
  a.c.sendEvent('ChargenComplete', {});
  await a.c.waitUntil(() => server.roster.activeForChar(id)?.inChargen === false, 'creation is over');
  a.c.sendEvent('PlayerInventory', { items: [{ id: 'misc_spoon_01', n: 1 }] });
  a.c.sendEvent('JournalEntry', { questId: 'du_q', index: 10, oseq: 1 });
  await a.c.waitUntil(() => server.roster.activeForChar(id)?.oseqApplied === 1, 'the server has heard it');
  await server.flush(); // the slot's first write is through, and it failed
  a.c.close(); await a.c.closed;
  await server.flush();
  room();
  assert.deepEqual(onDisk(), [], 'nothing of it is written yet');
  // F5 now: without the owed place this id was a new game, and the record of the finished character was begun anew.
  const b = await enter(server.port, (c) => c.login('Newbie', 'hunter22', { characterId: id }));
  assert.ok((b.w['characters'] as { id: string }[]).some((c) => c.id === id), 'the page is shown it');
  assert.equal(server.roster.activeForChar(id)?.inChargen, false);
  b.c.close(); await b.c.closed;
  await server.flush(); // accounts: every 30 s
  assert.deepEqual(onDisk(), [id]);
  assert.deepEqual(has(readPlayerDoc(dataDir, id)), SAVED);
});

test('2836: a finished character without a place that is deleted before it is written stays deleted', async (t) => {
  const dir = tmpDataDir(t), store = new AccountStore(dir), id = 'c' + 'cd'.repeat(12);
  t.after(() => store.close());
  const account = await store.register('Newbie', 'hunter22') as Account;
  const room = fullDisk(dir);
  assert.equal(store.adoptCharacter(account, id, 'Nerevar'), 'later');
  room();
  assert.equal((await store.get('Newbie'))?.characters?.some((c) => c.id === id), true);
  assert.equal(store.deleteCharacter(account, id), true);
  await store.flush();
  assert.deepEqual((await store.get('Newbie'))?.characters, []);
});

test('OT3-3767: the restart button is refused while something cannot be saved, says how much, and works when it is said', async (t) => {
  const d = await desk(t), c = await d.join('Alice');
  await d.world.flush();
  const room = fullDisk(d.sharedDir);
  t.after(room);
  c.sendEvent('PlayerInventory', { items: [{ id: 'misc_spoon_01', n: 1 }] });
  await c.waitUntil(() => d.world.roster.inWorld().some((p) => p.accountKey === 'alice'), 'here');
  for (let i = 0; i < 100 && !(d.worlds.unsaved().characters > 0); i++) { await new Promise((r) => setTimeout(r, 50)); await d.world.flush(); await d.poll(); }
  const no = await d.press('/restart', {});
  assert.deepEqual([no.status, /^1 character\b/.test(String(no.body['unsaved']))], [409, true], JSON.stringify(no.body));
  assert.equal((await d.press('/restart?force=1', {})).status, 200);
  room();
  await d.world.flush(); await d.poll();
  assert.equal((await d.press('/restart', {})).status, 200, 'all is written');
  c.close(); await c.closed;
});

test('2834: a locked database: who has left is kept, read from memory, and written once it is free', async (t) => {
  const dir = tmpDataDir(t), players = new PlayerStore(dir);
  t.after(() => players.close());
  players.database.exec('PRAGMA busy_timeout = 50'); // 5 s on the server
  players.update('c1', (d) => { d.journal = { du_q: 10 }; }, 'now');
  const other = new DatabaseSync(path(dir, 'players.db'));
  other.exec('BEGIN IMMEDIATE');
  players.update('c1', (d) => { d.journal = { du_q: 20 }; }, 'now');
  await players.releaseCached('c1');
  assert.deepEqual((await players.get('c1'))?.journal, { du_q: 20 }, 'not the old row');
  other.exec('ROLLBACK'); other.close();
  await players.flushAll();
  assert.deepEqual(readPlayerDoc(dir, 'c1')?.['journal'], { du_q: 20 });
});
