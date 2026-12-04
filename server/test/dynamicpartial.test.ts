// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-685: a PlayerStatsDynamic right after a respawn was refused as 'shape' (state.invalid_body,
// a StateRefused, a counted refusal). identity.lua sends only the bars it changed while ITS peer
// clock (5 s past the last SelfStats) says the peer rules; the server drops its own mark at every
// respawn (server.ts, PlayerResurrect) and when the cell is not the peer's, so a partial claim in
// that gap met the full-triple rule. Such a claim is not a bad body: it is dropped quietly, and
// the client's full snapshot follows. A body with no usable bar is still refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { startServer } from '../src/server';
import { onLog } from '../src/log';
import { refusals } from '../src/core/refusals';
import { TestClient, tmpDataDir } from './helpers';

let fenceNo = 0;
async function fence(c: TestClient): Promise<void> {
  const text = `fence-${++fenceNo}`;
  c.sendEvent('ChatSend', { text });
  await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
}

test('a partial bar claim after the server dropped the peer\'s mark is not refused as shape; an empty one still is', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { playerId } = await a.joinAsNew('Palji');
  await a.waitEvent('PlayerList');
  a.sendCellChange('-2,-7', -15000, -55000, 500);
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 80, b: 80 }, mp: { c: 40, b: 40 }, ft: { c: 200, b: 200 } });
  await fence(a);
  const me = server.roster.get(playerId)!;
  // The respawn's state on the server: the peer's mark is gone (server.ts PlayerResurrect).
  me.peerStatsAt = undefined;
  const warned: string[] = [];
  t.after(onLog((e) => { if (e.event === 'state.invalid_body') warned.push(JSON.stringify(e)); }));
  const refused0 = refusals.recent(me.accountKey).length;

  // identity.lua's claim under its own still-fresh peer clock: the resurrect's refill on hp only.
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 80, b: 80, d: 80 } });
  await fence(a);
  assert.deepEqual(warned, [], 'no state.invalid_body for a partial claim');
  assert.equal(a.inbox.events.filter((e) => e.name === 'StateRefused').length, 0, 'the client is not told it was refused');
  assert.equal(refusals.recent(me.accountKey).length, refused0, 'nothing counted against the player');
  // The full snapshot that follows is taken as ever.
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 70, b: 80 }, mp: { c: 40, b: 40 }, ft: { c: 200, b: 200 } });
  await fence(a);
  assert.equal(server.playerStore.getCached(me.charId)?.stats?.dynamic?.hp?.c, 70, 'the full triple lands');

  // No usable bar at all is still a malformed body.
  a.sendEvent('PlayerStatsDynamic', { hp: { c: 'x', b: 80 } });
  await fence(a);
  assert.equal(warned.length, 1, 'a body with no usable bar is still refused');
  srcMatch(warned[0]!, /"why":"shape"/);
});
