// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 690: THE WAY TO THE HEART SHUT AGAIN AFTER A RELOG. In "Dagoth Ur, Facility
// Cavern" the first Dagoth Ur's own OnDeath script swings the two akula doors open (Rotate Z +-10 a
// second for 4.5 s), and nothing else in the game ever does: their crank is not placed. The swing
// lived in the killer's engine only. A character who came back later (a new session, or a party
// member who was dead or away when he fell) holds his death and found the content's shut doors, with
// Dagoth Ur gone: no way on to Akulakhan's Chamber, and no way to ever open one.
//
// The first mend was never effective: it named the three by the scanner's file index (c:258093:0), the running game has
// builtin.omwscripts first and Morrowind.esm second (c:258093:1), and this test used the same 0. So every key here is made from the
// content list the game loads, with the wire refs of a real page.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { deathPosesOf, DEATH_POSES } from '../src/phase/deathposes';
import { MW } from './esmfacts';
import { contentRef, groupWorld, settle, until, type Friend, type GroupWorld } from './partygroup';

/** The simulator's list in every server log of a retail run (content.authoritative). */
const LIST = ['builtin.omwscripts', 'morrowind.esm', 'tribunal.esm', 'bloodmoon.esm', 'mp.omwscripts'];
const FILE = LIST.indexOf('morrowind.esm'), CAVERN = 'dagoth ur, facility cavern';
const N = { ur: 258093, a: 270745, b: 270746 };
const UR = `c:${N.ur}:${FILE}`, DOOR_A = `c:${N.a}:${FILE}`, DOOR_B = `c:${N.b}:${FILE}`;
type State = { cellKey: string; moved: Record<string, { x: number; y: number; z: number; rotZ: number }>; disabled: string[] };
const deg = (r: number | undefined) => Math.round(((r ?? NaN) * 180) / Math.PI);
const OPEN = [135, -45], SHUT = [NaN, NaN];

/** Into the cavern: what the page is told of it. */
async function enter(f: Friend): Promise<State> {
  f.c.inbox.events.length = 0;
  f.c.sendCellChange(CAVERN, 3866, 3952, 14168);
  return (await f.c.waitEvent('WorldCellState', (v) => (v as State).cellKey === CAVERN)).value as unknown as State;
}
const doors = (s: State): number[] => [deg(s.moved[DOOR_A]?.rotZ), deg(s.moved[DOOR_B]?.rotZ)];
const facts = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CAVERN]?.[UR];
const world = (t: TestContext, again?: string) => groupWorld(t, { limits: { harness: true, maxConnsPerIp: 32, loginPerMinPerIp: 60, cellLoadsPer10s: 0, doorLinkCheck: 'off' } }, undefined, {}, again);

test('finding 690: the keys are those of the running game: Morrowind.esm is its second file', () => {
  assert.equal(FILE, 1);
  assert.deepEqual(contentRef(N.ur), { __refnum: { index: N.ur, contentFile: FILE } }, 'as a page and the simulator name him');
  assert.deepEqual(deathPosesOf(CAVERN, UR).map(([k, p]) => [k, deg(p.rotZ)]), [[DOOR_A, 135], [DOOR_B, -45]]);
});

test('finding 690: whoever killed him before this mend was there logs in and finds the akula doors open; nobody else does', async (t) => {
  const w = await world(t), a = await w.join('Avis'), b = await w.join('Brannoc');
  // What a server without the mend has kept of his death: the bare fact, under his key of that same content list.
  w.server.playerStore.update(a.charId, (doc) => { doc.facts = { [CAVERN]: { [UR]: { t: 'dead' } } }; });
  a.c.close(); b.c.close();
  await settle();
  await w.stop();
  const w2 = await world(t, w.dataDir), a2 = await w2.join('Avis', true), b2 = await w2.join('Brannoc', true);
  assert.deepEqual(facts(w2, a2), { t: 'dead' }, 'read back from the record');
  const mine = await enter(a2);
  assert.ok(mine.disabled.includes(UR), 'he is dead for this character');
  assert.deepEqual(doors(mine), OPEN, 'both doors stand open');
  assert.deepEqual([mine.moved[DOOR_A]!.x, mine.moved[DOOR_A]!.y, mine.moved[DOOR_A]!.z], [4696, 3872, 14230], 'where they always stood');
  const theirs = await enter(b2);
  assert.deepEqual(doors(theirs), SHUT, 'a character whose Dagoth Ur stands keeps them shut');
  await w2.walk(a2, '0,0');
  assert.deepEqual(doors(await enter(a2)), OPEN, 'and each time they come in');
});

test('finding 690: he falls in a fight of one\'s own, his script takes him away, and the doors are open after a relog', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  await enter(a);
  w.peer.sendCellChange(CAVERN, 3866, 3952, 14168);
  const epoch = ((await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CAVERN)).value as { epoch: number }).epoch;
  w.awake(a);
  w.peer.sendEvent('ActorForkRequest', { cellKey: CAVERN, epoch, ref: contentRef(N.ur), recordId: 'dagoth_ur_1', playerId: a.id, hp: { c: 250, b: 300 } });
  await until(() => w.server.forks.size === 1, 'the private fight');
  w.peer.sendEvent('ActorDeath', { cellKey: CAVERN, epoch, ref: contentRef(N.ur), vphase: w.server.forks.all()[0]!.phase, deathNo: 1, killerPlayerId: a.id, killedRecordId: 'dagoth_ur_1' });
  await until(() => facts(w, a)?.t === 'dead', 'his death');
  a.c.sendEvent('ObjectEnabled', { ref: contentRef(N.ur), cellKey: CAVERN, enabled: false, script: 'dagothurcreature1' });
  await settle(400);
  assert.equal(facts(w, a)?.t, 'dead', 'the end of his script leaves the death as it is');
  a.c.close();
  await settle();
  assert.deepEqual(doors(await enter(await w.join('Avis', true))), OPEN);
});

test('finding 690: a mod\'s object of the same number, a runtime actor, another place: the game\'s doors stay as they are', async (t) => {
  const w = await world(t), a = await w.join('Avis');
  w.server.playerStore.update(a.charId, (doc) => { doc.facts = { [CAVERN]: { [`c:${N.ur}:5`]: { t: 'dead' } } }; });
  assert.deepEqual(doors(await enter(a)), SHUT, 'the mod is the sixth file: its number turns nothing of Morrowind.esm\'s');
  assert.deepEqual(deathPosesOf(CAVERN, `n:${N.ur}`), []);
  assert.deepEqual(deathPosesOf('akulakhan\'s chamber', UR), []);
  assert.deepEqual(deathPosesOf(CAVERN, `c:${N.ur + 1}:${FILE}`), []);
});

// The table against the game: the script's own numbers, on the doors' own placement.
test('finding 690: retail: the doors\' placement and DagothUrCreature1\'s swing give those poses', { skip: MW === undefined }, async () => {
  const { readRecords } = await import(join(import.meta.dirname, '..', 'tools', 'esm-reader.mjs')) as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }> };
  const z = (b: Buffer) => b.toString('latin1').replace(/\0.*$/s, '');
  const placed = new Map<string, { id: string; at: number[] }>(); let script = '';
  assert.ok(existsSync(join(MW!, 'Morrowind.esm')));
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    if (r.type === 'SCPT') { const s = r.subs.find(([k]) => k === 'SCTX')?.[1]; if (s && /^\s*begin\s+DagothUrCreature1\b/im.test(z(s))) script = z(s); continue; }
    if (r.type !== 'CELL' || z(r.subs.find(([k]) => k === 'NAME')?.[1] ?? Buffer.alloc(0)).toLowerCase() !== CAVERN) continue;
    let key = '', id = '';
    for (const [k, b] of r.subs) {
      if (k === 'FRMR') key = String(b.readUInt32LE(0) & 0xffffff);
      else if (key && k === 'NAME') id = z(b);
      else if (key && k === 'DATA' && b.length === 24) placed.set(key, { id: id.toLowerCase(), at: [0, 4, 8, 20].map((o) => b.readFloatLE(o)) });
    }
  }
  const secs = Number(/timer\s*<=\s*([\d.]+)/i.exec(script)![1]);
  const poses = DEATH_POSES.get(CAVERN)!.get(N.ur)!;
  assert.equal(placed.get(String(N.ur))?.id, 'dagoth_ur_1');
  for (const [door, name] of [[N.a, 'akula door a'], [N.b, 'akula door b']] as const) {
    const p = placed.get(String(door))!, turn = Number(new RegExp(`"${name}"->Rotate Z (-?\\d+)`, 'i').exec(script)![1]);
    assert.equal(p.id, name);
    assert.deepEqual([poses[door]!.x, poses[door]!.y, poses[door]!.z], p.at.slice(0, 3));
    assert.ok(Math.abs(poses[door]!.rotZ - (p.at[3]! + (turn * secs * Math.PI) / 180)) < 1e-4, `${name}: ${deg(poses[door]!.rotZ)} deg`);
  }
});
