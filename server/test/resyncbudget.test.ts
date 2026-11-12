// OT3-278 (wire F6): ResyncRequest has its own budget per player and cell (burst 3, then one per
// RESYNC_EVERY_MS), and asks over it are coalesced into one later answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { WorldState } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('a resync loop gets a burst, then one coalesced answer per interval', async (t) => {
  WorldState.RESYNC_EVERY_MS = 400;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port); t.after(() => c.close());
  await c.joinAsNew('Asker');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('WorldCellState');
  await sleep(100);
  const n = () => c.inbox.events.filter((e) => e.name === 'WorldCellState').length;
  const base = n();
  for (let i = 0; i < 30; i++) c.sendEvent('ResyncRequest', { cellKey: '0,0' });
  await sleep(150);
  assert.equal(n() - base, 3, 'the burst');
  await sleep(450);
  assert.equal(n() - base, 4, 'the other 27 asks became one answer');
  // Honest: a single ask after a quiet spell is answered at once.
  await sleep(1300);
  c.sendEvent('ResyncRequest', { cellKey: '0,0' });
  await sleep(100);
  assert.equal(n() - base, 5);
});
