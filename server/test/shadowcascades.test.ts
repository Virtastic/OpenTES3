// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1048: two shadow cascades with a blend band. The web ran ONE cascade since 2026-07 (three
// PSSM cascades "swam" at their splits), so shadows ended 14.6 m from the player on high (7.3 m on
// low) and a street's shadows were drawn in a short walk ahead: part of the "dark to light"
// shading (OT3-1032). The swim had two causes, both removed: the split followed the near/far of
// whatever was on screen (mwshadowtechnique.cpp webCascadeSplit makes it a fixed distance), and
// the receiver switched cascades in one pixel (shadows_fragment.glsl blends them over a band). The
// math is host-tested in wasm-build/webgpu/test/wg_shadows_test.cpp (webSplits, cascadeBlend: run
// by webgpu-logic.test.ts); these pin the page, the engine, both shader trees and the WebGPU corpus.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withPageFns } from './pagecut';

const root = fileURLToPath(new URL('../../', import.meta.url));
const indexPath = join(root, 'play', 'index.html');
const technique = join(root, 'openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp');
const wgShadows = join(root, 'wasm-build', 'webgpu', 'wg_shadows.hpp');
const permsPath = join(root, 'wasm-build', 'webgpu', 'permutations.mjs');
const fragTrees = [join(root, 'openmw', 'files', 'shaders'), join(root, 'fsroot', 'resources', 'shaders')]
  .map((d) => join(d, 'compatibility', 'shadows_fragment.glsl'));
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const engine = existsSync(technique) && fragTrees.every((f) => existsSync(f)) ? {} : { skip: 'openmw/ or fsroot/ is not part of the server image' };
const webgpu = existsSync(permsPath) && existsSync(indexPath) ? {} : { skip: 'wasm-build/ or play/ is not part of the server image' };
const read = (p: string): string => readFileSync(p, 'utf8');

/** The page's settings block run as the page runs it (shadingpop.test.ts does the same): [Shadows] as a map. */
function shadows(search: string): Map<string, string> {
  const html = read(indexPath);
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: {}, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
  };
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  const out = new Map<string, string>();
  let sec = '';
  for (const raw of String(ctx.__out).split('\n')) {
    const line = raw.trim();
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1] ?? ''; continue; }
    const eq = line.indexOf('=');
    if (sec === 'Shadows' && eq > 0) out.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return out;
}

const num = (m: Map<string, string>, k: string): number => {
  const v = m.get(k);
  assert.ok(v !== undefined, `[Shadows] ${k} is written`);
  return Number(v);
};

/** webCascadeSplit with the scene range wide open: where cascade i of m ends. */
const split = (max: number, i: number, m: number, ratio: number, bias: number): number => (1 - ratio) * max * i / m + bias;

// What the tiers wrote before OT3-1048: one map each.
const OLD = { low: { res: 2048, dist: 512 }, mid: { res: 4096, dist: 768 }, high: { res: 8192, dist: 1024 } } as const;

test('OT3-1048: mid and high draw two cascades, the near one over the old crisp range and the far one to 4x it, in half the memory; low is unchanged', page, () => {
  for (const tier of ['low', 'mid', 'high'] as const) {
    const s = shadows(`?tier=${tier}`);
    const maps = num(s, 'number of shadow maps'), res = num(s, 'shadow map resolution'), dist = num(s, 'maximum shadow map distance');
    const ratio = num(s, 'split point uniform logarithmic ratio'), bias = num(s, 'split point bias');
    const bytes = maps * res * res * 4, oldBytes = OLD[tier].res * OLD[tier].res * 4;
    if (tier === 'low') {
      assert.deepEqual([maps, res, dist], [1, 2048, 512], 'low: one 2048 map over 512 units, as before');
      continue;
    }
    assert.equal(maps, 2, `${tier}: two cascades`);
    assert.equal(ratio, 0.5);
    assert.equal(bias, 0);
    assert.equal(split(dist, 1, maps, ratio, bias), OLD[tier].dist, `${tier}: the near cascade ends where the one map did`);
    assert.equal(dist, 4 * OLD[tier].dist, `${tier}: shadows reach 4x as far`);
    assert.equal(bytes * 2, oldBytes, `${tier}: half the shadow memory (${bytes / 2 ** 20} MiB, was ${oldBytes / 2 ** 20})`);
  }
  const high = shadows('?tier=high');
  assert.ok(num(high, 'maximum shadow map distance') / 70 >= 58, 'high: about 58 m of shadow (70 units a metre)');
  assert.equal(num(high, 'shadow fade start'), 0.45, 'the fade (OT3-1042) covers the far cascade\'s outer part: 26 -> 58 m (shadingpop.test.ts: at least 20 px of ground)');
  assert.ok(num(high, 'shadow fade start') * num(high, 'maximum shadow map distance') > 1024, 'the near cascade is never faded');
  // The QA overrides still win.
  assert.equal(num(shadows('?tier=high&shadowmaps=1'), 'number of shadow maps'), 1);
  assert.equal(num(shadows('?tier=high&shadowres=8192'), 'shadow map resolution'), 8192);
});

test('OT3-1048: the web split is a fixed distance over [0, maximum shadow map distance], in both split sites and mirrored in wg_shadows.hpp', engine, () => {
  const src = read(technique);
  const fn = /static double webCascadeSplit\(double maxDistance, double i, double m, double ratio, double bias, double sceneNear, double sceneFar\)\s*\{([\s\S]*?)\n\}/.exec(src);
  assert.ok(fn, 'webCascadeSplit is defined');
  srcMatch(fn[1]!, /double ci = \(1\.0 - ratio\) \* maxDistance \* i \/ m \+ bias;/);
  srcMatch(fn[1]!, /if \(sceneFar > sceneNear\)\s*ci = std::clamp\(ci, sceneNear, sceneFar\);/);
  const sites = src.match(/#ifdef __EMSCRIPTEN__\s*ci = webCascadeSplit\(maxZFar, i(?: \+ 1)?, m, _splitPointUniformLogRatio, _splitPointDeltaBias, reducedNear, reducedFar\);/g) ?? [];
  assert.equal(sites.length, 2, 'the cascade start and the cascade end both take the fixed split');
  // The split is applied before the crop reads it.
  assert.ok(src.indexOf('cascaseNear = ci;') > src.indexOf('ci = webCascadeSplit(maxZFar, i, m'));
  assert.ok(src.indexOf('cascadeFar = ci;') > src.indexOf('ci = webCascadeSplit(maxZFar, i + 1, m'));
  if (existsSync(wgShadows)) srcMatch(read(wgShadows), /inline double webSplitDistance\([\s\S]*?double ci = \(1\.0 - ratio\) \* maxDistance \* i \/ m \+ bias;/);
  // The draw-up reads the cascades from the engine (drawup.mjs FRAME_STATE shadows:).
  srcMatch(src, /globalThis\.__omwShadowStats = s;/);
});

test('OT3-1048: the receivers blend the cascades over a band, in the engine tree and the copy the web build packs', engine, () => {
  const strip = (s: string): string => s.replace(/^\/\/ Modified by Virtastic[^\n]*\n\/\/ See WASM_ADAPTATIONS[^\n]*\n/, '');
  const [a, b] = fragTrees.map((f) => read(f));
  assert.equal(strip(a!), strip(b!), 'the two shadows_fragment.glsl copies are the same shader');
  const fn = a!.slice(a!.indexOf('float unshadowedLightRatio(float distance)'), a!.indexOf('void applyShadowDebugOverlay()'));
  srcMatch(fn, /const float CASCADE_BLEND = 0\.1;/);
  srcMatch(fn, /vec2 edge2 = min\(shadowXYZ\.xy - vec2\(0\.05, 0\.05\), vec2\(0\.95, 0\.95\) - shadowXYZ\.xy\);/);
  srcMatch(fn, /float weight = clamp\(min\(edge2\.x, edge2\.y\) \/ CASCADE_BLEND, 0\.0, 1\.0\);/);
  srcMatch(fn, /blended \+= remaining \* weight \* lastSample;\s*remaining \*= 1\.0 - weight;/);
  srcMatch(fn, /shadowing = blended \+ remaining \* lastSample;/);
  srcNoMatch(fn, /doneShadows/, 'no hard switch to the first cascade that holds the fragment');
  // One compare per cascade inside the loop body: two in the band, one deep inside cascade 0.
  assert.equal((fn.match(/shadow2DProj\(/g) ?? []).length, 1);
  srcMatch(fn, /if \(remaining > 0\.0\)/);
  if (existsSync(wgShadows)) srcMatch(read(wgShadows), /constexpr double kCascadeBlend = 0\.1;/, 'the host mirror blends over the same band');
});

test('OT3-1048: the WebGPU corpus expands every shadow map count the page writes (a missing hash is a skipped draw)', webgpu, async () => {
  const m = await import(permsPath);
  const counts = new Set(['low', 'mid', 'high'].map((t) => num(shadows(`?tier=${t}`), 'number of shadow maps')));
  const lists = new Set(m.GLOBAL_DEFINE_SETS.map((g: Record<string, string>) => g.shadow_texture_unit_list));
  for (const n of counts) assert.ok(lists.has(m.shadowUnitList(n)), `shadow_texture_unit_list for ${n} maps (${[...lists].join(' | ')})`);
  assert.deepEqual([...lists], ['0', '0,1']);
  for (const g of m.GLOBAL_DEFINE_SETS) {
    // OT3-1199: and in PBR-lite (off and on for every shadow map count).
    // OT3-1110: and the scene dither (0 under the HDR float scene).
    const { shadow_texture_unit_list: _a, pbrLite: _c, sceneDither: _e, ...rest } = g;
    const { shadow_texture_unit_list: _b, pbrLite: _d, sceneDither: _f, ...base } = m.GLOBAL_DEFINES;
    assert.deepEqual(rest, base, 'the sets differ only in the shadow maps, PBR-lite and the scene dither');
  }
});
