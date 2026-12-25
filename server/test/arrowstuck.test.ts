// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 294: AN ARROW LEFT IN A PEER NPC IS THE SHOOTER'S. Vanilla puts a shot arrow in
// the victim's inventory (fProjectileThrownStoreChance) for the shooter to take back from the
// body. On the sim peer the avatar's arrow went into the shared NPC, so the holder's seed carried
// it and every character's copy of the corpse (OT3-82) held it: friend B looted A's arrows, and A
// got them back as well (a dupe per friend). Now the peer stores nothing and reports the arrow
// (PeerArrowStuck); the server puts it in the SHOOTER's copy only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const PASS = 'arrow-stuck-1';
const JELLY = 'ingred_scrib_jelly_01';
const ARROW = 'iron arrow';
type Items = { id: string; n: number }[];
type Result = { opId: number; ok: boolean; reason?: string };
const countIn = (items: Items, id: string): number => items.filter((i) => i.id === id).reduce((n, i) => n + i.n, 0);

test("an arrow stuck in a peer NPC is in the shooter's copy of the corpse only (finding 294)", async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 8 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const grant = (await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number };
  peer.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'scrib', cellKey: '0,0', x: 10, y: 20, z: 30, rotZ: 0, count: 1, actor: true });
  const net = ((await peer.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;

  const join = async (name: string): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0');
    return c;
  };
  const a = await join('arrow-a');
  const b = await join('arrow-b');

  // A's avatar lands two arrows that stick (the peer reports them; a client may not).
  peer.sendEvent('PeerArrowStuck', { net, cellKey: '0,0', by: a.playerId, item: ARROW });
  peer.sendEvent('PeerArrowStuck', { net, cellKey: '0,0', by: a.playerId, item: ARROW });
  b.sendEvent('PeerArrowStuck', { net, cellKey: '0,0', by: b.playerId, item: 'daedric arrow' }); // not a peer: dropped
  await new Promise((r) => setTimeout(r, 150));
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch: grant.epoch, net, deathNo: 1, killedRecordId: 'scrib' });
  for (const x of [a, b]) await x.waitEvent('WorldKillCount', (v) => (v as { refId: string }).refId === 'scrib');

  // A opens: the holder seeds the roll (no arrows: the peer stored none).
  a.sendEvent('ContainerOpen', { net, cellKey: '0,0', contents: [{ id: JELLY, n: 1 }] });
  await peer.waitEvent('ContainerSeedAsk');
  peer.sendEvent('ContainerOpen', { net, cellKey: '0,0', contents: [{ id: JELLY, n: 1 }] });
  const stA = (await a.waitEvent('ContainerState', (v) => (v as { net?: number }).net === net)).value as { items: Items };
  assert.equal(countIn(stA.items, ARROW), 2, `A's copy should hold A's two arrows: ${JSON.stringify(stA.items)}`);
  assert.equal(countIn(stA.items, JELLY), 1);

  b.sendEvent('ContainerOpen', { net, cellKey: '0,0', contents: [{ id: JELLY, n: 1 }] });
  const stB = (await b.waitEvent('ContainerState', (v) => (v as { net?: number }).net === net)).value as { items: Items };
  assert.equal(countIn(stB.items, ARROW), 0, `B's copy holds A's arrows: ${JSON.stringify(stB.items)}`);
  assert.equal(countIn(stB.items, 'daedric arrow'), 0, 'a client reported a stuck arrow');

  // A takes both; a third take finds them gone. B's take of an arrow is refused.
  a.sendEvent('ContainerOpRequest', { net, cellKey: '0,0', opId: 1, op: 'take', itemId: ARROW, n: 2 });
  const take = (await a.waitEvent('ContainerOpResult', (v) => (v as Result).opId === 1)).value as Result;
  assert.equal(take.ok, true, `A's take was refused: ${take.reason}`);
  b.sendEvent('ContainerOpRequest', { net, cellKey: '0,0', opId: 1, op: 'take', itemId: ARROW, n: 1 });
  const takeB = (await b.waitEvent('ContainerOpResult', (v) => (v as Result).opId === 1)).value as Result;
  assert.equal(takeB.ok, false, "B took A's arrow");

  // An arrow that sticks after A already has a copy goes straight into it.
  peer.sendEvent('PeerArrowStuck', { net, cellKey: '0,0', by: a.playerId, item: ARROW });
  await new Promise((r) => setTimeout(r, 150));
  a.sendEvent('ContainerOpen', { net, cellKey: '0,0' });
  const reA = (await a.waitEvent('ContainerState', (v) => (v as { net?: number; items: Items }).net === net
    && countIn((v as { items: Items }).items, ARROW) === 1)).value as { items: Items };
  assert.equal(countIn(reA.items, ARROW), 1);
});

// OT3-1063 finding 295: the held arrows were in server memory only; a restart before anyone
// looted the corpse lost them. They now live in the cell doc (stuckArrows), saved with it.
test('a stuck arrow survives a server restart before the corpse is looted (finding 295)', async (t) => {
  const dir = tmpDataDir();
  const cfg = {
    requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 8 } },
  };
  const REF = { __refnum: { index: 77, contentFile: 0 } };
  let server = await startServer(cfg);
  let peer = await TestClient.simPeer(server.port, PASS);
  peer.sendCellChange('0,0', 0, 0, 0);
  const grant = (await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number };
  const a = await TestClient.connect(server.port);
  a.playerId = (await a.joinAsNew('arrow-r', 'hunter22')).playerId;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0');
  peer.sendEvent('PeerArrowStuck', { ref: REF, cellKey: '0,0', by: a.playerId, item: ARROW });
  peer.sendEvent('PeerArrowStuck', { ref: REF, cellKey: '0,0', by: a.playerId, item: ARROW });
  await new Promise((r) => setTimeout(r, 150));
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch: grant.epoch, ref: REF, deathNo: 1, killedRecordId: 'scrib' });
  await a.waitEvent('WorldKillCount', (v) => (v as { refId: string }).refId === 'scrib');
  a.close(); peer.close();
  await server.close();

  server = await startServer(cfg);
  t.after(() => server.close());
  peer = await TestClient.simPeer(server.port, PASS, 'simpeer-world-2'); // the first one's account exists
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const a2 = await TestClient.connect(server.port);
  t.after(() => a2.close());
  a2.playerId = (await a2.joinExisting('arrow-r'))['playerId'] as number;
  await a2.waitEvent('PlayerList');
  a2.sendCellChange('0,0', 0, 0, 0);
  await a2.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0');
  a2.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [{ id: JELLY, n: 1 }] });
  await peer.waitEvent('ContainerSeedAsk');
  peer.sendEvent('ContainerOpen', { ref: REF, cellKey: '0,0', contents: [{ id: JELLY, n: 1 }] });
  const st = (await a2.waitEvent('ContainerState', (v) => (v as { items?: Items }).items !== undefined)).value as { items: Items };
  assert.equal(countIn(st.items, ARROW), 2, `the restart lost A's stuck arrows: ${JSON.stringify(st.items)}`);
});

// The engine and peer halves (outside server/: skipped when absent, as in the peer image build).
const combatCpp = new URL('../../openmw/apps/openmw/mwmechanics/combat.cpp', import.meta.url);
const avatarsLua = new URL('../../openmw/files/data/scripts/mp/avatars.lua', import.meta.url);
const globalLua = new URL('../../openmw/files/data/scripts/mp/global.lua', import.meta.url);
test("the peer never stores an avatar's arrow in the shared actor; it reports it (finding 294)",
  { skip: !existsSync(combatCpp) || !existsSync(avatarsLua) || !existsSync(globalLua) }, () => {
    const cpp = readFileSync(combatCpp, 'utf8');
    srcMatch(cpp, /if \(MWMP::isAvatar\(attacker\.getCellRef\(\)\.getRefNum\(\)\)\)\s*MWMP::recordStuckArrow\([^;]*;\s*else\s*victim\.getClass\(\)\.getContainerStore\(victim\)\.add\(projectile, 1\);/);
    const lua = readFileSync(avatarsLua, 'utf8');
    srcMatch(lua, /function M\.stuckArrowTick\(\)[\s\S]*?mp\.takeStuckArrows[\s\S]*?mp\.sendEvent\('PeerArrowStuck', \{ ref = addr\.ref, net = addr\.net,[\s\S]*?by = id, item = e\.item \}\)[\s\S]*?moveInto\(types\.Actor\.inventory\(v\)\)/);
    srcMatch(readFileSync(globalLua, 'utf8'), /tickStep\('av\.stuckArrowTick', av\.stuckArrowTick\)/);
  });
