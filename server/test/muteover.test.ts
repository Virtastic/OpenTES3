// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1117: a muted player was told that they are muted and for how long, never that it is over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

test('1117: the end of a staff mute is said once, to that player only, when it runs out or is lifted', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { login: { allowHarnessAuth: true } } as never });
  t.after(() => server.close());
  const enter = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name, 'hunter22');
    c.sendCellChange('0,0', 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name), `${name} is in the world`);
    return { c, key: server.roster.inWorld().find((p) => p.name === name)!.accountKey };
  };
  const loud = await enter('Loud'), other = await enter('Other');
  const over = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'ChatMessage' && (e.value as { code?: string }).code === 'srv.staff.mute_over').length;
  const beats = () => new Promise((r) => setTimeout(r, 4_500)); // two of the 2 s ticks

  server.social.setServerMuted(loud.key, true, Date.now() + 3_000, 'insults');
  await loud.c.waitUntil(() => over(loud.c) === 1, 'told that the timed mute ran out', 15_000);
  server.social.setServerMuted(loud.key, true, undefined, 'insults');
  await beats();
  assert.equal(over(loud.c), 1, 'nothing while it stands');
  server.social.setServerMuted(loud.key, false);
  await loud.c.waitUntil(() => over(loud.c) === 2, 'told that a moderator lifted it', 15_000);
  await beats();
  assert.deepEqual([over(loud.c), over(other.c)], [2, 0], 'once each, and nobody else');
});
