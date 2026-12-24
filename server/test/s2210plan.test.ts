// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2210 judges findings 1881 and 1880 by where people stand: the hatch, the doors and Flaenia are where the retail master has them, the way down is
// one that nobody was told of, and a way that proves nothing is not judged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR } from './esmfacts';
import { doorAt, readEsm } from './esmrooms';
import { landOf } from './landof';

const NAME = 's2210-the-companion-at-the-hatch.mjs', FILE = join(SCEN_DIR, NAME);
interface P { x: number; y: number; z: number }
interface Plan { CLAIMS: Record<string, string>; HALL: string; SHOP: string; HER: string; HATCH: string; KEY: string; AT_HATCH: P; HALL_DOOR: P; SHOP_DOOR: P; ANNOUNCED: number; CARRIED: number;
  SWIM: { from: P; to: P }; SWIM_MS: number; trail: (w: unknown, rec: string, key: string, ms: number) => string; judgeTrail: (t: Trail) => [string, string];
  noDescent: (s: { before: P; after: P; her: P | null }) => string | null; dist3: (a: P, b: P) => number; withMe: (me: P, her: P | null) => boolean }
interface Trail { lags: number[]; off: number; slow: number; frames: number; ms: number; strokes: number }
const plan = async () => await import(FILE) as Plan;

test('s2210: a short way down is judged, a long one or none is not', { skip: !existsSync(FILE) }, async () => {
  const p = await plan(), before = { x: 1230, y: 490, z: -384 }, after = { x: 1280, y: 437, z: -567 }, her = { x: 1170, y: 490, z: -384 };
  assert.deepEqual(Object.keys(p.CLAIMS).sort(), ['1880', '1881', '1972']);
  assert.ok(p.dist3(before, after) < p.ANNOUNCED);
  assert.equal(p.noDescent({ before, after, her }), null);
  assert.match(p.noDescent({ before, after: before, her })!, /did not take A down/);
  assert.match(p.noDescent({ before, after: { ...after, z: -680 }, her })!, /every build announces/);
  assert.match(p.noDescent({ before, after, her: null })!, /not with A/);
  assert.equal(p.withMe(after, her), false, 'a floor above, as before the fix');
  assert.equal(p.withMe(after, { ...after, x: 1200 }), true);
  assert.equal(p.withMe(after, null), false);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2210 | ${NAME} |`));
});

test('s2210: the hatch, the doors and Flaenia, in the master', { skip: !existsSync(FILE) || !MW }, async () => {
  const p = await plan(), { rooms } = readEsm(join(MW!, 'Morrowind.esm'), [p.HALL, p.SHOP]);
  const hall = rooms.get(p.HALL)!, shop = rooms.get(p.SHOP)!, hatches = hall.filter((r) => r.id === p.HATCH);
  assert.equal(hatches.length, 1);
  const hatch = hatches[0]!;
  assert.equal(hatch.cell, p.HALL, 'it leads on in the same room');
  assert.ok(readFileSync(join(MW!, 'Morrowind.esm'), 'latin1').includes(`KNAM\x16\0\0\0${p.KEY}\0`), 'the key A is given opens a lock');
  assert.ok(p.dist3(p.AT_HATCH, hatch.at!) < 100, 'A stands within reach of it');
  assert.ok(p.dist3(p.AT_HATCH, hatch.to!) < p.ANNOUNCED - 30 && p.AT_HATCH.z - hatch.to!.z > 150);
  const up = hall.find((r) => r.id === 'in_h_trapdoor_01')!; // why not the way up
  assert.ok(p.dist3(hatch.to!, up.to!) > p.ANNOUNCED);
  assert.equal(hall.filter((r) => r.id === p.HER).length, 1);
  const inShop = doorAt(shop, p.SHOP_DOOR), inHall = doorAt(hall, p.HALL_DOOR);
  for (const d of [inShop, inHall]) assert.ok(!d.cell, `${d.id} leads to the street`);
  assert.ok(p.dist3(p.SHOP_DOOR, p.HALL_DOOR) < p.CARRIED - 200, 'by the numbers she is near enough for the old fault');
});

// Finding 1972. `behind`: how long ago she was where the page draws her.
function swim(p: Plan, behind: number, fps: number, speed = 185): Trail {
  const real = Date.now, hist: Record<string, { t: number; x: number; y: number; z: number; fl: number }[]> = { '1:7': [] };
  let now = 1_000_000, due: (() => void) | null = null;
  const at = (t: number) => ({ x: (t - 1_000_000) * speed / 1000, y: 0 });
  const w = { omw: { state: { actorProbe: '{}' } }, __omwActorTap: { hist }, requestAnimationFrame: (f: () => void) => { due = f; }, __trail: null as unknown as Trail };
  Date.now = () => now;
  try {
    p.trail(w, 'her', '1:7', 4_000);
    for (let i = 0, told = 0, posed = 0; due && i < 1_000; i++) {
      now += 1000 / fps;
      while (posed + 50 <= now - 1_000_000) { posed += 50; hist['1:7']!.push({ t: 1_000_000 + posed, ...at(1_000_000 + posed), z: 0, fl: 1 }); if (hist['1:7']!.length > 40) hist['1:7']!.shift(); }
      if (now - told >= 500) { told = now; w.omw.state.actorProbe = JSON.stringify({ her: { ...at(now - behind), i } }); }
      const f = due as () => void; due = null; f();
    }
  } finally { Date.now = real; }
  return w.__trail;
}
const thrice = (t: Trail): Trail => ({ ...t, lags: [...t.lags, ...t.lags, ...t.lags], frames: t.frames * 3, ms: t.ms * 3 });

test('s2210: the swim tells the mend from the fault at every rate of pictures, and says so when it cannot', { skip: !existsSync(FILE) }, async () => {
  const p = await plan();
  for (const [fps, mended, faulty] of [[60, 142, 278], [30, 173, 321], [12, 259, 450]] as const) { // slowview.lua's figures at 162 u/s
    const good = thrice(swim(p, mended, fps)), bad = thrice(swim(p, faulty, fps));
    assert.ok(good.lags.length >= 10 && good.lags.every((l) => Math.abs(l - mended) < 30), `${fps}: ${good.lags.map(Math.round)}`);
    assert.equal(p.judgeTrail(good)[0], 'ok', `${fps}: ${p.judgeTrail(good)[1]}`);
    assert.equal(p.judgeTrail(bad)[0], 'bad', `${fps}: ${p.judgeTrail(bad)[1]}`);
  }
  assert.match(p.judgeTrail(thrice(swim(p, 208, 60)))[1], /too close to call/);
  assert.equal(p.judgeTrail(thrice(swim(p, 140, 60, 10)))[0], 'skip', 'she hardly moved');
  assert.equal(p.judgeTrail(thrice(swim(p, 200, 6)))[0], 'skip', 'six pictures a second');
});

test('s2210: the river is deep enough to swim in from one end to the other, in the cell the simulator holds', { skip: !existsSync(FILE) || !MW }, async () => {
  const { SWIM: { from, to }, SWIM_MS } = await plan(), land = landOf(join(MW!, 'Morrowind.esm')), long = Math.hypot(to.x - from.x, to.y - from.y);
  for (let i = 0; i <= 20; i++) {
    const x = from.x + (to.x - from.x) * i / 20, y = from.y + (to.y - from.y) * i / 20;
    assert.ok(land.heightAt(x, y) <= -140, `${Math.round(x)},${Math.round(y)}: ${land.heightAt(x, y)}`);
    assert.deepEqual([Math.floor(x / 8192), Math.floor(y / 8192)], [-3, -2]);
  }
  assert.ok(long > 235 * SWIM_MS / 1000, 'A does not swim past the end');
});
