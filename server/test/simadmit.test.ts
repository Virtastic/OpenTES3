// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-308: the sim admission valve (core/simadmit.ts) and its [simPeer] keys.
import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SimAdmission, SIM_ADMIT_DEFAULTS, MIN_FRAMES, type RegionLoad } from '../src/core/simadmit';
import { loadConfig } from '../src/config';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const valve = (heldCellsPerPeer: number, minSimReal = 0) => new SimAdmission({ ...SIM_ADMIT_DEFAULTS, heldCellsPerPeer, minSimReal });
const load = (region: string, heldCells: number, simReal?: number, frames = MIN_FRAMES): RegionLoad =>
  ({ region, heldCells, ...(simReal !== undefined ? { recent: { frames, simReal } } : {}) });

test('off by default: everything is admitted', () => {
  const v = new SimAdmission(SIM_ADMIT_DEFAULTS);
  assert.equal(v.enabled, false);
  assert.deepEqual(v.admit({ held: false, rank: 0, region: 'world', loads: [load('world', 500, 0.2)] }), { ok: true });
});

test('a peer at its cell budget refuses an entry into an unheld cell, admits one into a held cell', () => {
  const v = valve(72);
  assert.equal(v.admit({ cellKey: '5,5', held: false, rank: 0, region: 'world', loads: [load('world', 71)] }).ok, true);
  const r = v.admit({ cellKey: '5,5', held: false, rank: 0, region: 'world', loads: [load('world', 72)] });
  assert.equal(r.ok, false);
  if (!r.ok) { assert.equal(r.why, 'cells'); assert.equal(r.region, 'world'); assert.match(r.detail, /queue/); }
  // A reconnect / an entry beside other players: the peer already holds the cell.
  assert.equal(v.admit({ cellKey: '-3,-2', held: true, rank: 0, region: 'world', loads: [load('world', 80)] }).ok, true);
  // Unknown cell (a new character) is judged like an unheld one.
  assert.equal(v.admit({ held: false, rank: 0, region: 'world', loads: [load('world', 80)] }).ok, false);
  // Staff always enter.
  assert.equal(v.admit({ cellKey: '5,5', held: false, rank: 1, region: 'world', loads: [load('world', 80)] }).ok, true);
});

test('hysteresis: busy until held cells drop under 90 % of the budget', () => {
  const v = valve(100);
  const q = (cells: number) => v.admit({ cellKey: '1,1', held: false, rank: 0, region: 'world', loads: [load('world', cells)] }).ok;
  assert.equal(q(100), false);
  assert.equal(q(95), false); // under the budget but not clear yet
  assert.equal(q(90), false);
  assert.equal(q(89), true);
  assert.equal(q(95), true); // not busy again until the budget itself is reached
});

test('sim/real floor: needs enough frames, clears at floor + 0.05', () => {
  const v = valve(0, 0.9);
  const q = (sr: number, frames = MIN_FRAMES) => v.admit({ cellKey: '1,1', held: false, rank: 0, region: 'world', loads: [load('world', 10, sr, frames)] });
  assert.equal(q(0.5, MIN_FRAMES - 1).ok, true); // a peer just started: no verdict
  const r = q(0.85);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.why, 'sim_real');
  assert.equal(q(0.93).ok, false);
  assert.equal(q(0.95).ok, true);
  // No sample at all: never refused on sim/real.
  assert.equal(v.admit({ cellKey: '1,1', held: false, rank: 0, region: 'world', loads: [load('world', 10)] }).ok, true);
});

test('static regions judge the cell\'s region; a cluster (no region) is refused only when every slot is busy', () => {
  const v = valve(50);
  const loads = [load('west', 60), load('east', 10)];
  assert.equal(v.admit({ cellKey: '-5,0', held: false, rank: 0, region: 'west', loads }).ok, false);
  assert.equal(v.admit({ cellKey: '5,0', held: false, rank: 0, region: 'east', loads }).ok, true);
  assert.equal(v.admit({ cellKey: '9,9', held: false, rank: 0, loads }).ok, true); // east has room
  const all = v.admit({ cellKey: '9,9', held: false, rank: 0, loads: [load('c0', 60), load('c1', 55), load('c2', 50)] });
  assert.equal(all.ok, false);
  assert.equal(v.busyRegions().sort().join(','), 'c0,c1,c2,west');
  // No live peer at all: not this valve's business (simHealth refuses an unsimulated world).
  assert.equal(v.admit({ cellKey: '9,9', held: false, rank: 0, loads: [] }).ok, true);
});

test('[simPeer] admitHeldCellsPerPeer / admitMinSimReal parse and are validated', () => {
  const dir = tmpDir('simadmit-');
  try {
    writeFileSync(join(dir, 'config.toml'), '');
    const c = loadConfig(dir);
    assert.equal(c.simPeer.admitHeldCellsPerPeer, 0);
    assert.equal(c.simPeer.admitMinSimReal, 0);
    const d = loadConfig(dir, { simPeer: { admitHeldCellsPerPeer: 72, admitMinSimReal: 0.9 } });
    assert.equal(d.simPeer.admitHeldCellsPerPeer, 72);
    assert.equal(d.simPeer.admitMinSimReal, 0.9);
    assert.throws(() => loadConfig(dir, { simPeer: { admitHeldCellsPerPeer: -1 } }), /admitHeldCellsPerPeer/);
    assert.throws(() => loadConfig(dir, { simPeer: { admitMinSimReal: 1.5 } }), /admitMinSimReal/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('on the wire: at its cell budget a new entry gets the transient SERVER_FULL; the world itself is untouched', async (t) => {
  const PASS = 'peer-secret-admit';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 }, simPeer: { admitHeldCellsPerPeer: 9 } } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const first = await TestClient.connect(server.port);
  t.after(() => first.close());
  await first.joinAsNew('Pioneer');
  await first.waitEvent('PlayerList');
  first.sendCellChange('5,0', 5 * 8192 + 4096, 4096, 0);
  const end = Date.now() + 15_000;
  while (server.world.peerHolds?.('6,1') !== true) {
    if (Date.now() > end) assert.fail('the 3x3 around 5,0 was never held');
    await new Promise((r) => setTimeout(r, 50));
  }
  // 9 cells held = the budget: a new character (no cell yet) waits in the redial queue.
  const second = await TestClient.connect(server.port);
  t.after(() => second.close());
  void second.joinAsNew('Latecomer');
  const dc = await second.waitDisconnect('SERVER_FULL', 10_000);
  assert.match(String(dc['reason'] ?? dc['detail'] ?? ''), /busy/);
  // The player already in is not touched.
  assert.ok(!first.inbox.json.some((m) => m.t === 'SessionDisconnect'), 'the player in the world was disconnected');
});
