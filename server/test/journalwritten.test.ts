// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 559 (OT3-2153): AN ENTRY WRITTEN BELOW THE QUEST'S STAGE. The engine reports a
// journal write only when it raises the stage; a line that writes a lower one adds its text (and may
// finish the quest) and says nothing. The client reads the journal itself and tells the server
// (JournalWritten), which files the entry in the log and moves nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

type Sync = { quests?: Record<string, number>; journalLog?: { q: string; i: number; n?: string }[] };
const fence = async (c: TestClient, text: string) => { c.sendEvent('ChatSend', { text }); await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text); };

test('finding 559: an entry below the stage is filed in the log, in order, and the stage stays', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { limits: { maxConnsPerIp: 16 } } as never });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  await a.joinAsNew('Alessia');
  await a.waitEvent('PlayerList');
  a.sendEvent('JournalEntry', { questId: 'mv_deadtaxman', index: 10 });
  a.sendEvent('JournalEntry', { questId: 'mv_deadtaxman', index: 85 });
  a.sendEvent('JournalWritten', { questId: 'mv_deadtaxman', index: 80, actor: 'Socucius Ergalla' });
  a.sendEvent('JournalWritten', { questId: 'mv_deadtaxman', index: 80 }); // said twice: filed once
  a.sendEvent('JournalWritten', { questId: 'mv_deadtaxman', index: 90 }); // above the stage: only JournalEntry raises it
  a.sendEvent('JournalWritten', { questId: 'never_started', index: 5 });
  a.sendEvent('JournalWritten', { questId: 'mv_deadtaxman' });
  a.sendEvent('JournalEntry', { questId: 'mv_deadtaxman', index: 50 }); // a lagging client's: blocked as before, not filed
  await fence(a, 'told');
  assert.equal(a.inbox.events.filter((e) => e.name === 'JournalEntry').length, 0, 'nothing is corrected on the writer');
  a.close(); await a.closed;
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinExisting('Alessia');
  const sync = (await b.waitEvent('JournalSync')).value as Sync;
  assert.deepEqual(sync.quests, { mv_deadtaxman: 85 });
  assert.deepEqual((sync.journalLog ?? []).map((e) => `${e.q}:${e.i}${e.n ? `:${e.n}` : ''}`),
    ['mv_deadtaxman:10', 'mv_deadtaxman:85', 'mv_deadtaxman:80:Socucius Ergalla']);
});
