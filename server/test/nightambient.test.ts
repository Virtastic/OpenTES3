// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1113: ?nightamb=115 where the picture has no eye adaptation (low, built-in graphics, phones): the light every surface
// gets at night, in the ten weathers, and nothing else of the game's settings. Without the switch, and with eye adaptation, /openmw.cfg stays as it was, byte for byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { pageFn } from './pagecut';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const PAGE = join(ROOT, 'play', 'index.html'), CFG = join(ROOT, 'fsroot', 'openmw.cfg'), LOOKS = join(ROOT, 'wasm-build', 'light-looks.mjs');
const page = existsSync(PAGE) ? {} : { skip: 'play/ is not part of the server image' };
const both = existsSync(PAGE) && existsSync(CFG) ? {} : { skip: 'play/ and fsroot/ are not part of the server image' };
const html = existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '';
/* eslint-disable @typescript-eslint/no-explicit-any */
const fn = (name: string): any => {
  const src = pageFn(html, name);
  assert.ok(src, `${name} is in the page`);
  return vm.runInNewContext(`(${src})`);
};

test('the ten night lights and no other line: 130 percent, rounded', both, () => {
  const cfg = readFileSync(CFG, 'utf8'), out = fn('omwScaleNightAmbient')(cfg, 130);
  assert.equal(out.n, 10);
  const a = cfg.split('\n'), b = (out.txt as string).split('\n');
  assert.equal(b.length, a.length);
  const changed = a.map((l, i) => [l, b[i]!] as const).filter(([x, y]) => x !== y);
  assert.equal(changed.length, 10);
  for (const [x, y] of changed) {
    assert.match(x, /^fallback=Weather_[A-Za-z]+_Ambient_Night_Color,/);
    assert.equal(y.split(',')[0], x.split(',')[0]);
    assert.deepEqual(y.split(',').slice(1).map(Number), x.split(',').slice(1).map((v) => Math.round(Number(v) * 1.3)), x);
  }
  assert.ok(b.includes('fallback=Weather_Clear_Ambient_Night_Color,042,046,055'));
});

test('100 gives the text back as it came; a colour ends at 255; the sky, the fog, the sun and the day stay', page, () => {
  const f = fn('omwScaleNightAmbient');
  const same = ['Sky_Night', 'Fog_Night', 'Sun_Night', 'Ambient_Day', 'Ambient_Sunset'].map((k) => `fallback=Weather_Clear_${k}_Color,100,100,100`);
  const text = [...same, 'fallback=Weather_Clear_Ambient_Night_Color,032,035,042', 'content=Morrowind.esm', ''].join('\n');
  assert.equal(f(text, 100).txt, text);
  const out = f(text, 130).txt.split('\n');
  assert.deepEqual([...out.slice(0, 5)], same);
  assert.deepEqual([...out.slice(6)], ['content=Morrowind.esm', '']);
  assert.equal(f('fallback=Weather_X_Ambient_Night_Color,250,010,000\r\n', 130).txt, 'fallback=Weather_X_Ambient_Night_Color,255,013,000\r\n', 'a file with Windows line ends too');
});

test('the switch: a whole number from 100 to 160, where nothing else opens the eyes to the dark', page, () => {
  const p = fn('omwNightAmbPercent'), low = { tier: 'low', adapt: false };
  assert.equal(p('?nightamb=115', low), 115);
  assert.equal(p('?a=1&nightamb=130&b=2', low), 130);
  for (const tier of ['mid', 'high']) {
    assert.equal(p('?nightamb=130', { tier, adapt: true }), 100, `${tier} with eye adaptation`);
    assert.equal(p('?nightamb=130', { tier, adapt: false }), 130, `${tier} on built-in graphics`);
  }
  for (const boot of [undefined, null, {}]) assert.equal(p('?nightamb=130', boot), 100, 'a start whose settings failed');
  for (const q of ['', undefined, '?nightamb=', '?nightamb=1', '?nightamb=99', '?nightamb=161', '?nightamb=1300', '?nightamb=1.3', '?nightamb=115x', '?xnightamb=130'])
    assert.equal(p(q, low), 100, String(q));
  srcMatch(html, /window\.__omwTier = \{ tier: __tier,[^}]*\}; window\.__omwTier\.adapt = __hdrPick\.ad === true;/);
});

test('it runs once the file is whole and before the game starts', page, () => {
  srcMatch(html, /onRuntimeInitialized: function\(\)\{[\s\S]*?omwNightAmbPercent\(location\.search, window\.__omwTier\)[\s\S]*?omwScaleNightAmbient\([\s\S]*?FS\.writeFile\('\/openmw\.cfg', nightCfg\.txt\)[\s\S]*?omwPrepareCount\(location\.search/);
});

test('the pictures: 115 and 130 against low as it is, asked for by name, and a boot whose switch did nothing is no picture',
  existsSync(LOOKS) ? {} : { skip: 'wasm-build/ is not part of the server image' }, async () => {
    const m: any = await import(LOOKS), p = m.lightPlan(['nightamb115', 'nightamb130']);
    assert.deepEqual(p.boots.map((b: any) => b.name), ['lownight', 'lownight115', 'lownight130']);
    for (const n of [115, 130]) assert.equal(m.BOOTS[`lownight${n}`].query, `${m.BOOTS.lownight.query}&nightamb=${n}`);
    assert.ok(!m.lightPlan().looks.some((l: any) => /^nightamb/.test(l.name)));
    for (const l of p.looks) for (const v of l.views) assert.ok(m.VIEWS[v].night, v);
    const cfg = (v: string) => `a=1\nfallback=Weather_Clear_Ambient_Night_Color,${v}\n`;
    assert.equal(m.nightAmbProblem(cfg('042,046,055'), '&tier=low&nightamb=130'), null);
    assert.match(m.nightAmbProblem(cfg('032,035,042'), '&tier=low&nightamb=130'), /32,35,42, not 42,46,55/);
    assert.equal(m.nightAmbProblem(cfg('032,035,042'), '&tier=low'), null);
    assert.match(m.nightAmbProblem(cfg('042,046,055'), '&tier=low'), /not 32,35,42/);
    assert.match(m.nightAmbProblem('', '&tier=low'), /no night light/);
    srcMatch(readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 's2005-light-looks-ab.mjs'), 'utf8'), /startsWith\('nightamb'\)\)\) \{ const p = nightAmbProblem\(cfg, boot\.query\); if \(p\) fail\(p\); \}/);
  });
