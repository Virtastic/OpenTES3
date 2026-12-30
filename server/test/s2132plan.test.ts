// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 1302 and 1303: s2132 puts a thief beside Arrille and steals from his shelves. Holds its numbers to the retail data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2132-two-thieves-in-one-house.mjs');
interface P { x: number; y: number }

test('s2132: Arrille does not look at the thief from the start, and the angles are measured right', { skip: !MW || !existsSync(FILE) }, async () => {
  const s = await import(FILE) as { SHOP: string; VICTIM: string; SPOTS: P[]; SIDE: number; GOODS: string[];
    apart(p: number, q: number): number; bearing(from: P, to: P): number };
  const refs = (await morrowind()).refs.filter((r) => r.cell.toLowerCase() === s.SHOP.toLowerCase() && r.id.toLowerCase() === s.VICTIM);
  assert.equal(refs.length, 1, 'one of him in the shop');
  const [x, y] = refs[0]!.pos as [number, number, number], yaw = refs[0]!.yaw!;
  for (const o of s.SPOTS) {
    assert.ok(s.apart(yaw, s.bearing({ x, y }, { x: x + o.x, y: y + o.y })) > s.SIDE, `the spot ${o.x},${o.y} is in front of him`);
    assert.ok(Math.hypot(o.x, o.y) < 192, 'and in reach of the hand');
  }
  assert.equal(new Set(s.GOODS).size, 4, 'one thing before the three rounds and one in each, all different');
  for (const item of s.GOODS) { // takeref: takes the nearest of a kind: none of them may be free to take
    const there = (await morrowind()).refs.filter((r) => r.cell.toLowerCase() === s.SHOP.toLowerCase() && r.id.toLowerCase() === item);
    assert.ok(there.length > 0, `${item} lies in the shop`);
    assert.ok(there.every((r) => r.owner === 'arrille' || r.owner === 'elone'), `${item}: every one has an owner`);
  }
  const o = { x: 0, y: 0 };
  assert.ok(Math.abs(s.bearing(o, { x: 1, y: 0 }) - Math.PI / 2) < 1e-9, '+x is a quarter turn from +y');
  assert.ok(Math.abs(s.apart(3.1, -3.1) - (2 * Math.PI - 6.2)) < 1e-9, 'across the half turn');
});

// drop: moves the thing itself, and one that was taken off a shelf keeps the shelf's number: the page passes over it and
// tells nobody (s2132 on 60271e3a). The game lays a new object down (finding 1530), and so does Player->Drop.
// Four do both with different things. For them: all they take off a shelf, all they lay down with drop:, and what gives them that.
const BOTH: Record<string, { takes: string[]; drops: string[]; given: RegExp[] }> = {
  's1030-item-states-honest-paths.mjs': { takes: ['${CONTENT_GEM.id}'], drops: ['${id}'], given: [/await give\(ctx, a, GEM, 1\)/, /await give\(ctx, a, CUIRASS, 1/, /await give\(ctx, a, ROBE, 1/] },
  // the cube and the ring are given by staff; what lies in the world is only picked up
  's2022-reload-right-after-a-brew-and-a-pickup.mjs': { takes: ['${id}'], drops: ['${SAME}', '${KEEP}'],
    given: [/await give\(ctx, a, KEEP\);\s*await give\(ctx, a, SAME\);[\s\S]*`drop:\$\{SAME\}`[\s\S]*`drop:\$\{KEEP\}`/, /const LYING = /] },
  // the captain's package is given to B and laid down; the box comes off its place and is laid down by Player->Drop
  's2241-the-first-steps-with-a-friend.mjs': { takes: ['${rec}', 'reach CUBE.rec'], drops: ['${PACKAGE}'],
    given: [/await give\(ctx, p\.b, PACKAGE\);[\s\S]*`drop:\$\{PACKAGE\}`/, /rec: 'misc_dwrv_ark_cube00'[\s\S]*Player->Drop "\$\{M\.rec\}" 1`/] },
  // the Bitter Cup is only asked about, never carried off; the coin is given and then laid on the office floor
  's2413-things-of-the-first-day.mjs': { takes: ['${rec}'], drops: ['${O.lay}'],
    given: [/both = \[O\.put, O\.lay\];[\s\S]*for \(const id of both\) \{[^\n]*await give\(ctx, c, id\);[\s\S]*`drop:\$\{O\.lay\}`/, /lay: 'misc_dwrv_coin00'/] },
};
test('a scenario that takes a thing off a shelf does not lay it down with drop:', { skip: !existsSync(FILE) }, () => {
  const both: string[] = [];
  for (const f of readdirSync(SCEN_DIR).filter((f) => f.endsWith('.mjs'))) {
    const code = readFileSync(join(SCEN_DIR, f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const all = (re: RegExp) => [...new Set([...code.matchAll(re)].map((m) => m[1]!))];
    const takes = all(/[`'"](?:takeref:|(?=takeowned))([^`'"]*)/g), drops = all(/[`'"]drop:([^`'"]*)/g);
    if (!takes.length || !drops.length) continue;
    both.push(f);
    const w = BOTH[f];
    assert.ok(w, `${f} takes ${takes} off a shelf and lays ${drops} down with drop:`);
    const by = all(/(?<!function )\breach\(\w+, ([^)]*)\)/g).map((x) => `reach ${x}`); // s2241's hand
    assert.deepEqual([...takes, ...by], w.takes, `${f}: what it takes off a shelf`);
    assert.deepEqual(drops, w.drops, `${f}: what it lays down with drop:`);
    for (const g of w.given) assert.ok(g.test(code), `${f}: ${g}`);
  }
  assert.deepEqual(both.sort(), Object.keys(BOTH).sort());
});

// Finding 2060. mechanicsmanagerimp.cpp awarenessCheck: noticed when a roll of 0..99 is at least `x - y`.
test('s2132: she never notices somebody crouched there and always somebody who stands, and the hiding places are where people walk', { skip: !MW || !existsSync(FILE) }, async () => {
  const s = await import(FILE) as { CAVE: string; WATCH: string; LANDING: P & { z: number }; HIDE: (P & { z: number })[]; SNEAK_SAFE: number };
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string }>; sub: (r: unknown, k: string) => Buffer | undefined; zstr: (b?: Buffer) => string };
  const g = new Map<string, number>(), floor: number[][] = [];
  let fight = 0;
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const id = zstr(sub(r, 'NAME') ?? Buffer.alloc(0));
    if (r.type === 'GMST' && sub(r, 'FLTV')) g.set(id, sub(r, 'FLTV')!.readFloatLE(0));
    if (r.type === 'NPC_' && id.toLowerCase() === s.WATCH) fight = sub(r, 'AIDT')!.readUInt8(2);
    if (r.type === 'PGRD' && id === s.CAVE) { const p = sub(r, 'PGRP')!; for (let o = 0; o + 16 <= p.length; o += 16) floor.push([0, 4, 8].map((k) => p.readInt32LE(o + k))); }
  }
  const G = (k: string) => { const v = g.get(k); assert.ok(v !== undefined, k); return v; };
  assert.ok(fight >= 90, 'she attacks on sight');
  const [her, ...more] = (await morrowind()).refs.filter((r) => r.cell === s.CAVE && r.id === s.WATCH);
  assert.equal(more.length, 0);
  for (const at of [...s.HIDE, s.LANDING]) assert.ok(floor.some((p) => p[0] === at.x && p[1] === at.y && p[2] === at.z), `${at.x},${at.y} is a path point`);
  for (const at of s.HIDE) {
    const far = Math.hypot(at.x - her!.pos[0]!, at.y - her!.pos[1]!);
    assert.ok(far >= s.SNEAK_SAFE, `${at.x},${at.y}: ${far}`);
    // B: Sneak 100, Agility and Luck 30, tired by a fifth. She, in front of whom B is: a Sneak of 36 (a thief of level 1), 50 and 50, rested.
    const tired = (part: number) => G('fFatigueBase') - G('fFatigueMult') * (1 - part);
    const x = (100 * G('fSneakSkillMult') + 0.2 * 30 + 0.1 * 30) * (G('fSneakDistanceBase') + G('fSneakDistanceMultiplier') * far) * tired(0.8);
    const y = (36 + 0.2 * 50 + 0.1 * 50) * tired(1) * G('fSneakViewMult');
    assert.ok(x - y >= 100, `crouched: never noticed (${Math.round(x - y)})`);
    assert.ok(0 - y < 0, 'standing: always');
  }
});

test('s2132: 2060 is judged only when the line stood still and she comes for somebody who stands', { skip: !existsSync(FILE) }, async () => {
  const { judgeHidden, HOLE_MS } = await import(FILE) as { HOLE_MS: number; judgeHidden: (r: { before: boolean; held: number; same: boolean; came: boolean; stood: boolean }) => [string, string] };
  const good = { before: false, held: 60, same: true, came: false, stood: true };
  assert.equal(judgeHidden(good)[0], 'ok');
  assert.equal(judgeHidden({ ...good, came: true, stood: false })[0], 'bad');
  for (const no of [{ before: true }, { held: 0 }, { same: false }, { stood: false }]) assert.equal(judgeHidden({ ...good, ...no })[0], 'skip', JSON.stringify(no));
  assert.ok(HOLE_MS >= 3_000, 'a second until the old body stood up, and one for her to look twice');
});
