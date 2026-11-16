// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-580 over real clients: under clientAuthority the avatar moves by 0x0100 PlayerMove, never
// by PlayerInput, so a client that claimed a window (UiBusy, renewed) or a hidden tab and then
// walked by PlayerMove alone stayed busy for good: it carried the PvP shield and nobody could
// duel it. A declared displacement is movement: busy ends. (OT3-535 decision 4: busy is social
// only, so the peer is never told; the edges are read from the viewers' nameplate marks.)

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-busymove';
const busyOf = (id: number, b: boolean) => (value: unknown) => {
  const marks = (value as { marks?: { id?: unknown }[] }).marks;
  const list = Array.isArray(marks) ? marks : Object.values((marks ?? {}) as Record<string, { id?: unknown }>);
  return list.some((m) => Number(m?.id) === id) === b;
};

for (const claim of ['window', 'hidden'] as const) {
  test(`a ${claim} claim ends when the client walks by PlayerMove (OT3-580)`, async (t) => {
    const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS } } });
    t.after(() => server.close());
    const peer = await TestClient.simPeer(server.port, PEER_PASS);
    const a = await TestClient.connect(server.port);
    t.after(() => { a.close(); peer.close(); });
    const ja = await a.joinAsNew('BusyWalker');
    a.sendCellChange('-2,-9', -12000, -72000, 100);
    await a.waitUntil(() => server.roster.get(ja.playerId)?.cellKey === '-2,-9', 'in the cell');
    a.sendMove({ x: -12000, y: -72000, z: 100 });
    await a.waitUntil(() => server.roster.get(ja.playerId)?.pose?.x === -12000, 'first pose');
    if (claim === 'window') a.sendEvent('UiBusy', { busy: true, kind: 'ui' });
    else a.sendEvent('ClientVisibility', { hidden: true });
    await a.waitEvent('PlayerBusyMarks', busyOf(ja.playerId, true), 10_000);
    // Walking (well inside the speed envelope), with no PlayerInput at all.
    a.inbox.events.length = 0;
    a.sendMove({ x: -11900, y: -72000, z: 100 });
    await a.waitEvent('PlayerBusyMarks', busyOf(ja.playerId, false), 10_000);
    assert.equal(server.roster.get(ja.playerId)?.pose?.x, -11900, 'the move itself was accepted');
    // OT3-535 decision 4: busy is social only. The peer (its NPCs) never heard either edge.
    assert.equal(peer.inbox.events.filter((e) => e.name === 'PlayerBusy').length, 0, 'the peer was told a player is busy');
  });
}
