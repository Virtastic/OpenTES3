// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (docs/sp-with-friends/004): A RECALL RING OR A SCROLL OF INTERVENTION IS A CAST TOO.
// A same-cell jump over 1024 u is explained by a cast seconds before it (connection.ts #361). The
// client said only casts of a selected SPELL, so a Recall cast from an enchanted ring, or a scroll
// read in the spell stance, landing in the same cell (a dungeon's own entrance, an exterior mark a
// few thousand units away) was refused: the player was put back and flagged for cell_jump. The
// client now says the item's cast as CombatCast kind 'enchant' (shared.lua pressedCast); this
// pins that such a cast explains the jump, and that without it the jump is still refused.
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

async function standStill(server: RunningServer, name: string) {
  const c = await TestClient.connect(server.port);
  const w = await c.joinAsNew(name);
  c.sendCellChange('5,5', 100, 200, 300);
  await c.waitEvent('PlayerCellChange');
  const me = server.roster.get(w.playerId)!;
  // Long past the join's grace, standing still: a far declaration is judged as a teleport.
  me.joinedWorldAt = Date.now() - 60_000;
  me.lastDeclared = { x: 100, y: 200, z: 300, at: Date.now() - 60_000 };
  me.lastDialogueAt = undefined;
  return { c, me };
}

const jumps = (name: string) => refusals.recent(name.toLowerCase()).filter((e) => e.check === 'same_cell_jump').length;

test('a Recall ring cast (CombatCast kind enchant) explains a same-cell landing 4000 u away', async (t) => {
  const server = await boot(t);
  const { c, me } = await standStill(server, 'Ringbearer');
  t.after(() => c.close());
  c.sendEvent('CombatCast', { spellId: 'ring_of_recall', casterId: me.id, kind: 'enchant' });
  await new Promise((r) => setTimeout(r, 100));
  c.sendCellChange('5,5', 4100, 4200, 300);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(jumps('Ringbearer'), 0, 'the enchanted item\'s Recall was refused as a teleport');
  assert.deepEqual([me.pose?.x, me.pose?.y], [4100, 4200], 'the landing was not accepted');
});

test('the same landing with no cast at all is still refused (the check stands)', async (t) => {
  const server = await boot(t);
  const { c, me } = await standStill(server, 'Walker');
  t.after(() => c.close());
  c.sendCellChange('5,5', 4100, 4200, 300);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(jumps('Walker'), 1);
  assert.notDeepEqual([me.pose?.x, me.pose?.y], [4100, 4200]);
});
