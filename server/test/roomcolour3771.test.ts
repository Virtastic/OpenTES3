// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3771 (?roomcolour=1): the lift of a dark room to the minimum interior brightness does not make a faint colour a strong one.
// The engine's own function (sceneutil/webclamps.hpp) is compiled for the host and fed the rooms' lights as the game's files have them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bootPage, hasPage } from './outdoorpage';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const REPO = join(import.meta.dirname, '..', '..'), OMW = join(REPO, 'openmw'), LOOKS = join(REPO, 'wasm-build', 'room-looks.mjs');
const opts = hasPage && existsSync(OMW) && existsSync(LOOKS) ? {} : { skip: 'play/, openmw/ or wasm-build/ is not part of the server image' };
type Rgb = [number, number, number];
const F = 0.25, lum = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; // the page's minimum interior brightness
const share = (c: Rgb): number => 1 - Math.min(...c) / Math.max(...c); // how much of a colour is colour
// The rooms' ambient lights, 0 to 255, from the .esm files.
const ROOMS: Record<string, Rgb> = { maze: [6, 6, 19], huntsman: [12, 24, 35], propylon: [15, 15, 5], cave: [15, 15, 25], burial: [10, 15, 20], udok: [100, 20, 80], delirium: [30, 20, 20], grey: [15, 15, 15] };

/** Each room's light after the lift, [as today, with the switch]; null without a host compiler. */
function lifted(rows: Rgb[]): [Rgb, Rgb][] | null {
  const dir = tmpDir('omw-roomcolour-'), src = join(dir, 'f.cpp'), exe = join(dir, 'f');
  writeFileSync(src, `#include "${join(OMW, 'components', 'sceneutil', 'webclamps.hpp')}"\n#include <cstdio>\n`
    + 'int main(){ double l; while(std::scanf("%lf",&l)==1) for(int k=0;k<2;++k){ const auto r=SceneUtil::WebClamps::ambientLift((float)l,0.25f,k==1); std::printf("%.6f %.6f\\n",r.mColour,r.mGrey); } }\n');
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) return null;
  assert.equal(cc.status, 0, cc.stderr);
  const out = spawnSync(exe, [], { input: rows.map((c) => lum(c) / 255).join('\n'), encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' ').map(Number) as [number, number]);
  assert.equal(out.length, 2 * rows.length);
  return rows.map((c, i) => [0, 1].map((k) => { const [colour, grey] = out[2 * i + k]!; return c.map((v) => v / 255 * colour + grey) as Rgb; }) as [Rgb, Rgb]);
}

test('every room is as bright as before; a faint colour stays faint, a strong one stays that colour, a grey room does not change', opts, (t) => {
  const names = Object.keys(ROOMS), got = lifted([...Object.values(ROOMS), [0, 0, 0]]);
  if (!got) return t.skip('no host C++ compiler');
  const black = got.pop()!;
  for (const c of black) assert.deepEqual(c, [F, F, F], 'a room with no light at all: grey, as before');
  names.forEach((n, i) => {
    const file = ROOMS[n]!, [today, now] = got[i]!;
    assert.ok(Math.abs(lum(today) - F) < 1e-4 && Math.abs(lum(now) - F) < 1e-4, `${n}: as bright as before`);
    file.forEach((v, k) => assert.ok(Math.abs(today[k]! - v / 255 * F / (lum(file) / 255)) < 1e-4, `${n}: off is the lift there was`));
    if (n === 'grey') return now.forEach((v, k) => assert.ok(Math.abs(v - today[k]!) < 1e-4, 'grey is grey'));
    assert.ok(Math.max(...now) < Math.max(...today) - 0.005 && Math.min(...now) > Math.min(...today), `${n}: less colour than today`);
    const order = (c: readonly number[]): number[] => [0, 1, 2].sort((a, b) => c[b]! - c[a]!);
    assert.equal(order(now)[0], order(file)[0], `${n}: the same colour leads`);
  });
  const of = (n: string): Rgb => got[names.indexOf(n)]![1], was = (n: string): Rgb => got[names.indexOf(n)]![0];
  assert.ok(was('maze')[2] > 0.68 && of('maze')[2] < 0.42, `the maze's blue ${was('maze')[2]} -> ${of('maze')[2]}`);
  assert.ok(share(of('maze')) > 0.3, 'and it is still a blue place');
  assert.ok(share(of('udok')) > 0.6 && share(of('udok')) < share(was('udok')), `Udok is purple: ${share(was('udok'))} -> ${share(of('udok'))}`);
});

test('the engine: at the lift and nowhere else, also when the option changes in the game; off by default, by request on every tier', opts, () => {
  const rm = readFileSync(join(OMW, 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), 'utf8');
  srcMatch(rm, /if \(relativeLuminance < minimumAmbientLuminance\)\s*\{[\s\S]{0,300}?WebClamps::ambientLift\(\s*relativeLuminance, minimumAmbientLuminance, Settings::shaders\(\)\.mWebRoomColour\);[^\n]*\n\s*for \(int i = 0; i < 3; \+\+i\)\s*ambient\[i\] = ambient\[i\] \* lift\.mColour \+ lift\.mGrey;/);
  srcMatch(rm, /it->second == "minimum interior brightness"[^)]*"web room colour"\)\)\s*\{[\s\S]{0,200}?configureAmbient\(/);
  assert.match(readFileSync(join(OMW, 'files', 'settings-default.cfg'), 'utf8'), /^web room colour = false$/m);
  for (const tier of ['low', 'mid', 'high'])
    assert.deepEqual(['', '&roomcolour=1'].map((q) => bootPage(`?stream&tier=${tier}${q}`).cfg.get('Shaders/web room colour')), [undefined, 'true'], tier);
});

test('the pictures: a pair is one switch apart and writes the line the scenario reads back; the maze tells a switch that does nothing', opts, async () => {
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const m: any = await import(LOOKS), names = new Set<string>();
  for (const tier of ['low', 'mid', 'high']) {
    const [off, on] = [false, true].map((x) => bootPage(`?stream${m.queryOf(tier, x)}`).text.split('\n'));
    assert.deepEqual([on!.filter((l) => !off!.includes(l)), off!.filter((l) => !on!.includes(l))], [[m.LINE], []], tier);
    for (const r of m.ROOMS) for (const x of [false, true]) names.add(m.shotName(tier, r.name, x));
  }
  assert.equal(names.size, 3 * 2 * m.ROOMS.length, 'no picture written twice');
  assert.equal(m.ROOMS.at(-1).name, 'maze', 'the Hounds last: they may cost the player the run');
  for (const r of m.ROOMS) assert.equal(!!r.foe, !!r.actors, `${r.name}: who attacks is killed before the picture`);
  const paint = (r: number, g: number, b: number): object => ({ width: 2, height: 1, data: [r, g, b, 255, r, g, b, 255] });
  const off = m.castOf(paint(30, 32, 64)), on = m.castOf(paint(33, 33, 54));
  assert.ok(Math.abs(off.blue - 64 / 30) < 1e-9 && Math.abs(on.light - (0.2126 * 33 + 0.7152 * 33 + 0.0722 * 54)) < 1e-9);
  assert.equal(m.mazeWrong(off, on), null);
  assert.match(m.mazeWrong(off, off), /as blue as before/);
  assert.match(m.mazeWrong(off, m.castOf(paint(15, 15, 24))), /darker/);
  assert.ok(m.sheet([{ tier: 'mid', room: 'maze', off, on }, { tier: 'mid', room: 'udok', off: null, on: null }], 'webgpu').includes('no pair'));
});
