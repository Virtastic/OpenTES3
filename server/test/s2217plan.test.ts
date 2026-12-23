// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2217 (finding 1915: a fast friend over a bad line). Without a browser: that the line it makes in the page is late, has
// its holes, keeps the order and can be ended; that a run whose line or runner was not what it should be is not judged; and
// that it reads the lines the engine writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, journeyRow, journeyText, scenarioFile, skipWithout } from './sideplan';

const FILE = scenarioFile('s2217'), skip = skipWithout(FILE);
type Stretch = { snaps: number; legs: number[] };
type Line = { holes: number; held: number; same: boolean };
type L = { on: boolean; frames: number; held: number; holes: number; worst: number; waiting(): number };
type Mod = {
  LAG_MS: number; HOLE_MS: number; EVERY_MS: number; GOOD_LEGS: number; BAD_LEGS: number; MAX: number; FAST_U: number;
  shapeLine(w: unknown, lag: number, hole: number, every: number): string;
  behind(l: string[]): { lines: number; p50: number; p95: number; back: number; units: number; walk: number };
  judge(good: Stretch, bad: Stretch, line: Line): [string, string];
};
const load = async () => await import(FILE!) as Mod;

test('s2217: the line is late, holds everything in a hole, keeps the order, and ends', { skip }, async () => {
  const m = await load();
  let now = 1000;
  const timers: { at: number; f: () => void }[] = [], got: [number, number][] = [];
  const sock = { onmessage: (e: { n: number }) => { got.push([e.n, now]); } };
  const w = { performance: { now: () => now }, setTimeout: (f: () => void, ms: number) => timers.push({ at: now + ms, f }), __omwSock: sock as unknown, __s2217: undefined as unknown as L };
  const tick = () => { for (const t of timers.splice(0)) if (t.at <= now) t.f(); else timers.push(t); };
  assert.equal(m.shapeLine({ ...w, __omwSock: null }, 1, 1, 1), 'the game has no socket with a handler');
  assert.equal(m.shapeLine(w, m.LAG_MS, m.HOLE_MS, m.EVERY_MS), 'ok');
  assert.equal(m.shapeLine(w, m.LAG_MS, m.HOLE_MS, m.EVERY_MS), 'shaped already');
  const sent: number[] = [];
  for (let i = 0; i < 2 * m.EVERY_MS / 10; i++, now += 10) { if (i % 5 === 0) { sent.push(now); sock.onmessage({ n: sent.length - 1 }); } tick(); }
  w.__s2217.on = false;
  sock.onmessage({ n: sent.length }); sent.push(now);
  assert.ok(w.__s2217.waiting() > 1, 'what is under way still comes first');
  for (let i = 0; i < 60; i++, now += 10) tick();
  assert.deepEqual(got.map((g) => g[0]), sent.map((_, i) => i), 'all of them, in order');
  sock.onmessage({ n: -1 });
  assert.deepEqual(got.at(-1), [-1, now], 'and afterwards at once');
  const late = got.slice(0, sent.length - 1).map(([n, at]) => at - sent[n]!);
  assert.ok(Math.min(...late) >= m.LAG_MS && Math.max(...late) <= m.LAG_MS + m.HOLE_MS + 10, `${Math.min(...late)} to ${Math.max(...late)} ms`);
  assert.equal(w.__s2217.holes, 2);
  assert.equal(w.__s2217.held, 2 * m.HOLE_MS / 50);
  // The first hole: nothing comes until it is over, and then all of it at once.
  const first = got.slice(0, m.HOLE_MS / 50).map((g) => g[1]);
  assert.ok(first[0]! >= 1000 + m.HOLE_MS + m.LAG_MS && first.at(-1)! - first[0]! <= 10, first.join(' '));
});

test('s2217: judged only when A was fast and the line was the difference', { skip }, async () => {
  const m = await load();
  const legs = (n: number, u = 2000) => Array<number>(n).fill(u), line = { holes: 30, held: 900, same: true };
  const good = { snaps: 0, legs: legs(m.GOOD_LEGS) }, bad = (snaps: number, u = 2000) => ({ snaps, legs: legs(m.BAD_LEGS, u) });
  assert.equal(m.judge(good, bad(0), line)[0], 'ok');
  assert.equal(m.judge(good, bad(m.MAX), line)[0], 'ok');
  assert.equal(m.judge(good, bad(12), line)[0], 'bad', 'what the model gives without the fix');
  assert.equal(m.judge(good, bad(12, m.FAST_U - 1), line)[0], 'skip', 'A was slow');
  assert.equal(m.judge({ ...good, snaps: 2 }, bad(12), line)[0], 'skip', 'teleported on the good line too');
  assert.equal(m.judge(good, bad(0), { ...line, same: false })[0], 'skip', 'a new socket has a good line');
  assert.equal(m.judge(good, bad(0), { ...line, holes: 1 })[0], 'skip', 'no bad line');
  assert.equal(m.judge(good, { snaps: 0, legs: legs(3) }, line)[0], 'skip');
});

test('s2217: it reads what the engine writes, and has its row', { skip }, async () => {
  const m = await load();
  srcRow();
  assert.deepEqual(m.behind([
    'p50=60 p95=110 max=131 n=50 delayMs=120 late=0 resets=0 puppets=1 back=2:9:10:0 npcBack=7:70:9:0 lag=1',
    'p50=200 p95=410 max=431 n=50 delayMs=120 late=0 resets=0 puppets=1 back=1:4:8:0 lag=1',
    'p50=90 p95=300 max=431 n=50 delayMs=120 late=0 resets=0 puppets=1',
    'p50=0 p95=0 max=0 n=0 delayMs=0 late=0 resets=0 puppets=0']), { lines: 3, p50: 90, p95: 410, back: 3, units: 13, walk: 18 });
  const lua = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'global.lua');
  if (existsSync(lua)) assert.ok(readFileSync(lua, 'utf8').includes("print('[mp] puppet snap #' .. tostring(data.id) .. ' (' .. tostring(data.why) .. ')')"), 'the line a teleport is counted by');
  const page = join(ROOT, 'play', 'index.html');
  if (existsSync(page)) assert.ok(readFileSync(page, 'utf8').includes('window.__omwSock = ws'), 'the socket the line is made of');
});
const srcRow = (): void => assert.match(journeyText(), journeyRow('s2217'), 'JOURNEY.md has the row');
