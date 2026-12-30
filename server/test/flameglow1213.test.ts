// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1213, OT3-1262 (?flameglow=1): flames and spells brighter than white, and more orange for it, not whiter. objects.frag's glowPaint
// and adjustments.omwfx's display curve run here on the host, as they stand in the files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { glslCut, hasGpp, runGlsl } from './glslhost';
// @ts-expect-error -- a plain JS tool
import { openArchives, parseNif } from '../tools/mesh-cost.mjs';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');
const TREES = [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']];
const engine = { skip: existsSync(join(ROOT, 'openmw', 'files', 'shaders')) ? false as const : 'openmw/ is not part of the server image' };
const host = { skip: engine.skip || (hasGpp ? false as const : 'no host g++') };
const BSA = ['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((f) => join(process.env['OMW_MWDATA'] ?? join(ROOT, 'play', 'mwdata'), f));
const retail = { skip: BSA.every((f) => existsSync(f)) ? false as const : 'no retail data' };
const cut = (t: string[]): string => glslCut(read(...t, 'compatibility', 'objects.frag'), 'vec3 glowPaint(', 'glowPaint');
const v3 = (c: number[]): string => `vec3(${c.map((n) => `${n.toFixed(6)}f`).join(',')})`;
type Drawn = { paint: number[]; cap: number; over: number };

/** What glowPaint makes of a sprite's colour, `over` such sprites added up and sent through the curve: [sprite, screen 0..255] each. */
function draw(cases: Drawn[], added = true): number[][][] {
  const curve = glslCut(read('openmw', 'files', 'data', 'shaders', 'adjustments.omwfx'), 'vec3 adjFilmic(', 'adjFilmic')
    .replace(/pow\(max\(rgb \* adjLightExposure\(\), vec3\(0\.0\)\), vec3\(2\.2\)\)/, 'pow3(max(rgb, vec3(0.0)), 2.2)').replace(/pow\(x, vec3\(1\.0 \/ 2\.2\)\)/, 'pow3(x, 1.0 / 2.2)');
  assert.ok((curve.match(/pow3/g) ?? []).length === 2, 'the curve has changed: this test reads it');
  const src = `${added ? '#define ADDITIVE_BLENDING\n' : ''}float webDayCap = 0.0; float uFilmic = 2.0;\nvec3 pow3(vec3 a, float b) { return vec3(pow(a.x, b), pow(a.y, b), pow(a.z, b)); }\n${cut(TREES[0]!)}\n${curve}`;
  return runGlsl(src.replace(/\.([rgb])\b/g, (_, c: string) => `.${{ r: 'x', g: 'y', b: 'z' }[c]}`), cases.map((c) => `{ webDayCap = ${c.cap.toFixed(2)}f; vec3 p = glowPaint(${v3(c.paint)}); vec3 s = adjFilmic(p * ${c.over.toFixed(3)}f);
    float top = max(max(s.x, s.y), max(s.z, 0.0001f)), lift = pow(top, 1.0f / 1.2f) / top * 255.0f; printf("%.9g %.9g %.9g %.9g %.9g %.9g\\n", p.x, p.y, p.z, s.x * lift, s.y * lift, s.z * lift); }`).join('\n'))
    .map((l) => l.split(' ').map(Number)).map((n) => [n.slice(0, 3), n.slice(3)]);
}
// Colours of the original's own sprites: the heart and the rim of a torch's and a campfire's (tx_firealpha10), a candle's (tx_firealpha01), a fireball's.
const TORCH = [0.93, 0.62, 0.42], RIM = [0.4, 0.235, 0.149], CANDLE = [1, 0.882, 0.467], BOLT = [0.863, 0.26, 0.004];
const strength = (c: number[]): number => 1 - c[2]! / c[0]!;

// The most that lies on one another in a torch is 1.66 of its heart's colour (its file's numbers, three moments; a campfire 1.1).
test('OT3-1213: a torch and a campfire: brighter, and at every depth of sprites more orange than now; more light alone would be paler', host, () => {
  for (const paint of [TORCH, RIM]) for (const over of [0.5, 1, 1.3, 1.6, 1.8]) {
    const [[, now], [, glow], [, pale]] = draw([{ paint, cap: 0, over }, { paint, cap: 4.3, over }, { paint: paint.map((c) => c * 2.5), cap: 0, over }]) as [number[][], number[][], number[][]];
    assert.ok(glow![0]! >= now![0]! && strength(glow!) > strength(now!) + 0.03, `${paint} x${over}: ${now!.map(Math.round)} -> ${glow!.map(Math.round)}`);
    if (over >= 1.6) assert.ok(strength(pale!) < strength(now!), `the ticket's 2.5 times by itself: ${pale!.map(Math.round)}`);
  }
});

test('OT3-1213: a candle, nine sprites on one another: no whiter than now, only yellower at its rim', host, () => {
  for (const over of [0.5, 1, 2, 4.6]) {
    const [[, now], [, glow]] = draw([{ paint: CANDLE, cap: 0, over }, { paint: CANDLE, cap: 4, over }]) as [number[][], number[][]];
    assert.ok(Math.abs(glow![0]! - now![0]!) < 1 && glow![2]! < now![2]!, `x${over}: ${now!.map(Math.round)} -> ${glow!.map(Math.round)}`);
  }
});

test('OT3-1262: a fireball: yellow heart, orange rim; what a spell lays over the picture (smoke, a shield) stays as painted', host, () => {
  const [[, rim], [, heart]] = draw([{ paint: BOLT, cap: 3, over: 1 }, { paint: BOLT, cap: 3, over: 6 }]) as [number[][], number[][]];
  assert.ok(rim![1]! < 90 && heart![1]! > 120 && heart![2]! < 60, `${rim!.map(Math.round)} and ${heart!.map(Math.round)}`);
  const smoke = [0.6, 0.62, 0.5];
  assert.deepEqual(draw([{ paint: smoke, cap: 3, over: 1 }], false)[0]![0]!.map(Math.fround), smoke.map(Math.fround));
  assert.ok(draw([{ paint: [0.8, 0.2, 0.2], cap: 4.3, over: 1 }], false)[0]![0]![0]! > 1, 'the red candle is laid over, and is a flame');
});

test('OT3-1213: off, on low and on everything that is no flame: the same to the last bit; grey stays grey', host, () => {
  for (const added of [true, false]) for (const cap of [0, 1, 1.25, 2])
    assert.deepEqual(draw([{ paint: TORCH, cap, over: 1 }], added)[0]![0]!.map(Math.fround), TORCH.map(Math.fround), `${cap}`);
  const [r, g, b] = draw([{ paint: [0.5, 0.5, 0.5], cap: 4.3, over: 1 }])[0]![0]! as [number, number, number];
  assert.ok(Math.abs(r - 0.65) < 1e-5 && r === g && g === b);
  assert.deepEqual(draw([{ paint: [0, 0, 0], cap: 4.3, over: 1 }])[0]![0], [0, 0, 0], 'black is no division by nought');
});

test('OT3-1213: a flame lit by its lamp keeps the light it has now indoors; everything else is rolled off as before', host, () => {
  const lit = (t: string[], cap: number, lamp: number, base: number): number[] => {
    const src = read(...t, 'lib', 'light', 'clamp.glsl');
    return runGlsl(`float webDayCap = 0.0;\n${glslCut(src, 'vec3 dayCapPoint(', 'dayCapPoint')}`, `webDayCap = ${cap.toFixed(2)}f; vec3 a = dayCapPoint(vec3(${lamp.toFixed(3)}f), vec3(${base.toFixed(3)}f)); printf("%.9g %.9g %.9g\\n", a.x, a.y, a.z);`)[0]!.split(' ').map(Number);
  };
  for (const t of TREES) for (const [lamp, base] of [[0.5, 0.3], [2, 0.3], [0.5, 1.2]] as const) {
    const now = lit(t, 0, lamp, base);
    for (const cap of [4, 4.3]) assert.deepEqual(lit(t, cap, lamp, base), now, `${t[0]} ${cap}: lamp ${lamp} on ${base}`);
    assert.deepEqual(lit(t, 3, lamp, base), lit(t, 2, lamp, base), 'a spell effect: as OT3-2749 has it');
    assert.ok(lit(t, 1, lamp, base)[0]! < now[0]! - 0.05, 'outdoors by day a wall is still rolled off');
  }
});

test('OT3-1213: the loader asks for the texture a flame is drawn with: its own, else the nearest above it', host, () => {
  const loader = read('openmw', 'components', 'nifosg', 'nifloader.cpp'), at = loader.indexOf('texturing = nearestTexture(nifNode, parent);');
  assert.ok(at > 0 && loader.indexOf('SceneUtil::glowFlame(', at) - at < 900, 'and gives the glow by it');
  const from = loader.indexOf('const Nif::NiTexturingProperty* nearestTexture('), body = loader.slice(from, loader.indexOf('\n    }\n', from) + 6);
  assert.ok(from > 0 && body.length < 900);
  const dir = mkdtempSync(join(tmpdir(), 'flametex-'));
  try {
    writeFileSync(join(dir, 't.cpp'), `#include <cstdio>\n#include <vector>\nnamespace Nif {
      enum { RC_NiTexturingProperty, RC_NiAlphaProperty }; struct NiProperty { int mRecordType; }; struct NiTexturingProperty : NiProperty { int mId; };
      struct Ptr { const NiProperty* p; bool empty() const { return !p; } const NiProperty* operator->() const { return p; } const NiProperty* getPtr() const { return p; } };
      struct NiAVObject { std::vector<Ptr> mProperties; }; struct NiNode : NiAVObject {}; struct Parent { const NiNode& mNiNode; const Parent* mParent; }; }
      ${body}
      int main() { using namespace Nif; NiTexturingProperty fire, smoke; fire.mRecordType = smoke.mRecordType = RC_NiTexturingProperty; fire.mId = 1; smoke.mId = 2; NiProperty alpha{ RC_NiAlphaProperty };
        NiNode root, mid; root.mProperties = { { &alpha }, { &fire } }; mid.mProperties = { { nullptr }, { &alpha } }; const Parent top{ root, nullptr }, below{ mid, &top };
        NiAVObject bare, own; own.mProperties = { { &smoke }, { &alpha } };
        const auto id = [](const NiTexturingProperty* t) { return t ? t->mId : 0; };
        std::printf("%d %d %d %d", id(nearestTexture(&bare, &below)), id(nearestTexture(&own, &below)), id(nearestTexture(&bare, nullptr)), id(nearestTexture(&own, nullptr))); }\n`);
    execFileSync('g++', ['-std=c++17', join(dir, 't.cpp'), '-o', join(dir, 't')]);
    assert.equal(execFileSync(join(dir, 't'), { encoding: 'utf8' }), '1 2 0 2', 'fire from above; smoke under fire stays smoke; none is none');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-1213: in the player\'s own files every flame has its fire texture where the loader looks for it: 214 particle systems', retail, () => {
  const vfs = openArchives(BSA), found: Record<string, number> = {};
  let systems = 0;
  try {
    for (const name of vfs.files.keys()) {
      if (!name.endsWith('.nif')) continue;
      const nif = parseNif(vfs.read(name)), at = (i: number): Any => nif.blocks[i];
      const walk = (o: Any, above: string): void => {
        const tex = (o?.props ?? []).map(at).filter((p: Any) => p?.type === 'NiTexturingProperty').pop();
        const file = tex ? at(tex.slots.find((s: Any) => s.slot === 0)?.src)?.file ?? '' : above;
        if (o?.kind === 'node') o.children.forEach((c: number) => walk(at(c), file));
        else if (o?.particles) {
          systems++;
          const kind = /^(tx_firealpha|tx_firespark|tx_lavaspark|tx_bm_karstaag_fire|vfx_firealpha)/.exec(file.toLowerCase().split(/[\\/]/).pop()!)?.[1];
          if (kind) found[kind] = (found[kind] ?? 0) + 1;
        }
      };
      nif.roots.forEach((r: number) => walk(at(r), ''));
    }
  } finally { vfs.close(); }
  assert.equal(systems, 678);
  assert.deepEqual(found, { tx_firealpha: 175, tx_firespark: 17, tx_lavaspark: 7, tx_bm_karstaag_fire: 2, vfx_firealpha: 13 });
});

test('OT3-1213: which pictures are fire, and how much a flame gets', host, () => {
  const names: [string, boolean][] = [['textures\\tx_firealpha01.dds', true], ['tx_FireAlpha10.tga', true], ['Textures/tx_firespark00.tga', true], ['tx_lavaspark.tga', true], ['tx_bm_karstaag_firealpha.dds', true],
    ['vfx_firealpha00A.tga', true], ['tx_fireash00.tga', false], ['tx_smokealpha00.tga', false], ['tx_alpha_steam00.tga', false], ['tx_ash_firepit_01.tga', false], ['tx_atronachfire_face.tga', false], ['tx_fire', false], ['', false], ['tx_firealpha/tx_smokealpha00.tga', false]];
  const dir = mkdtempSync(join(tmpdir(), 'flameglow-'));
  try {
    writeFileSync(join(dir, 't.cpp'), `#include "${join(ROOT, 'openmw', 'components', 'sceneutil', 'webclamps.hpp')}"\n#include <cstdio>\nusing namespace SceneUtil::WebClamps;\nint main() {
      for (const char* n : { ${names.map(([n]) => JSON.stringify(n)).join(', ')} }) std::printf("%d ", isFlame(n));
      std::printf("%g %g %g %g %g ", flameGlow(true, 2.5f), flameGlow(true, 6.f), flameGlow(true, 37.5f), flameGlow(false, 2.5f), sSpellGlow); }\n`);
    execFileSync('g++', ['-std=c++17', '-Wall', '-Wextra', '-Werror', join(dir, 't.cpp'), '-o', join(dir, 't')]);
    const got = execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split(' ').map(Number);
    names.forEach(([n, want], i) => assert.equal(!!got[i], want, n));
    assert.deepEqual(got.slice(names.length), [4, 4.3, 4.3, 4.3, 3], 'a candle that is added up: no more light; a torch, a campfire and a red candle: a third more');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-1213: both trees draw it on the lit colour before the fog; the engine switches it on under a display curve alone, before any model is loaded', engine, () => {
  assert.equal(cut(TREES[0]!), cut(TREES[1]!));
  for (const t of TREES) {
    const f = read(...t, 'compatibility', 'objects.frag');
    srcMatch(f, /gl_FragData\[0\]\.xyz \* lighting \+ specular;\n    gl_FragData\[0\]\.xyz = glowPaint\(gl_FragData\[0\]\.xyz\);/);
    assert.ok(f.indexOf('= glowPaint(') < f.indexOf('applyFogAtPos(gl_FragData[0]'));
    srcMatch(f, /uniform float specStrength;\n#endif\n#include "lib\/light\/clamp\.glsl"\n/, 'webDayCap is there for a flame too, which is lit per vertex');
  }
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb flame glow = false\n/);
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  srcMatch(rm, /SceneUtil::setFlameGlow\(Settings::shaders\(\)\.mWebFlameGlow && Settings::shaders\(\)\.mWebParticleClamp\s*&& WebScene::filmic\(Settings::postProcessing\(\)\.mWebFilmic, WebScene::floatSceneActive\(\)\)\);/);
  const loader = read('openmw', 'components', 'nifosg', 'nifloader.cpp');
  srcMatch(loader, /WebClamps::isFlame\(texturing->mTextures\[0\]\.mSourceTexture->mFile\)\)\s*\{/);
  assert.ok(loader.indexOf('SceneUtil::glowFlame(') > loader.indexOf('applyDrawableProperties(parentNode, drawableProps, composite, true, animflags);'), 'after the blending is known');
});
