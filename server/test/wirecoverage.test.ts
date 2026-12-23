// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// THE SIX CLIENT->SERVER MESSAGES NO TEST SENT (MP-READINESS-AUDIT, item 3). Each handler was
// reachable only through a browser: the talked-to write lands on the character doc, the two
// social un-actions (unblock, unmute) are safety controls, and PresenceMode/SetAvailability were
// once silently broken at exactly this layer -- the client's generic router puts the argument in
// `acct`, and a handler reading only `mode` refused every privacy change. Each is sent here over
// the real WebSocket and its effect asserted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const CFG = { limits: { maxConnsPerIp: 16 } };
async function boot(t: { after(fn: () => unknown): void }) {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: CFG as never });
  t.after(() => server.close());
  return { server, dataDir };
}
async function player(t: { after(fn: () => unknown): void }, port: number, name: string) {
  const c = await TestClient.connect(port);
  t.after(() => c.close());
  const { welcome } = await c.joinAsNew(name, 'hunter22');
  await c.waitEvent('PlayerList');
  return { c, charId: String(welcome['characterId']) };
}
const result = async (c: TestClient, op: string) =>
  (await c.waitEvent('SocialResult', (v) => (v as { op?: string }).op === op)).value as { ok: boolean; detail: string };

test('PlayerTalkedTo lands the NPCs spoken to on the character doc, deduplicated; a non-content ref is refused', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await player(t, server.port, 'Talker');
  const npc = (i: number) => ({ ref: { __refnum: { index: i, contentFile: 0 } } }); // as identity.lua sends: { ref = obj }
  c.sendEvent('PlayerTalkedTo', { list: [npc(11), npc(12)] });
  c.sendEvent('PlayerTalkedTo', { list: [npc(12), npc(13)] });
  c.sendEvent('PlayerTalkedTo', { list: [{ name: 'not a content ref' }] }); // anything but a content refnum is refused
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerTalkedTo');
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as { talkedTo?: string[] } | undefined;
  assert.deepEqual([...(doc?.talkedTo ?? [])].sort(), ['c:11:0', 'c:12:0', 'c:13:0'], 'the talked-to set did not land once each');
});

test('PlayerBooksRead lands the skill books read on the doc, deduplicated; a non-id is refused (OT3-16)', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await player(t, server.port, 'Reader');
  c.sendEvent('PlayerBooksRead', { list: ['bookskill_alchemy1', 'bookskill_block2'] });
  c.sendEvent('PlayerBooksRead', { list: ['bookskill_block2', 'bookskill_axe3'] });
  c.sendEvent('PlayerBooksRead', { list: [42] });
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerBooksRead');
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as { usedBooks?: string[] } | undefined;
  assert.deepEqual([...(doc?.usedBooks ?? [])].sort(), ['bookskill_alchemy1', 'bookskill_axe3', 'bookskill_block2']);
});

test('PlayerStolen stores the stolen registry on the doc, replaces it, and refuses junk (OT3-505)', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await player(t, server.port, 'Thief');
  c.sendEvent('PlayerStolen', { list: [{ item: 'iron dagger', owner: 'arrille', faction: false, count: 2 }, { item: 'limeware bowl', owner: 'hlaalu', faction: true, count: 1 }] });
  c.sendEvent('PlayerStolen', { list: [{ item: 'iron dagger', owner: '', count: 1 }] });
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerStolen');
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as { stolen?: unknown[] } | undefined;
  assert.deepEqual(doc?.stolen, [{ item: 'iron dagger', owner: 'arrille', count: 2 }, { item: 'limeware bowl', owner: 'hlaalu', faction: true, count: 1 }]);
});

test('PlayerQuickKeys and PlayerMapNotes store the quick keys and map notes on the doc, and refuse junk (OT3-469)', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await player(t, server.port, 'Keys');
  c.sendEvent('PlayerQuickKeys', { list: [{ type: 0, id: 'iron dagger' }, { type: 1, id: 'fire bite' }, { type: 3 }, { type: 3 }, { type: 3 }, { type: 3 }, { type: 3 }, { type: 3 }, { type: 2, id: 'ring_x' }] });
  c.sendEvent('PlayerQuickKeys', { list: [{ type: 1 }] });
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerQuickKeys');
  c.sendEvent('PlayerMapNotes', { list: [{ cell: '#-2,-9', x: -14000.5, y: -71000, note: 'Fargoth hides here' }] });
  c.sendEvent('PlayerMapNotes', { list: [{ cell: '', x: 0, y: 0, note: '' }] });
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerMapNotes');
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as { quickKeys?: unknown[]; mapNotes?: unknown[] } | undefined;
  assert.deepEqual(doc?.quickKeys, [{ type: 0, id: 'iron dagger' }, { type: 1, id: 'fire bite' }, { type: 3 }, { type: 3 }, { type: 3 },
    { type: 3 }, { type: 3 }, { type: 3 }, { type: 2, id: 'ring_x' }]);
  assert.deepEqual(doc?.mapNotes, [{ cell: '#-2,-9', x: -14000.5, y: -71000, note: 'Fargoth hides here' }]);
});

test('finding 628: a map note of up to 1024 characters is kept whole, a longer one or a list over the text budget is refused', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await player(t, server.port, 'Notes');
  const long = 'north of the bridge, '.repeat(48); // 1008
  const at = (n: number, note: string) => Array.from({ length: n }, (_, i) => ({ cell: 'Balmora', x: i, y: 0, note }));
  c.sendEvent('PlayerMapNotes', { list: at(1, long) });
  c.sendEvent('PlayerMapNotes', { list: at(1, 'x'.repeat(1025)) });
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerMapNotes');
  c.sendEvent('PlayerMapNotes', { list: at(200, 'x'.repeat(1000)) });
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerMapNotes');
  await server.flush();
  const doc = readPlayerDoc(dataDir, charId) as { mapNotes?: { note: string }[] } | undefined;
  assert.equal(doc?.mapNotes?.length, 1);
  assert.equal(doc?.mapNotes?.[0]?.note === long, true, `kept ${doc?.mapNotes?.[0]?.note.length} of ${long.length}`);
});

test('finding 1959: a map with 700 notes on it is kept', async (t) => {
  const { server, dataDir } = await boot(t);
  const { c, charId } = await player(t, server.port, 'Atlas');
  const at = (n: number) => Array.from({ length: n }, (_, i) => ({ cell: 'Balmora', x: i, y: 0, note: `cave ${i}, not yet searched` }));
  c.sendEvent('PlayerMapNotes', { list: at(700) });
  c.sendEvent('PlayerMapNotes', { list: at(769) });
  await c.waitEvent('StateRefused', (v) => (v as { kind?: string }).kind === 'PlayerMapNotes');
  await server.flush();
  assert.equal((readPlayerDoc(dataDir, charId) as { mapNotes?: unknown[] } | undefined)?.mapNotes?.length, 700);
});

test('BlockRemove lifts a block: a friend request refused as blocked goes through after it', async (t) => {
  const { server } = await boot(t);
  const { c: a } = await player(t, server.port, 'Alice');
  const { c: b } = await player(t, server.port, 'Bob');
  a.sendEvent('BlockAdd', { name: 'Bob' });
  assert.equal((await result(a, 'BlockAdd')).ok, true);
  b.sendEvent('FriendRequest', { name: 'Alice' });
  assert.equal((await result(b, 'FriendRequest')).detail, 'no_such_player', 'a blocked player could still send a request (OT3-583: answered as an unknown name)');
  a.sendEvent('BlockRemove', { acct: 'bob' });
  assert.equal((await result(a, 'BlockRemove')).ok, true);
  b.sendEvent('FriendRequest', { name: 'Alice' });
  const after = await result(b, 'FriendRequest');
  assert.equal(after.ok, true, 'the request was still refused after the block was lifted: ' + after.detail);
});

test('MuteRemove lifts a mute: the speaker is heard again', async (t) => {
  const { server } = await boot(t);
  const { c: quiet } = await player(t, server.port, 'Quiet');
  const { c: loud } = await player(t, server.port, 'Loud');
  quiet.sendEvent('MuteAdd', { name: 'Loud' });
  await result(quiet, 'MuteAdd');
  loud.sendEvent('ChatSend', { channel: 'global', text: 'muted line' });
  await loud.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'muted line');
  const heardMuted = await quiet.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'muted line', 600).then(() => true, () => false);
  assert.equal(heardMuted, false, 'a muted speaker was heard');
  quiet.sendEvent('MuteRemove', { acct: 'loud' });
  assert.equal((await result(quiet, 'MuteRemove')).ok, true);
  loud.sendEvent('ChatSend', { text: 'heard again' });
  await quiet.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'heard again');
});

test('PresenceMode takes the mode in either field (the client router sends it as acct), and refuses nonsense', async (t) => {
  const { server } = await boot(t);
  const { c } = await player(t, server.port, 'Hermit');
  c.sendEvent('PresenceMode', { acct: 'private' });
  assert.deepEqual(await result(c, 'PresenceMode'), { op: 'PresenceMode', ok: true, detail: 'private' });
  c.sendEvent('PresenceMode', { mode: 'friends' });
  assert.deepEqual(await result(c, 'PresenceMode'), { op: 'PresenceMode', ok: true, detail: 'friends' });
  c.sendEvent('PresenceMode', { mode: 'everyone-ever' });
  assert.equal((await result(c, 'PresenceMode')).ok, false);
});

test('SetAvailability takes the state in either field, and refuses nonsense', async (t) => {
  const { server } = await boot(t);
  const { c } = await player(t, server.port, 'Napper');
  c.sendEvent('SetAvailability', { acct: 'offline' });
  assert.deepEqual(await result(c, 'SetAvailability'), { op: 'SetAvailability', ok: true, detail: 'offline' });
  c.sendEvent('SetAvailability', { state: 'online' });
  assert.deepEqual(await result(c, 'SetAvailability'), { op: 'SetAvailability', ok: true, detail: 'online' });
  c.sendEvent('SetAvailability', { state: 'maybe' });
  assert.equal((await result(c, 'SetAvailability')).ok, false);
});
