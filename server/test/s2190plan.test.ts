// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2190 judges findings 1523 and 1524 by which of two sabers wears. A good run passes; each fault put back, and each
// "it never happened", fails under its own number. The man in the tower, the saber and the hammer are the retail ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2190-two-swords-of-one-kind.mjs');
const opts = { skip: !existsSync(FILE) };
interface Plan {
  JUDGE: Record<string, (seen: any) => void>; CLAIMS: Record<string, string>; BLOWS: Record<string, number>;
  PLACE: string; MARK: string; SABER: string; HAMMER: string; FULL: number; MENDED: number; STAND: { x: number; y: number; z: number };
  conditions(text: string): number[]; stored(doc: object | undefined): number[];
}
const plan = async () => await import(FILE) as Plan;

test('s2190: each finding passes on a good run and fails on its own fault', opts, async () => {
  const p = await plan();
  const good: Record<string, object> = {
    152301: { landed: 5, lost: 60, before: [0, 700], after: [0, 695] },
    1524: { taken: true, landed: 2, before: [0, 695], record: [500, 693], page: [500, 693] },
    152302: { landed: 4, lost: 50, before: [500, 693], after: [496, 693] },
    152303: { was: 496, now: 496, page: [496, 693] },
  };
  assert.deepEqual(Object.keys(good).sort(), Object.keys(p.CLAIMS).sort(), 'every claim is judged');
  for (const [n, seen] of Object.entries(good)) p.JUDGE[n]!(seen);
  const bad = (n: number, change: object, says: RegExp) => assert.throws(() => p.JUDGE[n]!({ ...good[n], ...change }), says, `${n} ${JSON.stringify(change)}`);
  bad(152301, { lost: 0, after: [0, 700] }, /strikes with the broken one/);
  bad(152301, { after: [0, 700] }, /the spare did not wear/);
  bad(1524, { record: [0, 693] }, /the repair is gone: the record/);
  bad(1524, { page: [0, 693] }, /the repair is gone: the page/);
  bad(1524, { record: [500, 500] }, /the good one changed/);
  bad(152302, { after: [500, 689] }, /not in the hand wore/);
  bad(152302, { after: [500, 693] }, /in the hand did not wear/);
  bad(152303, { now: 693 }, /it is the one at 693/);
  bad(152303, { now: null }, /nothing in the hand/);
  // nothing was tested
  bad(152301, { landed: 1 }, /nothing was tested/);
  bad(152301, { before: [1, 700] }, /nothing was tested/);
  bad(152301, { after: [695] }, /nothing was tested/);
  bad(1524, { taken: false }, /nothing was tested/);
  bad(1524, { landed: 0 }, /nothing was tested/);
  bad(152302, { landed: 0 }, /nothing was tested/);
});

test('s2190: the two sabers are read as the page and the server write them', opts, async () => {
  const p = await plan();
  assert.deepEqual(p.conditions('1x700.0/nil/nil;1x0.0/nil/nil'), [0, 700]);
  assert.deepEqual(p.conditions('2x700/nil/nil'), [700, 700]);
  assert.deepEqual(p.conditions('none'), []);
  assert.deepEqual(p.stored({ itemStates: { [p.SABER]: [{ n: 1, condition: 1 }, { n: 1 }] } }), [1, 700]);
  assert.deepEqual(p.stored(undefined), []);
});

test('s2190: its three hooks are there, in the regions a release leaves out', opts, () => {
  for (const [file, words] of [['player.lua', ["'^wearone:", "'wornis'", "'^mendone:"]], ['global.lua', ['mpTestMend = ']]] as const) {
    const path = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', file);
    if (!existsSync(path)) continue;
    let test = false;
    const kept: string[] = [], out: string[] = [];
    for (const l of readFileSync(path, 'utf8').split('\n')) {
      if (/^[ \t]*-- @testhook begin/.test(l)) test = true;
      (test ? out : kept).push(l);
      if (/^[ \t]*-- @testhook end/.test(l)) test = false;
    }
    for (const w of words) assert.ok(out.join('\n').includes(w) && !kept.join('\n').includes(w), `${file}: ${w}`);
  }
});

test('s2190: the man, the saber and the hammer in the retail game', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  const him = f.refs.filter((r) => r.id === p.MARK);
  assert.deepEqual(him.map((r) => r.cell), [p.PLACE], 'one of him, in the tower');
  const near = Math.hypot(him[0]!.pos[0]! - p.STAND.x, him[0]!.pos[1]! - p.STAND.y);
  assert.ok(near > 60 && near < 300 && Math.abs(him[0]!.pos[2]! - p.STAND.z) < 40, `${near} u from him, on his floor`);
  assert.deepEqual(f.refs.filter((r) => r.cell === p.PLACE && r.id !== p.MARK && f.npcs.has(r.id)).map((r) => r.id), [], 'nobody else in the tower');
  const { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const seen: Record<string, number> = {};
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'WEAP' && id === p.SABER) { const d = sub(r, 'WPDT')!; seen['full'] = d.readUInt16LE(10); seen['most'] = Math.max(d[23]!, d[25]!, d[27]!); }
    if (r.type === 'REPA' && id === p.HAMMER) seen['uses'] = 1;
    if (r.type === 'NPC_' && id === p.MARK) {
      const d = sub(r, 'NPDT')!, ai = sub(r, 'AIDT')!;
      Object.assign(seen, { health: d.readUInt16LE(38), fight: ai[2], alarm: ai[4] });
      const carried = r.subs.filter(([k]: [string, Buffer]) => k === 'NPCO').map(([, v]: [string, Buffer]) => zstr(v.subarray(4)));
      assert.deepEqual(carried, ['common_belt_01', 'common_pants_01'], 'no weapon and no armour');
    }
  }
  assert.equal(seen['full'], p.FULL);
  assert.equal(seen['uses'], 1);
  assert.ok(seen['fight']! < 80 && seen['alarm'] === 0, 'he starts nothing and reports nothing');
  // Strength 30 gives 0.8 of the figure (fDamageStrengthBase 0.5, 0.1 for each ten): all wanted blows at their hardest leave him alive.
  const blows = p.BLOWS['spare']! + p.BLOWS['walk']! + p.BLOWS['other']!;
  assert.ok(seen['health']! > blows * seen['most']! * 0.8 * 1.2, `${seen['health']} health`);
});
