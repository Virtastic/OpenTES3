// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1263 (?calmflash=1): a strike of lightning turned the whole picture white for a moment, at night from nearly black, and strikes
// in a row added up. The engine's own limiter runs on the host against the game's flash (its fade of 4 a second, strikes 0.25 to 1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { bootPage, hasPage } from './outdoorpage';
import { tmpDir } from './tmpdirs';

const OMW = join(import.meta.dirname, '..', '..', 'openmw');
const CXX = process.env.CXX || 'g++';
const engine = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = !existsSync(OMW) ? engine : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]): string => readFileSync(join(OMW, ...p), 'utf8');

/** What the game would show, frame by frame: weather.cpp flashDecrement, then the strikes of that frame. */
function game(strikes: [number, number][], fps: number, seconds: number): number[] {
  const out: number[] = [];
  let flash = 0;
  for (let f = 0; f < seconds * fps; ++f) {
    flash = Math.max(0, flash - 4 / fps);
    for (const [at, power] of strikes) if (Math.floor(at * fps) === f) flash += power;
    out.push(flash);
  }
  return out;
}

test('never brighter than the faintest strike, one rise a second at most, gone as soon as the game\'s', host, () => {
  const dir = tmpDir('omw-calmflash-'), src = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(src, `#include "components/sceneutil/webclamps.hpp"\n#include <cstdio>\nint main() { SceneUtil::WebClamps::CalmFlash c; float g, dt; while (std::scanf("%f %f", &g, &dt) == 2) std::printf("%.5f\\n", c.next(g, dt)); }`);
  const cc = spawnSync(CXX, ['-std=c++20', '-I', OMW, '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const run = (frames: number[][]) => spawnSync(exe, [], { encoding: 'utf8', input: frames.map((f) => f.join(' ')).join('\n') }).stdout.trim().split('\n').map(Number);
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-3, `${what}: ${a}, not ${b}`);
  for (const fps of [15, 60, 144]) {
    // One close strike; the second and third within a second of it; one a while later, a far one.
    const strikes: [number, number][] = [[1, 1], [1.25, 1], [1.5, 0.75], [4, 0.25]];
    const theirs = game(strikes, fps, 6), ours = run(theirs.map((g) => [g, 1 / fps]));
    const first = Math.floor(1 * fps), last = Math.floor(4 * fps);
    near(ours[first]!, 0.25, `${fps}: the closest strike, at once`);
    near(ours[last]!, 0.0625, `${fps}: the farthest is still the faintest`);
    assert.equal(Math.max(...ours) <= 0.25 + 1e-6, true, `${fps}: brightest ${Math.max(...ours)}`);
    const rises = ours.flatMap((v, i) => (v > (ours[i - 1] ?? 0) ? [i] : []));
    assert.deepEqual(rises, [first, last], `${fps}: the strikes in between do not light the picture again`);
    assert.equal(ours[first + Math.ceil(0.26 * fps)], 0, `${fps}: a quarter of a second`);
    assert.ok(Math.max(...theirs) >= 1, 'the game\'s own is white');
  }
  // A strike added while nothing is shown any more, a second and more after the last: seen again.
  const again = run(game([[1, 1], [2.1, 1]], 60, 3).map((g) => [g, 1 / 60]));
  assert.equal(again.filter((v, i) => v > (again[i - 1] ?? 0)).length, 2);
  // Paused: the picture stands still, as the game's does.
  assert.deepEqual(run([[0, 0.02], [1, 0.02], [1, 0], [1, 0], [0.92, 0.02]]), [0, 0.25, 0.25, 0.25, 0.23]);
});

test('the engine: off by default, on the sum of both weathers, before it goes to fog, ambient and sun; strikes and thunder untouched', engine, () => {
  const weather = read('apps', 'openmw', 'mwworld', 'weather.cpp');
  srcMatch(weather, /flash = currentFlash \+ nextFlash;\s*\}\s*if \(Settings::game\(\)\.mWebCalmLightning\)[^\n]*\s*flash = mCalmFlash\.next\(flash, isPaused \? 0\.f : elapsedSeconds\);\s*osg::Vec4f flashColor\(flash, flash, flash, 0\.0f\);/);
  srcMatch(weather, /mFlashBrightness \+= 1 - \(distance \* 0\.25f\);\s*MWBase::Environment::get\(\)\.getSoundManager\(\)->playSound\(mThunderSoundID\[distance\], 1\.0, 1\.0\);/);
  srcMatch(read('files', 'settings-default.cfg'), /^web calm lightning = false$/m);
});

const page = hasPage ? {} : { skip: 'play/ is not part of the server image' };
test('it is on for everybody (the maintainer, 2026-12-27) and the server may still name it; ?calmflash=0 and [fx] off win; no other look is switched on by it', page, () => {
  const on = ['calmflash'], line = 'Game/web calm lightning';
  for (const tier of ['low', 'mid', 'high']) {
    const plain = bootPage(`?stream&tier=${tier}&calmflash=0`), asked = bootPage(`?stream&tier=${tier}`, { on });
    assert.equal(plain.cfg.get(line), undefined, tier);
    assert.equal(asked.cfg.get(line), 'true', tier);
    assert.deepEqual(Object.keys(asked.fx).filter((k) => asked.fx[k] !== plain.fx[k]), ['calmflash'], tier);
    assert.equal(bootPage(`?stream&tier=${tier}&calmflash=0`, { on }).cfg.get(line), undefined, `${tier} ?calmflash=0`);
    assert.equal(bootPage(`?stream&tier=${tier}`, { on, off: on }).cfg.get(line), undefined, `${tier} [fx] off`);
  }
});

const PLAN = join(import.meta.dirname, '..', '..', 'wasm-build', 'outdoor-looks.mjs');
test('its films wait for a strike that both sides show', existsSync(PLAN) ? {} : { skip: 'wasm-build/ is not part of the server image' }, async () => {
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const m: any = await import(PLAN), at = (...s: [number, number][]) => m.strikeFilmed(s.map(([wall, dist]) => ({ wall, dist })), 10_000, 10);
  for (const s of m.LOOKS.calmflash.scenes) assert.ok(s.strike && s.clip === 10, s.name);
  assert.equal(at(), null);
  assert.equal(at([15_000, 2], [17_000, 0]), 0, 'the closest of two');
  assert.equal(at([9_000, 0], [10_200, 0], [19_500, 0], [25_000, 0]), null, 'before, at its ends, after');
  assert.equal(at([15_000, 3], [15_500, 0]), 3, 'the second is heard, not seen, with the switch');
  assert.equal(at([9_800, 1], [10_700, 0]), null, 'also when the first is outside the film');
  const plan = m.outdoorPlan({ looks: ['calmflash'], tiers: ['low', 'high'] });
  assert.deepEqual(plan.map((c: { side: string; tier: string }) => `${c.side} ${c.tier}`), ['before low', 'after low', 'before high', 'after high']);
  assert.ok(m.outdoorMinutes(plan) > m.outdoorExpected(plan) + 8 * 4, 'time for the longest wait');
});
