// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1185 (FP1): the first-person arms and weapon draw in the front 1% of the depth range on the web
// (objects.vert viewmodelDepth), so a wall the player stands against no longer cuts the blade.
// Checks: the shader line (both shader trees, last in main), the values npcanimation.cpp sets for a
// standard and a reverse-Z buffer put the arms in front of everything the near plane lets through,
// the identity default on every root that draws the objects shader, the setting and the page's
// ?vmdepth switch, and the host expansion the WebGPU bake translates carries the line.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { withPageFns } from './pagecut';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const opts = existsSync(join(ROOT, 'openmw', 'apps')) && existsSync(join(ROOT, 'play', 'index.html')) ? {} : { skip: 'openmw/ and play/ are not part of the server image' };
const TREES = ['openmw/files/shaders/compatibility/objects.vert', 'fsroot/resources/shaders/compatibility/objects.vert'];
const LINE = 'gl_Position.z += viewmodelDepth.y * gl_Position.w - viewmodelDepth.x * gl_Position.z;';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** The body of main() in a vertex shader. */
function mainBody(src: string): string {
  const at = src.indexOf('void main(void)');
  assert.ok(at > 0, 'objects.vert has main');
  return src.slice(src.indexOf('{', at) + 1, src.lastIndexOf('}'));
}

test('OT3-1185: objects.vert (both trees) declares viewmodelDepth and moves z last, after every use of gl_Position', opts, () => {
  for (const p of TREES) {
    const src = read(p);
    srcMatch(src, /^uniform vec2 viewmodelDepth;$/m, p);
    const body = mainBody(src).trimEnd();
    assert.ok(body.endsWith(LINE), `${p}: the depth move is the last statement of main`);
    const before = body.slice(0, body.length - LINE.length);
    assert.equal(before.split('gl_Position.z').length, 1, `${p}: nothing else writes z`);
    // clipToScreen and the shadow coordinates read the unmoved position.
    assert.ok(before.lastIndexOf('clipToScreen(gl_Position)') < before.length);
    assert.ok(before.includes('setupShadowCoords'), p);
  }
});

/** gl_Position.z after the move, for clip z and w. */
const moved = (vm2: [number, number], z: number, w: number) => z + vm2[1] * w - vm2[0] * z;

/** The vector npcanimation.cpp's viewmodelDepthOf returns, read from the source. */
function cppValues(): (enabled: boolean, reverseZ: boolean) => [number, number] {
  const src = read('openmw/apps/openmw/mwrender/npcanimation.cpp');
  const fn = /osg::Vec2f viewmodelDepthOf\(bool enabled, bool reverseZ\)\s*\{([\s\S]*?)\n    \}/.exec(src);
  assert.ok(fn, 'npcanimation.cpp defines viewmodelDepthOf');
  const body = fn[1]!;
  srcMatch(body, /if \(!enabled\)\s*return osg::Vec2f\(0\.f, 0\.f\);/);
  const on = /return osg::Vec2f\(([-0-9.]+)f, reverseZ \? ([-0-9.]+)f : ([-0-9.]+)f\);/.exec(body);
  assert.ok(on, 'the enabled values');
  return (enabled, reverseZ) => (!enabled ? [0, 0] : [Number(on[1]), Number(reverseZ ? on[2] : on[3])]);
}

test('OT3-1185: the arms land in the front 1% of the depth range, standard and reverse-Z, and keep their order', opts, () => {
  const of = cppValues();
  const near = 1, far = 16384;
  // Standard GL: NDC z = (f+n)/(f-n) - 2fn/((f-n) d), w = d; window depth = (ndc + 1) / 2, near at 0.
  const std = (d: number) => ({ z: ((far + near) / (far - near)) * d - (2 * far * near) / (far - near), w: d });
  // Reverse-Z (clip control 0..1, near at 1): z = n (infinite far: OpenMW's reverse projection), w = d.
  const rev = (d: number) => ({ z: near, w: d });
  for (const [name, proj, win, front] of [
    ['standard', std, (z: number, w: number) => (z / w + 1) / 2, (a: number, b: number) => a < b],
    ['reverse-Z', rev, (z: number, w: number) => z / w, (a: number, b: number) => a > b],
  ] as const) {
    const vmz = of(true, name === 'reverse-Z');
    const arms = [5, 20, 29, 60, 93].map((d) => { const p = proj(d); return win(moved(vmz, p.z, p.w), p.w); });
    for (const a of arms) assert.ok(name === 'standard' ? a >= 0 && a <= 0.01 + 1e-9 : a >= 0.99 - 1e-9 && a <= 1, `${name}: arm depth ${a} in the front slice`);
    // A wall 29 units away (the player pressed against it) and anything past the near plane's 1.02.
    for (const d of [1.02, 29, 1000]) {
      const p = proj(d);
      const world = win(p.z, p.w);
      for (const a of arms) assert.ok(front(a, world), `${name}: the arms (${a}) are in front of the world at ${d} (${world})`);
    }
    // Their own order is kept (gauntlet over hand).
    for (let i = 1; i < arms.length; i++) assert.ok(front(arms[i - 1]!, arms[i]!), `${name}: nearer arm part stays in front`);
    // Off: identity.
    const off = of(false, name === 'reverse-Z');
    assert.deepEqual(off, [0, 0]);
    assert.equal(moved(off, 0.3, 7), 0.3);
  }
});

test('OT3-1185: every root that draws the objects shader resets viewmodelDepth to (0, 0); the first-person root sets it on the web', opts, () => {
  srcMatch(read('openmw/apps/openmw/mwrender/renderingmanager.cpp'), /sceneRoot->getOrCreateStateSet\(\)->addUniform\(new osg::Uniform\("viewmodelDepth", osg::Vec2f\(0\.f, 0\.f\)\)\);/);
  srcMatch(read('openmw/apps/openmw/mwrender/characterpreview.cpp'), /addUniform\(new osg::Uniform\("viewmodelDepth", osg::Vec2f\(0\.f, 0\.f\)\)\)/);
  const npc = read('openmw/apps/openmw/mwrender/npcanimation.cpp');
  const bin = npc.slice(npc.indexOf('void NpcAnimation::setRenderBin()'), npc.indexOf('osg::Vec2f viewmodelDepthOf'));
  srcMatch(bin, /#ifdef __EMSCRIPTEN__[\s\S]*addUniform\(new osg::Uniform\("viewmodelDepth",\s*viewmodelDepthOf\(Settings::camera\(\)\.mWebViewmodelDepth, SceneUtil::AutoDepth::isReversed\(\)\)\)\);[\s\S]*#endif/);
  srcMatch(bin, /setRenderBinToInherit\(\);\s*stateset->removeUniform\("viewmodelDepth"\);/, 'leaving first person drops it');
  // A rebuilt first-person root (updateNpcBase) gets it too.
  const base = npc.slice(npc.indexOf('mObjectRoot->setNodeMask(Mask_FirstPerson);'));
  srcMatch(base.slice(0, 900), /viewmodelDepthOf\(Settings::camera\(\)\.mWebViewmodelDepth/);
});

/** The page's settings block, run as the page runs it (webgfxsettings.test.ts runs the same slice). */
function pageCfg(search: string): string {
  const html = read('play', 'index.html');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  const ctx: Record<string, unknown> = { window: {}, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search }, ENV: {}, append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s } };
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  return String(ctx.__out);
}
const section = (cfg: string, name: string) => { const a = cfg.indexOf(`[${name}]\n`); const b = cfg.indexOf('\n[', a + 1); return cfg.slice(a, b < 0 ? undefined : b); };

test('OT3-1185: [Camera] web viewmodel depth defaults on; ?vmdepth=0/1 writes it for the A/B, nothing without it', opts, () => {
  srcMatch(read('openmw/files/settings-default.cfg'), /\[Camera\][\s\S]*?\nweb viewmodel depth = true\n[\s\S]*?\[Cells\]/);
  srcMatch(read('openmw/components/settings/categories/camera.hpp'), /SettingValue<bool> mWebViewmodelDepth\{ mIndex, "Camera", "web viewmodel depth" \};/);
  srcNoMatch(pageCfg('?tier=high'), /web viewmodel depth/);
  srcMatch(section(pageCfg('?tier=high&vmdepth=0'), 'Camera'), /^web viewmodel depth = false$/m);
  srcMatch(section(pageCfg('?tier=high&vmdepth=1'), 'Camera'), /^web viewmodel depth = true$/m);
});

test('OT3-1185: the host expansion of objects.vert (what WebGL2 compiles and the WGSL bake translates) moves z', { ...opts, timeout: 300_000 }, async (t) => {
  const PERMS = join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs');
  if (!existsSync(PERMS)) { t.skip('no permutations.mjs'); return; }
  const m: Any = await import(PERMS);
  try { m.buildExpander(); } catch (e) { t.skip(`no host expander: ${(e as Error).message.split('\n')[0]}`); return; }
  const x = m.expandAll([['objects.vert', m.materialDefines({}), 'objects', []]], undefined, tmpDir('expand-'));
  assert.deepEqual(x.failed, []);
  const src = x.sources[0].source as string;
  srcMatch(src, /^uniform vec2 viewmodelDepth;$/m);
  assert.ok(src.includes(LINE));
});
