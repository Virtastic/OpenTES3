// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2450, six films of magic, without a browser: what is cast is what the scenario takes it for (reach, area, cast by a blow), the shore is empty and level and the sea is where it is aimed at,
// the parts can be played alone, and the ten mages send what the server takes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CYCLE_MS, HANDS_MS, castsAt, placeOf, type P3 } from '../bots/mages';
import { landOf } from './landof';
import { MW, ROOT, journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { srcMatch } from './srcassert';

type Pair = [string, string];
type S = {
  CLAIMS: Record<string, string>; ORDER: number[]; EXTRA: number[]; PAGES: Record<string, number>; LIMIT_MS: Record<string, number>; PARTS: Record<string, unknown>; LOOKS: Record<string, unknown>; timeoutMs: number; serverRules: string;
  SHORE: P3; CRAB: string; GEM: string; TRAP: string; POINT: P3; WATER: P3; REACH: number; SIDE: number; SHOT: number; TOUCH: [string, string, string][]; SELF: Pair; BLADE: string; PLAIN: string; SWINGS: number;
  FRESH_EVERY: number; BOLTS: Record<string, Pair>; HITS: Pair[]; MAGES: number; MAGE_S: number; hoursOf: (t?: string) => string[]; landed: (l: string[], s: string) => boolean;
  verdict: (lit: boolean, proven: boolean) => string | null; counted: (s: { struck: boolean; lit: boolean }[]) => object | null; burstSays: (under: { at: number; series: number[][] } | null, proven: boolean) => string | null;
};
const file = scenarioFile('s2450'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async (): Promise<S> => await scenarioExports(file!) as unknown as S;

test('s2450: six parts, each with a claim, pages, a limit and a function; the crab is needed first; two pages where a third shows nothing', { skip: gone }, async () => {
  const s = await load(), all = [...s.ORDER, ...s.EXTRA].sort((a, b) => a - b);
  assert.deepEqual(all, [10, 2730, 3667, 3668, 3669, 3670]);
  for (const o of [s.CLAIMS, s.PAGES, s.LIMIT_MS, s.PARTS, s.LOOKS]) assert.deepEqual(Object.keys(o).map(Number).sort((a, b) => a - b), all);
  assert.equal(s.ORDER[0], 3668);
  assert.deepEqual(s.PAGES, { 10: 1, 2730: 2, 3667: 3, 3668: 2, 3669: 3, 3670: 3 });
  assert.equal(s.ORDER.includes(10), process.env.MEASURE_ON === '1', 'ten mages are a measurement');
  assert.ok(Object.values(s.LIMIT_MS).reduce((a, b) => a + b, 0) < s.timeoutMs);
  srcMatch(s.serverRules, /pvp = true/);
  srcMatch(journeyText(), journeyRow('s2450'), 'JOURNEY.md has the row');
  assert.deepEqual([s.hoursOf(), s.hoursOf('noon')], [['night', 'noon'], ['noon']]);
  assert.throws(() => s.hoursOf('dusk'), /dusk/);
});

test('s2450: no light is a fault only where one was counted before', { skip: gone }, async () => {
  const s = await load(), swings = (blows: number, misses: number, lit: boolean) => [...Array(blows).fill({ struck: true, lit }), ...Array(misses).fill({ struck: false, lit: false })];
  assert.deepEqual([s.verdict(true, false), s.verdict(false, true), s.verdict(false, false)], ['light', 'none', null]);
  assert.equal(s.counted(swings(3, 9, true)), null, 'films with a hole are not among them, so four blows may be missing');
  assert.deepEqual(s.counted(swings(4, 4, false)), { blows: 4, misses: 4, bare: 4, empty: 0 });
  const by = (late: number) => ({ at: 300, series: [[0, 0], [300, 0.9], [1_000, late]] });
  assert.equal(s.burstSays(by(0), true), null);
  assert.match(s.burstSays(by(0.5), true)!, /still lit/);
  assert.match(s.burstSays(by(0), false)!, /ever counted/);
});

test('s2450: a spell has landed when the simulator says so of a body', { skip: gone }, async () => {
  const s = await load(), line = (rest: string) => [`[mp] CombatSpellHit on peer: spell=fire bite net=nil ref=nil cell=-2,-9 ${rest}`];
  assert.equal(s.landed(line('resolved=player hp=70'), 'fire bite'), true);
  for (const l of [line('resolved=NO hp=?'), line('dropped: body dead'), line('resolved=player hp=70').map((x) => x.replace('fire bite', 'fire bite two')), []]) assert.equal(s.landed(l, 'fire bite'), false);
  srcMatch(readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'combat.lua'), 'utf8'), /\[mp\] CombatSpellHit on peer: spell=%s net=%s ref=%s cell=%s resolved=%s hp=%s/);
  srcMatch(readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwclass', 'npc.cpp'), 'utf8'), /"\[mp\] avatar hit roll: chance="/);
});

test('s2450: the retail spells, the sword and the gem', { skip }, async () => {
  const s = await load(), { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined };
  const fx = new Map<string, { id: number; range: number; area: number; s: number; max: number }[]>(), enchants = new Map<string, { type: number; charge: number; cost: number }>(), weapons = new Map<string, string>(), gems = new Set<string>();
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'SPEL' || r.type === 'ENCH') fx.set(`${r.type}:${id}`, r.subs.filter(([k]) => k === 'ENAM').map(([, b]) => ({ id: b.readInt16LE(0), range: b.readInt32LE(4), area: b.readInt32LE(8), s: b.readInt32LE(12), max: b.readInt32LE(20) })));
    if (r.type === 'ENCH') { const d = sub(r, 'ENDT')!; enchants.set(id, { type: d.readInt32LE(0), cost: d.readInt32LE(4), charge: d.readInt32LE(8) }); }
    if (r.type === 'WEAP') weapons.set(id, zstr(sub(r, 'ENAM')).toLowerCase());
    if (r.type === 'MISC') gems.add(id);
  }
  const [SELF, TOUCH, TARGET] = [0, 1, 2], of = (id: string) => { const f = fx.get(`SPEL:${id}`); assert.ok(f?.length, `there is no spell "${id}"`); return f; };
  for (const [id] of [...s.TOUCH, ...s.HITS]) assert.ok(of(id).every((e) => e.range === TOUCH), `${id} is no touch`);
  assert.ok(of(s.TRAP).every((e) => e.id === 58 && e.range === TOUCH && e.s >= 60), 'the trap holds a minute');
  assert.ok(of(s.SELF[0]).every((e) => e.range === SELF), 'the control touches nobody');
  assert.equal(of(s.TOUCH[0]![0])[0]!.id, 14, 'fire, which lasts and is on every screen');
  // What a mistaken id would be replaced by: every bolt of one effect, with its area.
  const KIND: Record<string, number> = { fire: 14, shock: 15, frost: 16 };
  const all = [...fx].filter(([k, f]) => k.startsWith('SPEL:') && f.length === 1 && f[0]!.range === TARGET && Object.values(KIND).includes(f[0]!.id)).map(([k, f]) => `${k.slice(5)} (${f[0]!.id}, area ${f[0]!.area})`).join('; ');
  for (const [kind, [one, wide]] of Object.entries(s.BOLTS)) {
    const a = of(one), b = of(wide);
    assert.ok(a.length === 1 && a[0]!.id === KIND[kind] && a[0]!.range === TARGET && a[0]!.area === 0, `${one}: ${JSON.stringify(a)}. There are: ${all}`);
    assert.ok(b.length === 1 && b[0]!.id === KIND[kind] && b[0]!.range === TARGET && b[0]!.area > 0, `${wide}: ${JSON.stringify(b)}. There are: ${all}`);
  }
  const e = enchants.get(weapons.get(s.BLADE) ?? '');
  assert.ok(e && e.type === 1, `${s.BLADE} casts when it strikes: ${JSON.stringify(e)}`);
  assert.ok(fx.get(`ENCH:${weapons.get(s.BLADE)}`)!.some((x) => x.id === 14 && x.range === TOUCH), 'with fire');
  assert.ok(e.charge >= e.cost * s.FRESH_EVERY, `a fresh one every ${s.FRESH_EVERY} swings is enough: ${JSON.stringify(e)}`);
  assert.equal(weapons.get(s.PLAIN), '', 'the control is a sword without magic');
  assert.ok(gems.has(s.GEM));
});

test('s2450: the shore is level where A, B and C stand, and the bolt for the sea meets water', { skip }, async () => {
  const s = await load(), land = landOf(join(MW!, 'Morrowind.esm')), at = (x: number, y: number) => land.heightAt(x, y);
  const mid = at(s.SHORE.x, s.SHORE.y);
  assert.ok(mid > 20, `dry land: ${mid}`);
  for (const [who, dx] of [['A, touch', s.REACH], ['A, bolts', s.SHOT]] as const) assert.ok(Math.abs(at(s.SHORE.x + dx, s.SHORE.y) - mid) <= 70, `${who}: ${at(s.SHORE.x + dx, s.SHORE.y)} beside ${mid}`);
  const sides = [s.SIDE, -s.SIDE].map((dy) => at(s.SHORE.x, s.SHORE.y + dy));
  assert.ok(sides.some((h) => h > 10 && Math.abs(h - mid) <= 70), `C: ${sides.join(' or ')} beside ${mid}`);
  const here = at(s.POINT.x, s.POINT.y), sea = at(s.WATER.x, s.WATER.y);
  assert.ok(here > 10, `A stands dry at the point: ${here}`);
  assert.ok(sea < -40, `water where it is aimed at: the ground is at ${sea}`);
  // The way there: nothing of the ground stands in it.
  for (let k = 1; k < 20; k++) { const t = k / 20, h = (here + 100) * (1 - t); assert.ok(at(s.POINT.x + (s.WATER.x - s.POINT.x) * t, s.POINT.y + (s.WATER.y - s.POINT.y) * t) < h, `the ground is in the way at ${t}`); }
});

test('s2450: ten mages stand in a row, aim at the ground before them, and cast one after the other, never more than the server passes on', { skip: gone }, async () => {
  const s = await load(), at = { x: 1_000, y: 5_000, z: 90 }, n = s.MAGES, places = Array.from({ length: n }, (_, i) => placeOf(i, n, at));
  for (const p of places) {
    assert.ok(Math.abs(Math.hypot(p.dir.x, p.dir.y, p.dir.z) - 1) < 1e-9);
    const t = -(p.from.z - at.z) / p.dir.z;
    assert.ok(Math.abs(p.from.y + t * p.dir.y - at.y) < 60, 'to the ground before them');
    assert.ok(Math.hypot(p.from.x - p.x, p.from.y - p.y, p.from.z - p.z) < 1_024, 'from the hand');
  }
  assert.equal(new Set(places.map((p) => p.x)).size, n);
  const all = places.flatMap((_, i) => castsAt(i, n, 20)).sort((a, b) => a - b);
  assert.ok(all.length >= n * 9 && all.at(-1)! + HANDS_MS < 20_000);
  assert.ok(all.slice(1).every((t, i) => t - all[i]! >= CYCLE_MS / n - 1), 'spread over the time');
});
