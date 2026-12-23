// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2166 plays findings 1405 and 1406 on a throttled page. Without a browser: that its count tells an NPC that runs past
// its stop from one that turns, stands or is only drawn late, and that a run which saw too little is not judged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const FILE = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', 's2166-npcs-seen-from-a-slow-computer.mjs');
const opts = existsSync(FILE) ? {} : { skip: 'wasm-build/ is not part of the server image' };
type Row = [number, string, number, number, number, number, number];
type Seen = { walkS: number; way: number; stops: number; back: number; backs: number; jumps: number; stale: number; bodies: number };
type Mod = {
  stepsBack(rows: Row[]): Seen; judge(s: Seen, fps: number): [string, string]; BAR: number; MIN_STOPS: number;
  toldAll(lines: string[]): { back: number; units: number; walk: number };
  told(line: string): { lag: number; back: number; units: number; walk: number; jumps: number } | null;
};
const load = async () => await import(FILE) as Mod;

// An NPC that walks 4 s at 100 u/s, stands 2 s, then the way back, drawn 0.3 s late; at each stop the drawn body goes
// `over` units too far and walks back within 0.4 s. A row every 100 ms.
function town(over: number, secs = 120, age = 60): Row[] {
  const at = (t: number): number => { const k = Math.floor(t / 6), p = Math.min(t % 6, 4) * 100; return k % 2 ? 400 - p : p; };
  const rows: Row[] = [];
  for (let i = 5; i < secs * 10; i++) {
    const t = i / 10, d = t - 0.3, inLeg = d - Math.floor(d / 6) * 6, sign = Math.floor(d / 6) % 2 ? -1 : 1;
    const past = inLeg > 4 && inLeg < 4.65 ? over * (inLeg < 4.25 ? 1 : 0.4) : 0;
    rows.push([t * 1000, '0:1', at(d) + sign * past, 0, at(t), 0, age]);
  }
  return rows;
}

test('s2166: an NPC that runs past its stop fails, one that is only drawn late passes', opts, async () => {
  const m = await load();
  const good = m.stepsBack(town(0)), bad = m.stepsBack(town(32));
  assert.equal(good.back, 0, 'late, and a turn on its way: no step back');
  assert.ok(good.stops >= 15 && good.walkS > 60 && good.bodies === 1, JSON.stringify(good));
  assert.ok(bad.back / bad.stops > 25 && bad.back / bad.stops < 40, JSON.stringify(bad));
  assert.ok(Math.abs(bad.way / bad.walkS - 100) < 3, 'how fast it walks');
  assert.equal(m.judge(good, 10)[0], 'ok');
  assert.equal(m.judge(bad, 10)[0], 'bad');
  assert.equal(m.judge(m.stepsBack(town(4)), 10)[0], 'ok', 'what the fix leaves in the model');
});

test('s2166: too fast a page, too few stops or a stream with holes is not judged', opts, async () => {
  const m = await load();
  assert.equal(m.judge(m.stepsBack(town(32)), 40)[0], 'skip');
  assert.equal(m.judge(m.stepsBack(town(32, 20)), 10)[0], 'skip');
  assert.equal(m.judge(m.stepsBack(town(32, 120, 900)), 10)[0], 'skip');
  assert.equal(m.judge(m.stepsBack([]), 10)[0], 'skip');
});

test('s2166: it reads the line drift.lua writes', opts, async () => {
  const m = await load();
  assert.deepEqual(m.told('p50=0 p95=0 max=0 n=0 delayMs=0 late=0 resets=0 puppets=0 npcBack=3:35:13:1 lag=1'),
    { lag: 1, back: 3, units: 35, walk: 13, jumps: 1 });
  assert.equal(m.told('p50=3 p95=100 max=100 n=5 delayMs=150 late=3 resets=1 puppets=2'), null);
  assert.deepEqual(m.toldAll(['npcBack=3:35:13:1 lag=1', 'p50=3 puppets=2', 'npcBack=1:5:10:0 lag=1']), { back: 4, units: 40, walk: 23 });
});
