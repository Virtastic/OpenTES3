// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 829: the black after a door or a journey lifted while parts of the new place were still
// left out of the picture (their WebGPU pipeline compiling). The rule is mwgui/fadehold.hpp,
// compiled for the host and run here; the wiring is checked by text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../../', import.meta.url));
const gui = join(root, 'openmw', 'apps', 'openmw', 'mwgui');
const scenePath = join(root, 'wasm-build', 'webgpu', 'wgpu_scene.cpp');
const opts = existsSync(gui) && existsSync(scenePath) ? {} : { skip: 'openmw/ or wasm-build/ is not part of the server image' };
function body(src: string, sig: string): string {
  const at = src.indexOf(sig);
  assert.ok(at >= 0, `${sig} is there`);
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error(`${sig} does not end`);
}

test('829: the black waits for a whole picture, for a second at most', opts, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fadehold-'));
  const src = join(dir, 'main.cpp');
  writeFileSync(src, `#include "${join(gui, 'fadehold.hpp')}"
#include <cstdio>
int main(){
 MWGui::FadeHold h; int n=0;
 std::printf("%d", h.holds(true,false,.8f)); // before the new place was drawn once
 std::printf(" %d", h.holds(true,false,.016f)); // nothing is missing: the fade goes on
 std::printf(" %d", h.holds(false,true,.016f)); // the screen is getting darker: nothing to wait for
 while(n<1000 && h.holds(true,true,.02f)) ++n; std::printf(" %d", n>=49 && n<=51); // 1 s
 std::printf(" %d", h.holds(true,true,.02f)); // spent
 h.reset(); std::printf(" %d", h.holds(true,true,.02f)); // the next fade has its own second
 h.reset(); h.holds(true,true,3.f); n=0; while(n<1000 && h.holds(true,true,3.f)) ++n; std::printf(" %d", n); // long frames: not one frame, not for ever
}
`);
  const out = join(dir, 'fadehold');
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++20', '-o', out, src], { encoding: 'utf8' });
  if (cc.error) { t.skip('no host compiler'); return; }
  assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
  assert.equal(spawnSync(out, { encoding: 'utf8' }).stdout, '1 0 0 1 0 1 10');
});

test('829: ?wgfadehold=0 and __omwFadeHold = false turn the wait off, nothing else does', opts, () => {
  const fader = readFileSync(join(gui, 'screenfader.cpp'), 'utf8');
  const js = /static const bool wanted = EM_ASM_INT\(\{([^]*?)\}\) != 0;\s*(?:\/\/[^\n]*\s*)?return wanted;/.exec(body(fader, 'bool fadeHoldWanted()'));
  assert.ok(js, 'asked once');
  const ask = (search: string | undefined, flag?: unknown): unknown => vm.runInNewContext(`(function(){${js[1]}})()`,
    { ...(search === undefined ? {} : { location: { search } }), ...(flag === undefined ? {} : { __omwFadeHold: flag }) });
  assert.deepEqual([ask(''), ask(undefined), ask('?a=1&wgfadehold=1'), ask('?wgfadehold=00'), ask('', true)], [1, 1, 1, 1, 1]);
  assert.deepEqual([ask('?wgfadehold=0'), ask('?a=1&wgfadehold=0&b=2'), ask('', false), ask('?wgfadehold=1', false)], [0, 0, 0, 1]);
});

test('829: only the black screen waits, and asks what the last frame left out', opts, () => {
  const fader = readFileSync(join(gui, 'screenfader.cpp'), 'utf8');
  srcMatch(fader, /extern "C" int omw_wgpu_picture_waiting\(\) __attribute__\(\(weak\)\);/);
  const start = body(fader, 'void ScreenFader::onFrameStart(float dt)');
  // The off switch is asked first, so that ?wgfadehold=0 is the fade as it was.
  srcMatch(start, /const bool lifting = fadeHoldWanted\(\) && mWaitsForPicture && mQueue\.front\(\)->targetAlpha\(\) < mCurrentAlpha;/);
  const hold = start.search(/if \(\(lifting && mUnderLoadingScreen\)\s*\|\| mHold\.holds\(lifting, omw_wgpu_picture_waiting && omw_wgpu_picture_waiting\(\), dt\)\)\s*return;/);
  assert.ok(hold > 0 && hold < start.indexOf('->start()'), 'asked before the fade starts or goes on');
  srcMatch(body(fader, 'void ScreenFader::queue(float time, float targetAlpha, float delay)'), /mHold\.reset\(\);/);
  // The red flash of a hit, blindness and the werewolf's view are faders too: they never wait.
  const wm = readFileSync(join(gui, 'windowmanagerimp.cpp'), 'utf8');
  assert.equal((wm.match(/setWaitsForPicture\(true\)/g) ?? []).length, 1);
  srcMatch(wm, /auto screenFader = std::make_unique<ScreenFader>\("black"\);\s*screenFader->setWaitsForPicture\(true\);/);
  // The loading screen that waits for the prepared pipelines (OT3-1792) lies over the black: the fade was over before
  // it went. Asked after the wait's own step, every frame.
  srcMatch(body(wm, 'void WindowManager::update(float frameDuration)'),
    /mLoadingScreen->updatePrewarmHold\(\);[^;]*mScreenFader->setUnderLoadingScreen\(mLoadingScreen->isHeld\(\)\);/);
  srcMatch(readFileSync(join(gui, 'loadingscreen.hpp'), 'utf8'), /bool isHeld\(\) const \{ return mPrewarmHold; \}/);
  const layers = readFileSync(join(root, 'openmw', 'files', 'data', 'mygui', 'openmw_layers.xml'), 'utf8');
  assert.ok(layers.indexOf('"FadeToBlack"') < layers.indexOf('"LoadingScreen"'), 'the loading screen is drawn over the black');
  const scene = readFileSync(scenePath, 'utf8');
  srcMatch(body(scene, 'void Scene::endFrame()'), /I\.pictureWaiting = I\.pipelineStats\.waitingDraws != I\.waitingAtFrameStart;/);
  srcMatch(body(scene, 'bool Scene::beginFrame(std::uint64_t frameNumber)'), /I\.waitingAtFrameStart = I\.pipelineStats\.waitingDraws;/);
  srcMatch(scene, /EMSCRIPTEN_KEEPALIVE int omw_wgpu_picture_waiting\(\)\s*\{\s*return OmwWgpu::Scene::instance\(\)\.pictureWaiting\(\) \? 1 : 0;\s*\}/);
});
