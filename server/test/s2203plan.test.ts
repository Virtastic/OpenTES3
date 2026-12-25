// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2203 plays finding 1750. Without a game: its judges, and in the retail files that each of its three places is one the old
// simulator had no tile for (its rule, computed here), in a cell without a path grid, with enemies that are placed, not rolled,
// attack on sight and are not born cowards, on dry and even ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR } from './esmfacts';

const NAME = 's2203-three-far-fights.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
type At = { x: number; y: number; z: number };
type Mod = {
  FAR: string[]; MIN_FAR: number;
  PLACES: { n: number; name: string; cell: string; foes: [string, number][]; hold: At; stand: At }[]; PET: string; PET_AT: At; REACH: number; FIGHT_MS: number;
  judgeFight(s: [number, number, number | null][]): [string, string]; waysOf(l: string[], recs: string[], at: { x: number; y: number }): { said: number; flees: string[]; straight: string[]; last: string | null };
};
const load = async () => await import(FILE) as Mod;
const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const gridOf = (cell: string) => cell.split(',').map(Number) as [number, number];

/** The width of a navmesh tile, as settingsutils.hpp getRealTileSize has it, from the settings that ship (870 u; the first s2203 had 435 typed in). */
const CFG = join(ROOT, 'openmw', 'files', 'settings-default.cfg');
const setting = (name: string) => Number(new RegExp(`^${name} = ([\\d.]+)`, 'm').exec(readFileSync(CFG, 'utf8').split('[Navigator]')[1]!)![1]);
const TILE = existsSync(CFG) ? setting('tile size') * setting('cell size') / setting('recast scale factor') : NaN;

/** The rule before finding 1750 (makenavmesh.hpp shouldAddTile): 1,024 tiles, cut evenly among the simulator's own body and the middles of
 *  the occupied cells; a tile is built when pi times its squared distance in tiles is within the part. */
function oldRuleHasTile(at: { x: number; y: number }, centres: { x: number; y: number }[]): boolean {
  const part = Math.floor(1024 / centres.length);
  return centres.some((c) => Math.ceil(Math.PI * tilesApart(at, c) ** 2) <= part);
}
const tilesApart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(Math.floor(a.x / TILE) - Math.floor(b.x / TILE), Math.floor(a.y / TILE) - Math.floor(b.y / TILE));
const mid = (cell: string) => { const [x, y] = gridOf(cell); return { x: x * 8192 + 4096, y: y * 8192 + 4096 }; };
const BODY = { x: -12288, y: -69632 }; // the simulator's own, in Seyda Neen
const hasTileWith = (n: number, s: Spot) => oldRuleHasTile(s.at, Array(n).fill(mid(s.cell)));
type Spot = { what: string; at: { x: number; y: number }; cell: string };
/** The number of places is what makes the fault: with the fewest the run may have no spot has a tile, and with one fewer than it takes, one has. */
function pinCount(spots: Spot[], run: number): void {
  let takes = 1;
  while (spots.some((s) => hasTileWith(takes, s))) takes++;
  assert.ok(takes > 4, 'three places and the simulator\'s own prove nothing');
  assert.ok(takes <= run, `it takes ${takes} centres, the run has ${run} at least`);
  assert.deepEqual(spots.filter((s) => hasTileWith(run, s)).map((s) => s.what), [], 'the old rule had tiles there');
  assert.ok(spots.some((s) => hasTileWith(takes - 1, s)), 'with one fewer the old rule had one');
}
/** The fewest places the run may have: a bot on its way to the next cell stands in another one's. */
const fewest = (p: Mod) => [BODY, ...[...p.PLACES.map((q) => q.cell), ...p.FAR.slice(0, p.MIN_FAR)].map(mid)];

test('s2203: the judges', opts, async () => {
  const p = await load();
  assert.equal(p.judgeFight([[0, 100, 600], [100, 100, 200], [200, 98, 190]])[0], 'ok');
  assert.equal(p.judgeFight([[0, 100, 600], [100, 98, 600], [200, 100, 700]])[0], 'bad', 'hurt, but no enemy was near');
  assert.equal(p.judgeFight([[0, 98, 200], [100, 100, 150]])[0], 'bad', 'the refill is no blow');
  assert.equal(p.judgeFight([[0, 100, null], [100, 90, null]])[0], 'skip');
  assert.equal(p.judgeFight([])[0], 'skip');
  const w = p.waysOf(['[mp] combat way: "nix-hound" navmesh at -24223,57791', '[mp] combat way: "nix-hound" flees at -24223,57791',
    'x [mp] combat way: "Rat" straight at -24000,57000', '[mp] combat way: "Rat" flees at 1,-2', '[mp] combat way: "scrib" flees at -24000,57000'],
    ['nix-hound', 'rat'], { x: -24320, y: 58450 });
  assert.deepEqual(w, { said: 3, flees: ['nix-hound at -24223,57791'], straight: ['Rat at -24000,57000'], last: 'straight' });
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2203-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2203 | ${NAME} |`), 'a row in JOURNEY.md');
  const cpp = join(SCEN_DIR, '..', '..', 'openmw', 'apps', 'openmw', 'mwmechanics', 'aicombat.cpp');
  if (existsSync(cpp)) {
    const s = readFileSync(cpp, 'utf8');
    assert.ok(s.includes('"[mp] combat way: "') && s.includes('sayWay(actor, "flees")') && s.includes('sayWay(actor, mPathFinder.getLastPathSource())'), 'the simulator says the ways');
  }
});

test('s2203: the old simulator has no tile at any stand or stop of the pet, and would have had them without the bots', opts, async () => {
  const p = await load(), centres = fewest(p);
  assert.ok(centres.length >= 15);
  assert.ok(oldRuleHasTile(mid(p.PLACES[0]!.cell), centres), 'the sum itself: the middle of a cell had one');
  for (const q of p.PLACES) {
    const [x, y] = gridOf(q.cell);
    for (const at of [q.stand, ...(q === p.PLACES[0] ? [p.PET_AT] : [])]) {
      assert.ok(Math.floor(at.x / 8192) === x && Math.floor(at.y / 8192) === y, `${q.name}: in its cell`);
      assert.ok(!oldRuleHasTile(at, centres), `${q.name}: the old rule had a tile, ${Math.round(far(at, mid(q.cell)))} u from the middle`);
      assert.ok(oldRuleHasTile(at, centres.slice(0, 4)), `${q.name}: three places alone prove nothing`);
    }
  }
  assert.ok(TILE > 870 && TILE < 871, `a tile is ${TILE} u wide`);
  pinCount([...p.PLACES.map((q) => ({ what: q.name, at: q.stand, cell: q.cell })), { what: 'the pet', at: p.PET_AT, cell: p.PLACES[0]!.cell }], centres.length);
  assert.ok(far(p.PLACES[0]!.stand, p.PET_AT) < 800, 'under the jump that leaves a follower behind');
});

test('s2203: the new rule has the tiles, from where they wait, before they step up', opts, async () => {
  const p = await load(), places = p.PLACES.length + p.FAR.length;
  // 2,048 tiles over the players (simtileshare.hpp). Circles far apart share none, which is the worst case.
  const reach = Math.sqrt(2048 / places / Math.PI) - 1;
  for (const q of p.PLACES) assert.ok(tilesApart(q.hold, q.stand) + 1 < reach, `${q.name}: ${tilesApart(q.hold, q.stand).toFixed(1)} tiles from the wait to the stand, ${reach.toFixed(1)} built`);
});

test('s2203: the bots stand far from the fights and from each other', opts, async () => {
  const p = await load(), all = [...p.PLACES.map((q) => q.cell), '-2,-9', ...p.FAR];
  const apart = (a: string, b: string) => { const [x, y] = gridOf(a), [u, w] = gridOf(b); return Math.max(Math.abs(x - u), Math.abs(y - w)); };
  for (const c of p.FAR) for (const o of all) if (o !== c) assert.ok(apart(c, o) >= 3, `${c} and ${o}`);
  assert.equal(new Set(p.FAR).size, p.FAR.length);
});

test('s2203: placed enemies that attack on sight, no path grid, dry and even ground', { skip: opts.skip || !MW }, async () => {
  const p = await load();
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  const cells = new Map(p.PLACES.map((q) => [q.cell, q])), wanted = new Set(p.PLACES.flatMap((q) => q.foes.map(([r]) => r)));
  const grids = new Set<string>(), found = new Map<number, { id: string; cell: string; at: At }>(), ai = new Map<string, { fight: number; flee: number }>();
  const land = new Map<string, number[][]>();
  let pet = false;
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((n) => join(MW!, n)).filter((n) => existsSync(n))) {
    for (const r of readRecords(f)) {
      if (r.type === 'PGRD') {
        const d = sub(r, 'DATA')!, key = `${d.readInt32LE(0)},${d.readInt32LE(4)}`;
        if (cells.has(key) && (sub(r, 'PGRP')?.length ?? 0) > 0) grids.add(key);
      } else if (r.type === 'CREA' || r.type === 'NPC_') {
        const id = zstr(sub(r, 'NAME')).toLowerCase(), d = sub(r, 'AIDT');
        if (id === p.PET) pet = true;
        if (wanted.has(id) && d) ai.set(id, { fight: d[2]!, flee: d[3]! });
      } else if (r.type === 'LAND') {
        const c = sub(r, 'INTV')!, key = `${c.readInt32LE(0)},${c.readInt32LE(4)}`, h = sub(r, 'VHGT');
        if (!cells.has(key) || !h) continue;
        let row = h.readFloatLE(0);
        const all: number[][] = [];
        for (let y = 0; y < 65; y++) {
          row += h.readInt8(4 + y * 65);
          const line = [row * 8];
          for (let x = 1, v = row; x < 65; x++) line.push((v += h.readInt8(4 + y * 65 + x)) * 8);
          all.push(line);
        }
        land.set(key, all);
      } else if (r.type === 'CELL' && f.endsWith('Morrowind.esm')) {
        const d = sub(r, 'DATA')!, key = `${d.readInt32LE(4)},${d.readInt32LE(8)}`;
        if ((d.readUInt32LE(0) & 1) || !cells.has(key)) continue;
        let n = 0, id = '';
        for (const [k, v] of r.subs) {
          if (k === 'FRMR') { n = v.readUInt32LE(0); id = ''; } else if (n && k === 'NAME') id = zstr(v).toLowerCase();
          else if (n && k === 'DATA' && v.length === 24) found.set(n, { id, cell: key, at: { x: v.readFloatLE(0), y: v.readFloatLE(4), z: v.readFloatLE(8) } });
        }
      }
    }
  }
  assert.deepEqual([...grids], [], 'a cell with a path grid would hide the fault');
  assert.ok(pet, p.PET);
  const height = (at: { x: number; y: number }) => {
    const cx = Math.floor(at.x / 8192), cy = Math.floor(at.y / 8192), H = land.get(`${cx},${cy}`)!;
    const u = (at.x - cx * 8192) / 128, w = (at.y - cy * 8192) / 128, i = Math.min(63, Math.floor(u)), j = Math.min(63, Math.floor(w)), a = u - i, b = w - j;
    return (H[j]![i]! * (1 - a) + H[j]![i + 1]! * a) * (1 - b) + (H[j + 1]![i]! * (1 - a) + H[j + 1]![i + 1]! * a) * b;
  };
  const even = (from: At, to: At, what: string) => {
    const at = (i: number) => ({ x: from.x + (to.x - from.x) * i / 20, y: from.y + (to.y - from.y) * i / 20 });
    for (let i = 0; i < 20; i++) {
      assert.ok(height(at(i)) > 40, `${what}: dry`);
      assert.ok(Math.abs(height(at(i + 1)) - height(at(i))) / (far(from, to) / 20) < 0.7, `${what}: no steep step`);
    }
  };
  const centres = fewest(p);
  pinCount(p.PLACES.flatMap((q) => q.foes.map(([id, n]) => ({ what: `${id} ${n}`, at: found.get(n)!.at, cell: q.cell }))), centres.length);
  for (const q of p.PLACES) {
    for (const s of [q.hold, q.stand]) assert.ok(Math.abs(height(s) - s.z) < 60, `${q.name}: the ground is at ${Math.round(height(s))}, not ${s.z}`);
    for (const [id, n] of q.foes) {
      const e = found.get(n), a = ai.get(id);
      assert.equal(e?.id, id, `ref ${n}`); assert.equal(e!.cell, q.cell);
      assert.ok(!oldRuleHasTile(e!.at, centres), `${id} ${n}: the old rule had a tile there`);
      const d = far(e!.at, q.stand);
      assert.ok(d > p.REACH + 100 && d < 900, `${id} ${n}: ${Math.round(d)} u from the stand`);
      assert.ok(a!.fight + 20 - 0.005 * d >= 100, `${id}: Fight ${a!.fight} attacks on sight at ${Math.round(d)} u`); // iFightDistanceBase, fFightDistanceMultiplier
      assert.ok(a!.flee <= 30, `${id}: Flee ${a!.flee}`);
      assert.ok(a!.fight + 20 - 0.005 * far(e!.at, q.hold) < 100, `${id} ${n} leaves whoever waits alone`);
      even(e!.at, q.stand, q.name);
    }
  }
  even(p.PLACES[0]!.stand, p.PET_AT, 'the pet');
});
