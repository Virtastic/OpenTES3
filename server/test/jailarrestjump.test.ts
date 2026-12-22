// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (docs/sp-with-friends/153): A JAIL RELEASE AFTER AN ARREST IS NOT A TELEPORT CHEAT.
// The guard's arrest window takes no DialogueLock: PlayerArrest stamps lastDialogueAt when it
// opens and nothing stamps its close. "Go to jail" forfeits the bounty in the window, then the jail
// screen releases the prisoner at the closest PrisonMarker, outdoors in the town's own exterior
// cell (Seyda Neen's stands in -2,-9). That landing came more than 5 s after the arrest's stamp,
// so the same-cell jump check (#361) refused it: the prisoner was put back where the guard caught
// them and flagged for cell_jump. The accepted bounty drop now explains one such jump.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { refusals } from '../src/core/refusals';

async function boot(t: { after(fn: () => unknown): void }): Promise<RunningServer> {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 240 } },
  });
  t.after(() => server.close());
  return server;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jumps = (name: string) => refusals.recent(name.toLowerCase()).filter((e) => e.check === 'same_cell_jump').length;

/** A wanted player caught by a guard in -2,-9, the arrest window opened 20 s ago (read slowly). */
async function arrested(server: RunningServer, name: string) {
  const c = await TestClient.connect(server.port);
  const w = await c.joinAsNew(name);
  c.sendCellChange('-2,-9', -12000, -70000, 300);
  await c.waitEvent('PlayerCellChange');
  const me = server.roster.get(w.playerId)!;
  me.joinedWorldAt = Date.now() - 60_000;
  me.lastDeclared = { x: -12000, y: -70000, z: 300, at: Date.now() - 60_000 };
  me.bounty = 300;
  server.quests.noteArrest(me, '-2,-9|guard1');
  me.arrestBy = { key: '-2,-9|guard1', at: Date.now() - 20_000 };
  me.lastDialogueAt = Date.now() - 20_000; // PlayerArrest's own stamp, when the window opened
  return { c, me };
}

test('"Go to jail" out of an arrest: the release at the PrisonMarker in the same cell is accepted', async (t) => {
  const server = await boot(t);
  const { c, me } = await arrested(server, 'Prisoner');
  t.after(() => c.close());
  c.sendEvent('CrimeUpdate', { bounty: 0 }); // GotoJail forfeits the bounty in the window
  await wait(200);
  assert.equal(me.bounty, 0, 'the sentence\'s bounty drop was refused');
  c.sendCellChange('-2,-9', -10204, -71510, 328); // the jail screen's release, on Seyda Neen's marker
  await wait(300);
  assert.equal(jumps('Prisoner'), 0, 'the jail release was refused as a teleport');
  assert.deepEqual([me.pose?.x, me.pose?.y], [-10204, -71510], 'the prisoner was put back at the scene of the crime');
});

test('the sentence explains ONE jump: a second far hop is still refused', async (t) => {
  const server = await boot(t);
  const { c, me } = await arrested(server, 'Prisoner2');
  t.after(() => c.close());
  c.sendEvent('CrimeUpdate', { bounty: 0 });
  await wait(200);
  c.sendCellChange('-2,-9', -10204, -71510, 328);
  await wait(300);
  me.lastDeclared = { x: -10204, y: -71510, z: 328, at: Date.now() - 60_000 };
  me.lastDialogueAt = undefined;
  c.sendCellChange('-2,-9', -14500, -66500, 328);
  await wait(300);
  assert.equal(jumps('Prisoner2'), 1);
  assert.deepEqual([me.pose?.x, me.pose?.y], [-10204, -71510]);
});

test('no bounty dropped (no sentence): the same landing is still refused', async (t) => {
  const server = await boot(t);
  const { c, me } = await arrested(server, 'Loiterer');
  t.after(() => c.close());
  c.sendCellChange('-2,-9', -10204, -71510, 328);
  await wait(300);
  assert.equal(jumps('Loiterer'), 1);
  assert.notDeepEqual([me.pose?.x, me.pose?.y], [-10204, -71510]);
});
