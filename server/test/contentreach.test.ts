// OT3-278 (wire F3): a container, door or item the game files placed is reach-checked against
// where the files put it (ref-positions.json), graded for latency and Telekinesis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';

test('content table: ref positions, re-keyed into the world list, case-insensitive cells', () => {
  const t = ContentTable.defaults();
  t.setRefPositions({ 'Balmora, Guild': { 'c:5:0': [1, 2, 3] }, '0,0': { 'c:6:0': [10, 20, 30], 'c:7:0': ['x', 1, 2] } });
  assert.deepEqual(t.refPosition('balmora, guild', 'c:5:0'), { x: 1, y: 2, z: 3 });
  assert.equal(t.refPosition('0,0', 'c:7:0'), undefined);
  t.adoptContentList(['builtin.omwscripts', 'Morrowind.esm']);
  assert.deepEqual(t.refPosition('0,0', 'c:6:1'), { x: 10, y: 20, z: 30 }, 'Morrowind.esm is 1 on the wire');
});

test('ContainerOpen / DoorState far from the content position: observed, refused under enforce', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const CHEST = { __refnum: { index: 77, contentFile: 0 } };
  const DOOR = { __refnum: { index: 78, contentFile: 0 } };
  server.world.contentRefPos = (cell, key) => cell === '0,0' && (key === 'c:77:0' || key === 'c:78:0') ? { x: 5000, y: 5000, z: 0 } : undefined;
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Looter');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  const me = server.roster.inWorld().find((p) => p.name === 'Looter')!;
  me.pose = { ...(me.pose ?? { rotZ: 0 }), x: 0, y: 0, z: 0 } as typeof me.pose;
  const doors = () => c.inbox.events.filter((e) => e.name === 'DoorState').length;
  // observe (the default): let through
  c.sendEvent('DoorState', { ref: DOOR, cellKey: '0,0', open: true });
  await c.waitEvent('DoorState');
  server.world.reachCheck = 'enforce';
  c.inbox.events.length = 0;
  c.sendEvent('DoorState', { ref: DOOR, cellKey: '0,0', open: false });
  c.sendEvent('ContainerOpen', { ref: CHEST, cellKey: '0,0', contents: [{ id: 'gold_001', n: 40 }] });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(doors(), 0, 'a door 7000 units away');
  assert.equal(c.inbox.events.filter((e) => e.name.startsWith('Container')).length, 0, 'a chest 7000 units away');
  // Honest: standing at it (or within Telekinesis range) passes.
  me.pose = { ...me.pose!, x: 4000, y: 4000, z: 0 };
  c.sendEvent('DoorState', { ref: DOOR, cellKey: '0,0', open: false });
  await c.waitEvent('DoorState');
});

// OT3-1063 finding 901: 575 of the crates a retail trader sells from stand past 800 units from the
// trader, many outside the walls (Arrille's: 5400 units off). The trade window sells from them.
test('finding 901: buying from the trader one talks to is no reach, wherever the crate stands', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60, reachCheck: 'enforce' } } });
  t.after(() => server.close());
  const ARRILLE = { __refnum: { index: 70, contentFile: 0 } };
  const CRATE = { __refnum: { index: 77, contentFile: 0 } };
  const SHELF = { __refnum: { index: 79, contentFile: 0 } };
  server.world.contentRefPos = (cell, key) => cell === '0,0' && (key === 'c:77:0' || key === 'c:79:0') ? { x: 0, y: 5400, z: -400 } : undefined;
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Buyer');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  const me = server.roster.inWorld().find((p) => p.name === 'Buyer')!;
  me.pose = { ...(me.pose ?? { rotZ: 0 }), x: 0, y: 0, z: 0 } as typeof me.pose;
  const open = () => c.sendEvent('ContainerOpen', { ref: CRATE, cellKey: '0,0', contents: [{ id: 'iron_tanto', n: 2 }] });
  open();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(c.inbox.events.filter((e) => e.name === 'ContainerState').length, 0, 'nobody to buy from: out of reach');
  c.sendEvent('DialogueLock', { ref: ARRILLE, cellKey: '0,0', want: true });
  await c.waitEvent('DialogueLockResult');
  open();
  await c.waitEvent('ContainerState');
  c.sendEvent('ContainerOpRequest', { ref: CRATE, cellKey: '0,0', opId: 1, op: 'take', itemId: 'iron_tanto', n: 1 });
  assert.equal(((await c.waitEvent('ContainerOpResult')).value as { ok: boolean }).ok, true);
  c.inbox.events.length = 0;
  c.sendEvent('ObjectTakeRequest', { ref: SHELF, cellKey: '0,0', opId: 2, recordId: 'iron_dagger', count: 1 });
  await c.waitEvent('ObjectTakeResult', (v) => (v as { ok?: boolean }).ok === true);
  c.sendEvent('DoorState', { ref: CRATE, cellKey: '0,0', open: true });
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(c.inbox.events.filter((e) => e.name === 'DoorState').length, 0, 'a door is no trade');
});

// OT3-1063 finding 908: the live log's two reaches of 2726 and 3513 units at the stump in Seyda Neen.
// Fargoth's lookout script puts his savings into it while the player watches from the lighthouse; the
// player's engine reports the container a script changed. That is no hand at all.
test('finding 908: a script that fills a container far from its player is no reach; a hand still is', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60, reachCheck: 'enforce' } } });
  t.after(() => server.close());
  const STUMP = { __refnum: { index: 77, contentFile: 0 } };
  server.world.contentRefPos = (cell, key) => cell === '0,0' && key === 'c:77:0' ? { x: 0, y: 3513, z: 0 } : undefined;
  const notes: string[] = [];
  server.world.setModerationNote((_a, kind) => { notes.push(kind); });
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Watcher');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  const me = server.roster.inWorld().find((p) => p.name === 'Watcher')!;
  me.pose = { ...(me.pose ?? { rotZ: 0 }), x: 0, y: 0, z: 0 } as typeof me.pose;
  const op = (opId: number, body: Record<string, unknown>) => c.sendEvent('ContainerOpRequest', { ref: STUMP, cellKey: '0,0', opId, ...body } as never);
  const result = async (opId: number) => ((await c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok;
  // The first report is the container as it stands now, then each change by itself.
  c.sendEvent('ContainerOpen', { ref: STUMP, cellKey: '0,0', contents: [{ id: 'gold_001', n: 300 }], script: true });
  await c.waitEvent('ContainerState');
  op(1, { op: 'put', itemId: 'ring_keley', n: 1, script: true });
  assert.equal(await result(1), true);
  assert.deepEqual(notes.filter((k) => k === 'object_reach'), [], 'nothing held against an honest player');
  // Saying "script" does not lengthen anybody's arm: a take from no quest's container stays a reach.
  op(2, { op: 'take', itemId: 'gold_001', n: 300, script: true });
  op(3, { op: 'take', itemId: 'gold_001', n: 300 });
  c.sendEvent('ContainerOpen', { ref: STUMP, cellKey: '0,0', contents: [] });
  await new Promise((r) => setTimeout(r, 300));
  // Finding 1501: refused in so many words, for an unanswered take stays in the pack as well.
  const told = c.inbox.events.flatMap((e) => e.name === 'ContainerOpResult' ? [e.value as { opId: number; ok: boolean }] : []).filter((r) => [2, 3].includes(r.opId));
  assert.deepEqual(told.map((r) => r.ok), [false, false]);
  assert.equal(notes.filter((k) => k === 'object_reach').length, 3);
});
