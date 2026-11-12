// OT3-278 (wire audit): a shared bounded() at the decode boundary; CrimeUpdate and FactionUpdate
// take integers / numbers inside a plausible range only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { bounded } from '../src/proto/lser';
import { TestClient, tmpDataDir } from './helpers';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('bounded()', () => {
  assert.equal(bounded(5, 0, 10), 5);
  assert.equal(bounded(NaN, 0, 10), undefined);
  assert.equal(bounded(Infinity, 0, Infinity), undefined);
  assert.equal(bounded(11, 0, 10), undefined);
  assert.equal(bounded(2.5, 0, 10, true), undefined);
  assert.equal(bounded('5', 0, 10), undefined);
});

test('CrimeUpdate: an honest bounty reaches the peer, an absurd or fractional one does not', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'pw' }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, 'pw'); t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const c = await TestClient.connect(server.port); t.after(() => c.close());
  await c.joinAsNew('Thief');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  peer.inbox.events.length = 0;
  c.sendEvent('CrimeUpdate', { bounty: 1e12 });
  c.sendEvent('CrimeUpdate', { bounty: 40.5 });
  await sleep(150);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'CrimeUpdate').length, 0);
  c.sendEvent('CrimeUpdate', { bounty: 40 });
  const got = (await peer.waitEvent('CrimeUpdate')).value as { bounty: number };
  assert.equal(got.bounty, 40);
});
