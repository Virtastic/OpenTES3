// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2153, the second reader's cases: a full place forgets creatures that are gone, never one that lives and whose row
// stayed behind in the cell it came from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { onLog } from '../src/log';
import type { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';
const PASS = 'peer-secret-2153';
const ref = (index: number): never => ({ __refnum: { index, contentFile: 0 } }) as never;
const rat = (netId: number, cellKey: string): never => ({ netId, recordId: 'rat_pack', cellKey, x: 0, y: 0, z: 0, rotZ: 0, count: 1, byId: 1, actor: true }) as never;
const fill = (n: number): Record<string, Record<string, number>> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`c:${1000 + i}:0`, { v: 1 }]));
async function world(t: { after(fn: () => unknown): void }) {
  const seen: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (/^world\.(cell_|net_)|^actor\.dropped/.test(String(e.event))) seen.push(e as never); }));
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, time: { scale: 0 }, limits: { harness: true } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number }).epoch;
  return { cells: (server.world as unknown as { cells: CellStore }).cells, peer, epoch, seen };
}
for (const [what, stale, crowd] of [['an ordinary crossing', 0, 0], ['a crossing refused for an old epoch', 1, 0], ['a target with 2000 placed things', 0, 2000]] as const) {
  test(`finding 2153 ${what}: the living creature keeps its values`, async (t) => {
    const { cells, peer, epoch, seen } = await world(t);
    const from = await cells.get('0,0'), to = await cells.get('1,0');
    from.placed['n:7001'] = rat(7001, '0,0');
    from.memberVars = { 'n:7001': { mood: 4 } };
    for (let i = 0; i < crowd; i++) to.placed[`n:${20000 + i}`] = rat(20000 + i, '1,0');
    to.memberVars = fill(1998);
    peer.sendEvent('ActorCellChange', { cellKey: '0,0', epoch: epoch - stale, net: 7001, toCellKey: '1,0', x: 8300, y: 120, z: 5 });
    peer.sendEvent('MemberVarUpdate', { net: 7001, cellKey: '1,0', name: 'state', value: 3 });
    await peer.waitUntil(() => to.memberVars?.['n:7001']?.['state'] === 3, 'its value is filed where it is');
    peer.sendEvent('MemberVarUpdate', { ref: ref(77), cellKey: '1,0', name: 'a', value: 3 });
    peer.sendEvent('MemberVarUpdate', { ref: ref(78), cellKey: '1,0', name: 'b', value: 3 });
    await new Promise((r) => setTimeout(r, 400));
    const said = JSON.stringify({ row: [!!from.placed['n:7001'], !!to.placed['n:7001']], left: from.memberVars?.['n:7001'], there: to.memberVars?.['n:7001'], seen }).slice(0, 700);
    assert.equal(to.memberVars?.['n:7001']?.['state'], 3, said);
  });
}
