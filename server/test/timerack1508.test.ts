// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1508: findings 1033 and OT3-278 together. The value of a running timer may wait 10 s for its write, but
// a page sends it through its outbox: the event's number was written "soon", and its Ack waited for the disk and wrote the
// character itself after 3 s. So the whole character went to disk every 1.5 s as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, MANIFEST, tmpDataDir, readPlayerDoc } from './helpers';

const REF = { __refnum: { index: 50, contentFile: 1 } }, CELL = '0,0';
const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('finding 1508: a page\'s timer does not write the character at every look, and what is said once is on disk at its Ack', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { limits: { harness: true } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: MANIFEST, simulatesActors: true, outbox: 1 });
  await c.waitJson('SessionHelloOk');
  c.register('Timer', 'hunter22');
  const charId = (await c.waitJson('SessionWelcome'))['characterId'] as string;
  c.sendJson({ t: 'SessionReady' });
  await c.waitEvent('JournalSync');
  c.sendEvent('ChargenComplete', {});
  c.sendCellChange(CELL, 0, 0, 0);
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.cellKey === CELL), 'arrived');
  await settle(2500);
  const acked = (n: number): boolean => c.inbox.json.some((m) => m.t === 'Ack' && Number(m['seq']) >= n);
  const onDisk = () => readPlayerDoc(dataDir, charId) as { oseq?: number; journal?: Record<string, number> } | undefined;

  let seq = 0;
  const look = async (): Promise<void> => { seq++; c.sendEvent('MemberVarUpdate', { ref: REF, name: 'timer', value: seq, cellKey: CELL, oseq: seq }); await settle(300); };
  for (let i = 0; i < 12; i++) await look();
  await settle(1600); // the first five are news, and written soon
  const seen = new Set<number>();
  for (let i = 0; i < 18; i++) { await look(); seen.add(onDisk()?.oseq ?? 0); }
  assert.equal(server.playerStore.getCached(charId)?.memberVars?.[CELL]?.['c:50:1']?.['timer'], 30, 'control: every value is filed');
  assert.ok(seen.size <= 2, `written ${seen.size - 1} times in 5.4 s`);
  assert.ok(acked(28), 'the page may forget them');

  seq++;
  c.sendEvent('JournalEntry', { questId: 'du_q', index: 10, oseq: seq });
  const stage = seq;
  while (!acked(stage)) await look();
  assert.equal(onDisk()?.journal?.['du_q'], 10, 'the Ack of a stage follows the disk, timer or not');
});
