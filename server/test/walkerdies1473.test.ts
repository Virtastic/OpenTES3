// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1473: YOU WALK WITH YOUR OWN COPY OF SOMEBODY; THE ONE EVERYBODY SHARES DIES IN A STRANGER'S FIGHT.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';

const NPC = 60, NEXT = '0,1', ID = 'falura llervu';
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;

const walk = async (p: Who): Promise<void> => {
  p.c.sendEvent('DialogueLock', { ref: R(NPC), cellKey: CELL, want: true });
  await settle(150);
  p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(NPC), follow: p.id });
  await settle(250);
  p.c.sendEvent('DialogueLock', { ref: R(NPC), cellKey: CELL, want: false });
  await settle(100);
};
const has = (s: Body, field: string): boolean => ((s[field] as string[] | undefined) ?? []).includes(K(NPC));

for (const away of [false, true]) test(`finding 1473: the shared one dies ${away ? 'while yours is in the next cell' : 'beside yours'}: yours is not dead on your page`, async (t) => {
  const w = await questWorld(t, { [NPC]: ID }, { tables: { 'actor-homes.json': { [CELL]: { [`c:${NPC}:0`]: 1 } } } });
  const a = await w.join('Ada'), b = await w.join('Bo');
  await walk(a);
  assert.equal(w.server.escorts.size, 1);
  const phase = (): string | undefined => w.server.world.playerPhaseKey?.(a.charId, CELL);
  if (away) {
    const was = phase();
    a.c.sendCellChange(NEXT, 4096, 8300, 0);
    w.peer.sendEvent('ActorCellChange', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, vphase: was, toCellKey: NEXT, x: 4096, y: 8300, z: 0, rotZ: 0 });
    await settle(400);
  }
  await w.reread();
  w.peer.sendEvent('ActorDeath', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: ID, killerPlayerId: w.peer.playerId });
  await settle(400);
  assert.equal(evs(a.c, 'ActorDeath').length, 0, 'nobody dies before Ada');
  assert.equal(evs(b.c, 'ActorDeath').length, 1, 'Bo saw it');
  assert.equal(w.server.escorts.size, 1, 'and hers walks on');
  if (away) {
    const there = w.server.world.playerPhaseKey?.(a.charId, NEXT);
    a.c.sendCellChange(CELL, 4096, 8100, 0);
    w.peer.sendCellChange(NEXT, 4096, 8300, 0);
    const { epoch } = (await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === NEXT)).value as { epoch: number };
    w.peer.sendEvent('ActorCellChange', { ref: R(NPC), cellKey: NEXT, epoch, vphase: there, toCellKey: CELL, x: 4096, y: 8100, z: 0, rotZ: 0 });
    await settle(400);
  }
  a.c.inbox.events.length = 0;
  a.c.sendEvent('ResyncRequest', { cellKey: CELL });
  const s = (await a.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL)).value as Body;
  assert.ok(!has(s, 'deaths'), `hers is alive: ${JSON.stringify(s['deaths'])}`);
  assert.ok(!has(s, 'disabled'));
  b.c.inbox.events.length = 0;
  b.c.sendEvent('ResyncRequest', { cellKey: CELL });
  assert.ok(has((await b.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL)).value as Body, 'deaths'), 'his lies there');
});
