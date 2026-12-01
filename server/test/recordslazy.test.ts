// OT3-81: dedupe is a hash lookup, every account has a share of the store, and the ref scanner that
// drives lazy delivery finds ids in values, keys and nested bodies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { RecordStore } from '../src/persist/recordstore';
import { recordRefsIn } from '../src/core/m7';
import { TestClient, tmpDataDir } from './helpers';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

test('record store: content index, per-account counts, ref scanning', async () => {
  const store = new RecordStore(tmpDataDir());
  await store.ready();
  const a = await store.create('potion', { name: 'brew' } as never, 'ann');
  await store.create('spell', { name: 'bolt' } as never, 'ann');
  await store.create('potion', { name: 'other' } as never, 'bob');
  assert.equal(store.findByContent('potion', JSON.stringify({ name: 'brew' }))?.recordNetId, a.recordNetId);
  assert.equal(store.findByContent('spell', JSON.stringify({ name: 'brew' })), undefined, 'kind is part of the key');
  assert.equal(store.countBy('ann'), 2);
  assert.equal(store.countBy('bob'), 1);
  assert.equal(store.countBy('nobody'), 0);
  assert.deepEqual(store.authoredBy('bob').map((r) => r.recordNetId), ['mp_potion_3']);
  assert.deepEqual(recordRefsIn({ inv: { mp_potion_3: 2 }, eq: [{ id: 'mp_spell_2' }], text: 'plain', n: 4 }).sort(),
    ['mp_potion_3', 'mp_spell_2']);
  assert.deepEqual(recordRefsIn({ a: 'mp_nothing_9', b: 'xmp_' }), []);
  await store.close();
});

// OT3-1063 finding 041: the records must be HELD somewhere for the quota to stand: an account at its
// quota first frees its own records nothing references (the test below).
function holdAll(dataDir: string, ids: string[]): void {
  const db = new DatabaseSync(join(dataDir, 'trades.db'));
  db.exec('CREATE TABLE IF NOT EXISTS held (k INTEGER PRIMARY KEY, doc TEXT)');
  db.prepare('INSERT INTO held (doc) VALUES (?)').run(JSON.stringify(ids));
  db.close();
}

test('a player past the per-account record quota is refused, others are not', async (t) => {
  const dataDir = tmpDataDir();
  const fill = new RecordStore(dataDir);
  await fill.ready();
  const ids: string[] = [];
  for (let i = 0; i < 1000; i++) ids.push((await fill.create('potion', { value: i } as never, 'greedy')).recordNetId);
  await fill.close();
  holdAll(dataDir, ids);
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Greedy');
  c.sendEvent('RecordCreate', { tempId: 5, kind: 'potion', data: { name: 'one more' } });
  assert.deepEqual((await c.waitEvent('RecordCreateRefused')).value, { tempId: 5, reason: 'record quota reached' });
  c.sendEvent('RecordCreate', { tempId: 6, kind: 'potion', data: { value: 7 } }); // identical to one it already has
  assert.equal(((await c.waitEvent('RecordCreateAck')).value as { tempId: number }).tempId, 6);
  const d = await TestClient.connect(server.port);
  await d.joinAsNew('Modest');
  d.sendEvent('RecordCreate', { tempId: 1, kind: 'potion', data: { name: 'fine' } });
  assert.equal(((await d.waitEvent('RecordCreateAck')).value as { tempId: number }).tempId, 1);
  c.close(); d.close();
  await c.closed; await d.closed;
});

test('finding 041: an account at its quota frees its own records nothing holds, and the new one is minted', async (t) => {
  const dataDir = tmpDataDir();
  const fill = new RecordStore(dataDir);
  await fill.ready();
  const ids: string[] = [];
  for (let i = 0; i < 1000; i++) ids.push((await fill.create('potion', { value: i } as never, 'brewer')).recordNetId);
  const other = (await fill.create('potion', { value: -1 } as never, 'someone')).recordNetId;
  await fill.close();
  holdAll(dataDir, ids.slice(0, 100)); // the first hundred are still in a pack or a chest
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  let closed = false;
  t.after(async () => { if (!closed) await server.close(); });
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Brewer');
  c.sendEvent('RecordCreate', { tempId: 5, kind: 'potion', data: { name: 'a thousand and first' } });
  await c.waitUntil(() => c.inbox.events.some((e) => e.name === 'RecordCreateAck' || e.name === 'RecordCreateRefused'), 'an answer');
  const got = c.inbox.events.find((e) => e.name === 'RecordCreateAck' || e.name === 'RecordCreateRefused')!;
  assert.equal(got.name, 'RecordCreateAck', `the brew is minted (old code: ${JSON.stringify(got.value)})`);
  c.close();
  await c.closed;
  closed = true;
  await server.close();
  const store = new RecordStore(dataDir);
  t.after(() => store.close());
  await store.ready();
  assert.equal(store.countBy('brewer'), 801, 'freed down to 800, then the new one');
  for (const id of ids.slice(0, 100)) assert.ok(store.get(id), `a held record stays (${id})`);
  for (const id of ids.slice(950)) assert.ok(store.get(id), `the newest stay (${id})`);
  assert.ok(store.get(other), "another account's record is not touched");
});
