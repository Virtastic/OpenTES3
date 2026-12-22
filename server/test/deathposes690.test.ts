// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 690: THE WAY TO THE HEART SHUT AGAIN AFTER A RELOG. In "Dagoth Ur, Facility
// Cavern" the first Dagoth Ur's own OnDeath script swings the two akula doors open (Rotate Z +-10 a
// second for 4.5 s), and nothing else in the game ever does: their crank is not placed. The swing
// lived in the killer's engine only. A character who came back later (a new session, or a party
// member who was dead or away when he fell) holds his death and found the content's shut doors, with
// Dagoth Ur gone: no way on to Akulakhan's Chamber, and no way to ever open one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { MW } from './esmfacts';

const CAVERN = 'Dagoth Ur, Facility Cavern';
const UR = 'c:258093:0', DOOR_A = 'c:270745:0', DOOR_B = 'c:270746:0';
type State = { cellKey: string; moved: Record<string, { x: number; y: number; z: number; rotZ: number }>; disabled: string[] };
const deg = (r: number) => Math.round((r * 180) / Math.PI);

test('finding 690: whoever holds the first Dagoth Ur\'s death finds the akula doors open; nobody else does', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { harness: true, cellLoadsPer10s: 0, doorLinkCheck: 'off' }, time: { scale: 0 } } });
  t.after(async () => { await server.flush(); await server.close(); });
  const enter = async (name: string, killedHim: boolean) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    // The saved record of a character who killed him in an earlier session.
    if (killedHim) server.playerStore.update(me.charId, (doc) => { doc.facts = { [CAVERN]: { [UR]: { t: 'dead' } } }; });
    c.sendCellChange(CAVERN, 3866, 3952, 14168);
    return (await c.waitEvent('WorldCellState', (v) => (v as State).cellKey === CAVERN)).value as unknown as State;
  };
  const a = await enter('Avis', true);
  assert.ok(a.disabled.includes(UR), 'he is dead for this character');
  assert.deepEqual([deg(a.moved[DOOR_A]?.rotZ ?? NaN), deg(a.moved[DOOR_B]?.rotZ ?? NaN)], [135, -45], 'both doors stand open');
  assert.deepEqual([a.moved[DOOR_A]!.x, a.moved[DOOR_A]!.y, a.moved[DOOR_A]!.z], [4696, 3872, 14230], 'where they always stood');
  const b = await enter('Brannoc', false);
  assert.equal(b.moved[DOOR_A], undefined, 'a character whose Dagoth Ur stands keeps them shut');
  assert.equal(b.moved[DOOR_B], undefined);
});

// The table against the game: the script's own numbers, on the doors' own placement.
test('finding 690: retail: the doors\' placement and DagothUrCreature1\'s swing give those poses', { skip: MW === undefined }, async () => {
  const { DEATH_POSES } = await import('../src/phase/deathposes');
  const { readRecords } = await import(join(import.meta.dirname, '..', 'tools', 'esm-reader.mjs')) as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }> };
  const z = (b: Buffer) => b.toString('latin1').replace(/\0.*$/s, '');
  const placed = new Map<string, { id: string; at: number[] }>(); let script = '';
  assert.ok(existsSync(join(MW!, 'Morrowind.esm')));
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    if (r.type === 'SCPT') { const s = r.subs.find(([k]) => k === 'SCTX')?.[1]; if (s && /^\s*begin\s+DagothUrCreature1\b/im.test(z(s))) script = z(s); continue; }
    if (r.type !== 'CELL' || z(r.subs.find(([k]) => k === 'NAME')?.[1] ?? Buffer.alloc(0)) !== CAVERN) continue;
    let key = '', id = '';
    for (const [k, b] of r.subs) {
      if (k === 'FRMR') key = `c:${b.readUInt32LE(0) & 0xffffff}:0`;
      else if (key && k === 'NAME') id = z(b);
      else if (key && k === 'DATA' && b.length === 24) placed.set(key, { id: id.toLowerCase(), at: [0, 4, 8, 20].map((o) => b.readFloatLE(o)) });
    }
  }
  const secs = Number(/timer\s*<=\s*([\d.]+)/i.exec(script)![1]);
  const poses = DEATH_POSES.get(CAVERN.toLowerCase())!.get(UR)!;
  assert.equal(placed.get(UR)?.id, 'dagoth_ur_1');
  for (const [door, name] of [[DOOR_A, 'akula door a'], [DOOR_B, 'akula door b']] as const) {
    const p = placed.get(door)!, turn = Number(new RegExp(`"${name}"->Rotate Z (-?\\d+)`, 'i').exec(script)![1]);
    assert.equal(p.id, name);
    assert.deepEqual([poses[door]!.x, poses[door]!.y, poses[door]!.z], p.at.slice(0, 3));
    assert.ok(Math.abs(poses[door]!.rotZ - (p.at[3]! + (turn * secs * Math.PI) / 180)) < 1e-4, `${name}: ${deg(poses[door]!.rotZ)} deg`);
  }
});
