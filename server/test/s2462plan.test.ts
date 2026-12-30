// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2462 (OT3-3660) without a browser: its judge on the old and the new way of a far friend, and its two places against the game's own land and meshes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { MW, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { landOf } from './landof';

type Row = [number, number, number, number] | [number, null];
interface At { x: number; y: number; z: number }
interface Told { went: number; seen: number; hop: number; behind: number; own: number; gone: number; lost: number; stall: number }
interface Scen {
  ORDER: number[]; serverRules: string; FAR: number; DRAWN: number; HOP: number; STEP: number; LEAST: number; STALL_MS: number; PLACES: Record<string, { eye: At; from: At; to: At }>;
  sample(mark: string, id: string): void; told(own: Row[], seen: Row[]): Told; unfit(t: Told): string | null; wrong(t: Told): string | null; away(t: Told): string | null;
}
const file = scenarioFile('s2462'), gone = skipWithout(file);
const load = async () => await scenarioExports(file!) as unknown as Scen;
const RUN = 260; // units a second
/** A runs there and back in 20 seconds; `drawn(x, t)` is where the body is. */
const way = (drawn: (x: number, t: number) => number): [Row[], Row[]] => {
  const x = (t: number) => RUN * (t < 10 ? t : 20 - Math.min(t, 20)), own: Row[] = [], seen: Row[] = [];
  for (let i = 0; i <= 240; i++) { own.push([i * 100, x(i / 10), 0, 0]); seen.push([i * 100, drawn(x(Math.floor(i / 5) / 2), i / 10), 0, 0]); }
  return [own, seen];
};

test('s2462: its parts, and the switch off at the start', { skip: gone }, async () => {
  const m = await checkParts('s2462') as unknown as Scen;
  if (m.ORDER.length) srcMatch(m.serverRules, /lodPartyMid = false/);
});

test('s2462: who stands and hops is told from who walks', { skip: gone }, async () => {
  const { told, unfit, wrong, HOP } = await load();
  const walked = told(...way((x) => x));
  assert.equal(unfit(walked), null);
  assert.equal(wrong(walked), null);
  let body = 0;
  const hops = told(...way((x, t) => { if (Math.abs(x - body) > 2048 || t >= 21) body = x; return body; })); // puppet.lua, the far tier
  assert.ok(hops.hop >= HOP, `${hops.hop}`);
  assert.match(wrong(hops)!, /hopped/);
  assert.match(wrong(told(...way(() => 0)))!, /up to/, 'who never moves');
  assert.ok(unfit(told(...way((x) => x).map((l) => l.slice(0, 60)) as [Row[], Row[]])), 'half a way says nothing');
  assert.ok(unfit({ ...walked, own: 2000 }), 'nor does somebody who was moved themselves');
});

// The body goes while the page runs on (at the cell border): each step is short enough, and nobody was there. A page that stands still is another thing.
test('s2462: a body that is gone is told from a page that stands still', { skip: gone }, async () => {
  const { told, wrong, away, STALL_MS, HOP } = await load(), [own, seen] = way((x) => x);
  const without = (from: number, ms: number): Row[] => seen.map((r) => (r[0] >= from && r[0] < from + ms ? [r[0], null] : r));
  const border = told(own, without(5_000, 1_600));
  assert.deepEqual([border.gone, border.lost, border.stall], [1_600, 1_600, 100]);
  assert.ok(border.hop < 600, `${border.hop}`);
  assert.match(wrong(border)!, /was gone for 1600 ms/);
  assert.equal(wrong(told(own, without(5_000, 500))), null, 'one look of the page without it is none');
  let l = seen;
  for (const t of [2_000, 7_000, 12_000, 17_000]) l = l.map((r) => (r[0] >= t && r[0] < t + 500 ? [r[0], null] : r));
  assert.match(wrong(told(own, l))!, /2000 ms in all/, 'four times half a second');
  assert.match(wrong(told(own, seen.map((r) => [r[0], null])))!, /was gone/, 'never there');
  const still = told(own, seen.filter((r) => r[0] <= 5_000 || r[0] >= 6_600));
  assert.deepEqual([still.gone, still.stall > STALL_MS, still.hop < HOP, away(still)], [0, true, true, null]);
});

test('s2462: the reading of the page', { skip: gone }, async () => {
  const { sample } = await load(), g = globalThis as unknown as Record<string, unknown>, had = g.window, real = globalThis.setInterval;
  let tick = () => {};
  g.window = { omw: { state: { puppets: '{"7":{"x":1,"y":2,"z":3}}', pose: '{"x":4,"y":5,"z":6}' } } };
  g.setInterval = (f: () => void) => { tick = f; return 0; };
  try {
    sample('b', '7'); tick();
    sample('a', ''); tick();
    sample('none', '8'); tick();
    const w = g.window as Record<string, Row[]>;
    assert.deepEqual([w.b![0]!.slice(1), w.a![0]!.slice(1), w.none![0]!.slice(1)], [[1, 2, 3], [4, 5, 6], [null]]);
  } finally { g.window = had; globalThis.setInterval = real; }
});

test('s2462: far enough, near enough for medium, and ground one can cross', { skip: retailSkip(file) }, async () => {
  const { PLACES, FAR, DRAWN, LEAST } = await load(), land = landOf(join(MW!, 'Morrowind.esm')), sq = (v: number) => Math.floor(v / 8192);
  let water = 0;
  for (const [n, { eye, from, to }] of Object.entries(PLACES)) {
    const long = Math.hypot(to.x - from.x, to.y - from.y), squares = new Set<string>();
    assert.ok(2 * (long - 120) > LEAST && long > 2048, `${n}: ${long}`);
    for (const p of [eye, from, to]) assert.ok(Math.abs(land.heightAt(p.x, p.y) - p.z) < 80, `${n}: the ground at ${p.x},${p.y} is ${land.heightAt(p.x, p.y)}`);
    let was = land.heightAt(from.x, from.y);
    for (let d = 0; d <= long; d += 128) {
      const x = from.x + (to.x - from.x) * d / long, y = from.y + (to.y - from.y) * d / long, h = land.heightAt(x, y), off = Math.hypot(x - eye.x, y - eye.y);
      assert.ok(h > 24 && Math.abs(h - was) < 110, `${n}: ${was} to ${h} at ${d}`);
      assert.ok(off > FAR + 1000 && off < DRAWN - 500, `${n}: ${off}`);
      assert.ok(Math.abs(sq(x) - sq(eye.x)) <= 1 && Math.abs(sq(y) - sq(eye.y)) <= 1, `${n}: B's page has not loaded the ground at ${x},${y}`);
      squares.add(`${sq(x)},${sq(y)}`);
      was = h;
    }
    assert.ok(squares.size > 1, `${n}: over a cell border`);
    if (n === '366002') for (let q = 0; q < 1; q += 0.01) if (land.heightAt(eye.x + (to.x - eye.x) * q, eye.y + (to.y - eye.y) * q) < 0) water++;
  }
  assert.ok(water > 10, `366002 looks across water: ${water} of 100`);
});

const bsa = !!MW && existsSync(join(MW, 'Morrowind.bsa'));
test('s2462: nothing stands between them, nor on the lane', { skip: retailSkip(file) || (bsa ? false : 'no Morrowind.bsa') }, async () => {
  const { openWorld, ANY } = await import('../tools/mesh-scene.mjs' as string) as { ANY: number; openWorld(d: string): { close(): void; scene(k: string): { trace(o: number[], d: number[], m: number, near?: number, far?: number): { inst: { ref: { id: string } | null } } | null } } };
  const { PLACES } = await load(), land = landOf(join(MW!, 'Morrowind.esm')), w = openWorld(MW!);
  try {
    for (const [n, { eye, from, to }] of Object.entries(PLACES)) {
      const s = w.scene(`${Math.floor(eye.x / 8192)},${Math.floor(eye.y / 8192)}`), e = [eye.x, eye.y, eye.z + 120], long = Math.hypot(to.x - from.x, to.y - from.y);
      for (let d = 0; d <= long; d += 100) {
        const x = from.x + (to.x - from.x) * d / long, y = from.y + (to.y - from.y) * d / long, z = land.heightAt(x, y);
        for (const [a, b] of [[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60]]) assert.equal(s.trace([x + a!, y + b!, z + 900], [0, 0, -1], ANY)?.inst.ref?.id, undefined, `${n}: on the lane at ${Math.round(d)}`);
        for (const up of [40, 110]) {
          const v = [x - e[0]!, y - e[1]!, z + up - e[2]!], far = Math.hypot(...v), hit = s.trace(e, v.map((c) => c / far), ANY, 1, far - 60);
          assert.equal(hit && (hit.inst.ref?.id ?? 'the land'), null, `${n}: in the way at ${Math.round(d)}, ${up} above the ground`);
        }
      }
    }
  } finally { w.close(); }
});
