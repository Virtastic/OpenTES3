// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 2074, 2133, 2137: random mixes of all the page asks its worker for on a line of 2 to 100 Mbit/s: exact bytes of places near, further on and
// entered, whole pieces, sounds, reads let go half way, refusals. Whatever comes together: every question of the game's is
// answered with the right bytes, every request ends, and no more is held than the page allows. SEEDS=200 for a long run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, line, skip } from './streamfsline';

const SEEDS = Number(process.env.SEEDS ?? 4);
for (let seed = 1; seed <= SEEDS; seed++) test(`2133, 2137: random mix ${seed}`, { skip, timeout: 120_000 }, async () => {
  let x = seed * 7919;
  const rnd = (n: number) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % n; };
  const tex = Array.from({ length: 60 }, (_, i) => (200 + i * 2) * CHUNK + 300_000 + i * 9000), texSize = 60_000 + rnd(90_000);
  const mod = Array.from({ length: 40 }, (_, i) => i * 3 * CHUNK + 50_000 + i * 20_000), modSize = 30_000, piece = (p: number) => Math.floor(p / CHUNK) * CHUNK;
  const names = mod.map(() => [0, 1, 2, 3].map(() => rnd(60))); // places share files
  const mbit = [2, 5, 25, 100][rnd(4)]!, few = [700_000, 1_500_000, 4_000_000][rnd(3)]!, cap = +(process.env.CAP ?? few); // CAP=50331648: as much as the high tier may hold
  const l = line(mbit, rnd(2) ? tex.slice(0, 5).map(piece) : [], undefined, undefined, mod.map((m, i) => [m + 4, '\0' + names[i]!.map((k) => `textures/t${k}.dds\0`).join('')]));
  if (rnd(3)) await l.read(399 * CHUNK); // the line's speed is known
  l.post({ texDir: { srcs: [l.file], names: tex.map((_, i) => `textures/t${i}.dds`).join('|'), where: new Float64Array(tex.flatMap((t) => [0, t, texSize])) } });
  const near: number[] = [], whole: number[] = [], drops: (() => void)[] = [];
  let id = 10, worst = 0;
  for (let step = 0; step < 50; step++) {
    const what = rnd(14);
    if (what < 5) for (let k = 1 + rnd(4); k > 0; k--) {
      const from = rnd(40), urgent = rnd(3) === 0 ? 1 : 0, places = Array.from({ length: 3 + rnd(20) }, (_, i) => mod[(from + i) % 40]!);
      near.push(++id);
      l.post({ near: id, urgent, soft: !urgent && rnd(2) ? 1 : 0, files: [l.file], meshes: places.map((m) => [0, m, modSize]), others: [], chunk: CHUNK, cap });
      if (rnd(2)) { whole.push(++id); l.post({ prefetch: 1, id, urgent: urgent || undefined, exact: urgent && rnd(2) ? 1 : undefined, chunk: CHUNK, files: [{ ...l.file, offs: places.slice(0, 3).map(piece) }], meshes: [] }); }
    } else if (what === 5) for (let k = rnd(4); k > 0; k--) l.faults.push([404, 429, 503][rnd(3)]!);
    else if (what === 6) { const r = await l.readAt((330 + rnd(20)) * CHUNK + 400_000); drops.push(r.drop); if (rnd(2)) r.drop(); }
    else if (what === 7) l.soon([(330 + rnd(20)) * CHUNK]);
    else if (what === 8) { whole.push(++id); l.post({ prefetch: 1, id, urgent: 1, chunk: CHUNK, files: [{ ...l.file, offs: [(330 + rnd(20)) * CHUNK] }], meshes: [] }); } // the piece a read may be after
    else if (what === 9) { if (l.broken.size) l.broken.clear(); else l.broken.set((330 + rnd(20)) * CHUNK, [404, 503][rnd(2)]!); }
    else await l.wait([1, 4, 12, 60, 400, 3000][rnd(6)]!);
    for (let k = rnd(4); k > 0; k--) {
      const a = await l.ask(rnd(2) ? mod[rnd(40)]! + rnd(modSize) : tex[rnd(60)]! + rnd(texSize));
      worst = Math.max(worst, a.ms);
      assert.ok(a.n >= 0, `step ${step}: ${a.n === -2 ? 'no answer to the game' : 'wrong bytes'}`);
    }
  }
  for (const d of drops) d();
  l.broken.clear();
  const end = l.now() + 3_600_000, ended = () => near.every((n) => l.said.some((m) => m.nearIn === n)) && whole.every((n) => l.said.some((m) => m.prefetched === n));
  await l.run(() => ended() || l.now() > end);
  assert.ok(ended(), 'every request ends');
  assert.ok(l.said.every((m) => !m.nearIn || (m.held >= 0 && m.held <= cap)), 'no more is held than allowed');
  const often = new Map<number, number>();
  for (const r of l.requests) if (r.end - r.start > 262144 || r.start % CHUNK === 0) often.set(piece(r.start), (often.get(piece(r.start)) ?? 0) + 1);
  const most = Math.max(0, ...often.values());
  if (process.env.SEEDS) console.log(`mix ${seed}: ${mbit} Mbit/s, ${near.length} places, ${whole.length} lists of pieces, longest wait ${(worst / 1000).toFixed(1)} s, one piece asked for ${most} times at most`);
});
