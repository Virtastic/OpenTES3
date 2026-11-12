// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-286: what a quest script did to a ref (AddItem on an NPC, SetDelete, Lock, a script kill,
// a PositionCell, an AI package) reaches the server as one ScriptEffect, from a client and from
// the sim peer alike. It is shape-checked, reach-gated, counted and logged -- and not applied.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { metrics } from '../src/metrics';
import type { ScriptEffect } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret';
const REF = { __refnum: { index: 4242, contentFile: 0 } };

async function until(cond: () => boolean, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('ScriptEffect: accepted, counted and not applied; malformed and far ones refused', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } },
  });
  t.after(() => server.close());
  const seen: ScriptEffect[] = [];
  server.world.onScriptEffect = (e) => seen.push(e);

  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { playerId: aId } = await a.joinAsNew('Alice');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange');

  const accepted = (kind: string) => metrics.scriptEffects.get({ kind, result: 'accepted' }) ?? 0;
  const invalid = (kind: string) => metrics.scriptEffects.get({ kind, result: 'invalid' }) ?? 0;
  const far = (kind: string) => metrics.scriptEffects.get({ kind, result: 'out_of_reach' }) ?? 0;
  const before = { add: accepted('additem'), move: accepted('move'), badAdd: invalid('additem'),
    badKind: invalid('unknown'), farKill: far('kill') };

  // Malformed first: in order on one socket, so once the good one lands these were handled.
  a.sendEvent('ScriptEffect', { ref: REF, cellKey: '0,0', kind: 'teleport', args: {} });
  a.sendEvent('ScriptEffect', { ref: REF, cellKey: '0,0', kind: 'additem', args: { item: 'gold_001', count: -3 } });
  a.sendEvent('ScriptEffect', { ref: REF, cellKey: '0,0', kind: 'additem', args: { count: 1 } });
  a.sendEvent('ScriptEffect', { ref: REF, cellKey: 'nowhere at all', kind: 'kill', args: {} }); // far, no doc
  a.sendEvent('ScriptEffect', {
    ref: REF, cellKey: '0,0', kind: 'additem', args: { item: 'misc_dwrv_artifact60', count: 1 }, script: '@dialogue:fargoth',
  });
  a.sendEvent('ScriptEffect', {
    ref: REF, cellKey: '0,0', kind: 'move', args: { x: 10, y: 20, z: 30, rotZ: 1, destCellKey: 'balmora, guild of mages' },
    script: 'movemehra',
  });
  await until(() => seen.length === 2, 'two accepted effects');

  assert.deepEqual(seen.map((e) => e.kind), ['additem', 'move']);
  assert.equal(seen[0]?.key, 'c:4242:0');
  assert.equal(seen[0]?.cellKey, '0,0');
  assert.equal(seen[0]?.script, '@dialogue:fargoth');
  assert.deepEqual(seen[0]?.args, { item: 'misc_dwrv_artifact60', count: 1 });
  assert.equal(seen[0]?.fromId, aId);
  assert.equal(seen[0]?.system, false);
  assert.equal(seen[1]?.args.destCellKey, 'balmora, guild of mages');
  assert.equal(accepted('additem') - before.add, 1);
  assert.equal(accepted('move') - before.move, 1);
  assert.equal(invalid('additem') - before.badAdd, 2);
  assert.equal(invalid('unknown') - before.badKind, 1);
  assert.equal(far('kill') - before.farKill, 1);

  // Not applied: no relay to anyone, nothing in the cell doc.
  assert.equal(a.inbox.events.filter((e) => e.name === 'ScriptEffect').length, 0);
  const doc = await server.world['cells'].get('0,0');
  assert.deepEqual(doc.moved, {});

  // The sim peer reports from anywhere (it runs far cells' scripts).
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendEvent('ScriptEffect', { ref: REF, cellKey: 'nowhere at all', kind: 'setdelete', args: { deleted: true }, script: 'ajiraquest' });
  peer.sendEvent('ScriptEffect', { ref: REF, cellKey: '-3,2', kind: 'ai', args: { package: 'follow', target: 'player', x: 0, y: 0, z: 0 } });
  peer.sendEvent('ScriptEffect', { ref: REF, cellKey: '-3,2', kind: 'lock', args: { level: 50 } });
  peer.sendEvent('ScriptEffect', { ref: REF, cellKey: '-3,2', kind: 'combat', args: { on: true, target: 'player' } });
  await until(() => seen.length === 6, 'the peer effects');
  assert.deepEqual(seen.slice(2).map((e) => [e.kind, e.system]), [['setdelete', true], ['ai', true], ['lock', true], ['combat', true]]);
});
