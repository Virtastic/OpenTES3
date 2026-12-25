// OT3-278 (wire F8): a hello claiming `system` is believed only from loopback or a configured
// peer address, and a believed claim must authenticate within the deadline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { startServer } from '../src/server';
import { Connection } from '../src/net/connection';
import { LoginTicketStore } from '../src/auth/identities';
import { clientIpStamp, CLIENT_IP_HEADER } from '../src/net/http';
import { TestClient, tmpDataDir } from './helpers';

const boot = (t: test.TestContext, server: Record<string, unknown> = {}, more: { sharedDir?: string } = {}) => startServer({ ...more, requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
  configOverride: { server: { password: 'pw', maxPlayers: 1, ...server }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } })
  .then((s) => { t.after(() => s.close()); return s; });

test('a remote system claim is a player: refused as full like one', { timeout: 60_000 }, async (t) => {
  const sharedDir = tmpDataDir(), server = await boot(t, {}, { sharedDir });
  const human = await TestClient.connect(server.port); t.after(() => human.close());
  await human.joinAsNew('Only'); // the one slot
  clientIpStamp.honour = true;
  t.after(() => { clientIpStamp.honour = false; });
  const c = await TestClient.connect(server.port, 'omw-mp.2', '/ws', { [CLIENT_IP_HEADER]: '203.0.113.9' });
  c.system = true;
  c.hello();
  await c.waitJson('SessionHelloOk');
  // The player limit is judged at the login (finding 1258), not at the hello; from outside that is a ticket.
  const key = (await server.accounts.register('Stranger', 'hunter22'), 'stranger');
  c.sendJson({ t: 'SessionLoginTicket', ticket: new LoginTicketStore(60_000, sharedDir).mint(key, key) });
  srcMatch(String((await c.waitDisconnect('SERVER_FULL'))['detail']), /The world is full/);
});

test('a loopback system claim that never logs in is closed at the deadline', { timeout: 60_000 }, async (t) => {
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

// OT3-1063 finding 1540: the simulator's password is asked at its login. A resume asks for nothing but the token.
test('finding 1540: a player\'s own session taken up again under the name of the simulator is not the simulator', { timeout: 60_000 }, async (t) => {
  const server = await boot(t, { maxPlayers: 4 });
  const welcomed = async (c: TestClient, system: boolean): Promise<string> => {
    if (system) c.system = true;
    c.hello();
    await c.waitJson('SessionHelloOk');
    c.sendJson({ t: 'SessionRegister', account: system ? 'simpeer-world' : `Player${server.port}`, password: system ? 'pw' : 'hunter22', ...(system ? { serverPassword: 'pw' } : {}) });
    const token = (await c.waitJson('SessionWelcome'))['sessionToken'] as string;
    c.sendJson({ t: 'SessionReady' });
    c.sendCellChange('0,0', 100, 100, 0);
    await c.waitEvent('WorldCellState');
    return token;
  };
  const again = async (token: string, system: boolean): Promise<TestClient> => {
    const c = await TestClient.connect(server.port); t.after(() => c.close());
    c.system = system;
    c.hello();
    await c.waitJson('SessionHelloOk');
    c.sendJson({ t: 'SessionResume', token });
    return c;
  };
  const human = await TestClient.connect(server.port), peer = await TestClient.connect(server.port);
  t.after(() => { human.close(); peer.close(); });
  const mine = await welcomed(human, false), its = await welcomed(peer, true);

  // The session still stands.
  await (await again(mine, true)).waitDisconnect('AUTH_FAILED');
  assert.equal(server.roster.inWorld().filter((p) => p.system !== true).length, 1, 'and nobody was put out for it');
  // It has ended.
  human.ws.terminate(); peer.ws.terminate();
  await human.closed; await peer.closed;
  await new Promise((r) => setTimeout(r, 200));
  await (await again(mine, true)).waitDisconnect('AUTH_FAILED');
  assert.deepEqual(server.roster.inWorld().filter((p) => p.system === true).map((p) => p.name), []);
  // The simulator itself comes back on its token.
  const back = await again(its, true);
  await back.waitJson('SessionWelcome');
  back.sendJson({ t: 'SessionReady' });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(server.roster.inWorld().filter((p) => p.system === true).length, 1);
});
