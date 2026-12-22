// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-388 (decision OT3-426): the door link table and its observe-mode check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { DoorLinks } from '../src/core/doorlinks';
import { refusals } from '../src/core/refusals';
import { TestClient, tmpDataDir } from './helpers';
// @ts-expect-error plain ESM tool, no types
import { buildDoorLinks, gridKey } from '../tools/door-links.mjs';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function sub(name: string, data: Buffer): Buffer {
  const h = Buffer.alloc(8); h.write(name, 0, 'latin1'); h.writeUInt32LE(data.length, 4);
  return Buffer.concat([h, data]);
}
const z = (s: string) => Buffer.from(s + '\0', 'latin1');
const f3 = (x: number, y: number, zz: number) => { const b = Buffer.alloc(24); b.writeFloatLE(x, 0); b.writeFloatLE(y, 4); b.writeFloatLE(zz, 8); return b; };
function record(type: string, subs: Buffer[]): Buffer {
  const body = Buffer.concat(subs);
  const h = Buffer.alloc(16); h.write(type, 0, 'latin1'); h.writeUInt32LE(body.length, 4);
  return Buffer.concat([h, body]);
}
const cellData = (interior: boolean, gx: number, gy: number) => { const b = Buffer.alloc(12); b.writeUInt32LE(interior ? 1 : 0, 0); b.writeInt32LE(gx, 4); b.writeInt32LE(gy, 8); return b; };
const frmr = () => sub('FRMR', Buffer.alloc(4));

test('door-links.mjs: doors become directed cell links, an unnamed destination is the exterior grid cell, NPC travel is listed', () => {
  const esm = Buffer.concat([
    record('TES3', [sub('HEDR', Buffer.alloc(300))]),
    record('CELL', [sub('NAME', z('Test Inn')), sub('DATA', cellData(true, 0, 0)),
      frmr(), sub('DODT', f3(100, 200, 0)), // no DNAM: out to the exterior at (100,200)
      frmr(), sub('DODT', f3(0, 0, 0)), sub('DNAM', z('Test Cellar'))]),
    record('CELL', [sub('NAME', z('')), sub('DATA', cellData(false, 3, -2)),
      frmr(), sub('DODT', f3(0, 0, 0)), sub('DNAM', z('Test Inn'))]),
    record('NPC_', [sub('NAME', z('strider')), sub('DODT', f3(-9000, 17000, 0)), sub('DNAM', z('Test Port'))]),
    record('NPC_', [sub('NAME', z('boatman')), sub('DODT', f3(-9000, 17000, 0))]),
  ]);
  const dir = tmpDataDir();
  writeFileSync(join(dir, 'Test.esm'), esm);
  const t = buildDoorLinks([join(dir, 'Test.esm')]);
  assert.deepEqual(t.links['test inn'], ['0,0', 'test cellar']);
  assert.deepEqual(t.links['3,-2'], ['test inn']);
  assert.deepEqual(t.travel, ['-2,2', 'test port']);
  assert.equal(gridKey(-1, 8192), '-1,1');
});

test('DoorLinks.verdict: linked, travel, unlisted (a cell the table does not know), unlinked', () => {
  const d = new DoorLinks({ links: { 'Vivec, Arena': ['1,2'], '1,2': ['vivec, arena'], 'a': ['b'], 'b': ['a'] }, travel: ['Balmora'] });
  assert.equal(d.verdict('vivec, ARENA', '1,2'), 'linked');
  assert.equal(d.verdict('a', 'balmora'), 'travel');
  assert.equal(d.verdict('a', '1,2'), 'unlinked');
  assert.equal(d.verdict('a', 'some mod cell'), 'unlisted');
});

async function boot(t: test.TestContext, over: Record<string, unknown> = {}) {
  const tables = join(tmpDataDir(), 'phase-tables');
  mkdirSync(tables, { recursive: true });
  writeFileSync(join(tables, 'door-links.json'), JSON.stringify({ links: { '0,0': ['inn a'], 'inn a': ['0,0'], 'inn b': ['0,1'], '0,1': ['inn b'] }, travel: [] }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { cellLoadsPer10s: 0, ...over } },
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  return server;
}

test('an interior entry from a cell with no door to it is counted in observe mode, and let through; a linked door and a known cell are not', async (t) => {
  const server = await boot(t);
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Doorman');
  await c.waitEvent('PlayerList');
  const me = server.roster.inWorld().find((p) => p.name === 'Doorman')!;
  me.joinedWorldAt = Date.now() - 60_000;
  const seen = () => refusals.recent(me.accountKey).filter((r) => r.check === 'door_link').length;
  c.sendCellChange('0,0', 0, 0, 0); await pause(60);
  c.sendCellChange('Inn A', 0, 0, 0); await pause(60); // a real door
  assert.equal(seen(), 0);
  c.sendCellChange('Mod Cell', 0, 0, 0); await pause(60); // unknown to the table: not judged
  assert.equal(seen(), 0);
  c.sendCellChange('0,0', 0, 0, 0); await pause(60);
  c.sendCellChange('Inn B', 0, 0, 0); await pause(100); // 0,0 has no door to Inn B
  assert.equal(seen(), 1, 'observed');
  assert.equal(server.api.cellOfPlayer?.(me.id), 'Inn B', 'and let through');
});

test('doorLinkCheck = off judges nothing', async (t) => {
  const server = await boot(t, { doorLinkCheck: 'off' });
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Quiet');
  await c.waitEvent('PlayerList');
  const me = server.roster.inWorld().find((p) => p.name === 'Quiet')!;
  me.joinedWorldAt = Date.now() - 60_000;
  c.sendCellChange('0,0', 0, 0, 0); await pause(60);
  c.sendCellChange('Inn B', 0, 0, 0); await pause(100);
  assert.equal(refusals.recent(me.accountKey).filter((r) => r.check === 'door_link').length, 0);
});

// OT3-1063 finding 016: a Propylon index (warp_andra & co: Player->PositionCell) moves the player
// between chambers no door joins. The engine names the script on the move (OT3-349); it explains
// the change as a conversation or a cast does, so an honest trip is not counted against the check.
test('a cell change a script made (PlayerCellChange.script) is not a door-link miss; the same change without one is', async (t) => {
  const server = await boot(t);
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Warper');
  await c.waitEvent('PlayerList');
  const me = server.roster.inWorld().find((p) => p.name === 'Warper')!;
  me.joinedWorldAt = Date.now() - 60_000;
  const seen = () => refusals.recent(me.accountKey).filter((r) => r.check === 'door_link').length;
  c.sendCellChange('Inn A', 0, 0, 0); await pause(60);
  c.sendEvent('PlayerCellChange', { cellKey: 'Inn B', x: 100, y: 0, z: 0, script: 'warp_andra' }); await pause(100);
  assert.equal(seen(), 0, 'a scripted warp between unlinked cells is explained');
  assert.equal(server.api.cellOfPlayer?.(me.id), 'Inn B');
  c.sendEvent('PlayerCellChange', { cellKey: 'Inn A', x: 0, y: 0, z: 0, script: '' }); await pause(100);
  assert.equal(seen(), 1, 'an empty script name explains nothing');
});

// OT3-1063 finding 155: an arrest window read for over a minute, then "Go to jail": the release at
// a PrisonMarker in a cell the arrest's cell has no door to. The accepted bounty drop explains it
// (once), as it explains the same-cell release (finding 153).
test('a jail release into an unlinked cell after a sentence is not a door-link miss; a second one is', async (t) => {
  const server = await boot(t);
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Convict');
  await c.waitEvent('PlayerList');
  const me = server.roster.inWorld().find((p) => p.name === 'Convict')!;
  me.joinedWorldAt = Date.now() - 60_000;
  const seen = () => refusals.recent(me.accountKey).filter((r) => r.check === 'door_link').length;
  c.sendCellChange('0,0', 0, 0, 0); await pause(60);
  me.lastDialogueAt = Date.now() - 90_000; // the arrest window opened 90 s ago
  me.sentenceAt = Date.now(); // the bounty drop the server accepted for "Go to jail"
  c.sendCellChange('Inn B', 0, 0, 0); await pause(100);
  assert.equal(seen(), 0, 'the jail release was counted as a door-link miss');
  c.sendCellChange('0,0', 0, 0, 0); await pause(60);
  const before = seen();
  c.sendCellChange('Inn B', 0, 0, 0); await pause(100);
  assert.equal(seen() - before, 1, 'the sentence explains one release only');
});
