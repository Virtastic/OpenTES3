// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2816: A FLIGHT IS NOT AN ARRIVAL IN EVERY FRAME. Faster than 256 units a frame the page declares its place
// each time (Icarian Flight on a slow machine). The friends hear every one of them; the flyer is told once, not in every frame,
// who is near and what is known of the nine cells around.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

test('twenty frames of a flight bring the cells once; the friend sees each; a new cell and a halt bring them again', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
    return { c, playerId };
  };
  const { c: watcher } = await join('Watcher');
  const { c: flyer, playerId } = await join('Flyer');
  const settle = async (): Promise<void> => { await pause(200); flyer.sendJson({ t: 'SessionPing', clientTime: 1 }); await flyer.waitJson('SessionPong'); await pause(100); };
  const states = () => flyer.inbox.events.filter((e) => e.name === 'WorldCellState').length;
  await settle();
  await pause(1_000); // the arrival is over
  let had = states();
  for (let i = 1; i <= 20; i++) { flyer.sendCellChange('0,0', i * 300, 0, i * 200); await pause(30); }
  await settle();
  assert.ok(states() - had <= 9, `the nine cells once, not in each of 20 frames: ${states() - had} times a cell`);
  assert.ok(states() - had > 0, 'the first of a run still brings them');
  const seen = watcher.inbox.events.filter((e) => e.name === 'PlayerCellChange' && (e.value as { id?: number }).id === playerId
    && ((e.value as { x?: number }).x ?? 0) >= 300).length;
  assert.equal(seen, 20, 'the friend is told every place');
  await pause(1_000);
  assert.ok(states() - had > 9 && states() - had <= 18, `and once when it is over: ${states() - had}`);

  had = states();
  flyer.sendCellChange('1,0', 8_300, 0, 4_000);
  await settle();
  assert.ok(states() > had, 'the next cell is an arrival');
  had = states();
  flyer.sendCellChange('1,0', 8_300, 0, 4_000);
  await settle();
  assert.ok(states() > had, 'said again on the spot: told again');
});
