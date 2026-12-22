// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1063 finding 032: every closed socket is logged with its WebSocket close code and reason,
// who closed it and how long it had been silent. On release 3c seven of ten player.leave_world
// lines had no conn.disconnect: the server logged only the closes it made itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { onLog, type LogEntry } from '../src/log';
import { closeFields, closedBy } from '../src/net/closeinfo';
import { TestClient, tmpDataDir } from './helpers';

const base = { reason: '', state: 'IN_WORLD', ip: '1.2.3.4', hidden: false, leaving: false, now: 10_000, openedAt: 1_000, lastInAt: 9_000 };

test('closeFields names the code and who closed', () => {
  const far = closeFields({ ...base, code: 1001, reason: Buffer.from('bye') });
  assert.equal(far.codeName, 'going_away');
  assert.equal(far.by, 'client');
  assert.equal(far.reason, 'bye');
  assert.equal(far.silentMs, 1000);
  assert.equal(far.ageMs, 9000);
  const kept = closeFields({ ...base, code: 1006, pongSilentMs: 52_000, hidden: true });
  assert.equal(kept.by, 'keepalive', 'a keepalive drop is not a far-end cut');
  assert.equal(kept.codeName, 'abnormal');
  assert.equal(kept.pongSilentMs, 52_000);
  assert.equal(kept.hidden, true);
  const cut = closeFields({ ...base, code: 1006 });
  assert.equal(cut.by, 'client');
  assert.ok(!('pongSilentMs' in cut) && !('reason' in cut));
  assert.equal(closedBy({ serverCode: 'RATE', pongSilentMs: 1 }), 'server');
  assert.equal(closeFields({ ...base, code: 4002 }).codeName, 'application');
  const odd = closeFields({ ...base, code: 1000, reason: 'a\nb\u0000' + 'x'.repeat(300) });
  assert.equal((odd.reason as string).length, 123);
  assert.ok(!/[\n\u0000]/.test(odd.reason as string), 'control characters stripped');
});

test('a client close is logged with its code and reason, the server\'s own close with its code', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const wait = async (f: () => boolean) => { const until = Date.now() + 3000; while (!f() && Date.now() < until) await new Promise((r) => setTimeout(r, 25)); };
  const lines: LogEntry[] = [];
  t.after(onLog((e) => { if (e.event === 'conn.close') lines.push(e); }));
  {
    const a = await TestClient.connect(server.port);
    await a.joinAsNew('Closer');
    await a.waitEvent('PlayerList');
    a.ws.close(4001, 'tab frozen');
    await wait(() => lines.length >= 1);
    // A socket the server ends itself: a garbage first frame is a BAD_PROTO disconnect.
    const b = await TestClient.connect(server.port);
    b.ws.send('not json');
    await wait(() => lines.length >= 2);
    b.close();
  }
  assert.equal(lines.length, 2, JSON.stringify(lines));
  const [a, b] = lines as Record<string, unknown>[];
  assert.equal(a!.code, 4001);
  assert.equal(a!.reason, 'tab frozen');
  assert.equal(a!.by, 'client');
  assert.equal(a!.player, 'Closer');
  assert.equal(a!.state, 'IN_WORLD');
  assert.equal(a!.hidden, false);
  assert.equal(typeof a!.silentMs, 'number');
  assert.equal(b!.by, 'server');
  assert.equal(typeof b!.serverCode, 'string');
  assert.equal(b!.code, 1000);
  assert.equal(b!.reason, b!.serverCode, 'the close frame carries the DisconnectCode');
});
