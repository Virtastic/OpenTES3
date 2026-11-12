// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: the phase tables key refs by the SCANNER's file index; the wire keys them by the
// world's content list, which starts with builtin.omwscripts. ContentTable.adoptContentList
// re-keys the tables into that list (s206/s209: Fargoth c:128964:0 in the table, c:128964:1 on
// the wire, so nothing was ever phase-relevant).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContentTable, scanIndexMap } from '../src/core/content-table';

const WORLD = ['builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm', 'mp.omwscripts'];

function tables(order?: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'pt-rekey-'));
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify({
    '-2,-9': { 'c:128964:0': { id: 'fargoth', ops: ['additem'], stages: ['ms_fargothring:100'] } },
    'mournhold': { 'c:7:1': { id: 'trib_npc', ops: ['disable'], stages: [] } },
  }));
  writeFileSync(join(dir, 'phase-locks.json'), JSON.stringify({ '-2,-9': { 'c:113836:0': { level: 70 } } }));
  if (order) writeFileSync(join(dir, 'phase-load-order.json'), JSON.stringify(order));
  return dir;
}

test('without a content list the tables keep the scanner keys', async () => {
  const t = await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')), tables());
  assert.equal(t.isPhaseRef('-2,-9', 'c:128964:0'), true);
});

test('the world list re-keys refs, locks and the by-id rows (no load-order file: the i-th plugin)', async () => {
  const t = await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')), tables());
  t.adoptContentList(WORLD);
  assert.equal(t.isPhaseRef('-2,-9', 'c:128964:1'), true, 'Fargoth as the wire names him');
  assert.equal(t.isPhaseRef('-2,-9', 'c:128964:0'), false);
  assert.equal(t.isPhaseRef('Mournhold', 'c:7:2'), true, 'a Tribunal ref');
  assert.equal(t.phaseRefId('-2,-9', 'c:128964:1'), 'fargoth');
  assert.deepEqual(t.phaseRefStagesOf('-2,-9', 'c:128964:1'), ['ms_fargothring:100']);
  assert.deepEqual(t.phaseRefsOf('fargoth').map((r) => r.refKey), ['c:128964:1']);
  assert.equal(t.phaseLock('-2,-9', 'c:113836:1')?.level, 70);
  assert.equal(t.phaseLock('-2,-9', 'c:113836:0'), undefined);
  t.adoptContentList(WORLD); // the same list again: idempotent, not shifted twice
  assert.equal(t.isPhaseRef('-2,-9', 'c:128964:1'), true);
});

test('with phase-load-order.json the map is by file name; a file the world lacks drops its refs', async () => {
  const t = await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')), tables(['Morrowind.esm', 'Tribunal.esm']));
  t.adoptContentList(['builtin.omwscripts', 'Morrowind.esm', 'mp.omwscripts']);
  assert.equal(t.isPhaseRef('-2,-9', 'c:128964:1'), true);
  assert.equal(t.isPhaseRef('mournhold', 'c:7:2'), false);
  assert.equal(t.isPhaseRef('mournhold', 'c:7:1'), false, 'not left under a wrong index');
});

test('scanIndexMap', () => {
  assert.deepEqual([...scanIndexMap(undefined, WORLD)], [[0, 1], [1, 2], [2, 3]]);
  assert.deepEqual([...scanIndexMap(['tribunal.esm', 'Morrowind.esm'], WORLD)], [[0, 2], [1, 1]]);
});

test('e2e: a world without game data on disk (the harness testhost) re-keys its tables from the peer\'s hello', async () => {
  const { startServer } = await import('../src/server');
  const { TestClient, tmpDataDir } = await import('./helpers');
  const { recentLogs } = await import('../src/log');
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables();
  const since = new Date().toISOString();
  const server = await startServer({ requireGameData: false, configOverride: { server: { password: 'peer-secret-1' } }, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  try {
    const peer = await TestClient.connect(server.port);
    peer.system = true;
    peer.serverPassword = 'peer-secret-1';
    await peer.joinAsNew('simpeer_world', undefined, [
      { name: 'builtin.omwscripts', size: 0, idx: 0 }, { name: 'Morrowind.esm', size: 79837557, idx: 1 }, { name: 'mp.omwscripts', size: 1234, idx: 2 },
    ]);
    const rekey = recentLogs(2000, 'content_table.phase_rekeyed').filter((e) => e.ts >= since).at(-1);
    assert.ok(rekey, 'the tables were never re-keyed into the peer\'s list');
    assert.deepEqual(rekey['map'], { 0: 1 });
    peer.ws.close();
  } finally {
    await server.close();
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
});

test('OT3-265: a world nobody pins (the peerless test host, adopt-first) re-keys its tables by the first player\'s list', async () => {
  const { startServer } = await import('../src/server');
  const { TestClient, tmpDataDir } = await import('./helpers');
  const { recentLogs } = await import('../src/log');
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables();
  const since = new Date().toISOString();
  // OT3-322 M5: the testhost runs with [limits] harness (testhost.ts); outside it see below.
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { limits: { harness: true } } });
  try {
    const c = await TestClient.connect(server.port);
    await c.joinAsNew('tier_one', undefined, [
      { name: 'builtin.omwscripts', size: 0, idx: 0 }, { name: 'Morrowind.esm', size: 79837557, idx: 1 },
    ]);
    const rekey = recentLogs(2000, 'content_table.phase_rekeyed').filter((e) => e.ts >= since).at(-1);
    assert.ok(rekey, 'an unpinned world never re-keyed its tables');
    assert.deepEqual(rekey['map'], { 0: 1 });
    c.ws.close();
  } finally {
    await server.close();
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
});

test('phaseRefRows is the re-keyed table; contentListAdopted tracks the adoption', async () => {
  const t = await ContentTable.load(mkdtempSync(join(tmpdir(), 'ct-')), tables());
  assert.equal(t.contentListAdopted, false);
  t.adoptContentList(WORLD);
  assert.equal(t.contentListAdopted, true);
  assert.deepEqual(Object.keys(t.phaseRefRows()['-2,-9']!), ['c:128964:1']);
  t.setPhaseRefs({ 'x': { 'c:1:0': { id: 'a' } } }); // a later (re)load is keyed into the adopted list
  assert.equal(t.isPhaseRef('x', 'c:1:1'), true);
});

test('OT3-322 M5: outside test-host mode a player list re-keys only when it matches phase-load-order.json by name', async () => {
  const { startServer } = await import('../src/server');
  const { TestClient, tmpDataDir } = await import('./helpers');
  const { recentLogs } = await import('../src/log');
  const prev = process.env.OMW_PHASE_TABLES;
  const crafted = [{ name: 'builtin.omwscripts', size: 0, idx: 0 }, { name: 'Evil.esp', size: 1, idx: 1 }, { name: 'Morrowind.esm', size: 79837557, idx: 2 }];
  const honest = [{ name: 'builtin.omwscripts', size: 0, idx: 0 }, { name: 'Morrowind.esm', size: 79837557, idx: 1 }];
  try {
    for (const [order, list, want] of [[undefined, honest, false], [['Morrowind.esm'], crafted, false], [['Morrowind.esm'], honest, true]] as const) {
      process.env.OMW_PHASE_TABLES = tables(order ? [...order] : undefined);
      const since = new Date().toISOString();
      const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
      try {
        const c = await TestClient.connect(server.port);
        await c.joinAsNew('tier_two', undefined, [...list]);
        const rekey = recentLogs(2000, 'content_table.phase_rekeyed').filter((e) => e.ts >= since).at(-1);
        assert.equal(!!rekey, want, `order=${JSON.stringify(order)} list=${list.map((e) => e.name)}`);
        if (!want) assert.ok(recentLogs(2000, 'content.phase_rekey_refused').some((e) => e.ts >= since), 'the refusal is logged');
        c.ws.close();
      } finally { await server.close(); }
    }
  } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
});
