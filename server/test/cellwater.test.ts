// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-534: a respawn point is never under an interior's water. s223 (OT3-292): ?start= landed
// both characters at the Telvanni Underworks grate (2061,688,-123), under water at 0; the
// settlement respawn recorded that point, and every death brought them back there to drown again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server';
import { CellWater } from '../src/core/cellwater';
import { respawn } from '../src/plugins/builtin/respawn';
import type { PluginApi, PluginPlayer } from '../src/plugins/api';
import type { Config } from '../src/config';
import { TestClient, tmpDataDir } from './helpers';
// @ts-expect-error plain ESM tool, no types
import { buildCellWater } from '../tools/cell-water.mjs';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function sub(name: string, data: Buffer): Buffer {
  const h = Buffer.alloc(8); h.write(name, 0, 'latin1'); h.writeUInt32LE(data.length, 4);
  return Buffer.concat([h, data]);
}
const z = (s: string) => Buffer.from(s + '\0', 'latin1');
const f3 = (x: number, y: number, zz: number) => { const b = Buffer.alloc(24); b.writeFloatLE(x, 0); b.writeFloatLE(y, 4); b.writeFloatLE(zz, 8); return b; };
const f1 = (v: number) => { const b = Buffer.alloc(4); b.writeFloatLE(v, 0); return b; };
const i1 = (v: number) => { const b = Buffer.alloc(4); b.writeInt32LE(v, 0); return b; };
function record(type: string, subs: Buffer[]): Buffer {
  const body = Buffer.concat(subs);
  const h = Buffer.alloc(16); h.write(type, 0, 'latin1'); h.writeUInt32LE(body.length, 4);
  return Buffer.concat([h, body]);
}
const cellData = (flags: number, gx = 0, gy = 0) => { const b = Buffer.alloc(12); b.writeUInt32LE(flags, 0); b.writeInt32LE(gx, 4); b.writeInt32LE(gy, 8); return b; };
const frmr = () => sub('FRMR', Buffer.alloc(4));
const esm = (...records: Buffer[]) => Buffer.concat([record('TES3', [sub('HEDR', Buffer.alloc(300))]), ...records]);

test('cell-water.mjs: interiors with the water flag get their level and the door/travel landings into them; dry and exterior cells are not listed', () => {
  const dir = tmpDataDir();
  writeFileSync(join(dir, 'A.esm'), esm(
    record('CELL', [sub('NAME', z('Wet Hall')), sub('DATA', cellData(0x03)), sub('WHGT', f1(-50)),
      frmr(), sub('DODT', f3(10, 20, 30)), sub('DNAM', z('Dry Room'))]),
    record('CELL', [sub('NAME', z('Dry Room')), sub('DATA', cellData(0x01)), sub('WHGT', f1(500)),
      frmr(), sub('DODT', f3(100, 0, -300)), sub('DNAM', z('Wet Hall')), // an underwater landing
      frmr(), sub('DODT', f3(400, 0, 0)), sub('DNAM', z('Wet Hall'))]),
    record('CELL', [sub('NAME', z('Old Pool')), sub('DATA', cellData(0x03)), sub('INTV', i1(-20))]),
    record('CELL', [sub('NAME', z('No Level')), sub('DATA', cellData(0x03))]),
    record('CELL', [sub('NAME', z('')), sub('DATA', cellData(0x02, 3, 4)),
      frmr(), sub('DODT', f3(0, 0, 0))]), // exterior: no DNAM, not an interior arrival
    record('NPC_', [sub('NAME', z('boatman')), sub('DODT', f3(7, 8, 9)), sub('DNAM', z('Wet Hall'))]),
  ));
  // A later file changes Wet Hall's level and drops Old Pool's water.
  writeFileSync(join(dir, 'B.esp'), esm(
    record('CELL', [sub('NAME', z('Wet Hall')), sub('DATA', cellData(0x03)), sub('WHGT', f1(-40))]),
    record('CELL', [sub('NAME', z('Old Pool')), sub('DATA', cellData(0x01))]),
  ));
  const t = buildCellWater([join(dir, 'A.esm'), join(dir, 'B.esp')]);
  assert.deepEqual(t.water, { 'no level': 0, 'wet hall': -40 });
  assert.deepEqual(t.arrivals['wet hall'], [[7, 8, 9], [100, 0, -300], [400, 0, 0]]);
  assert.equal(t.arrivals['dry room'], undefined, 'Dry Room has no water: not listed');
});

// The repo's play/mwdata (gitignored: your own install), or OMW_MWDATA; skipped without either.
const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && existsSync(join(d, 'Morrowind.esm')));

test('cell-water.mjs on the retail ESMs: the Telvanni Underworks grate landing is under water, its trapdoor landings are not', { skip: mw ? false : 'no retail Morrowind.esm under play/mwdata' }, () => {
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(mw!, f)).filter((f) => existsSync(f));
  const t = buildCellWater(files);
  const w = new CellWater(t);
  const cell = 'Vivec, Telvanni Underworks';
  assert.equal(w.levelOf(cell), 0);
  assert.ok(t.arrivals['vivec, telvanni underworks'].some((p: number[]) => p[0] === 2061 && p[1] === 688 && p[2] === -123));
  assert.equal(w.underwater(cell, -123), true);
  assert.deepEqual(w.dry({ cellKey: cell, x: 2061, y: 688, z: -123 }), { cellKey: cell, x: 1744, y: 1168, z: 96 }, 'the nearest dry landing');
  assert.equal(w.levelOf('Balmora, Temple'), undefined, 'a dry temple is not listed');
});

test('CellWater.dry: dry points pass, wading counts as dry, underwater moves to the nearest dry landing, a cell with none gives undefined', () => {
  const w = new CellWater({ water: { 'wet hall': 0, flooded: 1000 }, arrivals: { 'wet hall': [[0, 0, -500], [900, 0, 10], [100, 0, 20]], flooded: [[0, 0, 0]] } });
  const p = { cellKey: 'Wet Hall', x: 0, y: 0, z: 50 };
  assert.equal(w.dry(p), p);
  assert.equal(w.dry({ ...p, z: -20 })!.z, -20, 'wading');
  assert.deepEqual(w.dry({ ...p, z: -400 }), { cellKey: 'Wet Hall', x: 100, y: 0, z: 20 });
  assert.equal(w.dry({ cellKey: 'Flooded', x: 0, y: 0, z: 0 }), undefined);
  assert.deepEqual(w.dry({ cellKey: 'Unlisted', x: 0, y: 0, z: -9999 }), { cellKey: 'Unlisted', x: 0, y: 0, z: -9999 }, 'unlisted = dry');
  assert.deepEqual(w.dry({ cellKey: '1,2', x: 0, y: 0, z: -9999 }), { cellKey: '1,2', x: 0, y: 0, z: -9999 }, 'exteriors are respawn.ts\'s');
});

// The respawn choice, with the table behind api.dryPoint.
const DEAD: PluginPlayer = { id: 1, name: 'Swimmer', rank: 0 };
const WATER = new CellWater({
  water: { 'vivec, telvanni underworks': 0, 'flooded grotto': 0 },
  arrivals: { 'vivec, telvanni underworks': [[2061, 688, -123], [1744, 1168, 96], [6480, 1168, 96]], 'flooded grotto': [[0, 0, -300]] },
});
function fakeApi(over: { fell?: { cellKey: string; x: number; y: number; z: number }; town?: { name: string; cellKey: string; x: number; y: number; z: number };
  shrines?: { cellKey: string; x: number; y: number; z: number }[]; table?: boolean }) {
  const events: { name: string; body: unknown }[] = [];
  const logs: { event: string; fields?: Record<string, unknown> }[] = [];
  const api = {
    config: { rules: { respawnCellKey: '', respawnX: 0, respawnY: 0, respawnZ: 0 }, simPeer: { enabled: false } } as unknown as Config,
    log: (_l: string, event: string, fields?: Record<string, unknown>) => { logs.push({ event, fields }); },
    sendEvent: (_t: unknown, name: string, body: unknown) => { events.push({ name, body }); },
    chat: () => {},
    posOfPlayer: () => over.fell,
    players: () => [],
    partyOnline: () => [],
    settlementOf: () => over.town,
    shrinesOf: () => ({ shrines: over.shrines ?? [] }),
    ...(over.table === false ? {} : { dryPoint: <P extends { cellKey: string; x: number; y: number; z: number }>(p: P) => WATER.dry(p) }),
  } as unknown as PluginApi;
  respawn.onPlayerDeath!(api, DEAD);
  const res = events.find((e) => e.name === 'PlayerResurrect')!.body as Record<string, unknown>;
  return { res, sent: logs.find((l) => l.event === 'respawn.sent')!.fields! };
}
const GRATE = { name: 'vivec', cellKey: 'Vivec, Telvanni Underworks', x: 2061, y: 688, z: -123 };

test('a settlement recorded under the water comes back at the cell\'s nearest dry door landing', () => {
  const { res, sent } = fakeApi({ fell: { cellKey: 'Vivec, Telvanni Underworks', x: 2061, y: 688, z: -123 }, town: GRATE });
  assert.deepEqual(res, { cellKey: 'Vivec, Telvanni Underworks', x: 1744, y: 1168, z: 96, restoreHp: true });
  assert.equal(sent.via, 'settlement:vivec');
});

test('negative control: without the table the underwater settlement is used as before', () => {
  const { res } = fakeApi({ fell: { cellKey: 'x', x: 0, y: 0, z: 0 }, town: GRATE, table: false });
  assert.deepEqual(res, { cellKey: 'Vivec, Telvanni Underworks', x: 2061, y: 688, z: -123, restoreHp: true });
});

test('a settlement in a cell with no dry landing gives way to the next choice (the shrine)', () => {
  const { res, sent } = fakeApi({
    fell: { cellKey: '0,0', x: 0, y: 0, z: 100 },
    town: { name: 'vivec', cellKey: 'Flooded Grotto', x: 0, y: 0, z: -300 },
    shrines: [{ cellKey: 'Vivec, High Fane', x: 1, y: 2, z: 3 }],
  });
  assert.deepEqual(res, { cellKey: 'Vivec, High Fane', x: 1, y: 2, z: 3, restoreHp: true });
  assert.equal(sent.via, 'shrine');
  assert.equal(sent.skipped, 'settlement_underwater');
});

test('dying under an interior\'s water with nowhere else: the cell\'s dry landing, not the bottom', () => {
  const { res, sent } = fakeApi({ fell: { cellKey: 'Vivec, Telvanni Underworks', x: 6000, y: 1000, z: -200 } });
  assert.deepEqual(res, { cellKey: 'Vivec, Telvanni Underworks', x: 6480, y: 1168, z: 96, restoreHp: true });
  assert.equal(sent.via, 'where_they_fell');
});

// The record side: an underwater arrival is never stored as the settlement.
async function boot(t: test.TestContext) {
  const tables = join(tmpDataDir(), 'phase-tables');
  mkdirSync(tables, { recursive: true });
  writeFileSync(join(tables, 'cell-water.json'), JSON.stringify({
    water: { 'vivec, telvanni underworks': 0, 'vivec, flooded': 0 },
    arrivals: { 'vivec, telvanni underworks': [[2061, 688, -123], [1744, 1168, 96]], 'vivec, flooded': [[0, 0, -300]] },
  }));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { cellLoadsPer10s: 0, doorLinkCheck: 'off' } },
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  return server;
}

test('an interior arrival under the water records the cell\'s dry landing as the settlement; a cell with none keeps the last town', async (t) => {
  const server = await boot(t);
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  await c.joinAsNew('Diver');
  await c.waitEvent('PlayerList');
  const me = server.roster.inWorld().find((p) => p.name === 'Diver')!;
  me.joinedWorldAt = Date.now() - 60_000;
  const settlement = () => server.playerStore.getCached(me.charId)?.settlement;
  c.sendCellChange('Vivec, Telvanni Underworks', 2061, 688, -123); await pause(100);
  assert.deepEqual(settlement(), { name: 'vivec', cellKey: 'Vivec, Telvanni Underworks', x: 1744, y: 1168, z: 96 });
  c.sendCellChange('Vivec, Flooded', 0, 0, -300); await pause(100);
  assert.equal(settlement()?.cellKey, 'Vivec, Telvanni Underworks', 'no dry landing: the last town stands');
});
