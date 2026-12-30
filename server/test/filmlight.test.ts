// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Is there a light in a film (wasm-build/film-light.mjs): what counts as one, what does not, and what a control takes away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './esmfacts';

const FILE = join(ROOT, 'wasm-build', 'film-light.mjs'), opts = { skip: !existsSync(FILE) };
const N = 24 * 24, flat = (v: number): number[] => Array(N).fill(v);
/** `share` of the place at 140, the rest at 20. */
const part = (share: number, v = 140): number[] => flat(20).map((x, i) => (i < share * N ? v : x));
const quiet = [-600, -400, -200].map((ms) => ({ ms, grid: flat(20) }));
const then = (...g: number[][]): { ms: number; grid: number[] }[] => [...quiet, ...g.map((grid, i) => ({ ms: i * 100, grid }))];

test('a flash is a light, from when and for how long', opts, async () => {
  const { lightOf, isLit } = await import(FILE), l = lightOf(then(flat(20), flat(22), part(0.3), part(0.5), part(0.2), flat(20)));
  assert.equal(isLit(l), true);
  assert.deepEqual([l.at, l.fromMs, l.forMs, l.noise], [300, 200, 200, 0]);
  assert.ok(Math.abs(l.peak - 0.5) < 0.01);
});
test('no light: nothing, one single picture, a few squares, a body that sways as much before the zero', opts, async () => {
  const { lightOf, isLit } = await import(FILE);
  for (const [why, l] of [
    ['nothing', lightOf(then(flat(20), flat(25), flat(40)))], ['one picture', lightOf(then(part(0.5), flat(20), flat(20)))], ['a few squares', lightOf(then(part(0.05), part(0.05), part(0.05)))],
    ['a sway', lightOf([...quiet, { ms: -100, grid: part(0.2) }, { ms: 0, grid: part(0.25) }, { ms: 100, grid: part(0.25) }, { ms: 200, grid: part(0.25) }])],
  ] as const) assert.equal(isLit(l), false, why);
  assert.equal(isLit(null), false);
});
test('a film without enough pictures before the zero says nothing', opts, async () => {
  const { lightOf } = await import(FILE);
  assert.equal(lightOf([{ ms: -100, grid: flat(20) }, { ms: 0, grid: part(1) }, { ms: 100, grid: part(1) }]), null);
  assert.equal(lightOf(quiet), null);
});
test('a film with a hole in it says nothing: a flash may have come and gone there', opts, async () => {
  const { blindOf } = await import(FILE), at = (...ms: number[]) => ms.map((m) => ({ ms: m, grid: flat(20) })), good = [-600, -400, -200, 0, 200, 400, 600, 800, 1_000, 1_200, 1_400, 1_600, 1_800, 2_000, 2_900];
  assert.equal(blindOf(at(...good)), null, 'after two seconds a hole is no matter');
  assert.match(blindOf(at(...good.filter((m) => m !== 600 && m !== 800)))!, /from 400 to 1000 ms/);
  assert.match(blindOf(at(...good.filter((m) => m !== 0 && m !== 200)))!, /from -200 to 400 ms/);
  assert.match(blindOf(at(...good.filter((m) => m < 1_300)))!, /after 1200 ms/);
  assert.match(blindOf(at(-100, 0, 200))!, /^1 pictures/);
  assert.match(blindOf([])!, /^0 pictures/);
});
test('what a control shows at the same moment is taken off: glowing hands and a bolt in flight are no hit', opts, async () => {
  const { lightOf, isLit, leftOf } = await import(FILE), hands = [part(0.4), part(0.5), part(0.3), flat(20), flat(20), flat(20), flat(20), flat(20), flat(20), flat(20)];
  const air = lightOf(then(...hands)), same = lightOf(then(...hands), { under: air.series }), hit = lightOf(then(...hands.slice(0, 5), part(0.5), part(0.4), part(0.3), flat(20), flat(20)), { under: air.series });
  assert.deepEqual([isLit(air), isLit(same), isLit(hit)], [true, false, true]);
  assert.equal(hit.at, 500, 'its brightest is the hit and not the hands');
  assert.equal(leftOf(air), 0);
  assert.ok(leftOf(lightOf(then(...Array(12).fill(part(0.4))))) > 0.3);
});
test('the control takes away what shines there anyway, and says when nothing can be told', opts, async () => {
  const { lightOf, isLit, canTell } = await import(FILE), l = lightOf(then(part(0.3), part(0.3), flat(20)));
  assert.deepEqual([isLit(l, 0), isLit(l, 0.1), isLit(l, 0.2)], [true, true, false]);
  assert.deepEqual([canTell(0.05), canTell(0.4)], [true, false]);
});
test('burnt out to white: only what the flash added', opts, async () => {
  const { lightOf } = await import(FILE);
  assert.ok(Math.abs(lightOf(then(part(0.4, 255), part(0.4, 255))).white - 0.4) < 0.01);
  assert.equal(lightOf([...quiet.map((f) => ({ ...f, grid: flat(255) })), { ms: 0, grid: flat(255) }]).white, 0);
});
test('blows and lights: what a page shows by its own dice is wrong in both ways', opts, async () => {
  const { dice } = await import(FILE), s = (struck: boolean, lit: boolean) => ({ struck, lit });
  assert.deepEqual(dice([s(true, true), s(true, false), s(false, true), s(false, false), s(false, false)]), { blows: 2, misses: 3, bare: 1, empty: 1 });
});
test('a mouth that moves is livelier than a face that is still or slowly turned', opts, async () => {
  const { stirOf } = await import(FILE), film = (at: (i: number, k: number) => number) => Array.from({ length: 40 }, (_, i) => ({ ms: i * 100, grid: flat(0).map((_, k) => at(i, k)) }));
  const still = stirOf(film(() => 90)), slow = stirOf(film((i) => 90 + i / 4)), talk = stirOf(film((i, k) => (k < 20 && i > 15 && i % 2 ? 130 : 90)));
  assert.equal(still, 0);
  assert.ok(slow < 0.3 && talk > 35, `${slow} ${talk}`);
  assert.equal(stirOf(film(() => 90).slice(0, 3)), null, 'too short to say');
  const brow = film((i, k) => (k < 20 && i > 15 && i % 2 ? 130 : 90)); // the first row of squares: the top of the face
  assert.ok(stirOf(brow, 2_000, [0, 0.4])! > 35);
  assert.equal(stirOf(brow, 2_000, [0.4, 1]), 0);
});
test('the place in the picture: a body 350 away is a fifth of the height; nothing is larger than the picture', opts, async () => {
  const { boxAt } = await import(FILE), b = boxAt(350, 40, 38, 16 / 9);
  assert.ok(Math.abs(b.h - 0.188) < 0.002 && Math.abs(b.w - 0.111) < 0.002 && Math.abs(b.x + b.w / 2 - 0.5) < 1e-9 && Math.abs(b.y + b.h / 2 - 0.5) < 1e-9);
  assert.deepEqual(boxAt(20, 100, 100, 1), { x: 0, y: 0, w: 1, h: 1 });
});
test('the pictures are read six at a time, each with its own time, and a page that fails does not print megabytes', opts, async () => {
  const { gridsOf } = await import(FILE), { mkdtempSync, rmSync, writeFileSync } = await import('node:fs'), { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'light-'));
  try {
    const frames = Array.from({ length: 8 }, (_, i) => { writeFileSync(join(dir, `${i}.jpg`), 'x'); return { file: `${i}.jpg`, ms: i * 50 }; }), asked: number[] = [];
    const c = { evalAsync: async (js: string) => { const n = (JSON.parse(/for \(const b of (\[.*?\])\)/.exec(js)![1]!) as string[]).length; asked.push(n); return JSON.stringify(Array.from({ length: n }, () => flat(asked.length))); } };
    const got = await gridsOf(c, dir, { name: 'f', frames }, { x: 0, y: 0, w: 1, h: 1 });
    assert.deepEqual([asked, got.map((g: { ms: number }) => g.ms), got[7].grid[0]], [[6, 2], [0, 50, 100, 150, 200, 250, 300, 350], 2]);
    await assert.rejects(gridsOf({ evalAsync: async (js: string) => { throw new Error(js + 'x'.repeat(5_000)); } }, dir, { name: 'f', frames }, { x: 0, y: 0, w: 1, h: 1 }), (e: Error) => e.message.length < 300);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
