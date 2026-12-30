// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2079: the viewing distance slider in Options went to 81920 units, three times the highest tier's, and the page used
// the saved value at every later start. The slider ends at the highest tier's now, and so does a value saved before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pageFn } from './pagecut';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const file = join(ROOT, 'play', 'index.html');
const page = { skip: existsSync(file) ? false : 'play/ is not part of the server image' };
const html = page.skip ? '' : readFileSync(file, 'utf8');
const layout = join(ROOT, 'openmw', 'files', 'data', 'mygui', 'openmw_settings_window.layout');
const packed = join(ROOT, 'fsroot', 'resources', 'vfs', 'mygui', 'openmw_settings_window.layout');
const both = { skip: existsSync(file) && existsSync(layout) ? false : 'openmw/ or play/ is not part of the server image' };

const MAX = Number((/^var OMW_VIEW_MAX = (\d+);/m.exec(html) ?? [])[1]);
type View = (txt: string, tierVd: number, killed: boolean) => { txt: string; was: number; now: number };
const view = (...a: Parameters<View>): ReturnType<View> => {
  const src = pageFn(html, 'omwSavedView');
  assert.ok(src, 'omwSavedView is defined');
  return (new Function(`var OMW_VIEW_MAX = ${MAX}; ${src}; return omwSavedView;`)() as View)(...a);
};
const tiers = (): number[] => [...html.matchAll(/^\s+(?:low|mid|high): +\{ vd: '(\d+)'/gm)].map((m) => Number(m[1]));
const saved = (v: number | string): string => `[Camera]\nfield of view = 70\nviewing distance = ${v}\n\n[Map]\nmax local viewing distance = 90000\n`;

test('finding 2079: the slider, the page and the highest tier end at the same distance', both, () => {
  assert.equal(tiers().length, 3);
  assert.equal(MAX, Math.max(...tiers()));
  for (const f of [layout, packed]) {
    if (!existsSync(f)) continue;
    const w = /name="LargeRenderingDistanceSlider">[\s\S]*?<\/Widget>/.exec(readFileSync(f, 'utf8'))![0];
    const n = (re: RegExp): number => Number(re.exec(w)![1]);
    const min = n(/SettingMin" value="(\d+)"/), max = n(/SettingMax" value="(\d+)"/);
    assert.equal(max, MAX, f);
    assert.equal(n(/key="Range" value="(\d+)"/), max - min + 1, 'one step of the slider is one unit');
  }
});

test('finding 2079: a saved distance no tier has is cut to the highest', page, () => {
  const r = view(saved(81920), 8192, false);
  assert.equal(r.txt, `[Camera]\nviewing distance = ${MAX}\nfield of view = 70\n\n[Map]\nmax local viewing distance = 90000\n`);
  assert.equal(r.was, 81920); assert.equal(r.now, MAX);
  assert.equal(view(r.txt, 8192, false).was, 0, 'once');
});

test('finding 2079: a distance a tier has stays as it was picked, on every tier', page, () => {
  for (const tier of tiers()) for (const v of [2500, 8192, 12288, 16384, MAX, '7168.5']) {
    const r = view(saved(v), tier, false);
    assert.equal(r.txt, saved(v)); assert.equal(r.was, 0);
  }
  assert.equal(view('', 8192, true).txt, '');
});

test('finding 2079: after a run the browser killed, a distance above the tier\'s goes back to the tier', page, () => {
  const r = view(saved(20000), 8192, true);
  assert.ok(!/^viewing distance/m.test(r.txt)); assert.ok(r.txt.includes('max local viewing distance = 90000'));
  assert.equal(r.was, 20000); assert.equal(r.now, 0);
  for (const v of [4096, 8192]) assert.equal(view(saved(v), 8192, true).was, 0, 'not above the tier: not the reason');
});

test('finding 2079: the cut stands in the start, for both games, with the last run\'s end', page, () => {
  const at = html.indexOf('function __mountUserStore(){'), mount = html.slice(at, at + 9000);
  assert.match(mount, /omwSavedView\(FS\.readFile\(ucfgV[^;]*Number\(TIER\.vd\), window\.__omwRunKilled === \(window\.__omwMPEnabled \? 1 : 0\)\)/);
  const last = html.slice(html.indexOf('/*LASTRUN*/'), html.indexOf('/*END LASTRUN*/'));
  // The same condition holds the tier back at the next start (OT3-1258), so both stand in one block.
  srcMatch(last, /if \(!m\.end && !m\.h && m\.w !== 'menu' && m\.w !== 'stopped'\) \{\s*window\.__omwRunKilled = m\.o \? 1 : 0;/);
});
