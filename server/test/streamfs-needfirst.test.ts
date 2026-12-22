// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2209: a read the game stands still for waited for a whole 2 MB piece of the archive although it needs 11 KB of
// it (live: 47% of all time blocked is one or two such reads as something new comes into view). The needed bytes are
// asked for first and the game goes on when they are in; the rest follows. The real worker source on a simulated
// line (streamfsline.ts); the page's own half is played by readAt there.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, line, skip } from './streamfsline';

const whole = (mbit: number) => CHUNK * 8 / (mbit * 1e6) * 1000; // ms for one piece with the line to itself

for (const mbit of [2, 10, 50, 200]) {
  test(`OT3-2209: the game waits for its own bytes, not for the piece round them: ${mbit} Mbit/s`, { skip }, async () => {
    const l = line(mbit, []);
    for (const at of [0, 0.2, 0.5, 0.93]) {
      const r = await l.readAt(7 * CHUNK + Math.floor(at * CHUNK) + CHUNK * Math.round(at * 100));
      assert.ok(r.ok, 'the right bytes');
      assert.ok(r.ms < 65 + 2 * 32 * 8 / mbit, `${r.ms.toFixed(0)} ms, the whole piece takes ${whole(mbit).toFixed(0)}`);
      const rest = await r.rest();
      assert.ok(rest.ok, 'the whole piece is right in the end');
      assert.ok(rest.ms < whole(mbit) + 200, `the rest after ${rest.ms.toFixed(0)} ms`);
      await l.wait(200);
    }
    assert.equal(l.flags.reduce((n, f) => n + f, 0), 4, 'every piece is stored, once whole');
    assert.ok(l.requests.reduce((n, r) => n + r.got, 0) <= 4 * CHUNK, 'no byte twice');
  });
}

test('OT3-2209: the rest gives way to the next read the game waits for, and is not lost', { skip }, async () => {
  const l = line(2, []);
  const a = await l.readAt(CHUNK / 2);
  await l.wait(3000);
  const b = await l.readAt(9 * CHUNK, CHUNK); // a whole piece: 8.4 s with the line to itself
  assert.ok(b.ok && b.ms < whole(2) * 1.15 + 1000, `${b.ms.toFixed(0)} ms`);
  assert.ok((await a.rest()).ok);
  assert.ok(l.requests.reduce((n, r) => n + r.got, 0) <= 2.05 * CHUNK, 'what had arrived was kept');
});

test('OT3-2209: a second read in the same piece waits for its bytes only, and first of all', { skip }, async () => {
  const l = line(2, []);
  const a = await l.readAt(CHUNK / 2);
  const near = await a.more(CHUNK / 2 + 11 * 1024); // the next 11 KB: the engine reads a file 8 KB at a time
  assert.ok(near.ok && near.ms < 60, `${near.ms.toFixed(0)} ms`);
  const before = await a.more(1000); // in front of it: after the end of the piece
  assert.ok(before.ok && before.ms < whole(2) / 2 + 400, `${before.ms.toFixed(0)} ms`);
});

test('OT3-2209: a piece the prefetch is fetching already is used as far as it has come', { skip }, async () => {
  const l = line(2, []);
  l.prefetch([0], false);
  await l.wait(3000); // about 0.7 MB
  const r = await l.readAt(300 * 1024);
  assert.ok(r.ok && r.ms < 5, `${r.ms.toFixed(0)} ms`);
  assert.ok((await r.rest()).ok);
  assert.equal(l.requests.length, 1, 'one request');
});

test('OT3-2209: that piece, let go by the game and given up for another read, still comes whole', { skip }, async () => {
  const l = line(2, []);
  l.prefetch([0], false);
  await l.wait(3000);
  const r = await l.readAt(300 * 1024);
  const other = await l.readAt(20 * CHUNK, CHUNK);
  assert.ok(r.ok && other.ok);
  assert.ok((await r.rest()).ok);
  assert.ok(l.requests.reduce((n, q) => n + q.got, 0) <= 2.05 * CHUNK);
});

test('OT3-2209: a piece that had to give way goes on at once when the game waits for it again', { skip }, async () => {
  for (const pf of [false, true]) {
    const l = line(2, []);
    if (pf) { l.prefetch([0], false); await l.wait(3000); }
    const r = await l.readAt(300 * 1024);
    await l.readAt(20 * CHUNK, CHUNK); // 8.4 s: the first one has given way
    const more = await r.more(CHUNK - 20 * 1024);
    assert.ok(more.ok && more.ms < whole(2) + 300, `${more.ms.toFixed(0)} ms`);
  }
});

// The idle list (idleahead.test.ts) waits while an urgent request of the page is unanswered: each gets its answer.
for (const [how, spoil] of Object.entries({
  'fails for good': (l: ReturnType<typeof line>) => { l.faults.push(404); },
  'fails four times and is read the old way': (l: ReturnType<typeof line>) => { l.faults.push(502, 502, 502, 502); },
  'is dropped by the page': () => {},
})) test(`OT3-2209: an urgent request that waits for a bite is answered when the bite ${how}`, { skip }, async () => {
  const l = line(2, []);
  spoil(l);
  const bite = l.readAt(CHUNK / 2);
  l.prefetch([0, CHUNK], true); // the piece the bite is of, and one more
  const r = await bite;
  if (how.startsWith('is dropped')) r.drop();
  await l.wait(60_000);
  const said = l.said.filter((m) => m.prefetched === 1);
  assert.equal(said.length, 1, 'one answer');
  assert.deepEqual(said[0]!.lost ?? [], [], 'and the pieces were fetched all the same');
  assert.deepEqual([l.flags[0], l.flags[1]], [1, 1]);
});

/** fetchChunkSync's rules over the simulated line: every wait of a walk in which the game reads at `reads`, `think` ms apart. */
async function walk(mbit: number, reads: number[], think: number, bites: boolean) {
  const l = line(mbit, []), waits: number[] = [], have = new Set<number>(), open = new Map<number, Awaited<ReturnType<typeof l.readAt>>>();
  await l.read(300 * CHUNK); // the line's speed is known by then
  for (const at of reads) {
    const c = Math.floor(at / CHUNK), LEN = 11 * 1024;
    for (const [k, r] of open) if (r.state()) { assert.equal(r.state(), 1); open.delete(k); have.add(k); }
    if (have.has(c)) waits.push(0);
    else if (open.has(c)) waits.push((await open.get(c)!.more(at, LEN)).ms);
    else if (bites && open.size < 2) { const r = await l.readAt(at, LEN); assert.ok(r.ok); open.set(c, r); waits.push(r.ms); }
    else { const r = await l.read(c * CHUNK); assert.ok(r.ok); have.add(c); waits.push(r.ms); }
    await l.wait(think);
  }
  return { sum: waits.reduce((a, b) => a + b, 0) / 1000, max: Math.max(...waits) / 1000 };
}
const LINES: Record<string, (r: () => number) => number[]> = {
  'files all over the archive': (r) => Array.from({ length: 40 }, () => Math.floor(r() * 250 * CHUNK)),
  'files close together': (r) => Array.from({ length: 40 }, () => Math.floor(r() * 12 * CHUNK)),
  'back and forth in three pieces': (r) => Array.from({ length: 12 }, (_, i) => (i % 3) * 7 * CHUNK + Math.floor(r() * (CHUNK - 12_000))),
};
for (const mbit of [1, 2.5, 10, 50]) test(`OT3-2209: never worse than the whole piece, in total or in the longest wait: ${mbit} Mbit/s`, { skip }, async () => {
  for (const [name, make] of Object.entries(LINES)) for (const think of [50, 1000]) {
    let x = 7;
    const reads = make(() => (x = (x * 48271) % 2147483647) / 2147483647).map((o) => Math.min(o, Math.floor(o / CHUNK) * CHUNK + CHUNK - 12_000));
    const old = await walk(mbit, reads, think, false), now = await walk(mbit, reads, think, true);
    const say = `${mbit} Mbit/s, ${name}, every ${think} ms: all waits ${old.sum.toFixed(1)} -> ${now.sum.toFixed(1)} s, the longest ${old.max.toFixed(2)} -> ${now.max.toFixed(2)} s`;
    if (process.env.SAY) console.log(say);
    assert.ok(now.sum <= old.sum && now.max <= old.max + 0.05, say);
  }
});

test('OT3-2209: with the store holding the piece nothing is asked of the network', { skip }, async () => {
  const l = line(2, [3 * CHUNK]);
  const r = await l.readAt(3.5 * CHUNK);
  assert.ok(r.ms < 5);
  assert.equal(l.requests.length, 0);
});
