// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 557: A REWARD ACKNOWLEDGED AND NOT ON DISK. A quest stage is written at once; the
// item that came with it (PlayerItemAcquired) waited in memory for the next pack declaration (2 s),
// while its outbox number was written and acknowledged. A process that died in between came back with
// the stage done, the item in neither the record nor the client's queue, and nobody to give it again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync } from 'node:fs';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, MANIFEST, tmpDataDir } from './helpers';

type Json = Record<string, unknown>;

const boot = (dataDir: string): Promise<RunningServer> =>
  startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });

async function enter(port: number, account: string, mode: 'register' | 'login'): Promise<{ c: TestClient; w: Json }> {
  const c = await TestClient.connect(port);
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  if (mode === 'register') c.register(account, 'hunter22'); else c.login(account, 'hunter22');
  const w = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  await c.waitEvent('JournalSync');
  return { c, w };
}
const acked = (c: TestClient, seq: number): Promise<unknown> =>
  c.waitUntil(() => c.inbox.json.some((m) => m.t === 'Ack' && Number(m['seq']) >= seq), `Ack ${seq}`);

/** What the disk holds this instant, as a process killed now would leave it: booted again. */
async function afterCrash(dataDir: string): Promise<RunningServer> {
  const copy = tmpDataDir();
  cpSync(dataDir, copy, { recursive: true });
  return boot(copy);
}
const count = (w: Json, id: string): number =>
  (((w['playerRecord'] as Json | undefined)?.['inventory'] ?? []) as { id: string; n: number }[])
    .filter((i) => i.id === id).reduce((s, i) => s + i.n, 0);

async function played(t: { after(fn: () => unknown): void }): Promise<{ dataDir: string; c: TestClient }> {
  const dataDir = tmpDataDir();
  const server = await boot(dataDir);
  t.after(() => server.close());
  const { c } = await enter(server.port, 'Ada', 'register');
  t.after(() => c.close());
  c.sendEvent('ChargenComplete', {});
  c.sendEvent('PlayerAppearance', { race: 'dark elf', head: 'h', hair: 'x', isMale: true, class: 'nightblade', name: 'Ada' });
  c.sendEvent('PlayerLevel', { level: 2 });
  c.sendCellChange('0,0', 0, 0, 0);
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }] });
  return { dataDir, c };
}
async function relog(t: { after(fn: () => unknown): void }, dataDir: string): Promise<Json> {
  const again = await afterCrash(dataDir);
  t.after(() => again.close());
  const { c, w } = await enter(again.port, 'Ada', 'login');
  t.after(() => c.close());
  return w;
}

test('finding 557: a reward the server acknowledged survives a crash before the next pack declaration', async (t) => {
  const { dataDir, c } = await played(t);
  c.sendEvent('JournalEntry', { questId: 'a1_1_findspymaster', index: 14, oseq: 1 });
  c.sendEvent('PlayerItemAcquired', { id: 'silver_dagger', n: 1, oseq: 2 });
  c.sendEvent('PlayerItemAcquired', { id: 'gold_001', n: 200, oseq: 3 });
  await acked(c, 3);
  const w = await relog(t, dataDir);
  assert.equal(count(w, 'silver_dagger'), 1, 'the item given with the stage');
  assert.equal(count(w, 'gold_001'), 205, 'and the gold, beside what the pack held');
});

test('finding 557: once a declaration has counted the reward it is there once', async (t) => {
  const { dataDir, c } = await played(t);
  c.sendEvent('PlayerItemAcquired', { id: 'silver_dagger', n: 1, oseq: 1 });
  await acked(c, 1);
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: 'silver_dagger', n: 1 }] });
  c.sendEvent('JournalEntry', { questId: 'a1_1_findspymaster', index: 14, oseq: 2 });
  await acked(c, 2);
  const w = await relog(t, dataDir);
  assert.equal(count(w, 'silver_dagger'), 1);
  assert.equal(count(w, 'gold_001'), 5);
});

test('finding 557: a tab closed before the declaration, then a restart: the reward is there once', async (t) => {
  const { dataDir, c } = await played(t);
  c.sendEvent('PlayerItemAcquired', { id: 'silver_dagger', n: 1, oseq: 1 });
  await acked(c, 1);
  c.close();
  await c.closed;
  await new Promise((r) => setTimeout(r, 300)); // the logout's own write
  const w = await relog(t, dataDir);
  assert.equal(count(w, 'silver_dagger'), 1);
  assert.equal(count(w, 'gold_001'), 5);
});

test('finding 557: a reward dropped before the declaration is in the world, not in the pack as well', async (t) => {
  const { dataDir, c } = await played(t);
  c.sendEvent('PlayerItemAcquired', { id: 'silver_dagger', n: 1, oseq: 1 });
  await acked(c, 1);
  c.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'silver_dagger', cellKey: '0,0', x: 10, y: 10, z: 0, rotZ: 0, count: 1, fromInventory: true });
  await c.waitEvent('ObjectSpawnAck');
  const w = await relog(t, dataDir);
  assert.equal(count(w, 'silver_dagger'), 0);
});
