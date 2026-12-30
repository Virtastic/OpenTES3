// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// MODIFIED-CLIENT RED TEAM (MP-BACKLOG 358-370): each block is one row, asserting the refusal
// AND that the honest shape of the same message still lands. Server-side rules only; the peer
// half (global.lua stacking, #359) is covered by the Lua runner's source checks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';
import { scriptJumpExplains } from '../src/net/connection';

const PEER_PASS = 'peer-secret-1';
const TOKEN = 'redteam-dash';

// What moderation recorded against an account (the dashboard overview's anomaly counts). The
// refusals below are what a cheat meets; this is what the operator is told -- asserted too
// (MP-READINESS-AUDIT: 9 of 13 signals were never checked).
async function anomaliesOf(port: number, token: string, account: string): Promise<Record<string, number>> {
  const r = await fetch(`http://127.0.0.1:${port}/admin/api/overview`, { headers: { authorization: `Bearer ${token}` } });
  const o = await r.json() as { players: { account: string; anomalies: Record<string, number> }[] };
  return o.players.find((p) => p.account === account)?.anomalies ?? {};
}
const NPC_REF = { __refnum: { index: 300, contentFile: 0 } };
const NPC2_REF = { __refnum: { index: 301, contentFile: 0 } };

async function boot(t: { after(fn: () => unknown): void }, extra: Record<string, unknown> = {}, override: Record<string, unknown> = {}) {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 }, server: { password: PEER_PASS }, admin: { dashboardToken: TOKEN }, ...override }, ...extra });
  t.after(() => server.close());
  return { server, dataDir };
}

async function join(t: { after(fn: () => unknown): void }, server: RunningServer, name: string, cell = '0,0', x = 0, y = 0, z = 0) {
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { welcome, playerId } = await c.joinAsNew(name);
  c.playerId = playerId;
  await c.waitEvent('PlayerList');
  c.sendCellChange(cell, x, y, z);
  await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
  return { c, charId: String(welcome['characterId']) };
}

// A chat line rides the same per-connection FIFO: once the watcher sees it, anything sent
// before it has been handled.
async function fence(from: TestClient, watcher: TestClient) {
  const text = `fence-${Math.random().toString(36).slice(2)}`;
  from.sendEvent('ChatSend', { text, channel: 'global' });
  await watcher.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
}
const settle = () => new Promise((r) => setTimeout(r, 250));

test('#358 a gold delta past a merchant purse is refused; a real sale is not', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await join(t, server, 'Croesus');
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 400 }] });
  await settle();
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 10400 }] }); // Mudcrab's whole purse
  await settle();
  // OT3-278 (F3): held back past the gold budget (not refused whole), and the client is told.
  const refused = c.waitEvent('Refused');
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 100_000_000 }] });
  assert.equal(((await refused).value as { held?: boolean }).held, true);
  await server.flush();
  const g = (readPlayerDoc(dataDir, charId)?.['inventory'] as { n: number }[])[0]!.n;
  assert.ok(g <= 10400 + 40_000 + 1000, `the hoard landed: ${g}`);
});

test('#359 an active effect needs a source the player has, and adds are budgeted by magnitude', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const { c } = await join(t, server, 'Mage');
  peer.inbox.events.length = 0;
  c.sendEvent('PlayerActiveSpells', { add: [{ key: '1', id: 'npc_only_spell', effects: [0] }], remove: [] });
  await fence(c, peer);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'AvatarActiveSpells').length, 0, 'an unknown source reached the avatar');
  // OT3-278 (false-positives F13): not silent: the client is told, and staff see it on the roster.
  // The Refused rides c's socket and the fence was seen on the peer's: two sockets have no order
  // between them, so the fence does not prove the Refused has ARRIVED (it was sent first). Waited for.
  await c.waitEvent('Refused', (v) => (v as { what?: string }).what === 'active_spell_unknown')
    .catch(() => assert.fail('the client was not told'));
  const ov = await (await fetch(`http://127.0.0.1:${server.port}/admin/api/overview`, { headers: { authorization: `Bearer ${TOKEN}` } })).json() as
    { players: { account: string; refusals: { check: string }[] }[] };
  assert.ok(ov.players.find((p) => p.account === 'mage')?.refusals.some((r) => r.check === 'active_spell_unknown'), 'not on the staff roster');
  // A custom record minted by this account: its real magnitude prices the add.
  c.sendEvent('RecordCreate', { tempId: 1, kind: 'spell', data: { name: 'big fortify', cost: 500,
    effects: Array.from({ length: 8 }, () => ({ id: 'fortifyhealth', magnitudeMin: 100, magnitudeMax: 100, duration: 60 })) } });
  const rid = ((await c.waitEvent('RecordCreateAck')).value as { recordNetId: string }).recordNetId;
  c.sendEvent('PlayerSpellbook', { add: [rid], remove: [] });
  await settle();
  c.sendEvent('PlayerActiveSpells', { add: [{ key: '2', id: rid, effects: [0, 1, 2, 3, 4, 5, 6, 7] }], remove: [] });
  await peer.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number }).id === c.playerId);
  // OT3-278 (false-positives F7): an honest second (third, fourth) maximal self-buff in the window
  // reaches the avatar whole; past the 4,000 budget the add is CLAMPED and the client told.
  for (let k = 3; k <= 6; k++) {
    peer.inbox.events.length = 0;
    c.sendEvent('PlayerActiveSpells', { add: [{ key: String(k), id: rid, effects: [0, 1, 2, 3, 4, 5, 6, 7] }], remove: [] });
    const ev = await peer.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number }).id === c.playerId);
    const op = (ev.value as { add: { mags?: number[] }[] }).add[0]!;
    assert.equal(op.mags, undefined, `buff ${k} was cut although under the budget`);
  }
  const told = c.waitEvent('Refused', (v) => (v as { what?: string }).what === 'active_spell_magnitude');
  peer.inbox.events.length = 0;
  c.sendEvent('PlayerActiveSpells', { add: [{ key: '7', id: rid, effects: [0, 1, 2, 3, 4, 5, 6, 7] }], remove: [] }); // 5,600 in the window
  const ev = await peer.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number }).id === c.playerId);
  const mags = (ev.value as { add: { mags?: number[] }[] }).add[0]!.mags!;
  assert.ok(mags.reduce((a, b) => a + b, 0) <= 0, `the magnitude budget did not hold: ${JSON.stringify(mags)}`);
  await told;
});

// A potion looted (or bought) and drunk before the 2 s inventory snapshot was never in the doc:
// its effect was refused as active_spell_unknown and the avatar never got it. The acquisition
// credit (PlayerItemAcquired) is the same item, reported the moment it arrived.
test('an effect from an item credited since the last snapshot reaches the avatar', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const { c } = await join(t, server, 'Drinker');
  c.sendEvent('PlayerItemAcquired', { id: 'p_levitation_s', n: 1 });
  peer.inbox.events.length = 0;
  c.sendEvent('PlayerActiveSpells', { add: [{ key: '1', id: 'p_levitation_s', effects: [0] }], remove: [] });
  await peer.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number }).id === c.playerId, 2000);
});

test('#360 record caps: effects, magnitude, cost floor, armor, charge, speed, reach', async (t) => {
  const { server } = await boot(t);
  const { c } = await join(t, server, 'Smith');
  await c.waitEvent('RecordsSync');
  const fx = (n: number, mag = 50, dur = 10) => Array.from({ length: n }, () => ({ id: 'fortifyhealth', magnitudeMin: mag, magnitudeMax: mag, duration: dur }));
  const bad = [
    { tempId: 1, kind: 'spell', data: { name: 'nine', effects: fx(9) } },
    { tempId: 2, kind: 'spell', data: { name: 'mag', effects: fx(1, 101) } },
    { tempId: 3, kind: 'spell', data: { name: 'dur', effects: fx(1, 10, 1441) } },
    { tempId: 4, kind: 'spell', data: { name: 'free', cost: 1, effects: fx(1, 100, 1440) } },
    { tempId: 5, kind: 'armor', data: { name: 'wall', baseArmor: 101 } }, // OT3-581: retail maximum 100
    { tempId: 6, kind: 'enchantment', data: { name: 'battery', charge: 1501, effects: fx(1) } }, // finding 907: Almalexia's soul is 1500
    { tempId: 7, kind: 'weapon', data: { name: 'fast', speed: 3.5 } }, // OT3-581: retail 2.7
    { tempId: 8, kind: 'weapon', data: { name: 'long', reach: 3 } },
  ];
  for (const r of bad) c.sendEvent('RecordCreate', r);
  const good = [
    { tempId: 11, kind: 'spell', data: { name: 'max', cost: 12000, effects: fx(8, 100, 1440) } }, // floor: 8 x 100 x 1440 / 100
    { tempId: 12, kind: 'spell', data: { name: 'auto', isAutocalc: true, cost: 0, effects: fx(1, 100, 1440) } },
    { tempId: 13, kind: 'armor', data: { name: 'plate', baseArmor: 100 } },
    { tempId: 14, kind: 'weapon', data: { name: 'blade', speed: 2, reach: 2, chopMaxDamage: 60 } },
  ];
  for (const r of good) c.sendEvent('RecordCreate', r);
  await fence(c, c);
  await settle();
  const acks = c.inbox.events.filter((e) => e.name === 'RecordCreateAck').map((e) => (e.value as { tempId: number }).tempId).sort((a, b) => a - b);
  assert.deepEqual(acks, [11, 12, 13, 14]);
});

test('#361 (past the join grace) the jump is refused unless a cast, door or conversation preceded it', async (t) => {
  const { server } = await boot(t);
  const { c: a } = await join(t, server, 'Jumper');
  const { c: b } = await join(t, server, 'Watcher');
  // The join grace is real time; the server reads player.joinedWorldAt. Rewind it through the
  // roster rather than sleeping 15 s.
  const me = server.roster.get(a.playerId)!;
  me.joinedWorldAt = Date.now() - 60_000;
  me.lastDeclared = { x: 0, y: 0, z: 0, at: Date.now() - 60_000 }; // ...and has stood there since
  b.inbox.events.length = 0;
  a.sendCellChange('0,0', 3000, 0, 0); // through the walls
  await fence(a, b);
  assert.equal(b.inbox.events.filter((e) => e.name === 'PlayerCellChange' && (e.value as { id?: number }).id === a.playerId).length, 0,
    'a declared teleport with no cause was relayed');
  assert.equal((await anomaliesOf(server.port, TOKEN, 'jumper')).cell_jump, 1, 'the refused jump is recorded for moderation');
  a.sendEvent('CombatCast', { spellId: 'recall', casterId: a.playerId, kind: 'spell' }); // Recall
  a.sendCellChange('0,0', 3000, 0, 0);
  await b.waitEvent('PlayerCellChange', (v) => (v as { id?: number; x?: number }).id === a.playerId && (v as { x?: number }).x === 3000);
  a.sendEvent('DoorState', { ref: NPC_REF, cellKey: '0,0', open: true }); // a door used
  a.sendCellChange('0,0', 0, 3000, 0);
  await b.waitEvent('PlayerCellChange', (v) => (v as { id?: number; y?: number }).id === a.playerId && (v as { y?: number }).y === 3000);
  a.sendEvent('DialogueLock', { ref: NPC2_REF, cellKey: '0,0', want: true }); // a guild guide
  await a.waitEvent('DialogueLockResult');
  a.sendCellChange('0,0', 0, 0, 3000);
  await b.waitEvent('PlayerCellChange', (v) => (v as { id?: number; z?: number }).id === a.playerId && (v as { z?: number }).z === 3000);
  // Prod 2026-10-20: a silt strider picked after a long look at the destinations. The window is
  // still open but was opened well past 5 s ago: the open conversation explains the jump.
  me.lastDialogueAt = Date.now() - 60_000;
  me.lastCastAt = undefined; me.lastDoorAt = undefined;
  me.lastDeclared = { x: 0, y: 0, z: 3000, at: Date.now() - 60_000 };
  a.sendCellChange('0,0', 4000, 4000, 3000);
  await b.waitEvent('PlayerCellChange', (v) => (v as { id?: number; x?: number }).id === a.playerId && (v as { x?: number }).x === 4000);
});

// Prod 2026-10-20: an honest Icarian Flight (~8000 u/s) declares a same-cell jump every frame,
// and the peer's avatar (which does not fly) overwrote player.pose between them -- every later
// frame was refused against that stuck spot, 81 times in two flights. A stream of declarations
// no faster than the engine moves is motion; a hop from standing still is not.
test('a same-cell jump stream at flight speed is accepted; a jump from standing still is not', async (t) => {
  const { server } = await boot(t);
  const { c: a } = await join(t, server, 'Flyer');
  const { c: b } = await join(t, server, 'Watcher');
  const me = server.roster.get(a.playerId)!;
  me.joinedWorldAt = Date.now() - 60_000;
  const relayed = (x: number) => b.waitEvent('PlayerCellChange', (v) => (v as { id?: number; x?: number }).id === a.playerId && (v as { x?: number }).x === x);
  a.sendCellChange('0,0', 100, 0, 0); // the take-off frame, beside where they stood
  await relayed(100);
  for (const x of [600, 1100, 1600]) { // ~500 u a frame
    a.sendCellChange('0,0', x, 0, 0);
    await relayed(x);
    // the avatar did not fly: between frames the peer's pose drags player.pose back to the start
    me.pose = { ...me.pose!, x: 0, y: 0, z: 0 };
  }
  await new Promise((r) => setTimeout(r, 300)); // a 300 ms hitch mid-flight: 2,500 u in one frame
  a.sendCellChange('0,0', 4100, 0, 0);
  await relayed(4100);
  assert.equal((await anomaliesOf(server.port, TOKEN, 'flyer')).cell_jump ?? 0, 0, 'an honest flight was flagged');

  // Landed, and stood for a minute: a jump from here is a teleport again.
  me.lastDeclared = { ...me.lastDeclared!, at: Date.now() - 60_000 };
  me.pose = { ...me.pose!, x: 4100, y: 0, z: 0 };
  b.inbox.events.length = 0;
  a.sendCellChange('0,0', 4100, 3000, 0);
  await fence(a, b);
  assert.equal(b.inbox.events.filter((e) => e.name === 'PlayerCellChange' && (e.value as { id?: number }).id === a.playerId).length, 0,
    'a jump from standing was relayed');
  assert.equal((await anomaliesOf(server.port, TOKEN, 'flyer')).cell_jump, 1);
  // ...and faster than the engine moves is not a flight either: 20,000 u straight after a frame.
  a.sendCellChange('0,0', 4100, 0, 0); // where they stand (0 u: accepted, and a fresh baseline)
  await relayed(4100);
  a.sendCellChange('0,0', 4100, 0, 20_000);
  await fence(a, b);
  assert.equal((await anomaliesOf(server.port, TOKEN, 'flyer')).cell_jump, 2, 'a hop past engine speed was accepted');
});

// Prod 2026-10-26: a guard killed a player, the respawn plugin sent them to town, and the peer's
// first living bar report cleared resurrectedAt 114 ms later -- before the client's move to the
// respawn point arrived. The move was refused (dist 1216), the avatar stayed at the death spot
// and the player's swings never landed. The respawn has its own stamp; a refused jump hands the
// owner back the server's spot so the two never stay split.
test('a respawn move is explained after resurrectedAt clears; a refused jump corrects the owner', async (t) => {
  const { server } = await boot(t);
  const { c: a } = await join(t, server, 'Respawned');
  const { c: b } = await join(t, server, 'Watcher');
  const me = server.roster.get(a.playerId)!;
  me.joinedWorldAt = Date.now() - 60_000;
  me.lastDeclared = { x: 0, y: 0, z: 0, at: Date.now() - 60_000 };
  me.pose = { ...me.pose!, x: 0, y: 0, z: 0 };
  me.respawnAt = Date.now(); me.resurrectedAt = undefined; // the bar report already cleared it
  a.sendCellChange('0,0', 3000, 0, 0);
  await b.waitEvent('PlayerCellChange', (v) => (v as { id?: number; x?: number }).id === a.playerId && (v as { x?: number }).x === 3000);

  me.respawnAt = undefined;
  me.lastDeclared = { ...me.lastDeclared!, at: Date.now() - 60_000 };
  me.pose = { ...me.pose!, x: 3000, y: 0, z: 0 };
  a.inbox.stateBatches.length = 0;
  a.sendCellChange('0,0', 3000, 3000, 0);
  await fence(a, b);
  // The correction rides a's socket and the fence was seen on b's (no order between two sockets): waited for.
  await a.waitUntil(() => a.inbox.stateBatches.some((sb) => sb.entries.some((e) => e.id === a.playerId && Math.abs(e.pose.x - 3000) < 1 && Math.abs(e.pose.y) < 1)),
    'the snap-back').catch(() => assert.fail('the refused jump did not send the owner back to the spot the server holds'));
});

// #362 spellbook half: pins playerstate.ts handleSpellbook's byAccount check (commit 56e147e1) --
// a custom record minted by ANOTHER account is refused (StateRefused{PlayerSpellbook}, anomaly
// spellbook_foreign_record) and never lands in the doc; the minter's own add still does.
test('#362 a spellbook add of another account\'s custom record is refused; the minter\'s own lands', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c: a, charId: aChar } = await join(t, server, 'Spellmaker');
  const { c: b, charId: bChar } = await join(t, server, 'Copycat');
  a.sendEvent('RecordCreate', { tempId: 1, kind: 'spell', data: { name: 'private bolt', cost: 10,
    effects: [{ id: 'firedamage', magnitudeMin: 5, magnitudeMax: 10, duration: 1 }] } });
  const rid = ((await a.waitEvent('RecordCreateAck')).value as { recordNetId: string }).recordNetId;

  const refused = b.waitEvent('StateRefused');
  b.sendEvent('PlayerSpellbook', { add: [rid], remove: [] });
  assert.equal(((await refused).value as { kind?: string }).kind, 'PlayerSpellbook');
  a.sendEvent('PlayerSpellbook', { add: [rid], remove: [] });
  await fence(a, a);
  await settle();
  await server.flush();
  assert.deepEqual(readPlayerDoc(dataDir, bChar)?.['spells'] ?? [], [], "the foreign record landed in the copycat's book");
  assert.deepEqual(readPlayerDoc(dataDir, aChar)?.['spells'], [rid], "the minter's own add was refused");
});

// #363 position half: pins worldstate.ts MAX_POSITION_CLAIMS_PER_MIN = 5 (commit 56e147e1) --
// a script's PositionCell fires once, a loop does not: the 6th claim in a minute is dropped
// (anomaly position_claim) while the first 5 reach the holder.
test('#363 a non-holder\'s position claims are bounded to 5 a minute', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const { c } = await join(t, server, 'Teleporter');
  peer.inbox.events.length = 0;
  c.sendEvent('ScriptEffect', { ref: NPC_REF, cellKey: '0,0', kind: 'move', args: { x: 0, y: 0, z: 0 }, script: 'somescript' }); // OT3-278: the cause
  for (let i = 1; i <= 6; i++) c.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: NPC_REF, position: { x: i, y: 0, z: 0 } });
  await fence(c, peer);
  const got = peer.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => (e.value as { position: { x: number } }).position.x);
  assert.deepEqual(got, [1, 2, 3, 4, 5], 'the first five relay, the sixth is dropped');
});

// OT3-1063 (docs/sp-with-friends/005): TELEKINESIS. A loose object (dropped, spawned, moved) taken
// from past the hand's 512 u, within what Telekinesis reaches (~2400 u for a 100 ft spell), was
// refused as unreachable and noted for moderation. It is taken, counted, and nobody is flagged.
test('a loose object taken from Telekinesis range (1500 u) is taken, not refused or flagged', async (t) => {
  const { server } = await boot(t);
  const { c } = await join(t, server, 'Lifter', '5,6');
  await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '5,6');
  c.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'gold_001', cellKey: '5,6', x: 1500, y: 0, z: 0, rotZ: 0, count: 1 });
  const id = ((await c.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;
  c.sendEvent('ObjectTakeRequest', { opId: 1, net: id, cellKey: '5,6' });
  const r = (await c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === 1)).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, true, `refused: ${r.reason}`);
  assert.equal((await anomaliesOf(server.port, TOKEN, 'lifter')).object_reach ?? 0, 0, 'an honest Telekinesis take was flagged');
});

test('#364 a loose object must be within reach; a streamed actor is not an object', async (t) => {
  const { server } = await boot(t);
  // The peer anchors 5,5; the (still-in-chargen) human stands in the neighbour 5,6, which the
  // peer therefore does not hold -- so both the reach rule and the actor rule are exercised
  // against a cell the player can see but does not simulate.
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('5,5', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '5,5')).value as { epoch: number }).epoch;
  const { c } = await join(t, server, 'Reacher', '5,6');
  await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '5,6');
  c.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'gold_001', cellKey: '5,6', x: 3000, y: 0, z: 0, rotZ: 0, count: 1 });
  const farId = ((await c.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;
  c.sendEvent('ObjectSpawnRequest', { tempId: 2, recordId: 'gold_001', cellKey: '5,6', x: 100, y: 0, z: 0, rotZ: 0, count: 1 });
  const nearId = ((await c.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;
  c.sendEvent('ObjectTakeRequest', { opId: 1, net: farId, cellKey: '5,6' });
  const far = (await c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === 1)).value as { ok: boolean; reason?: string };
  assert.equal(far.ok, false); assert.equal(far.reason, 'unreachable');
  assert.ok(((await anomaliesOf(server.port, TOKEN, 'reacher')).object_reach ?? 0) >= 1, 'an out-of-reach take is recorded for moderation');
  c.sendEvent('ObjectMove', { net: nearId, cellKey: '5,6', x: 4000, y: 0, z: 0, rotZ: 0 }); // across the cell: refused
  c.sendEvent('ObjectTakeRequest', { opId: 2, net: nearId, cellKey: '5,6' });
  assert.equal(((await c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === 2)).value as { ok: boolean }).ok, true, 'a reachable object was refused (or the far move landed)');
  // An actor the holder streams: the first accepted batch of a cell records its refs.
  peer.sendActorMoveBatch(epoch, [{ ref: { index: 300, contentFile: 0 }, pose: { x: 10, y: 10, z: 0, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 } }]);
  await settle();
  c.sendEvent('ObjectDelete', { ref: NPC_REF, cellKey: '5,5' });
  c.sendEvent('ObjectTakeRequest', { opId: 3, ref: NPC_REF, cellKey: '5,5' });
  const actor = (await c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === 3)).value as { ok: boolean; reason?: string };
  assert.equal(actor.ok, false, 'a streamed actor was taken as loot');
  assert.ok(((await anomaliesOf(server.port, TOKEN, 'reacher')).actor_ref ?? 0) >= 1, 'taking a streamed actor is recorded for moderation');
  c.sendEvent('ResyncRequest', { cellKey: '5,5' });
  const state = (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '5,5')).value as { deleted: string[] };
  assert.equal(state.deleted.length, 0, 'a streamed actor was tombstoned');
});

test('#365 a first-open stack past 100 of anything but gold is clamped, the container still canonical', async (t) => {
  const { server } = await boot(t);
  const { c } = await join(t, server, 'Opener');
  await c.waitEvent('WorldCellState');
  c.sendEvent('ContainerOpen', { ref: NPC_REF, cellKey: '0,0', contents: [{ id: 'daedric_helm', n: 101 }] });
  c.sendEvent('ContainerOpen', { ref: NPC2_REF, cellKey: '0,0', contents: [{ id: 'gold_001', n: 5000 }, { id: 'arrow', n: 100 }] });
  await fence(c, c);
  c.sendEvent('ResyncRequest', { cellKey: '0,0' });
  const state = (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { containers: Record<string, { items: { id: string; n: number }[] }> };
  // #344 keeps big containers canonical (a 65+-stack merchant is real); #365 only refuses to
  // trust the COUNT of one stack: 101 daedric helms become 100, the arrows stay 100.
  assert.deepEqual(Object.keys(state.containers).sort(), ['c:300:0', 'c:301:0'].sort(), 'both containers became canonical');
  const helms = state.containers['c:300:0']?.items.find((i) => i.id === 'daedric_helm');
  assert.equal(helms?.n, 100, 'the implausible stack was clamped, not trusted');
  assert.equal((await anomaliesOf(server.port, TOKEN, 'opener')).container_first_open, 1, 'the clamp is recorded once, for the helms only');
});

// OT3-51: the record is the character's own; the peer (which hunts the avatar) is who hears it.
const crimesAt = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'CrimeUpdate').length;

test('#366 a human lowers their bounty only out of a conversation', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const { c: a } = await join(t, server, 'Thief');
  const { c: b } = await join(t, server, 'Friend');
  a.sendEvent('CrimeUpdate', { bounty: 40 });
  await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 40);
  peer.inbox.events.length = 0;
  a.sendEvent('CrimeUpdate', { bounty: 0 }); // forgiveness by declaration
  // #386: the refusal echoes the record to the sender, so a script pardon's client does not
  // keep 0 while the peer keeps hunting.
  const echo = (await a.waitEvent('CrimeUpdate')).value as { bounty: number };
  assert.deepEqual(echo, { bounty: 40 }, 'the refused drop was not corrected on the sender');
  assert.equal((await anomaliesOf(server.port, TOKEN, 'thief')).crime_drop, 1, 'the refused pardon is recorded for moderation');
  await fence(a, b);
  await settle();
  assert.equal(crimesAt(peer), 0, 'a bare drop cleared the record');
  assert.equal(crimesAt(b), 0, "another player never hears someone else's record");
  a.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true }); // the guard
  await a.waitEvent('DialogueLockResult');
  a.sendEvent('CrimeUpdate', { bounty: 0 }); // the fine is paid
  assert.equal(((await peer.waitEvent('CrimeUpdate')).value as { bounty: number }).bounty, 0);
});

// OT3-593 (s182): GOING TO JAIL forfeits the bounty at once (World::goToJail sets it to 0 on its
// first call, while the guard's window is still open); Tribunal's GoToJailWhenDone (Karrod) does
// it the frame after the window closes. Both stand. The same forfeit with no conversation (the
// harness `jail` hook used bare) is the declaration #366 refuses.
test('OT3-593 a jail forfeit in a guard conversation, or just after it closes, lowers the bounty; a bare one does not', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const { c: a } = await join(t, server, 'Jailbird');
  const { c: b } = await join(t, server, 'Friend');
  const zeroAtPeer = () => peer.inbox.events.filter((e) => e.name === 'CrimeUpdate' && (e.value as { bounty: number }).bounty === 0).length;
  a.sendEvent('CrimeUpdate', { bounty: 300 });
  await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 300);
  // Bare: refused, the record echoed back.
  a.sendEvent('CrimeUpdate', { bounty: 0, base: 300 });
  assert.equal(((await a.waitEvent('CrimeUpdate')).value as { bounty: number }).bounty, 300, 'a bare jail forfeit was not refused');
  await fence(a, b);
  await settle();
  assert.equal(zeroAtPeer(), 0, 'a bare forfeit cleared the record');
  // "Go to Jail." chosen in the guard's window: the forfeit lands while the lock is held.
  a.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true });
  assert.equal(((await a.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  a.sendEvent('CrimeUpdate', { bounty: 0, base: 300 });
  await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 0);
  a.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: false });
  // Wanted again; GoToJailWhenDone: talk, the window closes, then the forfeit.
  a.sendEvent('CrimeUpdate', { bounty: 120, base: 0 });
  await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 120);
  a.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true });
  await a.waitEvent('DialogueLockResult', (v) => (v as { granted: boolean }).granted === true);
  a.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: false });
  await fence(a, b);
  const before = zeroAtPeer();
  a.sendEvent('CrimeUpdate', { bounty: 0, base: 120 });
  await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 0 && zeroAtPeer() > before);
  assert.equal((await anomaliesOf(server.port, TOKEN, 'jailbird')).crime_drop, 1, 'only the bare forfeit is recorded for moderation');
});

// crime-law F2: the peer is TOLD a character's crimes are paid (CrimeCleared, every peer, keyed
// by character), instead of inferring it from a drop between two figures it happened to see.
test('a paid fine reaches every peer as CrimeCleared for that character; a refused drop does not', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const { c: a } = await join(t, server, 'Thief');
  const { c: b } = await join(t, server, 'Friend');
  a.sendEvent('CrimeUpdate', { bounty: 40 });
  const up = (await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 40)).value as { ck?: string; byId?: number };
  assert.equal(typeof up.ck, 'string', 'the peer hears the character key with the bounty');
  const cleared = () => peer.inbox.events.filter((e) => e.name === 'CrimeCleared');
  a.sendEvent('CrimeUpdate', { bounty: 0 }); // refused: no conversation
  await a.waitEvent('CrimeUpdate');
  await fence(a, b);
  await settle();
  assert.equal(cleared().length, 0, 'a refused drop clears nothing');
  a.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true });
  await a.waitEvent('DialogueLockResult');
  a.sendEvent('CrimeUpdate', { bounty: 0 }); // the fine is paid
  const ev = (await peer.waitEvent('CrimeCleared')).value as { ck?: string; byId?: number };
  assert.equal(ev.ck, up.ck, 'cleared for the same character');
  assert.equal(ev.byId, up.byId);
  a.sendEvent('CrimeUpdate', { bounty: 0 }); // nothing left to clear
  await fence(a, b);
  await settle();
  assert.equal(cleared().length, 0, 'only a drop TO zero from a bounty clears (no second CrimeCleared)');
});

// crime-law F7: a theft claimed against the figure the client last heard, crossing a
// peer-reported raise in flight, is added to the record -- not refused as a drop (an honest
// player flagged) -- and the PlayerCrime carries the new total so the client cannot add it twice.
test('a claim from a stale base crossing a peer raise adds up once and flags nobody', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const { c: a } = await join(t, server, 'Thief');
  a.sendEvent('CrimeUpdate', { bounty: 40 });
  await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 40);
  peer.sendEvent('PlayerCrime', { id: a.playerId, bounty: 100, kind: 'assault' });
  const pc = (await a.waitEvent('PlayerCrime')).value as { bounty: number; total?: number };
  assert.equal(pc.total, 140, 'PlayerCrime names the new record');
  a.sendEvent('CrimeUpdate', { bounty: 50, base: 40 }); // a theft of 10, sent before the raise landed
  const echo = (await a.waitEvent('CrimeUpdate')).value as { bounty: number };
  assert.equal(echo.bounty, 150, 'the theft is added to the raised record');
  assert.equal((await anomaliesOf(server.port, TOKEN, 'thief')).crime_drop ?? 0, 0, 'no cheat flag');
  a.sendEvent('CrimeUpdate', { bounty: 0, base: 150 }); // a bare drop from the right base is still refused
  assert.equal(((await a.waitEvent('CrimeUpdate')).value as { bounty: number }).bounty, 150);
});

test('#396 the arrest window counts as the conversation the fine is paid in', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const { c: a } = await join(t, server, 'Thief');
  const { c: b } = await join(t, server, 'Friend');
  a.sendEvent('CrimeUpdate', { bounty: 40 });
  await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 40);
  peer.inbox.events.length = 0;
  a.sendEvent('CrimeUpdate', { bounty: 0 }); // no guard in sight
  await fence(a, b);
  await settle();
  assert.equal(crimesAt(peer), 0, 'a bare drop cleared the record');
  // The peer's guard reaches the avatar: the arrest dialogue opens with no DialogueLock.
  peer.sendEvent('PlayerArrest', { id: a.playerId, guard: NPC_REF });
  await a.waitEvent('PlayerArrest');
  a.sendEvent('CrimeUpdate', { bounty: 0 }); // the fine, paid to the guard
  assert.equal(((await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 0)).value as { bounty: number }).bounty, 0,
    'the fine paid under arrest lowers the bounty');
});

// Economy fix 8: a player who reads the arresting guard's lines for longer than 10 s still pays.
test('economy fix 8: the fine paid 11 s into an arrest still lowers the bounty', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const { c: a } = await join(t, server, 'Thief');
  a.sendEvent('CrimeUpdate', { bounty: 40 });
  await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 40);
  peer.sendEvent('PlayerArrest', { id: a.playerId, guard: NPC_REF });
  await a.waitEvent('PlayerArrest');
  await new Promise((r) => setTimeout(r, 11_000));
  a.sendEvent('CrimeUpdate', { bounty: 0 });
  assert.equal(((await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 0)).value as { bounty: number }).bounty, 0);
});

test('economy fix 8: fineGuardCheck = enforce refuses a drop from talking to a non-guard, accepts one to a known guard', async (t) => {
  const { server } = await boot(t, {}, { rules: { fineGuardCheck: 'enforce' } });
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const { c: a } = await join(t, server, 'Thief');
  const { c: g } = await join(t, server, 'Other');
  const SHOPKEEP = { __refnum: { index: 777, contentFile: 0 } };
  a.sendEvent('CrimeUpdate', { bounty: 40 });
  await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 40);
  a.sendEvent('DialogueLock', { ref: SHOPKEEP, cellKey: '0,0', want: true });
  await a.waitEvent('DialogueLockResult');
  a.sendEvent('CrimeUpdate', { bounty: 0 });
  assert.equal(((await a.waitEvent('CrimeUpdate')).value as { bounty: number }).bounty, 40, 'a shopkeeper cannot clear a bounty');
  // NPC_REF arrests someone else: it is a guard now, and a fine paid to it in dialogue stands.
  server.roster.get(g.playerId!)!.bounty = 40; // finding 1864: an arrest is for somebody who owes
  peer.sendEvent('PlayerArrest', { id: g.playerId, guard: NPC_REF });
  await g.waitEvent('PlayerArrest');
  a.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true });
  await a.waitEvent('DialogueLockResult');
  peer.inbox.events.length = 0;
  a.sendEvent('CrimeUpdate', { bounty: 0 });
  assert.equal(((await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 0)).value as { bounty: number }).bounty, 0);
});

// OT3-780 (s654): a guard of the content files is a guard before it has arrested anyone. The
// learned set alone flagged a sentence served with the Seyda Neen imperial guard
// (quest.crime_drop_nonguard), and under enforce the drop was refused.
test('OT3-780 fineGuardCheck = enforce accepts a drop from talking to a content-file guard that arrested nobody', async (t) => {
  const { server } = await boot(t, {}, { rules: { fineGuardCheck: 'enforce' } });
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const { c: a } = await join(t, server, 'Thief');
  const GUARD = { __refnum: { index: 128965, contentFile: 0 } };
  server.quests.contentGuard = (k) => k === 'c:128965:0';
  a.sendEvent('CrimeUpdate', { bounty: 40 });
  await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 40);
  a.sendEvent('DialogueLock', { ref: GUARD, cellKey: '0,0', want: true });
  await a.waitEvent('DialogueLockResult');
  peer.inbox.events.length = 0;
  a.sendEvent('CrimeUpdate', { bounty: 0 });
  assert.equal(((await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 0)).value as { bounty: number }).bounty, 0,
    'a fine paid to a content-file guard stands');
});

test('OT3-780 the scanner lists every placed guard; the content table answers per ref', async () => {
  const { guardRefs } = await import('../tools/scan-quests.mjs' as string) as { guardRefs: (p: Map<string, { id: string; cell?: string }>, g: Set<string>) => Record<string, Record<string, number>> };
  const placed = new Map([['c:128965:0', { id: 'imperial guard', cell: '-2,-9' }], ['c:5:0', { id: 'arrille', cell: "seyda neen, arrille's tradehouse" }],
    ['c:6:0', { id: 'imperial guard', cell: undefined }]]);
  const t = guardRefs(placed, new Set(['imperial guard']));
  assert.deepEqual(t, { '-2,-9': { 'c:128965:0': 1 } });
  const { ContentTable } = await import('../src/core/content-table');
  const ct = ContentTable.defaults();
  assert.equal(ct.isGuardRef('c:128965:0'), false, 'no table: nobody');
  ct.setGuardRefs(t);
  assert.equal(ct.isGuardRef('c:128965:0'), true);
  assert.equal(ct.isGuardRef('c:5:0'), false);
});

test('#403 a REFUSED DialogueLock buys neither the same-cell jump nor the bounty drop', async (t) => {
  const { server } = await boot(t);
  const { c: a } = await join(t, server, 'Faker');
  const { c: b } = await join(t, server, 'Watcher');
  const me = server.roster.get(a.playerId)!;
  me.joinedWorldAt = Date.now() - 60_000;
  // OT3-259: ...and standing since then. Without this the join's own declaration at 0,0 is the
  // "last accepted move": once more than ~165 ms pass before the hop below (a loaded machine),
  // 3000 u fits SAME_CELL_JUMP + MAX_PLAUSIBLE_SPEED * dt, so it read as motion and was relayed.
  me.lastDeclared = { x: 0, y: 0, z: 0, at: Date.now() - 60_000 };
  a.sendEvent('CrimeUpdate', { bounty: 40 });
  a.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '9,9', want: true }); // far cell: refused
  assert.equal(((await a.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, false);
  b.inbox.events.length = 0;
  a.sendCellChange('0,0', 3000, 0, 0);
  a.sendEvent('CrimeUpdate', { bounty: 0 });
  // The refused drop is echoed back with the standing record (backlog 386).
  assert.equal(((await a.waitEvent('CrimeUpdate')).value as { bounty: number }).bounty, 40, 'a refused lock bought the bounty drop');
  await fence(a, b);
  assert.equal(b.inbox.events.filter((e) => e.name === 'PlayerCellChange' && (e.value as { id?: number }).id === a.playerId).length, 0,
    'a refused lock bought the same-cell jump');
});

test('#44 an arrest forced by the peer lets the arrested player claim that guard now fights them', async (t) => {
  const { server } = await boot(t);
  const { c: a } = await join(t, server, 'Wanted');
  const { c: b } = await join(t, server, 'Bystander');
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  await peer.waitEvent('AvatarState', (v) => (v as { id?: number })?.id === a.playerId, 8000);
  server.roster.get(a.playerId!)!.bounty = 40; // finding 1864: an arrest is for somebody who owes
  peer.sendEvent('PlayerArrest', { id: a.playerId, guard: NPC_REF });
  await a.waitEvent('PlayerArrest');
  b.inbox.events.length = 0;
  a.sendEvent('ActorAI', { ref: NPC2_REF, cellKey: '0,0', combat: a.playerId }); // a guard nobody forced on a
  a.sendEvent('ActorAI', { ref: NPC_REF, cellKey: '0,0', combat: a.playerId }); // the arresting guard
  await fence(a, b);
  const claims = b.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => (e.value as { ref: { __refnum: { index: number } } }).ref.__refnum.index);
  assert.deepEqual(claims, [NPC_REF.__refnum.index], 'the arrest window did not stand in for the lock (or another guard passed)');
});

test('#363 position claims are bounded to five a minute', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const { c } = await join(t, server, 'Scripter');
  peer.inbox.events.length = 0;
  c.sendEvent('ScriptEffect', { ref: NPC_REF, cellKey: '0,0', kind: 'move', args: { x: 0, y: 0, z: 0 }, script: 'somescript' }); // OT3-278: the cause
  for (let i = 0; i < 6; i++) c.sendEvent('ActorAI', { ref: NPC_REF, cellKey: '0,0', position: { x: i, y: 0, z: 0 } });
  await fence(c, peer);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI').length, 5, 'the sixth position claim in a minute reached the holder');
});

test('#367 a lock is granted only in view, one at a time', async (t) => {
  const { server } = await boot(t);
  const { c: a } = await join(t, server, 'Talker');
  const { c: b } = await join(t, server, 'Other');
  a.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '9,9', want: true }); // an NPC across the map
  assert.equal(((await a.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, false);
  a.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true });
  assert.equal(((await a.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  a.sendEvent('DialogueLock', { ref: NPC2_REF, cellKey: '0,0', want: true }); // a second window: the first is over
  assert.equal(((await a.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true);
  b.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true });
  assert.equal(((await b.waitEvent('DialogueLockResult')).value as { granted: boolean }).granted, true, 'the first NPC was still locked');
});

test('#369/OT3-278 a stat rises from a per-key bucket: clamped, never refused whole; a level by one; reputation by ten', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await join(t, server, 'Grinder');
  c.sendEvent('PlayerAttributes', { strength: 40, luck: 40 });
  c.sendEvent('PlayerSkills', { longblade: 30 });
  c.sendEvent('PlayerLevel', { level: 3, reputation: 5 });
  await settle();
  c.sendEvent('PlayerAttributes', { strength: 45, luck: 41 }); // a level-up
  c.sendEvent('PlayerSkills', { longblade: 31 });
  c.sendEvent('PlayerSkills', { longblade: 32 }); // two gains in one window: ordinary grinding
  await settle();
  c.sendEvent('PlayerAttributes', { strength: 51, luck: 41 }); // +6 more: still inside the bucket
  // A declared jump to 100 is HELD BACK (clamped to what the bucket holds), and the honest
  // key beside it lands: one bad key no longer poisons the map.
  c.sendEvent('PlayerSkills', { longblade: 100, athletics: 6 });
  // #393: a NEW key is a raise from zero (axe 5 fits, a damage key is the effect landing).
  c.sendEvent('PlayerSkills', { longblade: 100, athletics: 6, axe: 5, longblade_damage: 20 });
  await settle();
  let refused = c.waitEvent('StateRefused');
  c.sendEvent('PlayerLevel', { level: 5, reputation: 5 }); // +2
  assert.equal(((await refused).value as { kind: string }).kind, 'PlayerLevel');
  // +11: OT3-1063 (finding 043) holds back the reputation alone (the window's 10 land, the
  // rest waits for the refill); the message is no longer refused.
  c.sendEvent('PlayerLevel', { level: 3, reputation: 16 });
  await settle();
  assert.equal(server.playerStore.getCached(charId)?.stats?.reputation, 15, 'reputation +10 per window');
  c.sendEvent('PlayerLevel', { level: 4, reputation: 15 });
  await settle();
  assert.equal(c.inbox.events.filter((e) => e.name === 'StateRefused' && (e.value as { kind: string }).kind !== 'PlayerLevel').length, 0,
    'a stat map was refused whole');
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as { stats?: { attributes?: Record<string, number>; skills?: Record<string, number>; level?: number; reputation?: number } };
  assert.deepEqual(doc.stats?.attributes, { strength: 51, luck: 41 });
  const sk = doc.stats?.skills ?? {};
  assert.ok(sk.longblade! >= 45 && sk.longblade! <= 46, `the jump to 100 was not held back to the bucket (longblade ${sk.longblade})`);
  assert.equal(sk.athletics, 6, 'the honest key beside the jump was lost');
  assert.equal(sk.axe, 5);
  assert.equal(sk.longblade_damage, 20);
  assert.equal(doc.stats?.level, 4);
  assert.equal(doc.stats?.reputation, 15);
});

// PROD 2026-11-06: a drain is not a gain. "<id>_damage" keys ride the attributes map
// and a bigger value LOWERS the stat, but the +5/window raise budget counted it, so a Damage
// Personality of 9 refused the whole map -- and the level-up's attribute gains in the same
// declaration with it, never stored, gone on relog.
test('an attribute drain never trips the raise budget, and a level-up beside it is kept', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await join(t, server, 'Drained');
  c.sendEvent('PlayerAttributes', { strength: 40, personality: 40, personality_damage: 0, willpower_damage: 0 });
  await settle();
  // The drain lands (9 and 11), and the level-up's +5 arrives in the very same declaration.
  c.sendEvent('PlayerAttributes', { strength: 45, personality: 40, personality_damage: 9, willpower_damage: 11 });
  await settle();
  c.sendEvent('PlayerAttributes', { strength: 45, personality: 40, personality_damage: 40, willpower_damage: 11 });
  await settle();
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as { stats?: { attributes?: Record<string, number> } };
  assert.deepEqual(doc.stats?.attributes,
    { strength: 45, personality: 40, personality_damage: 40, willpower_damage: 11 });
  // ...and a REAL raise is still budgeted: the exemption is for the drain keys only.
  c.sendEvent('PlayerAttributes', { strength: 100, personality: 40, personality_damage: 40, willpower_damage: 11 });
  await settle();
  await server.flush();
  const after = readPlayerDoc(dataDir, charId) as { stats?: { attributes?: Record<string, number> } };
  assert.ok(after.stats!.attributes!.strength! <= 56, 'a jump to 100 was not held back');
});

// PROD 2026-11: "I can't level up". The skill increases counted toward the next level-up are
// NpcStats-only, so a relog reset them to 0 while the raised skills stayed -- a player in short
// sessions never reached the 10. They ride on PlayerLevel (like reputation) into the doc.
test('level progress rides on PlayerLevel into the doc, survives malformed and old-client declarations', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await join(t, server, 'Grinder2');
  c.sendEvent('PlayerLevel', { level: 1, progress: 7,
    attributeIncreases: { strength: 3, luck: 1, bogus: 9, agility: -2, speed: 1.5 },
    specializationIncreases: { combat: 4, stealth: 0, other: 3 } });
  await settle();
  await server.flush();
  let doc = readPlayerDoc(dataDir, charId) as { stats?: { level?: number; levelProgress?: { progress: number } } };
  assert.equal(doc.stats?.level, 1);
  assert.deepEqual(doc.stats?.levelProgress, {
    progress: 7, attributes: { strength: 3, luck: 1 }, specializations: { combat: 4, stealth: 0 },
  }, 'known keys with whole, non-negative counts only');

  // An OLD client (no progress field) must not wipe the stored count...
  c.sendEvent('PlayerLevel', { level: 1 });
  // ...and a malformed progress is dropped without costing the level itself.
  c.sendEvent('PlayerLevel', { level: 1, progress: -4 });
  c.sendEvent('PlayerLevel', { level: 1, progress: 2.5 });
  c.sendEvent('PlayerLevel', { level: 1, progress: 1e9 });
  await settle();
  await server.flush();
  doc = readPlayerDoc(dataDir, charId) as { stats?: { level?: number; levelProgress?: { progress: number } } };
  assert.equal(doc.stats?.levelProgress?.progress, 7, 'a missing or malformed progress leaves the stored one');
  assert.equal(doc.stats?.level, 1);

  // The count moves with play and resets with the level-up itself (the engine zeroes it).
  c.sendEvent('PlayerLevel', { level: 1, progress: 10 });
  await settle();
  c.sendEvent('PlayerLevel', { level: 2, progress: 0, attributeIncreases: {}, specializationIncreases: {} });
  await settle();
  await server.flush();
  doc = readPlayerDoc(dataDir, charId) as { stats?: { level?: number; levelProgress?: { progress: number } } };
  assert.equal(doc.stats?.level, 2);
  assert.equal(doc.stats?.levelProgress?.progress, 0);
});

// #369/#422: the example template's Acrobatics 125 is content, not a player's base, and is not
// stored. OT3-589: ONLY that key -- refusing the whole map left the other skills unsaved. 100 and
// a vanilla script reward just past it (ModMercantile +3) are legal bases.
test('a skill above the bound is left out, the rest of the map lands', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await join(t, server, 'Tumbler');
  c.sendEvent('PlayerSkills', { acrobatics: 125, handtohand: 100, longblade: 5 });
  await settle();
  await server.flush();
  let doc = readPlayerDoc(dataDir, charId) as { stats?: { skills?: Record<string, number> } };
  assert.equal(doc.stats?.skills?.acrobatics, undefined);
  assert.equal(doc.stats?.skills?.handtohand, 100);
  assert.equal(doc.stats?.skills?.longblade, 5);
  // The key the record never took is a raise from nothing (#393), paid from its bucket.
  c.sendEvent('PlayerSkills', { acrobatics: 100, handtohand: 100, longblade: 5 });
  await settle();
  await server.flush();
  doc = readPlayerDoc(dataDir, charId) as { stats?: { skills?: Record<string, number> } };
  assert.ok((doc.stats?.skills?.acrobatics ?? 0) <= 15, `acrobatics ${doc.stats?.skills?.acrobatics}`);
  assert.equal(doc.stats?.skills?.handtohand, 100);
  assert.equal(doc.stats?.skills?.longblade, 5);
});

test('#370 a resync reads only what the player can see', async (t) => {
  const { server } = await boot(t);
  const { c } = await join(t, server, 'Reader');
  await c.waitEvent('WorldCellState');
  c.inbox.events.length = 0;
  c.sendEvent('ResyncRequest', { cellKey: 'Vivec, Hlaalu Vault' });
  c.sendEvent('ResyncRequest', { cellKey: '0,1' });
  await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,1');
  assert.equal(c.inbox.events.filter((e) => e.name === 'WorldCellState' && (e.value as { cellKey: string }).cellKey === 'Vivec, Hlaalu Vault').length, 0,
    'a far cell doc was read');
});

// Review of the 2026-09-15 wave: a lock-less `crime` combat claim (#146) shares #363's bucket,
// and ActorSay (#217) is the system peer's alone, strings bounded.
test('#146 crime combat claims are rate-bounded; ActorSay is the peer\'s alone', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number }).epoch;
  const { c } = await join(t, server, 'Thief');
  const { c: w } = await join(t, server, 'Watcher');
  peer.inbox.events.length = 0;
  c.sendEvent('ScriptEffect', { ref: NPC_REF, cellKey: '0,0', kind: 'move', args: { x: 0, y: 0, z: 0 }, script: 'somescript' }); // OT3-278: the cause
  for (let i = 0; i < 6; i++) c.sendEvent('ActorAI', { ref: { __refnum: { index: 300 + i, contentFile: 0 } }, cellKey: '0,0', combat: c.playerId, crime: true });
  await fence(c, peer);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI').length, 5, 'the sixth crime claim in a minute reached the holder');

  w.inbox.events.length = 0;
  c.sendEvent('ActorSay', { ref: NPC_REF, cellKey: '0,0', epoch, file: 'x', text: 'free text' }); // a human, even if it held the cell
  peer.sendEvent('ActorSay', { ref: NPC_REF, cellKey: '0,0', epoch, file: 'vo/x.mp3', text: 'y'.repeat(600) });
  await fence(c, w);
  const says = w.inbox.events.filter((e) => e.name === 'ActorSay').map((e) => e.value as { text: string });
  assert.equal(says.length, 1, "a human's ActorSay was relayed");
  assert.equal(says[0]!.text.length, 256, 'the subtitle was not bounded');
  // OT3-278: the relayed combat voice's marker reaches viewers, as a boolean only.
  w.inbox.events.length = 0;
  peer.sendEvent('ActorSay', { ref: NPC_REF, cellKey: '0,0', epoch, file: 'vo/a.mp3', text: 'z', voice: true });
  peer.sendEvent('ActorSay', { ref: NPC_REF, cellKey: '0,0', epoch, file: 'vo/b.mp3', text: 'z', voice: 'yes' });
  await fence(c, w);
  const v = w.inbox.events.filter((e) => e.name === 'ActorSay').map((e) => (e.value as { voice?: unknown }).voice);
  assert.deepEqual(v, [true, undefined], 'the voice marker was not relayed as a boolean');
});

// A human may make an NPC follow them only out of a conversation with it (#363): a recruit is a
// dialogue choice. A bare claim is dropped -- the NPC stays -- and recorded for moderation.
test('a follow claim with no conversation is dropped and recorded; one inside the conversation stands', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const { c } = await join(t, server, 'Recruiter');
  peer.inbox.events.length = 0;
  c.sendEvent('ActorAI', { cellKey: '0,0', ref: NPC_REF, follow: c.playerId });
  await fence(c, peer);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as { follow?: number }).follow === c.playerId).length, 0,
    'a follow claim with no conversation reached the peer');
  assert.equal((await anomaliesOf(server.port, TOKEN, 'recruiter')).follow_claim, 1, 'the bare claim is recorded for moderation');
  c.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true });
  assert.equal(((await c.waitEvent('DialogueLockResult')).value as { granted?: boolean }).granted, true);
  c.sendEvent('ActorAI', { cellKey: '0,0', ref: NPC_REF, follow: c.playerId });
  await peer.waitEvent('ActorAI', (v) => (v as { follow?: number }).follow === c.playerId);
  assert.equal((await anomaliesOf(server.port, TOKEN, 'recruiter')).follow_claim, 1, 'a recruit inside the conversation is not a flag');
});

// The prison ship's guard escorts every new character on that character's own engine; nobody
// holds a chargen cell. Its follow report is neither relayed nor stored nor a moderation flag
// (prod: one per new character, c:397568:1).
test('the chargen escort is no follow claim: nothing stored, nothing flagged', async (t) => {
  const { server } = await boot(t);
  const { c } = await join(t, server, 'Newcomer', 'imperial prison ship');
  const { c: w } = await join(t, server, 'Watcher', 'imperial prison ship');
  server.roster.get(c.playerId!)!.inChargen = true;
  w.inbox.events.length = 0;
  c.sendEvent('ActorAI', { cellKey: 'imperial prison ship', ref: NPC_REF, follow: c.playerId });
  await fence(c, w);
  assert.equal(w.inbox.events.filter((e) => e.name === 'ActorAI').length, 0, 'the chargen escort was relayed');
  assert.equal((await anomaliesOf(server.port, TOKEN, 'newcomer')).follow_claim ?? 0, 0, 'the chargen escort was flagged');
});

// ...but the census office is an ordinary room once creation is over: a FINISHED character's
// bare follow claim there is judged like anywhere else, not silently swallowed with the escort's.
test('a finished character in a chargen cell is not exempt from the follow-claim rules', async (t) => {
  const { server } = await boot(t);
  const office = 'seyda neen, census and excise office';
  const { c } = await join(t, server, 'Veteran', office);
  const { c: w } = await join(t, server, 'Watcher', office);
  server.roster.get(c.playerId!)!.inChargen = false;
  c.sendEvent('ActorAI', { cellKey: office, ref: NPC_REF, follow: c.playerId });
  await fence(c, w);
  assert.equal((await anomaliesOf(server.port, TOKEN, 'veteran')).follow_claim, 1, 'a finished character got the chargen exemption');
});

// A page reloaded mid-creation reopens the baseline on the RACE step; the class picked after
// it (+10 favoured attributes, a major skill +15..25) is not a level-up. Refused, the class
// never reached the doc and the next login restored the race-only character (prod, two characters).
test('#369 does not apply in chargen: the class pick after a mid-creation reload lands', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await join(t, server, 'Recruit');
  server.roster.get(c.playerId!)!.inChargen = true;
  c.sendEvent('PlayerAttributes', { strength: 40, endurance: 40 }); // the race step
  c.sendEvent('PlayerSkills', { axe: 5 });
  await settle();
  c.sendEvent('PlayerAttributes', { strength: 50, endurance: 50 }); // Warrior, in the census office
  c.sendEvent('PlayerSkills', { axe: 30 });
  await settle();
  server.roster.get(c.playerId!)!.inChargen = false;
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as { stats?: { attributes?: Record<string, number>; skills?: Record<string, number> } };
  assert.deepEqual(doc.stats?.attributes, { strength: 50, endurance: 50 }, 'the class attributes were refused');
  assert.deepEqual(doc.stats?.skills, { axe: 30 }, 'the class skills were refused');
  c.sendEvent('PlayerAttributes', { strength: 100, endurance: 50 }); // past creation the bucket is back
  await settle();
  await server.flush();
  const after = readPlayerDoc(dataDir, charId) as { stats?: { attributes?: Record<string, number> } };
  assert.equal(after.stats?.attributes?.strength, 65, 'past creation a jump is held back to the bucket');
});

// OT3-115: a personal bounty is the server's. The peer's crime raises only the criminal's own
// record; a bare clear is refused; the fine paid in a guard's dialogue clears it.
test("OT3-115 the server owns a character's own bounty", async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const { c: a } = await join(t, server, 'Crook');
  const { c: b } = await join(t, server, 'Bystander');
  peer.sendEvent('PlayerCrime', { id: a.playerId, bounty: 40, kind: 'assault' });
  await a.waitEvent('PlayerCrime');
  assert.equal(server.roster.get(a.playerId!)!.bounty, 40, "the peer's crime did not raise the server's record");
  assert.equal(server.roster.get(b.playerId!)!.bounty ?? 0, 0, "another character's bounty moved");
  a.sendEvent('CrimeUpdate', { bounty: 0 }); // patched client clears itself
  assert.deepEqual((await a.waitEvent('CrimeUpdate')).value, { bounty: 40 });
  assert.equal(server.roster.get(a.playerId!)!.bounty, 40);
  a.sendEvent('DialogueLock', { ref: NPC_REF, cellKey: '0,0', want: true });
  await a.waitEvent('DialogueLockResult');
  a.sendEvent('CrimeUpdate', { bounty: 0 }); // the fine, paid to the guard
  await fence(a, b);
  assert.equal(server.roster.get(a.playerId!)!.bounty, 0);
});

// OT3-278 (progression audit F1): HONEST BURSTS PERSIST. Twelve quick trainer sessions, a skill
// book and a level-up's attributes inside a few seconds used to trip the +5/10 s rule, refuse
// the WHOLE map, and ratchet (every later declaration was further from the stored copy), so the
// progress was lost on relog and the player flagged. They land now, and survive a relog.
test('OT3-278 an honest burst (training, a book, a level-up) lands and survives a relog', async (t) => {
  const { server, dataDir } = await boot(t, {}, { metrics: { enabled: true, token: 'tok' } });
  const { c, charId } = await join(t, server, 'Trainee');
  const statRaises = async (): Promise<number> => {
    const m = /omwmp_implausible_gains_total\{kind="stat_raise"\}\s+(\d+)/.exec(await (await fetch(
      `http://127.0.0.1:${server.port}/metrics`, { headers: { authorization: 'Bearer tok' } })).text());
    return m ? Number(m[1]) : 0;
  };
  const before = await statRaises();
  c.sendEvent('PlayerAttributes', { strength: 40, endurance: 40, luck: 40 });
  c.sendEvent('PlayerSkills', { alchemy: 5, longblade: 20, security: 10 });
  await settle();
  for (let i = 1; i <= 12; i++) c.sendEvent('PlayerSkills', { alchemy: 5, longblade: 20 + i, security: 10 }); // trainer x12
  c.sendEvent('PlayerSkills', { alchemy: 5, longblade: 33, security: 10 }); // ...and a Long Blade book
  for (let i = 1; i <= 8; i++) c.sendEvent('PlayerSkills', { alchemy: 5 + i, longblade: 33, security: 10 + i }); // potions, locks
  c.sendEvent('PlayerAttributes', { strength: 45, endurance: 45, luck: 41 }); // the level-up
  await settle();
  assert.equal(c.inbox.events.filter((e) => e.name === 'StateRefused').length, 0, 'an honest burst was refused');
  assert.equal(await statRaises(), before, 'an honest burst was flagged');
  c.close();
  await new Promise((r) => setTimeout(r, 300));
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as { stats?: { attributes?: Record<string, number>; skills?: Record<string, number> } };
  assert.deepEqual(doc.stats?.skills, { alchemy: 13, longblade: 33, security: 18 }, 'the burst did not persist across the logout');
  assert.deepEqual(doc.stats?.attributes, { strength: 45, endurance: 45, luck: 41 });
});

// A held-back remainder is not lost: it is paid out as the bucket refills, without the client
// declaring anything new, so the stored copy CONVERGES instead of diverging forever.
test('OT3-278 a held-back raise converges as the bucket refills; a 5 -> 100 jump is still slow', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await join(t, server, 'Patient');
  c.sendEvent('PlayerSkills', { alchemy: 5, block: 5 });
  await settle();
  c.sendEvent('PlayerSkills', { alchemy: 100, block: 6 });
  await settle();
  await server.flush();
  let sk = (readPlayerDoc(dataDir, charId) as { stats?: { skills?: Record<string, number> } }).stats?.skills ?? {};
  assert.equal(sk.alchemy, 20, 'the jump was not clamped to the bucket');
  assert.equal(sk.block, 6, 'the honest key beside the jump was lost');
  // Age the bucket by 40 s (20 points refilled, capped at 15); any later state event settles it.
  const p = server.roster.get(c.playerId!)!;
  for (const b of Object.values(p.statBucket!)) b.at -= 40_000;
  c.sendEvent('PlayerLevel', { level: 1 });
  await settle();
  await server.flush();
  sk = (readPlayerDoc(dataDir, charId) as { stats?: { skills?: Record<string, number> } }).stats?.skills ?? {};
  assert.equal(sk.alchemy, 35, 'the remainder did not converge as the bucket refilled');
  assert.equal(sk.block, 6);
  assert.equal(p.statPending?.skills?.alchemy, 100, 'the rest is still owed');
});

// F9: a base over 100 once the character has a stored map (a script's SetX/ModX, a console line)
// is clamped to 100 for that key; it no longer stops ALL persistence of the map.
test('OT3-278 a base over 100 after creation is clamped per key, the rest lands', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await join(t, server, 'Overachiever');
  c.sendEvent('PlayerSkills', { acrobatics: 98, longblade: 30 });
  await settle();
  c.sendEvent('PlayerSkills', { acrobatics: 115, longblade: 31 });
  await settle();
  assert.equal(c.inbox.events.filter((e) => e.name === 'StateRefused').length, 0);
  await server.flush();
  const sk = (readPlayerDoc(dataDir, charId) as { stats?: { skills?: Record<string, number> } }).stats?.skills;
  // Finding 360 (OT3-1753) raised a stored character's bound to 200, so 115 is no longer cut at 110;
  // the per-stat raise bucket (15 points) still paces the +17 jump: 98 + 15 = 113, and the honest key lands.
  assert.deepEqual(sk, { acrobatics: 113, longblade: 31 });
});

// F13: a skill raise used to wait for the 45 s sweep, so a world-process crash lost it. It is
// written within the 10 s debounce now -- read straight from disk, no flush() in between.
test('OT3-278 a skill raise reaches disk within the debounce, without a sweep or a flush', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await join(t, server, 'Diligent');
  c.sendEvent('PlayerSkills', { alchemy: 10 });
  await settle();
  await server.flush();
  c.sendEvent('PlayerSkills', { alchemy: 11 });
  await new Promise((r) => setTimeout(r, 10_800));
  const sk = (readPlayerDoc(dataDir, charId) as { stats?: { skills?: Record<string, number> } }).stats?.skills;
  assert.equal(sk?.alchemy, 11, 'the raise was still only in memory');
});

// OT3-278 (false-positives F1): a same-cell load door (Vivec Justice Offices trapdoor) sends no
// DoorState; the client now reports DoorUsed, and a landing on a retail same-cell door
// destination right after it is not a teleport. A landing elsewhere still is.
test('a same-cell trapdoor lands; a DoorUsed does not explain a jump to anywhere', async (t) => {
  const { server } = await boot(t);
  const CELL = 'Vivec, Justice Offices';
  const { c: a } = await join(t, server, 'Trapdoor', CELL, 3282, -1885, 400);
  const { c: b } = await join(t, server, 'Clerk', CELL, 0, 0, 0);
  const me = server.roster.get(a.playerId)!;
  me.joinedWorldAt = Date.now() - 60_000;
  me.lastDeclared = { x: 3282, y: -1885, z: 400, at: Date.now() - 60_000 };
  a.sendEvent('DoorUsed', { ref: NPC_REF, cellKey: CELL });
  a.sendCellChange(CELL, -450, -791, -30); // the trapdoor's DODT
  await b.waitEvent('PlayerCellChange', (v) => (v as { id?: number; x?: number }).id === a.playerId && (v as { x?: number }).x === -450);
  me.lastDeclared = { x: -450, y: -791, z: -30, at: Date.now() - 60_000 };
  b.inbox.events.length = 0;
  a.sendEvent('DoorUsed', { ref: NPC_REF, cellKey: CELL });
  a.sendCellChange(CELL, 2500, 2500, 0); // nowhere a door leads
  await fence(a, b);
  assert.equal(b.inbox.events.filter((e) => e.name === 'PlayerCellChange' && (e.value as { id?: number }).id === a.playerId).length, 0,
    'a DoorUsed explained a jump to a spot no door leads');
  assert.equal((await anomaliesOf(server.port, TOKEN, 'trapdoor')).cell_jump, 1);
});

// OT3-349: a quest script's Position on the player inside one cell (telvosteleport) is named on
// the jump (PlayerCellChange.script, from the engine's self-move note) and explained by it; an
// unlisted script or a seventh one within a minute is not.
test('a script-named same-cell jump lands; one with no script named is still refused', async (t) => {
  const { server } = await boot(t);
  const { c: a } = await join(t, server, 'Telvanni');
  const { c: b } = await join(t, server, 'Watcher');
  const me = server.roster.get(a.playerId)!;
  me.joinedWorldAt = Date.now() - 60_000;
  me.lastDeclared = { x: 0, y: 0, z: 0, at: Date.now() - 60_000 };
  a.sendEvent('PlayerCellChange', { cellKey: '0,0', x: 3000, y: 0, z: 0, script: 'telvosteleport1' });
  await b.waitEvent('PlayerCellChange', (v) => (v as { id?: number; x?: number }).id === a.playerId && (v as { x?: number }).x === 3000);
  me.lastDeclared = { x: 3000, y: 0, z: 0, at: Date.now() - 60_000 };
  b.inbox.events.length = 0;
  a.sendCellChange('0,0', 0, 3000, 0); // no script named
  await fence(a, b);
  assert.equal(b.inbox.events.filter((e) => e.name === 'PlayerCellChange' && (e.value as { id?: number }).id === a.playerId).length, 0,
    'an unexplained jump went through');
});

test('scriptJumpExplains: a listed script within the rate, nothing else (OT3-349)', () => {
  const listed = new Set(['telvosteleport1']);
  const recent: number[] = [];
  const now = 1_000_000;
  assert.equal(scriptJumpExplains('TelvosTeleport1', listed, recent, now), true);
  assert.equal(scriptJumpExplains('someotherscript', listed, recent, now), false);
  assert.equal(scriptJumpExplains(undefined, listed, recent, now), false);
  assert.equal(scriptJumpExplains('anything', undefined, recent, now), true, 'no table: any script name');
  for (let i = 0; i < 4; i++) assert.equal(scriptJumpExplains('telvosteleport1', listed, recent, now + i), true);
  assert.equal(scriptJumpExplains('telvosteleport1', listed, recent, now + 10), false, 'a seventh in a minute');
  assert.equal(scriptJumpExplains('telvosteleport1', listed, recent, now + 61_000), true, 'the minute passed');
});

test('sameCellJump = observe counts an unexplained jump and lets it through', async (t) => {
  const { server } = await boot(t, {}, { limits: { maxConnsPerIp: 16, sameCellJump: 'observe' } });
  const { c: a } = await join(t, server, 'Observed');
  const { c: b } = await join(t, server, 'Seer');
  const me = server.roster.get(a.playerId)!;
  me.joinedWorldAt = Date.now() - 60_000;
  me.lastDeclared = { x: 0, y: 0, z: 0, at: Date.now() - 60_000 };
  a.sendCellChange('0,0', 3000, 0, 0);
  await b.waitEvent('PlayerCellChange', (v) => (v as { id?: number; x?: number }).id === a.playerId && (v as { x?: number }).x === 3000);
  assert.equal((await anomaliesOf(server.port, TOKEN, 'observed')).cell_jump ?? 0, 0);
});

// OT3-510: "Thief!" for the bystanders, with no new claim. Only a bounty RAISE this player's own
// CrimeUpdate made, tagged 'theft' (with the raise or on a same-figure re-send within 3 s), asks
// the cell's peer for a witness shout; one per raise, one per 3 s. The relayed line names the
// thief (`about`, an integer only) so the thief's own client, which already heard it, skips it.
test('OT3-510 a tagged theft raise asks the peer for one witness shout; nothing else does', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number }).epoch;
  const { c: a } = await join(t, server, 'Thief');
  const { c: b } = await join(t, server, 'Sneak');
  const { c: w } = await join(t, server, 'Watcher');
  const shouts = () => peer.inbox.events.filter((e) => e.name === 'CrimeShout').map((e) => e.value as { byId: number; cellKey: string; kind: string });
  peer.inbox.events.length = 0;

  a.sendEvent('CrimeUpdate', { bounty: 0, kind: 'theft' }); // a tag with no raise behind it
  await fence(a, w);
  await settle();
  assert.equal(shouts().length, 0, 'a tag alone made a witness shout');

  a.sendEvent('CrimeUpdate', { bounty: 40, kind: 'theft' });
  await fence(a, w);
  await settle();
  assert.deepEqual(shouts(), [{ byId: a.playerId, cellKey: '0,0', kind: 'theft' }]);
  a.sendEvent('CrimeUpdate', { bounty: 40, base: 40, kind: 'theft' }); // the same raise again
  a.sendEvent('CrimeUpdate', { bounty: 80, kind: 'theft' }); // a new raise inside the 3 s gap
  await fence(a, w);
  await settle();
  assert.equal(shouts().length, 1, 'one shout per raise and per 3 s');

  // The late tag: the raise went untagged, the client's witness shouted a frame later.
  b.sendEvent('CrimeUpdate', { bounty: 25 });
  await fence(b, w);
  await settle();
  assert.equal(shouts().length, 1, 'an untagged raise made a witness shout');
  b.sendEvent('CrimeUpdate', { bounty: 25, base: 25, kind: 'theft' });
  await fence(b, w);
  await settle();
  assert.equal(shouts()[1]?.byId, b.playerId, 'the late tag made no shout');
  const echoes = b.inbox.events.filter((e) => e.name === 'CrimeUpdate').length;
  b.sendEvent('CrimeUpdate', { bounty: 25, base: 25, kind: 'theft' });
  await fence(b, w);
  await settle();
  assert.equal(shouts().length, 2, 'a re-tag of the same raise shouted twice');
  assert.equal(b.inbox.events.filter((e) => e.name === 'CrimeUpdate').length, echoes, 'the re-send changed the record');

  // Finding 2661: a lock picked before its owner's eyes ("Intruder!").
  const { c: d } = await join(t, server, 'Picker');
  d.sendEvent('CrimeUpdate', { bounty: 5, kind: 'trespass' });
  await fence(d, w);
  await settle();
  assert.deepEqual(shouts()[2], { byId: d.playerId, cellKey: '0,0', kind: 'trespass' });

  // The peer's line reaches viewers with the thief named, as an integer only.
  w.inbox.events.length = 0;
  peer.sendEvent('ActorSay', { ref: NPC_REF, cellKey: '0,0', epoch, file: 'vo/thief.mp3', text: 'Thief!', voice: true, about: a.playerId });
  peer.sendEvent('ActorSay', { ref: NPC_REF, cellKey: '0,0', epoch, file: 'vo/thief.mp3', text: 'Thief!', voice: true, about: 'x' });
  await fence(a, w);
  const about = w.inbox.events.filter((e) => e.name === 'ActorSay').map((e) => (e.value as { about?: unknown }).about);
  assert.deepEqual(about, [a.playerId, undefined]);
});

test('OT3-510 rules.thiefShout = false: no witness shout', async (t) => {
  const { server } = await boot(t, {}, { rules: { thiefShout: false } });
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const { c: a } = await join(t, server, 'Thief');
  const { c: w } = await join(t, server, 'Watcher');
  a.sendEvent('CrimeUpdate', { bounty: 40, kind: 'theft' });
  await peer.waitEvent('CrimeUpdate', (v) => (v as { bounty: number }).bounty === 40);
  await fence(a, w);
  await settle();
  assert.equal(peer.inbox.events.filter((e) => e.name === 'CrimeShout').length, 0);
});

// OT3-577: travel / combat / position claims forwarded the client's WHOLE body, and the peer's
// MP_ActorAI reads `hold` (the server's own dialogue park) first: {travel, hold:true} or a crime
// claim with hold:true parked any visible shared NPC for minutes with no conversation. Only the
// fields each branch checked reach the peer now.
test('OT3-577 an ActorAI claim reaches the holder with only its checked fields (no hold)', async (t) => {
  const { server } = await boot(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  const { c } = await join(t, server, 'Parker');
  peer.inbox.events.length = 0;
  c.sendEvent('ActorAI', { ref: NPC_REF, cellKey: '0,0', epoch: 0, travel: { x: 100, y: 200, z: 0 }, hold: true, by: c.playerId, done: true });
  c.sendEvent('ActorAI', { ref: { __refnum: { index: 301, contentFile: 0 } }, cellKey: '0,0', epoch: 0, combat: c.playerId, crime: true, hold: true });
  c.sendEvent('ActorAI', { ref: { __refnum: { index: 302, contentFile: 0 } }, cellKey: '0,0', epoch: 0, position: { cell: '', x: 10, y: 20, z: 0 }, hold: true });
  await fence(c, peer);
  const got = peer.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => e.value as Record<string, unknown>);
  assert.ok(got.some((b) => b['travel'] !== undefined), 'the travel claim itself still reaches the holder');
  assert.ok(got.some((b) => b['combat'] === c.playerId && b['crime'] === true), 'the crime claim itself still reaches the holder');
  for (const b of got) {
    assert.equal(b['hold'], undefined, `a client's hold reached the peer: ${JSON.stringify(b)}`);
    assert.equal(b['done'], undefined, `a client's done reached the peer: ${JSON.stringify(b)}`);
    assert.equal(b['by'], undefined, 'an unchecked field was forwarded');
  }
});
