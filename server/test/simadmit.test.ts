// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-308: the sim admission valve (core/simadmit.ts) and its [simPeer] keys.
import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SimAdmission, SIM_ADMIT_DEFAULTS, MIN_FRAMES, type RegionLoad, footprint, projectHeld } from '../src/core/simadmit';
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
  if (!r.ok) { assert.equal(r.why, 'cells'); assert.equal(r.region, 'world'); srcMatch(r.detail, /queue/); }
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

test('finding 1039: a world at a crawl is not taken for one with too few readings', () => {
  const v = new SimAdmission({ heldCellsPerPeer: 0, minSimReal: 0.9, windowMs: 30_000 });
  const q = (sr: number, frames: number) => v.admit({ cellKey: '1,1', held: false, rank: 0, region: 'world', loads: [load('world', 60, sr, frames)] }).ok;
  assert.equal(q(0.136, 82), false, 'measured in November: 82 frames are the whole half minute');
  assert.equal(q(0.136, 82), false, 'and it stays shut while that lasts');
  assert.equal(new SimAdmission({ heldCellsPerPeer: 0, minSimReal: 0.9, windowMs: 30_000 }).admit({ cellKey: '1,1', held: false, rank: 0, region: 'world',
    loads: [load('world', 60, 0.136, 30)] }).ok, true, 'a simulator that has just started has covered 11 s of it');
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

// OT3-1063 finding 659: live, the only player of an empty world was told it was at capacity ("cells":0,
// sim/real 0.79): the slow half minute was the load of the city they had just left.
test('finding 659: a peer that holds nothing is never busy, whatever its last half minute was like', () => {
  const v = valve(72, 0.9);
  const q = (cells: number, sr: number) => v.admit({ cellKey: '-3,-2', held: false, rank: 0, region: 'world', loads: [load('world', cells, sr)] }).ok;
  assert.equal(q(0, 0.79), true);
  assert.equal(q(9, 0.79), false, 'with somebody in it, it is protected as before');
  assert.equal(q(0, 0.79), true, 'they left: free at once, no hysteresis');
  assert.deepEqual(v.busyRegions(), []);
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

test('footprint: 3x3 around an exterior, the cell for an interior, nothing for a chargen room (OT3-704)', () => {
  assert.equal(footprint('5,5').length, 9);
  assert.ok(footprint('5,5').includes('4,6'));
  assert.deepEqual(footprint('Balmora, Guild of Mages'), ['Balmora, Guild of Mages']);
  assert.deepEqual(footprint('Imperial Prison Ship'), []);
});

test('projectHeld: claims plus every standing player\'s footprint, per region, before the peer claims (OT3-704)', () => {
  const regionOf = (ck: string) => (ck.startsWith('-') ? 'west' : 'east');
  const p = projectHeld(new Map([['west', ['-9,0']], ['east', [] as string[]]]), ['5,5', '5,5', '20,20', 'Vivec, Arena'], regionOf);
  assert.equal(p.get('east')!.size, 9 + 9 + 1); // two separate grids and an interior; the duplicate counts once
  assert.equal(p.get('west')!.size, 1);
  // A cell nobody owns yet (an unassigned cluster patch) is counted nowhere.
  assert.equal(projectHeld(new Map(), ['5,5'], () => undefined).size, 0);
});

test('the spread100 burst, decided cell by cell: held at the budget although the peer has claimed nothing (OT3-704)', () => {
  // 100 entries over 28 areas in ~1.4 s, the peer's claims still 0 and its sim/real still ~0.9
  // (the window has not moved): admitted only while the projected footprint is under 72 cells.
  const v = valve(72, 0.8);
  const areas = Array.from({ length: 28 }, (_, i) => `${(i % 7) * 10},${Math.floor(i / 7) * 10}`);
  const standing: string[] = [];
  let admitted = 0, queued = 0;
  for (let i = 0; i < 100; i++) {
    const cellKey = areas[i % areas.length]!;
    const proj = projectHeld(new Map([['world', [] as string[]]]), standing, () => 'world');
    const held = proj.get('world')!.has(cellKey);
    const r = v.admit({ cellKey, held, rank: 0, region: 'world', loads: [load('world', proj.get('world')!.size, 0.9)] });
    if (r.ok) { admitted++; standing.push(cellKey); } else queued++;
  }
  // 8 separate grids = 72 cells: the first 8 areas' players get in (100 / 28 per area, rounded).
  assert.equal(new Set(standing).size, 8);
  assert.equal(projectHeld(new Map(), standing, () => 'world').get('world')!.size, 72);
  assert.equal(admitted + queued, 100);
  assert.equal(admitted, standing.length);
  assert.ok(queued > 0);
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
  // 9 cells held = the budget: a new character (no cell yet) is judged at its first placement
  // (OT3-704): one that would open a new grid waits in the redial queue.
  const second = await TestClient.connect(server.port);
  t.after(() => second.close());
  await second.joinAsNew('Latecomer');
  second.sendCellChange('20,20', 20 * 8192 + 4096, 20 * 8192 + 4096, 0);
  const dc = await second.waitDisconnect('SERVER_FULL', 10_000);
  srcMatch(String(dc['reason'] ?? dc['detail'] ?? ''), /busy/);
  // ...and one whose first placement is a chargen room (never simulated by the peer) gets in.
  const third = await TestClient.connect(server.port);
  t.after(() => third.close());
  await third.joinAsNew('Newborn');
  third.sendCellChange('Imperial Prison Ship', 0, 0, 0);
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!third.inbox.json.some((m) => m.t === 'SessionDisconnect'), 'a new character in chargen was queued');
  // The player already in is not touched.
  assert.ok(!first.inbox.json.some((m) => m.t === 'SessionDisconnect'), 'the player in the world was disconnected');
});

// OT3-704: the scale100 spread100 soak let all 100 bots in while the one peer fell to sim/real
// 0.135. Every bot joined as a new character (no cell at Ready, so nothing to judge but an idle
// peer) and then PLACED itself in a far cell, a path the valve never saw; and the held count it
// judged by (the peer's claims) only moves on the anchor pass, 1.5 s past each join. 100 joins in
// 1.4 s were all decided against 0 held cells. Here: a 2-grid budget and six newcomers placing in
// six separate far cells at once. Two get in; four wait in the SERVER_FULL queue.
test('on the wire: a burst of newcomers placing in separate far cells is held at the budget (OT3-704)', async (t) => {
  const PASS = 'peer-secret-burst';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 1000 }, simPeer: { admitHeldCellsPerPeer: 18 } } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const far = ['10,10', '20,20', '-10,-10', '-20,5', '5,-20', '15,-5'];
  const clients = await Promise.all(far.map(async (cellKey, i) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(`Spreader${i}`);
    const [x, y] = cellKey.split(',').map(Number) as [number, number];
    c.sendCellChange(cellKey, x * 8192 + 4096, y * 8192 + 4096, 0);
    return c;
  }));
  const refused = (c: TestClient) => c.inbox.json.some((m) => m.t === 'SessionDisconnect' && m.code === 'SERVER_FULL');
  const end = Date.now() + 10_000;
  while (clients.filter(refused).length < 4 && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 500)); // nobody else is refused late
  assert.equal(clients.filter(refused).length, 4, 'four of six separate far placements wait at an 18-cell budget');
  const admitted = clients.filter((c) => !refused(c));
  assert.equal(admitted.length, 2);
  // An entry into an area someone already stands in costs an avatar, not a grid: it gets in at
  // once, before the peer has claimed anything there.
  const inCell = server.roster.humansInWorld().find((p) => p.cellKey !== undefined)!.cellKey!;
  const friend = await TestClient.connect(server.port);
  t.after(() => friend.close());
  await friend.joinAsNew('Friend');
  const [fx, fy] = inCell.split(',').map(Number) as [number, number];
  friend.sendCellChange(inCell, fx * 8192 + 2048, fy * 8192 + 2048, 0);
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!refused(friend), 'an entry into an occupied area was queued');
  // A queued newcomer's refused placement wrote no position: its redial is judged again at its
  // placement, and while the peer is still over budget it waits again.
  const back = await TestClient.connect(server.port);
  t.after(() => back.close());
  await back.joinAsNew('Returner');
  back.sendCellChange('-30,-30', -30 * 8192 + 4096, -30 * 8192 + 4096, 0);
  await back.waitDisconnect('SERVER_FULL', 5_000);
  const again = await TestClient.connect(server.port);
  t.after(() => again.close());
  again.hello();
  await again.waitJson('SessionHelloOk');
  again.login('Returner', 'hunter22');
  await again.waitJson('SessionWelcome');
  again.sendJson({ t: 'SessionReady' });
  again.sendCellChange('-30,-30', -30 * 8192 + 4096, -30 * 8192 + 4096, 0);
  await again.waitDisconnect('SERVER_FULL', 5_000);
  for (const c of admitted) assert.ok(!c.inbox.json.some((m) => m.t === 'SessionDisconnect'), 'an admitted player was disconnected');
});

// OT3-1063 finding 1025: whoever the valve sent away was taken for a player who dropped, whose place in a full world is kept
// for two minutes (finding 1257), and every dial of the wait renewed it.
test('finding 1025: who waits at the valve takes no place from somebody who could come in', async (t) => {
  const PASS = 'peer-secret-seat';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS, maxPlayers: 2 }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 1000 }, simPeer: { admitHeldCellsPerPeer: 9 } } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const come = async (name: string, at: [number, number]): Promise<TestClient> => {
    const c = await TestClient.connect(server.port); t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(`${at[0]},${at[1]}`, at[0] * 8192 + 4096, at[1] * 8192 + 4096, 0);
    return c;
  };
  await come('Pioneer', [5, 0]);
  const end = Date.now() + 15_000;
  while (server.world.peerHolds?.('6,1') !== true) { if (Date.now() > end) assert.fail('the 3x3 around 5,0 was never held'); await new Promise((r) => setTimeout(r, 50)); }
  const far = await come('Latecomer', [20, 20]);
  await far.waitDisconnect('SERVER_FULL', 10_000);
  await far.closed;
  assert.equal(server.roster.humanCount, 1, 'one of two places is free');
  const friend = await come('Friend', [5, 0]); // before: "The world is full (2 players)", with one player in it
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!friend.inbox.json.some((m) => m.t === 'SessionDisconnect'), JSON.stringify(friend.inbox.json.find((m) => m.t === 'SessionDisconnect')));
  assert.equal(server.roster.humanCount, 2);
});
