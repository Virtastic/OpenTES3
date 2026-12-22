// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1105: the draw-up's attribution counters, window.__omwLightStats (lightmanager.cpp) and
// window.__omwShadowStats (mwshadowtechnique.cpp). They exist for the TEST bakes the harness runs
// (drawup.mjs FRAME_STATE, lampwalk.mjs) and must never reach a player: every counter and every
// EM_ASM that publishes them sits under `#if defined(__EMSCRIPTEN__) && defined(OMW_TEST_HOOKS)`
// (configure-openmw.sh passes -DOMW_TEST_HOOKS only for TEST_HOOKS=1), and the release check
// (deploy/lib/verify-images.sh) refuses an openmw.js that still names them.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const ROOT = join(import.meta.dirname, '..', '..');
const SU = join(ROOT, 'openmw', 'components', 'sceneutil');
const lm = join(SU, 'lightmanager.cpp');
const sh = join(SU, 'mwshadowtechnique.cpp');
const rm = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
const verify = join(ROOT, 'deploy', 'lib', 'verify-images.sh');
const engine = existsSync(lm) && existsSync(sh) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string): string => readFileSync(p, 'utf8');
const GUARD = '#if defined(__EMSCRIPTEN__) && defined(OMW_TEST_HOOKS)';

/** The preprocessor condition stack at each offset: true where `offset` is inside a GUARD block. */
function guarded(src: string, offset: number): boolean {
  const stack: string[] = [];
  const re = /^[ \t]*#\s*(if|ifdef|ifndef|else|elif|endif)\b(.*)$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) && m.index < offset) {
    const [line, kw] = [m[0].trim(), m[1]];
    if (kw === 'if' || kw === 'ifdef' || kw === 'ifndef') stack.push(line);
    else if (kw === 'endif') stack.pop();
    else stack[stack.length - 1] = `#else of ${stack[stack.length - 1]}`;
  }
  // Inside the guard itself, or an #ifdef OMW_TEST_HOOKS nested in an __EMSCRIPTEN__ block.
  if (stack.includes(GUARD)) return true;
  return stack.includes('#ifdef __EMSCRIPTEN__') && stack.includes('#ifdef OMW_TEST_HOOKS');
}

function allGuarded(src: string, needle: RegExp, what: string): number {
  let n = 0;
  for (const m of src.matchAll(needle)) {
    n += 1;
    assert.ok(guarded(src, m.index!), `${what} at offset ${m.index} is outside ${GUARD}`);
  }
  return n;
}

test('the guard reader: a site inside the guard, inside its #else, and after its #endif', () => {
  const src = `a\n${GUARD}\nX\n#else\nY\n#endif\nZ\n#ifdef __EMSCRIPTEN__\n#ifdef OMW_TEST_HOOKS\nW\n#endif\n#endif\n`;
  assert.equal(guarded(src, src.indexOf('X')), true);
  assert.equal(guarded(src, src.indexOf('Y')), false);
  assert.equal(guarded(src, src.indexOf('Z')), false);
  assert.equal(guarded(src, src.indexOf('W')), true);
});

test('OT3-1105: __omwLightStats is TEST-only and carries lit drawables and the distinct StateSets', engine, () => {
  const src = read(lm);
  assert.ok(allGuarded(src, /sWebLightStats/g, 'sWebLightStats') >= 10, 'the counters are found');
  assert.equal(allGuarded(src, /globalThis\.__omwLightStats/g, 'the __omwLightStats EM_ASM'), 1);
  for (const f of ['lists', 'lit', 'overflow', 'changed', 'repicks', 'maxCand', 'maxLights', 'stateSets', 'frame'])
    srcMatch(src, new RegExp(`s\\.${f} = \\$\\d+;`), `__omwLightStats.${f}`);
  // The StateSet count is read before update() clears the cache for the next frame.
  const upd = src.slice(src.indexOf('void LightManager::update(size_t frameNum)'));
  assert.ok(upd.indexOf('mLightListStateSetCache.size()') > 0);
  assert.ok(upd.indexOf('mLightListStateSetCache.size()') < upd.indexOf('mLightListStateSetCache.clear();'));
  // A lit drawable is a pick that kept at least one light.
  srcMatch(src, /if \(!mLightList\.empty\(\)\)\s*sWebLightStats\.mLit \+= 1;/);
});

test('OT3-1105: __omwShadowStats is TEST-only and carries the light direction, elevation, texel size, fade and the night light', engine, () => {
  const src = read(sh);
  assert.equal(allGuarded(src, /globalThis\.__omwShadowStats/g, 'the __omwShadowStats EM_ASM'), 1);
  allGuarded(src, /\bwebFirstSplit\b/g, 'webFirstSplit');
  allGuarded(src, /_webBaseHalf = half|_webCropHalf = half/g, 'the base/crop half record');
  allGuarded(src, /sWebShadowNight/g, 'sWebShadowNight');
  for (const f of ['cascades', 'split', 'near', 'far', 'maxDistance', 'frame', 'light', 'dx', 'dy', 'dz', 'elev', 'width', 'texel',
    'width0', 'texel0', 'fadeStart', 'fadeEnd', 'night'])
    srcMatch(src, new RegExp(`s\\.${f} = [^;]*\\$\\d+`), `__omwShadowStats.${f}`);
  // EM_ASM splits on top-level commas: the publishing block has none outside parentheses.
  const block = /EM_ASM\(\s*\{([\s\S]*?globalThis\.__omwShadowStats = s;[\s\S]*?)\},/.exec(src)![1]!;
  let depth = 0;
  for (const ch of block) {
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth -= 1;
    else if (ch === ',' && depth === 0) assert.fail('a top-level comma inside the __omwShadowStats EM_ASM block');
  }
  // Elevation: degrees above the horizon of a direction pointing from the light into the scene.
  srcMatch(src, /std::atan2\(-webLightDir\.z\(\), horiz\)/);
  // The night flag comes from RenderingManager::setNight (WeatherManager's isNight).
  const r = read(rm);
  const body = r.slice(r.indexOf('void RenderingManager::setNight(bool isNight)'));
  assert.ok(guarded(r, r.indexOf('SceneUtil::setWebShadowNight(isNight)')), 'setWebShadowNight is called in TEST builds only');
  assert.ok(body.indexOf('mNight = isNight;') < body.indexOf('SceneUtil::setWebShadowNight(isNight)'));
});

test('OT3-1105: the release check refuses an openmw.js that still names the counters', { skip: !existsSync(verify) && 'deploy/ absent' }, () => {
  const v = read(verify);
  const line = v.split('\n').find((l) => l.includes('__omwLightStats'));
  assert.ok(line, 'verify-images.sh checks the counters');
  const cmd = /if (grep -q "[^"]+" "\$d\/openmw\.js")/.exec(line!)![1]!;
  // Run the check's grep on a release-like and a TEST-like openmw.js.
  const d = mkdtempSync(join(tmpdir(), 'drawstats-'));
  try {
    const run = (body: string): boolean => {
      writeFileSync(join(d, 'openmw.js'), body);
      try { execFileSync('sh', ['-c', `d=${d}; ${cmd}`]); return true; } catch { return false; }
    };
    assert.equal(run('var ASM_CONSTS = { 1: () => { globalThis.__omwFontMs = 1 } };'), false, 'a release engine passes');
    assert.equal(run('var ASM_CONSTS = { 1: ($0) => { var s = {}; s.lists = $0; globalThis.__omwLightStats = s; } };'), true);
    assert.equal(run('var ASM_CONSTS = { 2: ($0) => { var s = {}; globalThis.__omwShadowStats = s; } };'), true);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// 2026-12-01: an EM_ASM block that read $16 and $17 compiled fine and threw "ReferenceError: $16 is
// not defined" on every frame of every TEST engine (release 7b's whole proof run failed to join):
// emscripten's EM_ASM passes at most 16 arguments, $0..$15. No engine source may read past $15.
test('no EM_ASM block in the engine reads an argument past $15', engine, () => {
  const bad: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(cpp|hpp|h)$/.test(e.name)) {
        for (const m of read(p).matchAll(/EM_ASM[A-Z_]*\s*\(([\s\S]*?)\);/g)) {
          const code = m[1]!.replace(/\/\/[^\n]*/g, '');
          for (const a of code.matchAll(/\$(\d+)/g)) if (Number(a[1]) > 15) bad.push(`${p.slice(ROOT.length + 1)}: $${a[1]}`);
        }
      }
    }
  };
  for (const d of ['apps', 'components']) walk(join(ROOT, 'openmw', d));
  assert.deepEqual(bad, []);
});
