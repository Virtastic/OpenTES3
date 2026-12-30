// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1266, ?steamfade=1: steam, mist and smoke thin out close to the eye. The loader's rule (nifosg/nifloader.cpp steamEyeFade) runs here
// as it is, on stand-ins; the fade itself is OT3-2838's (fulldust2838.test.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasGpp } from './glslhost';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), LOADER = join(ROOT, 'openmw', 'components', 'nifosg', 'nifloader.cpp');
const opts = existsSync(LOADER) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = existsSync(LOADER) && hasGpp ? {} : { skip: 'openmw/ or g++ is absent' };

const STANDINS = String.raw`
#include <algorithm>
#include <cstdio>
#include <string>
namespace osg {
  struct StateAttribute { enum { BLENDFUNC = 1 }; };
  struct BlendFunc { enum { ONE = 1, ONE_MINUS_SRC_ALPHA = 0x0303 }; int to; int getDestination() const { return to; } };
  struct StateSet { const BlendFunc* blend; const BlendFunc* getAttribute(int) const { return blend; } };
}
struct Shaders { bool mWebSteamFade = true; } shaderSettings;
namespace Settings { Shaders& shaders() { return shaderSettings; } }
struct Name { std::string name; const std::string& value() const { return name; } };
struct Loader { Name mFilename;
`;

test('what thins out before the eye, and from how far', host, () => {
  const src = readFileSync(LOADER, 'utf8'), at = src.indexOf('float steamEyeFade('), end = src.indexOf('\n        }\n', at);
  assert.ok(at > 0 && end > at, 'the rule is there');
  const dir = tmpDir('omw-steamfade-'), cpp = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(cpp, `${STANDINS}${src.slice(at, end)}\n}\n};\nint main() {
    const osg::BlendFunc over{ osg::BlendFunc::ONE_MINUS_SRC_ALPHA }, added{ osg::BlendFunc::ONE };
    const osg::StateSet steam{ &over }, flame{ &added }, none{ nullptr };
    const Loader x{ { "meshes/x/ex_volcano_steam.nif" } }, spell{ { "meshes/e/magic_hit_poison.nif" } };
    std::printf("%g %g %g %g %g", x.steamEyeFade(&steam, 75), x.steamEyeFade(&steam, 38), x.steamEyeFade(&steam, 1750), x.steamEyeFade(&steam, 30), x.steamEyeFade(&steam, 10));
    std::printf(" | %g %g %g %g", x.steamEyeFade(&flame, 75), x.steamEyeFade(&none, 75), x.steamEyeFade(nullptr, 75), spell.steamEyeFade(&steam, 75));
    shaderSettings.mWebSteamFade = false; std::printf(" | %g", x.steamEyeFade(&steam, 75)); }`);
  execFileSync(process.env['CXX'] || 'g++', ['-std=c++20', '-o', exe, cpp]);
  assert.equal(execFileSync(exe, { encoding: 'utf8' }), '112.5 57 300 45 0 | 0 0 0 0 | 0',
    'fumarole, lava vent, the largest, the least, a spark | a flame, no blend, no state, a spell | switched off');
});

test('the fade goes by the distance alone, so far steam stays as it was, and it is off as shipped', opts, () => {
  const src = readFileSync(LOADER, 'utf8');
  srcMatch(src, /const float eyeFade = steamEyeFade\(parentNode->getStateSet\(\), size\);[\s\S]{0,400}?\.mFalloff = eyeFade > 0\.f,\s*\.mByAngle = eyeFade <= 0\.f,/);
  assert.ok(src.indexOf('applyDrawableProperties(parentNode, drawableProps, composite, true, animflags);') < src.indexOf('steamEyeFade(parentNode->getStateSet()'), 'the blending is known by then');
  srcMatch(readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /\nweb steam fade = false\n/);
});
