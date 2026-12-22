// OT3-1453 (finding 070): an enemy aggroed, left and come back to must still reach the returning
// player's screen when the cell is PHASED (live: most dungeons hold somebody's facts; the harness
// cave held none, which is why s1481 never saw it).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import type { ActorEntry } from '../src/proto/movement';

const PEER_PASS = 'peer-secret-1';
const CELL = '0,0';
const AWAY = '9,9';
const TAG = 16777216;
const entry = (i: number): ActorEntry => ({ ref: { index: i, contentFile: 0 }, pose: { x: 100, y: 100, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } });
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const refsIn = (c: TestClient) => c.inbox.actorBatches.flatMap((b) => b.batch.entries.map((e) => e.ref.index));
type Sets = { cellKey: string; sets: Record<string, number>; gen?: number };
const phaseSets = (peer: TestClient) => peer.inbox.events.filter((e) => e.name === 'ActorPhaseSets' && (e.value as Sets).cellKey === CELL).map((e) => e.value as Sets);

async function world(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world');
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 4096, 4096, 0);
  const grant = await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL);
  const epoch = (grant.value as { epoch: number }).epoch;
  const goTo = async (c: TestClient, name: string, cellKey: string) => {
    c.sendCellChange(cellKey, 4096, 4096, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cellKey), `${name} in ${cellKey}`);
  };
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await goTo(c, name, CELL);
    return { c, charId: server.roster.inWorld().find((p) => p.name === name)!.charId, name };
  };
  const peerResync = async (): Promise<Sets | undefined> => {
    peer.sendEvent('ResyncRequest', { cellKey: CELL });
    await peer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL);
    await settle(50);
    return phaseSets(peer).at(-1);
  };
  return { server, peer, epoch, join, goTo, peerResync };
}

for (const friend of [false, true]) {
  test(`phased cell, ${friend ? 'a friend stays' : 'alone'}: the enemy streams to the player after a leave and a return`, async (t) => {
    const { server, peer, epoch, join, goTo, peerResync } = await world(t);
    const a = await join('Avis');
    const b = friend ? await join('Brannoc') : undefined;
    server.phaseFacts.set(a.charId, CELL, 'c:42:0', { t: 'dead' }); // A killed a story creature here once
    await settle();
    await peerResync();
    const stream = async () => {
      const sets = phaseSets(peer).at(-1)?.sets ?? {};
      for (let i = 0; i < 6; i++) {
        peer.sendActorMoveBatch(epoch, [entry(7)]); // the hostile A pulls: untagged
        for (const id of Object.values(sets)) peer.sendActorMoveBatch(epoch + id * TAG, [entry(42)]);
        await settle(100);
      }
    };
    a.c.inbox.actorBatches.length = 0;
    await stream();
    assert.ok(refsIn(a.c).includes(7), `before: A gets the enemy ${JSON.stringify(refsIn(a.c))}`);
    await goTo(a.c, 'Avis', AWAY);
    await settle(2_500); // the peer pass releases A's key
    await peerResync();
    await goTo(a.c, 'Avis', CELL);
    await settle(2_500);
    await peerResync();
    a.c.inbox.actorBatches.length = 0;
    await stream();
    await settle(2_500);
    await stream();
    assert.ok(refsIn(a.c).includes(7), `after the return: A gets the enemy ${JSON.stringify(refsIn(a.c))} sets=${JSON.stringify(phaseSets(peer).at(-1))}`);
    assert.ok(!refsIn(a.c).includes(42), 'never the creature A killed');
    if (b) assert.ok(true);
  });
}

// The fork's own restore (OT3-816) when the fork is dropped while its member is behind a load
// screen: the 2 s sweep retires the copy as soon as they take the door, so this is the NORMAL way
// a private fight ends. Before OT3-1453 the restore went only to screens showing the cell, and the
// returning player's engine kept the body as the copy's fight had left it.
test('a fork dropped while its member is away is restored on their screen when they come back', async (t) => {
  const { server, join, goTo } = await world(t);
  const a = await join('Avis');
  const X = 'c:50:0';
  const restores = () => a.c.inbox.events.filter((e) => e.name === 'ObjectEnabled'
    && (e.value as { ref?: { __refnum?: { index?: number } } }).ref?.__refnum?.index === 50 && (e.value as { revive?: boolean }).revive === true);
  server.phaseFacts.set(a.charId, CELL, X, { t: 'forked', id: 'f1453' });
  await settle();
  await goTo(a.c, 'Avis', AWAY);
  await settle();
  a.c.inbox.events.length = 0;
  server.phaseFacts.clear(a.charId, CELL, X); // the sweep drops the fork: A is two cells away
  await settle(300);
  assert.equal(restores().length, 0, 'nothing reaches a screen that does not show the cell');
  await goTo(a.c, 'Avis', CELL);
  await a.c.waitUntil(() => restores().length > 0, 'A back: the body is restored (enabled, stood up)');
  // Paid once: another entry later sends nothing more.
  await goTo(a.c, 'Avis', AWAY);
  a.c.inbox.events.length = 0;
  await goTo(a.c, 'Avis', CELL);
  await settle(500);
  assert.equal(restores().length, 0, 'owed once, paid once');
});

test('a fork dropped while away is not "restored" over a fact the member holds again', async (t) => {
  const { server, join, goTo } = await world(t);
  const a = await join('Avis');
  const X = 'c:51:0';
  server.phaseFacts.set(a.charId, CELL, X, { t: 'forked', id: 'f1453b' });
  await settle();
  await goTo(a.c, 'Avis', AWAY);
  server.phaseFacts.clear(a.charId, CELL, X);
  server.phaseFacts.set(a.charId, CELL, X, { t: 'dead' }); // e.g. a held death written after all
  await settle(300);
  a.c.inbox.events.length = 0;
  await goTo(a.c, 'Avis', CELL);
  await settle(800);
  assert.ok(!a.c.inbox.events.some((e) => e.name === 'ObjectEnabled' && (e.value as { ref?: { __refnum?: { index?: number } } }).ref?.__refnum?.index === 51
    && (e.value as { enabled?: boolean }).enabled === true), 'a dead body is never stood up by the owed restore');
});
