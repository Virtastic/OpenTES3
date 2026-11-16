// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-56 (B4): inn rent globals and the Mark/Recall spot are one character's. Two players rent
// different rooms and Mark different spots; each doc holds only its own, nothing is relayed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

test('rent globals and the Mark spot are per character', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  const idA = String((await a.joinAsNew('Renter')).welcome['characterId']);
  const idB = String((await b.joinAsNew('Marker')).welcome['characterId']);
  await a.waitEvent('PlayerList');
  await b.waitEvent('PlayerList');

  a.sendEvent('GlobalVarUpdate', { name: 'rent_room_balmora', value: 1 });
  b.sendEvent('GlobalVarUpdate', { name: 'rent_room_balmora', value: 2 });
  a.sendEvent('PlayerMark', { cell: 'Balmora, Eight Plates', x: 1, y: 2, z: 3 });
  b.sendEvent('PlayerMark', { cell: 'Caldera, Guild of Mages', x: 4, y: 5, z: 6 });
  const text = `fence-${Math.random().toString(36).slice(2)}`;
  a.sendEvent('ChatSend', { text, channel: 'global' });
  await b.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
  b.sendEvent('ChatSend', { text: `${text}2`, channel: 'global' });
  await a.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === `${text}2`);
  assert.equal(a.inbox.events.filter((e) => e.name === 'GlobalVarUpdate' || e.name === 'PlayerMark').length, 0);
  assert.equal(b.inbox.events.filter((e) => e.name === 'GlobalVarUpdate' || e.name === 'PlayerMark').length, 0);

  await new Promise((r) => setTimeout(r, 200));
  await server.flush();
  const da = readPlayerDoc(dataDir, idA) as { globals?: Record<string, number>; mark?: { cell: string } };
  const db = readPlayerDoc(dataDir, idB) as { globals?: Record<string, number>; mark?: { cell: string } };
  assert.equal(da.globals?.['rent_room_balmora'], 1);
  assert.equal(db.globals?.['rent_room_balmora'], 2);
  assert.equal(da.mark?.cell, 'Balmora, Eight Plates');
  assert.equal(db.mark?.cell, 'Caldera, Guild of Mages');
});

// OT3-153: an inn room lasts one PERSONAL day. Vanilla's Pub_* publican script (client class: it
// writes the Rent_* story global) stamps Day/Month into its own locals and ends the rental on the
// first cell change once the client's Day differs; the client's Day carries the character's rest
// offset (world.lua MP_TimeOffset). A rest moves only the rester's offset, the script's locals
// are the renter's own (OT3-113), and the end of the rental -- written by the script outside any
// conversation -- is what that character's next cell entry replays, to that character alone.
test('a rental and its end are the renter\'s, on the renter\'s clock', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 }, rules: { timeSkip: 'owner' } } as never });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  const idA = String((await a.joinAsNew('Lodger')).welcome['characterId']);
  await b.joinAsNew('Stranger');
  await a.waitEvent('PlayerList');
  await b.waitEvent('PlayerList');
  const inn = 'balmora, eight plates';
  a.sendCellChange(inn, 0, 0, 0);
  b.sendCellChange(inn, 0, 0, 0);
  await new Promise((r) => setTimeout(r, 200));
  const pub = { __refnum: { index: 7, contentFile: 0 } };
  const local = (name: string, value: number) => a.sendEvent('MemberVarUpdate', { ref: pub, name, value, cellKey: inn });
  // The rental: the dialogue result and the script's setup, then a personal day of rest.
  a.sendEvent('GlobalVarUpdate', { name: 'rent_balmora_eight', value: 1 });
  local('rent', 1); local('setup', 1); local('rentday', 5);
  a.sendEvent('WorldTimeRequest', { advanceHours: 24, reason: 'rest' });
  const off = (await a.waitEvent('TimeOffset')).value as { hours: number; sky: number };
  assert.equal(off.hours, 24);
  assert.equal(off.sky, 24, 'a whole day of rest moves the renter\'s calendar, so the script sees the day turn');
  // The script ends it on the next cell change, nobody talking to the publican.
  a.sendEvent('GlobalVarUpdate', { name: 'rent_balmora_eight', value: 0 });
  local('rent', 0); local('setup', 0); local('rentday', 0);
  const text = `fence-${Math.random().toString(36).slice(2)}`;
  a.sendEvent('ChatSend', { text, channel: 'global' });
  await b.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === text);
  assert.equal(b.inbox.events.filter((e) => e.name === 'TimeOffset' || e.name === 'MemberVarUpdate' || e.name === 'GlobalVarUpdate').length, 0,
    'the stranger hears neither the rest nor the rental');

  a.sendCellChange('0,0', 0, 0, 0);
  a.inbox.events.length = 0;
  a.sendCellChange(inn, 0, 0, 0);
  const snap = await a.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === inn, 3000);
  const mvs = (snap.value as { memberVars?: Record<string, Record<string, number>> }).memberVars ?? {};
  const pubVars = Object.values(mvs)[0] ?? {};
  assert.equal(pubVars['rent'], 0, 'the replay carries the end of the rental, so the publican rents again');
  assert.equal(pubVars['setup'], 0);
  b.sendCellChange('0,0', 0, 0, 0);
  b.inbox.events.length = 0;
  b.sendCellChange(inn, 0, 0, 0);
  const snapB = await b.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === inn, 3000);
  assert.equal(JSON.stringify((snapB.value as { memberVars?: unknown }).memberVars ?? {}).includes('rent'), false,
    'the stranger\'s publican never heard of the lodger\'s rental');
  await server.flush();
  const da = readPlayerDoc(dataDir, idA) as { globals?: Record<string, number>; timeOffsetHours?: number };
  assert.equal(da.globals?.['rent_balmora_eight'], 0);
  assert.equal(da.timeOffsetHours, 24);
});
