// OT3-278 (wire F2): an ActorAI position claim reaches the holder only with a cause the server saw
// from the same player for the same NPC (its `move` ScriptEffect, or the open conversation), and
// a move into another cell only from a script the tables list as teleporting refs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { WorldState } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const NPC = { __refnum: { index: 4242, contentFile: 0 } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup(t: test.TestContext) {
  WorldState.POSITION_CAUSE_WAIT_MS = 300;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Mover');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  peer.inbox.events.length = 0;
  const claims = () => peer.inbox.events.filter((e) => e.name === 'ActorAI');
  const move = (script: string, cellName = '') => c.sendEvent('ScriptEffect', { ref: NPC, cellKey: '0,0', kind: 'move', args: { x: 1, y: 2, z: 3, ...(cellName ? { cellName } : {}) }, script });
  return { server, c, claims, move };
}

test('a position claim with no cause is dropped', async (t) => {
  const { c, claims } = await setup(t);
  c.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, position: { cell: 'some vault', x: 1, y: 2, z: 3 } });
  c.sendEvent('ActorAI', { ref: { __refnum: { index: 4243, contentFile: 0 } }, cellKey: '0,0', epoch: 0, position: { x: 5, y: 2, z: 3 } });
  await sleep(600);
  assert.equal(claims().length, 0);
});

test('the honest order: claim first, its move effect right after, reaches the holder', async (t) => {
  const { c, claims, move } = await setup(t);
  c.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, position: { x: 100, y: 200, z: 3 } });
  move('fargothscript');
  await sleep(150);
  assert.equal(claims().length, 1, 'same-cell move with a script cause');
});

test('into another cell: only a script the tables list as teleporting', async (t) => {
  const { server, c, claims, move } = await setup(t);
  server.world.moveScripts = () => new Set(['lorkhanheart']);
  move('fargothscript', 'some vault');
  c.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, position: { cell: 'some vault', x: 1, y: 2, z: 3 } });
  await sleep(150);
  assert.equal(claims().length, 0, 'an unlisted script does not license a cross-cell move');
  move('@dialogue:greeting', 'some vault');
  c.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, position: { cell: 'some vault', x: 1, y: 2, z: 3 } });
  await sleep(150);
  assert.equal(claims().length, 0, 'a dialogue result moving an NPC not in the conversation');
  move('lorkhanheart', "akulakhan's chamber");
  c.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, position: { cell: "akulakhan's chamber", x: 1, y: 2, z: 3 } });
  await sleep(150);
  assert.equal(claims().length, 1);
});

test('observe mode counts and lets the claim through', async (t) => {
  const { server, c, claims } = await setup(t);
  server.world.positionClaimCheck = 'observe';
  c.sendEvent('ActorAI', { ref: NPC, cellKey: '0,0', epoch: 0, position: { x: 1, y: 2, z: 3 } });
  await sleep(600);
  assert.equal(claims().length, 1);
});
