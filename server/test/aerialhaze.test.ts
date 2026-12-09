// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1186 (E1; OT3-1119 folded in): the height-aware exponential aerial haze under the web's linear
// land fog. Before it, Clear/Cloudy/Overcast (68% of the game's weather) left 99% of the land with no
// haze until the last quarter of the vista; vanilla hazed every hill past ~2,200 units. The maths is
// openmw/apps/openmw/mwrender/webaerial.hpp (compiled and run here on the host), the shader mirrors it
// in files/shaders/compatibility/fog.glsl, and the page turns it on per tier ([Fog] web aerial haze).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { withPageFns } from './pagecut';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../../', import.meta.url));
const header = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'webaerial.hpp');
const fogGlsl = join(root, 'openmw', 'files', 'shaders', 'compatibility', 'fog.glsl');
const fogGlslFs = join(root, 'fsroot', 'resources', 'shaders', 'compatibility', 'fog.glsl');
const indexPath = join(root, 'play', 'index.html');
const engine = existsSync(fogGlsl) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const read = (p: string): string => readFileSync(p, 'utf8');

// [weather, dlFactor, dlOffset, fogDepthRatio, H, eyeZ, surfaceZ, dist] -> fog value from fogLinear 0.
function hostHaze(cases: number[][]): number[] {
  const dir = mkdtempSync(join(tmpdir(), 'aerial-'));
  try {
    const src = join(dir, 'a.cpp');
    writeFileSync(src, `#include "${header}"\n#include <cstdio>\nint main(){float f,o,r,h,zc,zp,d,lin;` +
      `while(std::scanf("%f %f %f %f %f %f %f %f",&f,&o,&r,&h,&zc,&zp,&d,&lin)==8){` +
      `auto p=MWRender::WebAerial::params(f,o,24576.f,r,h);std::printf("%.6f\\n",MWRender::WebAerial::haze(lin,d,zc,zp,p));}}\n`);
    const exe = join(dir, 'a');
    const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-O1', '-Wall', '-Werror', '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `webaerial.hpp compiles: ${cc.stderr}`);
    const r = spawnSync(exe, [], { input: cases.map((c) => c.join(' ')).join('\n') + '\n', encoding: 'utf8' });
    assert.equal(r.status, 0);
    return r.stdout.trim().split('\n').map(Number);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const hasCxx = spawnSync(process.env['CXX'] || 'c++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = existsSync(fogGlsl) && hasCxx ? {} : { skip: 'openmw/ is not part of the server image, or no host compiler' };

test('OT3-1186: Clear hazes the far land like vanilla (0 within 1024, ~3/10/22/32% at 2/4/8/12k), the old fog gave 0', host, () => {
  assert.ok(existsSync(header), 'webaerial.hpp exists');
  const at = (d: number): number[] => [1, 0, 1, 1800, 1300, 1300, d, 0];
  const [h1, h2, h4, h8, h12] = hostHaze([at(1000), at(2048), at(4096), at(8192), at(12288)]);
  assert.equal(h1, 0, 'the near scene is untouched');
  assert.ok(Math.abs(h2! - 0.034) < 0.005, `2048: ${h2}`);
  assert.ok(Math.abs(h4! - 0.097) < 0.005, `4096: ${h4}`);
  assert.ok(Math.abs(h8! - 0.218) < 0.005, `8192: ${h8}`);
  assert.ok(Math.abs(h12! - 0.320) < 0.005, `12288: ${h12}`);
  // the linear fog still caps it: fully fogged stays fully fogged
  assert.equal(hostHaze([[1, 0, 1, 1800, 1300, 1300, 12288, 1]])[0], 1);
});

test('OT3-1186: height (valleys from a hill, Foggy mist low), the night fog depth, interiors off', host, () => {
  const [valley, level, fogHill, clearHill, fogDay, fogNight, zero] = hostHaze([
    [1, 0, 1, 1800, 3000, 300, 6000, 0], // eye on a hill over a valley (the ticket's 14%)
    [1, 0, 1, 1800, 3000, 3000, 6000, 0], // the same distance at the eye's height
    [0.2, 0.3, 1, 700, 1300, 3800, 3000, 0], // Foggy, a hill 2500 above the eye
    [0.2, 0.3, 1, 1800, 1300, 3800, 3000, 0], // the same with Clear's scale height
    [0.2, 0.3, 1, 700, 1300, 1300, 2000, 0],
    [0.2, 0.3, 1.9, 700, 1300, 1300, 2000, 0], // Foggy night: Land_Fog_Night_Depth 1.9
    [1, 0, 1, 0, 1300, 1300, 8000, 0], // height 0 = off
  ]);
  assert.ok(Math.abs(valley! - 0.143) < 0.01, `valley ${valley}`);
  assert.ok(valley! > level!, 'the valley below is hazier than the land at the eye height');
  assert.ok(fogHill! < clearHill!, 'Foggy keeps its mist low: the hill above it is clearer');
  assert.ok(fogNight! > fogDay! * 1.5, `Foggy nights are thicker: ${fogDay} -> ${fogNight}`);
  assert.equal(zero, 0);
});

test('OT3-1186: fog.glsl mirrors webaerial.hpp, every lit surface passes its height, both shader trees agree', engine, () => {
  const g = read(fogGlsl);
  assert.equal(read(fogGlslFs), g, 'fsroot copy is the same file');
  srcMatch(g, /uniform vec4 aerialHaze;/);
  srcMatch(g, /if \(aerialHaze\.x <= 0\.0\)\s*return fogValue;/, 'off = the old fog exactly, and nearly free');
  srcMatch(g, /exp\(-\(zc - 1300\.0\) \/ h\) \* shape, 3\.0\)/);
  srcMatch(g, /fogValue = aerialHazeFog\(fogValue, dist, worldZ\);/);
  const h = read(header);
  srcMatch(h, /kMedianLand = 1300\.f/);
  srcMatch(h, /kRhoMax = 3\.f/);
  for (const tree of [join(root, 'openmw', 'files', 'shaders'), join(root, 'fsroot', 'resources', 'shaders')]) {
    for (const f of ['terrain.frag', 'terrain_layers.frag', 'groundcover.frag', 'bs/default.frag', 'bs/nolighting.frag'])
      srcMatch(read(join(tree, 'compatibility', f)), /applyFogAtDistView\(gl_FragData\[0\], euclideanDepth, linearDepth, far, passViewPos\)/, f);
    srcMatch(read(join(tree, 'compatibility', 'water.frag')), /applyFogAtDistZ\(gl_FragData\[0\], radialDepth, linearDepth, far, 0\.0\)/);
    // the fragment stages never declared the view matrix inverse themselves (a second declaration would not compile)
    for (const f of ['objects.frag', 'terrain.frag', 'water.frag', 'groundcover.frag'])
      srcNoMatch(read(join(tree, 'compatibility', f)), /uniform mat4 osg_ViewMatrixInverse/, f);
  }
});

test('OT3-1186: the engine wires it -- interiors and underwater off, weather passes the night ratio and H', engine, () => {
  const mw = join(root, 'openmw', 'apps', 'openmw');
  const fm = read(join(mw, 'mwrender', 'fogmanager.cpp'));
  srcMatch(fm, /mExterior = false;\s*mAerialHaze = osg::Vec4f\(\);/, 'the interior configure clears it');
  srcMatch(fm, /mWebAerialHaze/);
  const rm = read(join(mw, 'mwrender', 'renderingmanager.cpp'));
  srcMatch(rm, /new osg::Uniform\("aerialHaze"/);
  srcMatch(rm, /mFog->getAerialHaze\(isUnderwater\)/);
  srcMatch(rm, /!world->isCellExterior\(\)\)\s*height = 0\.f;/, 'quasi-exteriors (Mournhold) get none');
  const w = read(join(mw, 'mwworld', 'weather.cpp'));
  srcMatch(w, /mRendering\.configureAerialHaze\(mResult\.mFogDepthRatio, mResult\.mAerialHeight\)/);
  srcMatch(w, /mResult\.mFogDepthRatio = lerp\(current\.mFogDepthRatio, other\.mFogDepthRatio, factor\)/);
  srcMatch(read(join(root, 'openmw', 'files', 'settings-default.cfg')), /\nweb aerial haze = false\n/);
  srcMatch(read(join(root, 'openmw', 'components', 'settings', 'categories', 'fog.hpp')), /"Fog", "web aerial haze"/);
});

/** The page's settings block, run as the page runs it (webgfxsettings.test.ts). */
function fogSettings(search: string): Map<string, string> {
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
  for (const line of String(ctx.__out).split('\n')) {
    const m = /^\[(.+)\]$/.exec(line.trim());
    if (m) { sec = m[1]!; continue; }
    const eq = line.indexOf('=');
    if (sec === 'Fog' && eq > 0) out.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return out;
}

test('OT3-1186: on by default on mid and high, off on low (VOLFOG_TIER_DEFAULTS, maintainer 2026-12-09), ?volfog=0|1 overrides', page, () => {
  // Maintainer 2026-12-09: on by default (TIER: low off, mid and high on).
  assert.equal(fogSettings('?tier=low').get('web aerial haze'), 'false');
  for (const t of ['mid', 'high']) assert.equal(fogSettings(`?tier=${t}`).get('web aerial haze'), 'true');
  const html = read(indexPath);
  srcMatch(html, /var VOLFOG_TIER_DEFAULTS = true;/);
  srcMatch(html, /__volfog = __volfog \? __volfog === '1' : VOLFOG_TIER_DEFAULTS && TIER\.volfog;/);
  assert.equal(fogSettings('?tier=mid&volfog=1').get('web aerial haze'), 'true');
  assert.equal(fogSettings('?tier=high&volfog=0').get('web aerial haze'), 'false');
  assert.equal(fogSettings('?tier=low&volfog=1').get('web aerial haze'), 'true');
  assert.equal(fogSettings('?tier=high&modernfog=0').has('web aerial haze'), false, 'no distant fog, no haze');
});
