// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1794: Options controls that change a shader define the WebGPU bundle has one value of. The page
// strips their saved values at boot (WebGPU; max lights 16 on both), the settings window disables them
// on WebGPU, and the web Lighting reset restores the page's values. openmw/ and play/ are not in the peer
// image's server/: those skip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const GUI = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui');
const hpp = join(GUI, 'webgpupins.hpp');
const swPath = join(GUI, 'settingswindow.cpp');
const indexPath = join(ROOT, 'play', 'index.html');
const layoutPath = join(ROOT, 'openmw', 'files', 'data', 'mygui', 'openmw_settings_window.layout');
const eng = existsSync(swPath) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const src = existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '';
function hasGpp(): boolean {
  try { execFileSync('g++', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; }
}
const host = { skip: (eng as { skip?: string }).skip ?? (hasGpp() ? false : 'no g++') };

type Strip = (txt: string, webgpu: boolean) => { txt: string; removed: string[] };
function strip(): Strip {
  const m = /function omwPinnedUserSettings\(txt, webgpu\)\{[\s\S]*?\n\}\n/.exec(src);
  assert.ok(m, 'omwPinnedUserSettings is defined');
  return new Function(m![0] + '; return omwPinnedUserSettings;')() as Strip;
}

const SAVED = '[Video]\nantialiasing = 2\n[Shaders]\nmax lights = 64\nclustered lighting = true\n' +
  'force per pixel lighting = false\nclassic falloff = true\nclamp lighting = true\nparticle point lighting = false\n' +
  'minimum interior brightness = 0.3\n[Water]\nsunlight scattering = false\nwobbly shores = false\n' +
  'rain ripple detail = 0\nrefraction = false\n[Groundcover]\nshader = false\n';

test('WebGPU: every define-feeding key is stripped from the saved settings, nothing else', page, () => {
  const r = strip()(SAVED, true);
  for (const k of ['max lights', 'clustered lighting', 'force per pixel lighting', 'classic falloff', 'clamp lighting',
    'particle point lighting', 'sunlight scattering', 'wobbly shores', 'rain ripple detail'])
    assert.ok(!new RegExp('^' + k + '\\s*=', 'm').test(r.txt), k + ' stripped');
  for (const k of ['antialiasing = 2', 'minimum interior brightness = 0.3', 'refraction = false', '[Groundcover]\nshader = false'])
    assert.ok(r.txt.includes(k), k + ' kept');
  assert.equal(r.removed.length, 9);
});

test('WebGL2: only the Reset leftover max lights = 16 is stripped; a deliberate choice stays', page, () => {
  const f = strip();
  assert.deepEqual(f(SAVED, false), { txt: SAVED, removed: [] });
  const r = f('[Shaders]\nmax lights = 16\nclamp lighting = true\n', false);
  assert.equal(r.txt, '[Shaders]\nclamp lighting = true\n');
  assert.deepEqual(r.removed, ['max lights = 16']);
  // a key of the same name in another section is not touched
  assert.equal(f('[Other]\nmax lights = 16\n', true).removed.length, 0);
});

test('the boot mount applies the strip with the chosen renderer', page, () => {
  const i = src.indexOf('function __mountUserStore(){');
  const body = src.slice(i, i + 6000);
  assert.ok(/omwPinnedUserSettings\(/.test(body));
  assert.ok(/__omwRenderer[\s\S]{0,80}chosen === 'webgpu'/.test(body));
});

test('the page still writes the values the web Reset restores', page, () => {
  assert.match(src, /'max lights = ' \+ \(\(\/\[\?&\]maxlights=\(\\d\+\)\/\.exec\(location\.search\)\|\|\[\]\)\[1\] \|\| '32'\)/);
  assert.ok(src.includes("'force per pixel lighting = true\\n'"));
  assert.ok(src.includes("'clamp lighting = ' + (/[?&]clamplight=1\\b/.test(location.search) ? 'true' : 'false')"));
  assert.ok(src.includes("'match sunlight to sun = true\\n'"));
  assert.ok(src.includes("'minimum interior brightness = 0.25\\n'"));
});

test('webgpupins.hpp: the pinned list and the page values (host g++)', host, () => {
  assert.ok(existsSync(hpp), 'webgpupins.hpp exists');
  const dir = mkdtempSync(join(tmpdir(), 'wgpins-'));
  writeFileSync(join(dir, 't.cpp'), `#include "${hpp}"
#include <cstdio>
using namespace MWGui::WebGpuPins;
int main(){
  std::printf("%d%d%d%d%d%d%d%d%d|%d%d%d|%d %d %d %d %.2f\\n",
    isPinned("Shaders","max lights"), isPinned("Shaders","clustered lighting"), isPinned("Shaders","force per pixel lighting"),
    isPinned("Shaders","classic falloff"), isPinned("Shaders","clamp lighting"), isPinned("Shaders","particle point lighting"),
    isPinned("Water","sunlight scattering"), isPinned("Water","wobbly shores"), isPinned("Water","rain ripple detail"),
    isPinned("Shaders","minimum interior brightness"), isPinned("Water","refraction"), isPinned("Video","max lights"),
    sPageMaxLights, sPageForcePerPixelLighting, sPageClampLighting, sPageMatchSunlightToSun, sPageMinimumInteriorBrightness);
}`);
  execFileSync('g++', ['-std=c++17', '-o', join(dir, 't'), join(dir, 't.cpp')]);
  assert.equal(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim(), '111111111|000|32 1 0 1 0.25');
});

test('settings window: WebGPU disables the pinned controls; the web reset restores the page values', eng, () => {
  const sw = readFileSync(swPath, 'utf8');
  assert.ok(sw.includes('#include "webgpupins.hpp"'));
  const m = /void SettingsWindow::applyWebGpuPins\(\)\s*\{([\s\S]*?)\n    \}\n/.exec(sw);
  assert.ok(m, 'applyWebGpuPins defined');
  const b = m![1]!;
  assert.match(b, /__omwRenderer[\s\S]*chosen==='webgpu'|__omwRenderer[\s\S]*chosen === 'webgpu'/);
  for (const w of ['mMaxLights', 'mClusteredLightingButton', 'mWaterRainRippleDetail', 'mSunlightScatteringButton', 'mWobblyShoresButton'])
    assert.ok(b.includes(w + '->setEnabled(false)'), w);
  assert.ok(b.includes('applyWebGpuPins(mMainWidget, webgpu)') && /void SettingsWindow::applyWebGpuPins\(MyGUI::Widget\* widget, bool webgpu\)[\s\S]{0,400}WebGpuPins::isPinned\(getSettingCategory\(current\), getSettingName\(current\)\)/.test(sw), 'the generic setting buttons by category/name');
  // reapplied wherever the engine re-enables those widgets
  for (const fn of ['updateLightSettings', 'onRefractionButtonClicked']) {
    const f = new RegExp('void SettingsWindow::' + fn + '\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n    \\}\\n').exec(sw);
    assert.ok(f && f[0].includes('applyWebGpuPins();'), fn + ' reapplies');
  }
  const r = /void SettingsWindow::onLightsResetAccept[\s\S]*?\n    \}\n/.exec(sw)![0];
  for (const s of ['mMaxLights.set(WebGpuPins::sPageMaxLights)', 'mForcePerPixelLighting.set(WebGpuPins::sPageForcePerPixelLighting)',
    'mClampLighting.set(WebGpuPins::sPageClampLighting)', 'mMatchSunlightToSun.set(WebGpuPins::sPageMatchSunlightToSun)',
    'mMinimumInteriorBrightness.set(WebGpuPins::sPageMinimumInteriorBrightness)'])
    assert.ok(r.includes(s), s);
  assert.ok(/mMaxLights\.reset\(\);[\s\S]*#ifdef __EMSCRIPTEN__[\s\S]*sPageMaxLights[\s\S]*updateMaxLightsComboBox/.test(r), 'page values after the resets, before the combo refresh');
  const lay = readFileSync(layoutPath, 'utf8');
  for (const k of ['clustered lighting', 'force per pixel lighting', 'classic falloff', 'clamp lighting', 'particle point lighting', 'sunlight scattering', 'wobbly shores'])
    assert.ok(lay.includes(`value="${k}"`), 'layout still names ' + k);
});

test('2108: no question reads its answer in the call that asks it: the browser does not wait there', eng, () => {
  const sw = readFileSync(swPath, 'utf8');
  assert.ok(!sw.includes('readPressedButton'), 'the settings window');
  const ask = /void SettingsWindow::onLightsResetButtonClicked[\s\S]*?\n    \}\n/.exec(sw)![0];
  assert.ok(/askForConfirmation\("#\{OMWEngine:LightingResetToDefaults\}"\);\s*dialog->eventOkClicked\.clear\(\);\s*dialog->eventOkClicked \+= MyGUI::newDelegate\(this, &SettingsWindow::onLightsResetAccept\);\s*dialog->eventCancelClicked\.clear\(\);/.test(ask));
  assert.ok(!ask.includes('.reset()'), 'nothing is reset before the answer');
});
