// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2153: a place keeps 2000 values of its scripts. One over, and none of them went to a new simulator; an actor who
// walked into a full place lost his; and creatures long gone took the room of a quest's next value.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { onLog } from '../src/log';
import type { CellStore } from '../src/persist/cellstore';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-2153';
const ref = (index: number): never => ({ __refnum: { index, contentFile: 0 } }) as never;
type CellState = { cellKey: string; memberVars?: Record<string, Record<string, number>> };
const fill = (n: number, key: (i: number) => string): Record<string, Record<string, number>> =>
  Object.fromEntries(Array.from({ length: Math.ceil(n / 10) }, (_, i) => [key(i), Object.fromEntries(Array.from({ length: Math.min(10, n - i * 10) }, (__, k) => [`v${k}`, 1]))]));
const size = (m: Record<string, Record<string, number>> | undefined): number => Object.values(m ?? {}).reduce((n, v) => n + Object.keys(v).length, 0);

async function world(t: { after(fn: () => unknown): void }) {
  const seen: Record<string, unknown>[] = [];
  t.after(onLog((e) => { if (/^world\.cell_/.test(String(e.event))) seen.push(e as never); }));
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, time: { scale: 0 }, limits: { harness: true } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number }).epoch;
  const stateFor = async (cellKey: string): Promise<CellState> => { // what somebody who arrives is sent
    const p = await TestClient.connect(server.port);
    t.after(() => p.close());
    await p.joinAsNew(`Late${seen.length}${Math.floor(Math.random() * 1e6)}`);
    p.sendCellChange(cellKey, 0, 0, 0);
    return (await p.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === cellKey)).value as CellState;
  };
  const cells = (server.world as unknown as { cells: CellStore }).cells;
  return { cells, peer, epoch, seen, stateFor };
}

test('finding 2153: an actor who walks into a full place keeps what his script knows, and the place keeps what it had', async (t) => {
  const { cells, peer, epoch, seen, stateFor } = await world(t);
  const there = await cells.get('1,0');
  there.memberVars = fill(1999, (i) => `c:${1000 + i}:0`);
  for (const name of ['state', 'done', 'timer']) peer.sendEvent('MemberVarUpdate', { ref: ref(77), cellKey: '0,0', name, value: 3 });
  await peer.waitUntil(() => size(cells.getCached('0,0')?.memberVars) === 3, 'filed');
  peer.sendEvent('ActorCellChange', { cellKey: '0,0', epoch, ref: ref(77), toCellKey: '1,0', x: 8300, y: 120, z: 5 });
  await peer.waitUntil(() => cells.getCached('0,0')?.memberVars?.['c:77:0'] === undefined, 'he has left');
  assert.deepEqual(there.memberVars['c:77:0'], { state: 3, done: 3, timer: 3 }, 'his went with him');
  const sent = (await stateFor('1,0')).memberVars;
  assert.ok(size(sent) >= 1990 && size(sent) <= 2000, `the place's scripts are told of ${size(sent)} values (0 before)`);
  assert.ok(seen.some((e) => e.event === 'world.cell_vars_trimmed' && e.values === 2002), JSON.stringify(seen));
});

test('finding 2153: creatures that are gone give their room to the next value of a quest', async (t) => {
  const { cells, peer, seen } = await world(t);
  const doc = await cells.get('0,0');
  doc.memberVars = { ...fill(1000, (i) => `n:${5000 + i}`), ...fill(1000, (i) => `c:${1000 + i}:0`) };
  const row = (netId: number, cellKey: string): never => ({ netId, recordId: 'rat', cellKey, x: 0, y: 0, z: 0, rotZ: 0, count: 1, byId: 1, actor: true }) as never;
  doc.placed['n:5001'] = row(5001, '0,0');
  (await cells.get('1,0')).placed['n:5002'] = row(5002, '1,0'); // it is here, and its row stayed in the cell it came from
  peer.sendEvent('MemberVarUpdate', { ref: ref(77), cellKey: '0,0', name: 'state', value: 3 });
  await peer.waitUntil(() => doc.memberVars?.['c:77:0']?.['state'] === 3, 'the quest value is kept');
  assert.equal(Object.keys(doc.memberVars!).filter((k) => k.startsWith('n:')).sort().join(), 'n:5001,n:5002', 'those that still live keep theirs');
  assert.equal(size(doc.memberVars), 1021);
  assert.ok(seen.some((e) => e.event === 'world.cell_vars_swept' && e.gone === 98), JSON.stringify(seen));
});
