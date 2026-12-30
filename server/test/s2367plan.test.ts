// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2367 (findings 1919, 1926) without a browser: where she stands, what the page's own hands do, and what counts as proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { MW, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { markersAreCode } from './partsplan';

type P = { x: number; y: number; z: number };
type Pic = P & { v: { x: number; y: number }; stale: number };
interface Win { [k: string]: unknown; __chase?: { asked: number; snaps: number; far: number[]; on: boolean }; __kite?: { on: boolean; turns: number }; __shot?: { done: boolean; across: number } }
interface Scen {
  SHE: string; CELL: string; AT: P; RUN: { from: P; to: P; stand: P }; FAR_OFF: P; BLOWS: number; SHOTS: number; LEAST: number; REACH: number; RTT_MS: number; FORGIVEN_MS: number; ORDER: number[]; EXTRA: number[]; NEEDS: Record<string, [string, string]>;
  serverEnv: Record<string, string>; timeoutMs: number;
  judge(off: object, on: object): [string, string]; blowsAt(l: string[]): number; arrowsAt(l: string[]): number;
  pictureOf(w: Win, key: string, old: number): Pic | null; chase(w: Win, p: unknown, key: string, n: number, reach: number, every: number): string;
  kite(w: Win, p: unknown, key: string, ends: P[], lead: number): string; shootAcross(w: Win, p: unknown, key: string, ends: P[], hold: number, flight: number, least: number): string;
}
const file = scenarioFile('s2367'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

/** A window with a clock of its own; `she` tells where she is at a time, `me` stands still unless told to walk or leap. */
function world(she: (t: number) => P, me: P, speed: number) {
  let now = 10_000, yaw = { x: 0, y: 1 }, walk = 0;
  const timers: { at: number; f: () => void }[] = [], sent: string[] = [], hist: (P & { t: number })[] = [];
  const w: Win = {
    performance: { now: () => now }, Date: { now: () => now }, setTimeout: (f: () => void, ms: number) => timers.push({ at: now + ms, f }), __omwActorTap: { hist: { k: hist } },
    omw: { state: { get pose() { return JSON.stringify(me); } }, send: (c: string) => {
      sent.push(c);
      const [what, rest] = [c.slice(0, c.indexOf(':')), c.slice(c.indexOf(':') + 1).split(',').map(Number)];
      if (what === 'face') { const d = Math.hypot(rest[0]! - me.x, rest[1]! - me.y) || 1; yaw = { x: (rest[0]! - me.x) / d, y: (rest[1]! - me.y) / d }; }
      if (what === 'walk') walk = now + parseInt(c.split(',')[2]!, 10);
      if (what === 'snapto') Object.assign(me, { x: rest[0], y: rest[1] });
    } } };
  return { w, sent, me, pass: (ms: number) => { for (const end = now + ms; now < end; now += 10) {
    if (now % 50 === 0) { hist.push({ ...she(now), t: now }); if (hist.length > 40) hist.shift(); }
    if (now < walk) { me.x += yaw.x * speed / 100; me.y += yaw.y * speed / 100; }
    for (const t of timers.splice(0)) if (t.at <= now) t.f(); else timers.push(t);
  } } };
}
const off = (t: number): P => ({ x: 0, y: (t - 10_000) * 0.28, z: 0 }); // 280 u/s north

test('s2367: how long, on whose line, and its row', { skip: gone }, async () => {
  const m = await load();
  assert.deepEqual([...m.ORDER, ...m.EXTRA].sort(), [1919, 1926]);
  assert.deepEqual([m.serverEnv.OMWMP_NET_DELAY_MS, m.serverEnv.OMWMP_NET_DELAY_PEER], [String(m.RTT_MS), '0']);
  assert.ok(m.FORGIVEN_MS >= m.RTT_MS + 50 && m.timeoutMs >= 30 * 60_000);
  markersAreCode(m);
  srcMatch(journeyText(), journeyRow('s2367'));
});

test('s2367: she stands there alone, and B waits farther off than anybody may be who is frightened', { skip }, async () => {
  const m = await load(), { db } = await retail(), [home, more] = placesOf(db, m.SHE);
  assert.ok(home && !more && home.cell === m.CELL && Math.hypot(home.pos![0]! - m.AT.x, home.pos![1]! - m.AT.y) < 5, `${home?.cell} ${home?.pos}`);
  assert.ok(Math.hypot(m.FAR_OFF.x - m.AT.x, m.FAR_OFF.y - m.AT.y) > 2_048);
  for (const p of [m.RUN.from, m.RUN.to, m.RUN.stand]) assert.equal(`${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`, m.CELL);
});

test('s2367: A strikes at the picture, and only within reach of it', { skip: gone }, async () => {
  const m = await load(), W = world(off, { x: 0, y: -300, z: 0 }, 500);
  W.pass(400);
  const pic = m.pictureOf(W.w, 'k', 120)!;
  assert.ok(Math.abs(pic.v.y - 280) < 5 && Math.abs(pic.y - (off(10_390).y - 0.12 * 280)) < 8, JSON.stringify(pic));
  assert.equal(m.pictureOf(W.w, 'another', 120), null);
  m.chase(W.w, m.pictureOf, 'k', m.BLOWS, m.REACH, 1_600);
  W.pass(40_000);
  const C = W.w.__chase!;
  assert.deepEqual([C.asked, C.on, C.snaps], [m.BLOWS, false, 0]);
  assert.ok(C.far.every((d) => d > 40 && d < m.REACH + 45), C.far.join(' '));
  assert.equal(W.sent.filter((s) => s.startsWith('press:')).length, m.BLOWS);
});

test('s2367: B runs up and down and does not leave her behind', { skip: gone }, async () => {
  const m = await load(), ends = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 2_000, z: 0 }], W = world(() => W.me, { x: 0, y: 0, z: 0 }, 400);
  W.pass(400);
  m.kite(W.w, m.pictureOf, 'k', ends, 420);
  W.pass(20_000);
  assert.ok(W.w.__kite!.turns >= 3, `${W.w.__kite!.turns} turns`);
  const lost = world(() => ({ x: 0, y: -5_000, z: 0 }), { x: 0, y: 0, z: 0 }, 400);
  lost.pass(400);
  m.kite(lost.w, m.pictureOf, 'k', ends, 420);
  lost.pass(5_000);
  assert.equal(lost.me.y, 0, 'he waits for her');
  lost.w.__kite!.on = false;
});

test('s2367: the arrow is led for its flight, and only at somebody who runs across', { skip: gone }, async () => {
  const m = await load(), ends = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 2_000, z: 0 }], W = world(off, { x: 700, y: 400, z: 0 }, 0);
  W.pass(400);
  assert.equal(m.shootAcross(W.w, m.pictureOf, 'k', ends, 1_300, 0.4, 150), 'shot');
  W.pass(2_000);
  assert.equal(W.w.__shot!.done, true);
  const aimed = W.sent.filter((s) => s.startsWith('face:')).at(-1)!.slice(5).split(',').map(Number), left = off(10_400 + 1_550).y - 0.12 * 280;
  assert.ok(aimed[1]! - left > 60 && aimed[1]! - left < 140, `aimed ${aimed[1]}, she was at ${Math.round(left)}`);
  W.pass(3_600);
  W.me.y = 1_500; // beside her still: from where A stood she would run away more than across
  assert.match(m.shootAcross(W.w, m.pictureOf, 'k', ends, 1_300, 0.4, 150), /^no: she is about to turn/);
  const still = world(() => ({ x: 0, y: 0, z: 0 }), { x: 700, y: 0, z: 0 }, 0);
  still.pass(400);
  assert.equal(m.shootAcross(still.w, m.pictureOf, 'k', ends, 1_300, 0.4, 150), 'no: 0 u/s across');
});

test('s2367: what is proof, what is a fault and what tells nothing', { skip: gone }, async () => {
  const m = await load(), r = (landed: number, met: number) => ({ landed, met });
  assert.equal(m.judge(r(1, 12), r(12, 13))[0], 'ok');
  assert.equal(m.judge(r(1, 12), r(2, 13))[0], 'bad');
  assert.equal(m.judge(r(9, 12), r(12, 13))[0], 'skip');
  assert.equal(m.judge(r(0, m.LEAST - 1), r(12, 13))[0], 'skip');
  const lines = ['[mp] avatar blow: strength=0.4 success=1 victim="nilera ieneth" -> hit by=#1', '[mp] avatar blow: strength=0.4 success=0 victim=none -> no victim by=#1', '[mp] avatar arrow hit: victim="nilera ieneth" actor=1 strength=1', '[mp] avatar arrow hit: victim=none actor=0 strength=1'];
  assert.deepEqual([m.blowsAt(lines), m.arrowsAt(lines)], [1, 1]);
});
