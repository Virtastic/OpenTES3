// OT3-278 (wire F8): a hello claiming `system` is believed only from loopback or a configured
// peer address, and a believed claim must authenticate within the deadline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { startServer } from '../src/server';
import { Connection } from '../src/net/connection';
import { clientIpStamp, CLIENT_IP_HEADER } from '../src/net/http';
import { TestClient, tmpDataDir } from './helpers';

const boot = (t: test.TestContext, server: Record<string, unknown> = {}) => startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
  configOverride: { server: { password: 'pw', maxPlayers: 1, ...server }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } })
  .then((s) => { t.after(() => s.close()); return s; });

test('a remote system claim is a player: refused as full like one', async (t) => {
  const server = await boot(t);
  const human = await TestClient.connect(server.port); t.after(() => human.close());
  await human.joinAsNew('Only'); // the one slot
  clientIpStamp.honour = true;
  t.after(() => { clientIpStamp.honour = false; });
  const c = await TestClient.connect(server.port, 'omw-mp.2', '/ws', { [CLIENT_IP_HEADER]: '203.0.113.9' });
  c.system = true;
  c.hello();
  const closed = await c.closed;
  srcMatch(JSON.stringify(closed ?? c.inbox), /SERVER_FULL|full/i);
});

test('a loopback system claim that never logs in is closed at the deadline', async (t) => {
  Connection.SYSTEM_AUTH_DEADLINE_MS = 300;
  t.after(() => { Connection.SYSTEM_AUTH_DEADLINE_MS = 10_000; });
  const server = await boot(t);
  const c = await TestClient.connect(server.port);
  c.system = true;
  c.hello();
  await c.waitJson('SessionHelloOk');
  const t0 = Date.now();
  await c.closed;
  assert.ok(Date.now() - t0 < 2000, 'closed by the deadline, not the idle reaper');
  // Honest: the real peer logs in at once and stays.
  const peer = await TestClient.simPeer(server.port, 'pw');
  t.after(() => peer.close());
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(server.roster.inWorld().some((p) => p.id === peer.playerId), true);
});
