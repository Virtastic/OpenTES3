// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: the one-shot outbox (net/outbox.ts, PROTOCOL.md "One-shot outbox"). A client that
// says `outbox: 1` stamps its one-shot events with `oseq`; the server applies each seq once and
// in order, keeps the highest in the character's doc, acks it, and names it in the Welcome and
// the syncs. Each drop point is modelled with a real socket: sent and not received (never sent),
// received but the ack lost (closed before reading it), a reconnect in the middle of a batch,
// resume vs fresh login, a restart, and two writes to one quest out of order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, MANIFEST, tmpDataDir, readPlayerDoc } from './helpers';
import { admitOseq, markServerInv, validOseq } from '../src/net/outbox';
import type { PlayerDoc } from '../src/persist/playerstore';

type Json = Record<string, unknown>;

function helloOutbox(c: TestClient, outbox = true): void {
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST,
    simulatesActors: true, ...(outbox ? { outbox: 1 } : {}) });
}

async function join(port: number, account: string, mode: 'register' | 'login'): Promise<{ c: TestClient; w: Json }> {
  const c = await TestClient.connect(port);
  helloOutbox(c);
  await c.waitJson('SessionHelloOk');
  if (mode === 'register') c.register(account, 'hunter22'); else c.login(account, 'hunter22');
  const w = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  await c.waitEvent('JournalSync');
  return { c, w };
}

async function resume(port: number, token: string): Promise<{ c: TestClient; w: Json }> {
  const c = await TestClient.connect(port);
  helloOutbox(c);
  await c.waitJson('SessionHelloOk');
  c.sendJson({ t: 'SessionResume', token });
  const w = await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'SessionReady' });
  return { c, w };
}

const oseqOf = (w: Json): unknown => (w['flags'] as Json)['oseq'];

async function waitAck(c: TestClient, seq: number): Promise<void> {
  await c.waitUntil(() => c.inbox.json.some((m) => m.t === 'Ack' && m['seq'] === seq), `Ack ${seq}`);
}

async function boot(dataDir: string): Promise<RunningServer> {
  return startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
}

// The doc has to exist for the logout fold to write anything (connection.ts cleanup).
function declare(c: TestClient): void {
  c.sendEvent('PlayerInventory', { items: [{ id: 'misc_spoon_01', n: 1 }] });
}

function goldIn(doc: Json | undefined): number {
  return ((doc?.['inventory'] as { id: string; n: number }[] | undefined) ?? []).find((i) => i.id === 'gold_001')?.n ?? 0;
}

test('admitOseq: next applies, at-or-below is a duplicate, a skip is a gap', () => {
  assert.equal(admitOseq(0, 1), 'apply');
  assert.equal(admitOseq(4, 5), 'apply');
  assert.equal(admitOseq(5, 5), 'dup');
  assert.equal(admitOseq(5, 2), 'dup');
  assert.equal(admitOseq(5, 9), 'gap');
  assert.ok(validOseq(1) && !validOseq(0) && !validOseq(1.5) && !validOseq('3') && !validOseq(-1));
});

test('markServerInv: lowercased, deduplicated, bounded', () => {
  const doc: PlayerDoc = {};
  markServerInv(doc, ['Gold_001', 'gold_001', 'misc_x']);
  assert.deepEqual(doc.invSrv, ['gold_001', 'misc_x']);
  markServerInv(doc, Array.from({ length: 2000 }, (_, i) => `id_${i}`));
  assert.equal(doc.invSrv!.length, 512);
});

test('an older client (no outbox in its hello) gets no oseq and no Ack, and a stray stamp is just a field', async (t) => {
  const dataDir = tmpDataDir();
  const server = await boot(dataDir);
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  helloOutbox(c, false);
  await c.waitJson('SessionHelloOk');
  c.register('Oldie', 'hunter22');
  const w = await c.waitJson('SessionWelcome');
  assert.equal(oseqOf(w), undefined);
  c.sendJson({ t: 'SessionReady' });
  const sync = await c.waitEvent('JournalSync');
  assert.equal((sync.value as Json)['oseq'], undefined);
  c.sendEvent('JournalEntry', { questId: 'old_q', index: 10, oseq: 1 });
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!c.inbox.json.some((m) => m.t === 'Ack'));
  c.close();
  await c.closed;
});

test('dedupe: a replayed seq is acknowledged and not applied twice (received, ack lost)', async () => {
  const dataDir = tmpDataDir();
  const server = await boot(dataDir);
  const { c, w } = await join(server.port, 'Dupe', 'register');
  assert.equal(oseqOf(w), 0, 'a new character starts at 0');
  declare(c);
  c.sendEvent('PlayerItemAcquired', { id: 'gold_001', n: 5, oseq: 1 });
  // The ack is lost with the connection: close before reading it.
  c.close();
  await c.closed;
  const back = await resume(server.port, w['sessionToken'] as string);
  assert.equal(oseqOf(back.w), 1, 'the Welcome names what was applied, so the client drops it');
  // The warm-resume reconcile list: nothing the server changed by itself since the declaration.
  assert.deepEqual((back.w['playerRecord'] as Json | null)?.['invSrv'], []);
  // A client that replays anyway (it never saw the Welcome's number) is answered, not credited.
  back.c.sendEvent('PlayerItemAcquired', { id: 'gold_001', n: 5, oseq: 1 });
  await waitAck(back.c, 1);
  back.c.close();
  await back.c.closed;
  await server.close();
  assert.equal(goldIn(readPlayerDoc(dataDir, w['characterId'] as string)), 5, 'credited once');
});

test('reconnect mid-batch: the replay applies only what is above the stored seq, in order; resume and fresh login agree', async () => {
  const dataDir = tmpDataDir();
  const server = await boot(dataDir);
  const { c, w } = await join(server.port, 'Batch', 'register');
  declare(c);
  for (let s = 1; s <= 3; s++) c.sendEvent('PlayerItemAcquired', { id: 'gold_001', n: 1, oseq: s });
  await waitAck(c, 3);
  // 4 and 5 were "sent into a dead socket": they never arrive.
  c.close();
  await c.closed;
  const back = await resume(server.port, w['sessionToken'] as string);
  assert.equal(oseqOf(back.w), 3);
  // The client replays its whole un-acked outbox from 1 (it never saw Ack 3 either).
  for (let s = 1; s <= 5; s++) back.c.sendEvent('PlayerItemAcquired', { id: 'gold_001', n: 1, oseq: s });
  await waitAck(back.c, 5);
  back.c.close();
  await back.c.closed;
  // A fresh login (a reloaded page: no resume ticket) reads the same number from the doc.
  const fresh = await join(server.port, 'Batch', 'login');
  assert.equal(oseqOf(fresh.w), 5);
  fresh.c.close();
  await fresh.c.closed;
  await server.close();
  assert.equal(goldIn(readPlayerDoc(dataDir, w['characterId'] as string)), 5, 'five credits, none twice');
});

test('the applied seq survives a server restart: no replay is applied twice, nothing above it is lost', async () => {
  const dataDir = tmpDataDir();
  let server = await boot(dataDir);
  const { c, w } = await join(server.port, 'Restart', 'register');
  declare(c);
  c.sendEvent('JournalEntry', { questId: 'rs_q', index: 10, oseq: 1 });
  c.sendEvent('PlayerItemAcquired', { id: 'gold_001', n: 7, oseq: 2 });
  await waitAck(c, 2);
  c.close();
  await c.closed;
  await server.close();
  assert.equal(readPlayerDoc(dataDir, w['characterId'] as string)?.['oseq'], 2);
  server = await boot(dataDir);
  try {
    const again = await join(server.port, 'Restart', 'login');
    assert.equal(oseqOf(again.w), 2, 'read back from the doc');
    again.c.sendEvent('PlayerItemAcquired', { id: 'gold_001', n: 7, oseq: 2 }); // replay: dup
    again.c.sendEvent('PlayerItemAcquired', { id: 'gold_001', n: 1, oseq: 3 }); // new
    await waitAck(again.c, 3);
    again.c.close();
    await again.c.closed;
  } finally {
    await server.close();
  }
  const doc = readPlayerDoc(dataDir, w['characterId'] as string);
  assert.equal(doc?.['oseq'], 3);
  assert.equal(goldIn(doc), 8);
});

test('JournalSync names the applied seq; two writes to one quest out of order keep the later one', async (t) => {
  const dataDir = tmpDataDir();
  const server = await boot(dataDir);
  t.after(() => server.close());
  const { c, w } = await join(server.port, 'Quester', 'register');
  c.sendEvent('JournalEntry', { questId: 'oo_q', index: 30, oseq: 2 });
  // seq 1 (stage 20) arrives after seq 2 -- only possible if a client replays out of order. It is
  // stale: refused as a duplicate, the stage stays 30.
  c.sendEvent('JournalEntry', { questId: 'oo_q', index: 20, oseq: 1 });
  await waitAck(c, 2);
  c.close();
  await c.closed;
  const back = await resume(server.port, w['sessionToken'] as string);
  const sync = await back.c.waitEvent('JournalSync');
  assert.equal((sync.value as Json)['oseq'], 2);
  assert.equal(((sync.value as Json)['quests'] as Json)['oo_q'], 30);
  back.c.close();
  await back.c.closed;
});
