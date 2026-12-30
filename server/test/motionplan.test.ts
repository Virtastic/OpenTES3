// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2570: the films of the same movements without and with ?animblend=1 (s2570, wasm-build/motion-looks.mjs): the
// two takes differ in that one line, every moment shown lies inside its film, the page's scripts parse, and the page
// to show pairs every film and every row of stills.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bootPage } from './outdoorpage';

const ROOT = join(import.meta.dirname, '..', '..');
const FILE = join(ROOT, 'wasm-build', 'motion-looks.mjs');
const opts = existsSync(FILE) && existsSync(join(ROOT, 'play', 'index.html')) ? {} : { skip: 'play/ and wasm-build/ are not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const plan = async (): Promise<Any> => import(FILE);

test('the two takes differ in the one line, and nobody has it without asking', opts, async () => {
  const m = await plan();
  const cfg = (q: string) => bootPage(`?stream${q}`).text.split('\n');
  const [off, on] = m.TAKES.map((t: Any) => cfg(t.query));
  assert.ok(!off.includes(m.LINE) && on.includes(m.LINE));
  assert.equal(on.filter((l: string) => l !== m.LINE).join('\n'), off.join('\n'));
  for (const tier of ['low', 'mid', 'high']) assert.ok(!cfg(`&tier=${tier}`).includes(m.LINE), tier);
});

test('the same movements in both takes: in order, inside the film, and every row of stills on a movement', opts, async () => {
  const m = await plan();
  assert.deepEqual(m.SCENES.map((s: Any) => s.name), ['friend', 'hands', 'own']);
  for (const s of m.SCENES) {
    const times = s.acts.map((a: Any) => a[0]);
    assert.deepEqual(times, [...times].sort((a, b) => a - b), `${s.name}: in order`);
    for (const [at, cmd] of s.acts) {
      const ms = Number(/^(?:press|walk:[^,]+,[^,]+),?:?(\d+)/.exec(cmd)?.[1] ?? 0);
      assert.ok(at + ms < s.seconds * 1000, `${s.name}: ${cmd} ends inside the film`);
    }
    for (const [at] of s.at) assert.ok(at + m.STRIP.n * m.STRIP.step < s.seconds * 1000, `${s.name}: the stills at ${at}`);
  }
});

test('OT3-3787: the film of the turned legs differs in its one line too, and shows the way at an angle, backwards and straight', opts, async () => {
  const m = await plan(), l = m.LOOKS.legturn;
  const [off, on] = l.takes.map((t: Any) => bootPage(`?stream${t.query}`).text.split('\n'));
  assert.ok(!off.includes(l.line) && on.includes(l.line));
  assert.equal(on.filter((x: string) => x !== l.line).join('\n'), off.join('\n'));
  const [s] = l.scenes, ways: number[] = [];
  let yaw = s.from.yaw;
  for (const [at, cmd] of s.acts) {
    const face = /^face:(-?\d+),(-?\d+)/.exec(cmd), walk = /^walk:(-?\d+),(-?\d+),(\d+):run$/.exec(cmd);
    if (face) yaw = Math.round(Math.atan2(Number(face[1]) - s.from.x, Number(face[2]) - s.from.y) * 180 / Math.PI);
    else {
      assert.ok(walk && at + Number(walk[3]) < s.seconds * 1000, cmd);
      ways.push((yaw + Math.atan2(Number(walk[1]), Number(walk[2])) * 180 / Math.PI + 360) % 360);
    }
  }
  assert.deepEqual(ways.map(Math.round), [90, 270, 90], 'across the picture, back, and across again');
  assert.ok(m.motionSheet({ angle: { on: { clip: 'angle-on.webm', stills: [] } } }, 'webgpu', l).includes('legs turned'));
});

test('a turn is made in steps, ends on its heading and goes the way it says', opts, async () => {
  const m = await plan();
  const yaw = (cmd: string) => { const [x = 0, y = 0] = cmd.slice(5).split(',').map(Number); return (Math.atan2(x - m.MARK.x, y - m.MARK.y) * 180 / Math.PI + 360) % 360; };
  const yaws = m.turn(0, 90, 180, m.MARK).map((a: Any) => yaw(a[1]));
  assert.ok(yaws.slice(0, -1).every((y: number, i: number) => y > (i ? yaws[i - 1] : 90)), 'one way');
  assert.ok(Math.abs(yaws.at(-1) - 180) < 0.1 && Math.abs(yaws.at(-2) - 180) < 0.1, 'the last heading twice: a face: is lost while the one before is being cleared');
  const at = m.turn(0, 90, 180, m.MARK).map((a: Any) => a[0]);
  assert.ok(at.every((t: number, i: number) => !i || t - at[i - 1] >= 150), 'two frames each, down to 14 a second');
});

test('what runs in the page parses, and the page to show has both films and both rows of every moment', opts, async () => {
  const m = await plan(), shots: Any = {};
  for (const s of m.SCENES) {
    for (const own of [true, false]) assert.doesNotThrow(() => new Function(`return ${m.filmScript(s, own)}`), s.name);
    assert.doesNotThrow(() => new Function(m.actScript(s.acts)));
    for (const { side } of m.TAKES) (shots[s.name] ??= {})[side] = { clip: m.clipName(s.name, side), stills: s.at.flatMap(([at]: Any) => [0, 1].map((i) => ({ at, i, file: m.stillName(s.name, side, at, i) }))) };
  }
  const html = m.motionSheet(shots, 'webgpu');
  for (const s of m.SCENES) for (const { side } of m.TAKES) {
    assert.equal(html.split(`"${s.name}-${side}.webm"`).length, 2, `${s.name} ${side}`);
    for (const x of shots[s.name][side].stills) assert.ok(html.includes(`"${x.file}"`), x.file);
  }
  assert.ok(!html.includes('undefined'));
});

test('the scenario asks for the switch line and for the server\'s refusals', opts, () => {
  const s = readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 's2570-movements-eased.mjs'), 'utf8');
  for (const part of ['has !== (take.side === \'on\')', 'conn\\.move_refused', 'luaErrors()', 'faultLines(c)', 'S2570_RENDERER', '__omwFilming', 'never drew and put away']) assert.ok(s.includes(part), part);
});
