// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1695: made things the server refused although the game made them.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

async function boot(t: TestContext) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } as never });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    return c;
  };
  return { server, join };
}
/** The answer to one RecordCreate: the id, or why it was refused. */
async function create(c: TestClient, tempId: number, kind: string, data: Record<string, unknown>): Promise<string> {
  c.sendEvent('RecordCreate', { tempId, kind, data: data as never });
  for (let i = 0; i < 300; i++) {
    const e = c.inbox.events.find((x) => /^RecordCreate(Ack|Refused)$/.test(x.name) && (x.value as { tempId?: number }).tempId === tempId);
    if (e) return e.name === 'RecordCreateAck' ? (e.value as { recordNetId: string }).recordNetId : `refused: ${(e.value as { reason: string }).reason}`;
    await new Promise((r) => setTimeout(r, 10));
  }
  return 'no answer';
}

test('finding 1695: a name longer than the server keeps is cut, and the item stays', async (t) => {
  const { join } = await boot(t);
  const c = await join('Namer');
  const long = `${'a'.repeat(127)}\u{1f600}${'b'.repeat(300)}`;
  for (const [i, kind] of ['potion', 'misc'].entries()) assert.match(await create(c, i + 1, kind, { name: long, value: 1 }), /^mp_/);
  // Cut in front of the character that would be halved; the same long name is the same record.
  assert.equal(await create(c, 9, 'potion', { name: 'a'.repeat(127), value: 1 }), await create(c, 10, 'potion', { name: long, value: 1 }));
});
