// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2133, from the review: what is entered takes the room of what is only near. No question of the game's may be left without an
// answer by that (the page would stand still for good), and no more is on the line at once than before.
// A place that is entered must not wait for those that gave way (nearParked): they wait for it, and both would stand still for good.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, line, skip } from './streamfsline';

const SIZE = 100_000, at = (i: number) => i * CHUNK + 900_000;
const list = (l: ReturnType<typeof line>, near: number, urgent: number, from: number, n: number, cap: number) =>
  l.post({ near, urgent, files: [l.file], meshes: [], others: Array.from({ length: n }, (_, i) => [0, at(from + i), SIZE]), chunk: CHUNK, cap });

for (const mbit of [5, 25]) test(`2133: the game asks for a file whose room is being taken, ${mbit} Mbit/s: it always gets an answer`, { skip, timeout: 100_000 }, async () => {
  const l = line(mbit, []), cap = 60 * SIZE;
  await l.read(399 * CHUNK);
  list(l, 60, 0, 0, 60, cap); // all of the room
  await l.wait(300);
  // One of every kind, in the same breath as the place that is entered: under way (and told to wait), not begun, and the last in line.
  for (const [k, i] of [0, 8, 30, 59].entries()) {
    list(l, 70 + k, 1, 100 + k * 30, 30, cap);
    const a = await l.ask(at(i));
    assert.ok(a.n >= 0, a.n === -2 ? `file ${i}: no answer` : `file ${i}: wrong bytes`);
    assert.ok(a.ms < 6000, `file ${i}: ${a.ms} ms`);
  }
  await l.run(() => [60, 70, 71, 72, 73].every((id) => l.said.some((m) => m.nearIn === id)));
  assert.ok(l.said.every((m) => !m.nearIn || (m.held >= 0 && m.held <= cap)), 'and never more than the room there is');
  assert.equal(l.said.find((m) => m.nearIn === 60)!.all, false, 'nobody is told that the place that lost its room is here');
});

test('2133: people come into view while a place is fetched ahead, 5 Mbit/s: its fetches give way, stay few, and go on to the end', { skip, timeout: 100_000 }, async () => {
  const l = line(5, []);
  await l.read(399 * CHUNK);
  list(l, 60, 0, 0, 200, 24 << 20);
  let most = 0;
  const near = () => l.requests.filter((r) => r.start % CHUNK === 900_000);
  const look = async (ms: number) => { for (let i = 0; i < ms / 10; i++) { await l.wait(10); most = Math.max(most, near().filter((r) => !r.cut && r.got < r.end - r.start).length); } };
  for (let i = 0; i < 25; i++) {
    await look(200);
    l.post({ near: 100 + i, urgent: 1, files: [l.file], meshes: [], others: [[0, (230 + i) * CHUNK + 700_000, 60_000]], chunk: CHUNK, cap: 24 << 20 });
  }
  for (let i = 0; i < 80 && !l.said.some((m) => m.nearIn === 60); i++) await look(500);
  assert.equal(l.said.find((m) => m.nearIn === 60)?.all, true, 'before 2133 they waited for the people, and the people for their share of the line');
  assert.ok(most > 2 && most <= 16, `${most} at once`); // 156 with 2133 alone
  assert.ok(near().length < 600, `${near().length} requests for 200`); // 2106
});

// The house has 46 models with three textures each, 4 MB in all, in places of its own; so has everything else that is near.
const FILE = 20 * 1024, models = Array.from({ length: 46 }, (_, i) => (i % 25) * 3 * CHUNK + 40_000 + i * 30_000);
const texs = models.map((_, i) => [0, 1, 2].map((k) => (100 + ((i * 3 + k) % 25) * 5) * CHUNK + 90_000 + (i * 3 + k) * 11_000)), textures = [...new Set(texs.flat())];
const elsewhere = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i).map((i) => [0, (i % 398) * CHUNK + 1_000_000 + Math.floor(i / 398) * 101_000, 100_000]);
for (const [mbit, most] of [[5, 12], [25, 3.5]] as const) test(`2133: twelve doors and a strider's list of four towns at once, ${mbit} Mbit/s, then into a house: no read goes the old way`, { skip, timeout: 200_000 }, async () => {
  const l = line(mbit, [], undefined, undefined, models.map((m, i) => [m + 4, '\0' + texs[i]!.map((x) => `textures/t${x}.dds\0`).join('')])), cap = 24 << 20;
  await l.read(399 * CHUNK);
  l.post({ texDir: { srcs: [l.file], names: textures.map((t) => `textures/t${t}.dds`).join('|'), where: new Float64Array(textures.flatMap((t) => [0, t, FILE])) } });
  for (let d = 0; d < 12; d++) l.post({ near: 100 + d, urgent: 0, files: [l.file], meshes: [], others: elsewhere(d * 30, 30), chunk: CHUNK, cap });
  for (let c = 0; c < 4; c++) l.post({ near: 200 + c, urgent: 0, soft: 1, files: [l.file], meshes: [], others: elsewhere(360 + c * 140, 140), chunk: CHUNK, cap });
  await l.wait(3000);
  const t = l.now();
  l.post({ near: 50, urgent: 1, files: [l.file], meshes: models.map((m) => [0, m, FILE]), others: [], chunk: CHUNK, cap });
  let old = 0, worst = 0;
  for (const [i, m] of models.entries()) for (const a of [m, ...texs[i]!]) for (let p = a; p < a + FILE;) {
    const r = await l.ask(p);
    assert.ok(r.n >= 0, 'an answer, and the right bytes');
    worst = Math.max(worst, r.ms);
    if (r.n) { p += r.n; continue; }
    old++; worst = Math.max(worst, (await l.read(Math.floor(p / CHUNK) * CHUNK)).ms); p = a + FILE;
  }
  const s = (l.now() - t) / 1000;
  if (process.env.SFSRC) console.log(`${mbit} Mbit/s doors and towns: ${s.toFixed(1)} s, longest ${(worst / 1000).toFixed(1)} s, ${old} the old way`);
  assert.equal(old, 0, `${old} reads the old way, ${s.toFixed(1)} s`);
  assert.ok(s < most, `${s.toFixed(1)} s`);
  await l.run(() => l.said.filter((m) => m.nearIn).length === 17);
  assert.ok(l.said.every((m) => !m.nearIn || m.held <= cap));
});
