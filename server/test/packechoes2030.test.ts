// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (sp-with-friends 2030): THE SIMULATOR HEARS ITS OWN WEAR BACK. In a fight its body wears the sword, the page is told and
// declares its pack with that wear, and the server sent the whole character back to the simulator, every two seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { SHEET_AGAIN_MS } from '../src/core/playerstate';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-2030';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('a pack said again with the wear the simulator reported sends it nothing; a change of the page, one of the server and a minute do', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  const realNow = Date.now;
  t.after(() => { Date.now = realNow; return server.close(); });
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Fighter'))['playerId'] as number;
  await a.waitEvent('JournalSync');
  a.sendCellChange('0,0', 10, 0, 0);
  let seq = 0;
  const beat = setInterval(() => a.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(beat));
  type Sheet = { inventory?: { id: string; n: number }[]; itemStates?: Record<string, { condition?: number }[]> };
  const sheets = (): Sheet[] => peer.inbox.events.filter((e) => e.name === 'AvatarState').map((e) => e.value as Sheet);
  const pack = (condition: number, extra: { id: string; n: number }[] = []) => a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }, { id: 'p_restore_health_s', n: 3 }, ...extra],
    itemStates: { iron_longsword: [{ n: 1, condition }] }, statesSeen: seen });
  let seen = 0;
  pack(400);
  await pause(300);
  let had = sheets().length;
  assert.ok(sheets().at(-1)?.inventory?.some((i) => i.id === 'iron_longsword'));
  for (let c = 399; c > 389; c--) { // the simulator's body strikes; the page takes the wear over and says its pack
    peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, itemStates: { iron_longsword: [{ n: 1, condition: c }] } }] });
    const told = await a.waitEvent('SelfItemStates', (v) => (v as Sheet).itemStates?.['iron_longsword']?.[0]?.condition === c);
    seen = (told.value as { seq: number }).seq;
    pack(c);
    await pause(30);
  }
  await pause(200);
  const doc = () => server.playerStore.getCached(server.roster.get(a.playerId)!.charId)!;
  assert.equal(doc().itemStates?.['iron_longsword']?.[0]?.condition, 390);
  assert.equal(sheets().length - had, 0, 'whole sheets for its own wear');

  had = sheets().length;
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_longsword', n: 1 }, { id: 'p_restore_health_s', n: 2 }], itemStates: { iron_longsword: [{ n: 1, condition: 390 }] }, statesSeen: seen });
  await pause(200);
  assert.equal(sheets().length - had, 1, 'a potion drunk');
  assert.equal(sheets().at(-1)?.inventory?.find((i) => i.id === 'p_restore_health_s')?.n, 2);

  // The server put something into the record itself (a trade, a chest); the page then says exactly what is on record.
  server.playerStore.update(server.roster.get(a.playerId)!.charId, (d) => { d.inventory!.push({ id: 'chitin_guantlet', n: 1 }); });
  a.sendEvent('PlayerInventory', { items: doc().inventory!.map((i) => ({ ...i })), itemStates: { iron_longsword: [{ n: 1, condition: 390 }] }, statesSeen: seen });
  await pause(200);
  assert.ok(sheets().at(-1)?.inventory?.some((i) => i.id === 'chitin_guantlet'), 'what the server gave reaches the body');

  had = sheets().length;
  Date.now = () => realNow() + SHEET_AGAIN_MS + 1_000;
  a.sendEvent('PlayerInventory', { items: doc().inventory!.map((i) => ({ ...i })), itemStates: { iron_longsword: [{ n: 1, condition: 390 }] }, statesSeen: seen });
  await pause(200);
  assert.equal(sheets().length - had, 1, 'once a minute all the same');
});

test('a cast told in one declaration with the wear of a shield reaches the simulator, again while its body has not taken it, and again when the body holds another number', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Mended'))['playerId'] as number;
  await a.waitEvent('JournalSync');
  a.sendCellChange('0,0', 10, 0, 0);
  let n = 0;
  const beat = setInterval(() => a.sendInput({ move: 1 }, ++n), 100);
  t.after(() => clearInterval(beat));
  type State = { n?: number; condition?: number; charge?: number };
  type Sheet = { itemStates?: Record<string, State[]>; itemStatesV?: Record<string, number[]> };
  const sheets = (): Sheet[] => peer.inbox.events.filter((e) => e.name === 'AvatarState').map((e) => e.value as Sheet);
  const both = (charge: number, shield: State[]) => ({ ring_of_fire: [{ n: 1, charge }], iron_shield: shield });
  let seen = 0;
  const pack = async (charge: number, shield: number) => { // the page's declaration, always the same two things: the sheets it brings
    const had = sheets().length;
    a.sendEvent('PlayerInventory', { items: [{ id: 'ring_of_fire', n: 1 }, { id: 'iron_shield', n: 1 }], statesSeen: seen, itemStates: both(charge, [{ n: 1, condition: shield }]) });
    await pause(200);
    return sheets().slice(had);
  };
  const report = async (charge: number, shield: number, vSeen: number) => {
    peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, vSeen, itemStates: both(charge, [{ n: 1, condition: shield }]) }] });
    const told = await a.waitEvent('SelfItemStates', (v) => (v as Sheet).itemStates?.['iron_shield']?.[0]?.condition === shield);
    seen = (told.value as { seq: number }).seq;
  };
  const newest = (s: Sheet | undefined) => Math.max(0, ...Object.values(s?.itemStatesV ?? {}).flat());
  const v0 = newest((await pack(40, 300)).at(-1));
  await report(40, 299, v0);
  assert.equal((await pack(40, 299)).length, 0, 'wear alone');
  await report(40, 298, v0);
  const told = await pack(25, 298);
  assert.equal(told.length, 1, 'the cast and the wear in one');
  assert.equal(told[0]!.itemStates?.['ring_of_fire']?.[0]?.charge, 25);
  const v1 = newest(told[0]);
  assert.ok(v1 > v0, `stamp ${v1} after ${v0}`);
  await report(40, 297, v0); // a body that has not taken the cast
  assert.equal((await pack(25, 297)).length, 1, 'told again');
  await report(25, 296, v1); // and one that has
  assert.equal((await pack(25, 296)).length, 0, 'taken');
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: a.playerId, vSeen: v1, itemStates: both(25, [{ n: 1, condition: 296 }, { n: 1, condition: 296 }]) }] });
  await pause(200);
  assert.equal((await pack(25, 296)).length, 1, 'the body holds two shields');
  assert.equal((await pack(25, 296)).length, 0, 'once');
});
