// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 697: A LOST ARENA DUEL COULD NOT BE FOUGHT AGAIN. vivecArenaScript brings the opponent
// into the Arena Pit, makes him hostile and sets DuelActive 1; while it is 1 the script does nothing. Only
// the opponent's death (or Garding's yielding) sets it back. A challenger who fell respawned elsewhere with
// DuelActive still 1: on their return the opponent stood in the pit and did not fight, and striking him was
// a crime. Here a duel ends for a character when they leave the pit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PIT = 'Vivec, Arena Pit', HALLWAY = 'Vivec, Arena Hidden Area';
type G = { name: string; value: number };

async function world(t: import('node:test').TestContext) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'x' }, limits: { harness: true }, time: { scale: 0 } } });
  t.after(async () => { await server.flush(); await server.close(); });
  const me = (name: string) => server.roster.inWorld().find((p) => p.name === name);
  const at = async (c: TestClient, name: string, cell: string) => {
    c.sendCellChange(cell, 15, 640, -315);
    await c.waitUntil(() => me(name)?.cellKey === cell, `${name} in ${cell}`);
  };
  const set = async (c: TestClient, name: string, g: string, value: number) => {
    c.sendEvent('GlobalVarUpdate', { name: g, value });
    await c.waitUntil(() => stored(name)[g] === value, `${g} stored`);
  };
  const stored = (name: string) => server.playerStore.getCached(me(name)!.charId)?.globals ?? {};
  const told = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'GlobalVarUpdate').map((e) => e.value as G);
  return { server, at, set, stored, told };
}

test('finding 697: a challenger who leaves the Arena Pit in mid-duel can be set against the opponent again', async (t) => {
  const { server, at, set, stored, told } = await world(t);
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Challenger');
  await at(c, 'Challenger', PIT);
  await set(c, 'Challenger', 'DuelActive', 1);
  await set(c, 'Challenger', 'RedoranMurdered', 1);
  assert.deepEqual(told(c), [], 'in the pit the duel is theirs: Vatinius\'s and Trebonius\'s death scripts pay nothing at 0');

  await at(c, 'Challenger', HALLWAY); // the respawn after a lost duel is a cell change like any other
  assert.equal(stored('Challenger')['DuelActive'], 0, 'the duel still stands for a challenger who is gone: the arena never starts it again');
  await c.waitUntil(() => told(c).length > 0, 'their engine is told');
  assert.deepEqual(told(c).map((g) => [g.name.toLowerCase(), g.value]), [['duelactive', 0]]);
  assert.equal(stored('Challenger')['RedoranMurdered'], 1, 'another story global is left alone');

  await at(c, 'Challenger', PIT);
  await at(c, 'Challenger', HALLWAY);
  assert.equal(told(c).length, 1, 'no duel, nothing to say');
});

test('finding 697: a character who lost a duel before this rule, or whose session broke there, joins without it', async (t) => {
  const { server, at, set, told } = await world(t);
  const sync = async (c: TestClient) => ((await c.waitEvent('GlobalVarSync')).value as { globals: Record<string, number> }).globals;
  const a = await TestClient.connect(server.port);
  await a.joinAsNew('Stuck');
  await at(a, 'Stuck', HALLWAY);
  await set(a, 'Stuck', 'DuelActive', 1); // stored outside the pit: what the live world holds of a lost duel
  assert.deepEqual(told(a), []);
  a.close();
  await a.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Stuck'), 'gone');
  const b = await TestClient.connect(server.port);
  t.after(() => b.close());
  await b.joinExisting('Stuck');
  assert.equal((await sync(b))['DuelActive'] ?? 0, 0);

  // ...but a drop in the pit keeps it: the opponent may still stand there, hostile, and his death asks for it.
  await at(b, 'Stuck', PIT);
  await set(b, 'Stuck', 'DuelActive', 1);
  b.close();
  await b.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Stuck'), 'gone again');
  const d = await TestClient.connect(server.port);
  t.after(() => d.close());
  await d.joinExisting('Stuck');
  assert.equal((await sync(d))['DuelActive'], 1);
});
