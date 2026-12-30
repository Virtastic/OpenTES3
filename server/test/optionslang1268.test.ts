// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1268: the Options window speaks the player's language: no English words written into its layout, and the web build's own
// names (supersampling, edge smoothing, the render scales) are there in every language the engine has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const DATA = join(ROOT, 'openmw', 'files', 'data');
const PACKED = join(ROOT, 'fsroot', 'resources', 'vfs');
const opts = existsSync(DATA) ? {} : { skip: 'openmw/ is not part of the server image' };
const LAYOUT = join('mygui', 'openmw_settings_window.layout');
const KEYS = ['AntialiasingSSAA', 'EdgeAntialiasing', 'RenderScaleFull', 'RenderScaleHalf', 'RenderScaleThird', 'RenderScaleQuarter', 'QualityHigh'];

test('OT3-1268: no words of one language in the layout of the Options window', opts, () => {
  const texts = [...readFileSync(join(DATA, LAYOUT), 'utf8').matchAll(/key="(?:Caption|AddItem)" value="([^"]*)"/g)].map((m) => m[1] ?? '');
  assert.ok(texts.length > 50, `the layout is read (${texts.length})`);
  // numbers and factors (8, 1.5x) are the same everywhere
  assert.deepEqual(texts.filter((t) => /[A-Za-z]/.test(t.replace(/#\{[^}]*\}/g, '').replace(/^[\d.]+x$/, ''))), []);
});

test('OT3-1268: the web build\'s own names, in every language, in both copies', opts, () => {
  const dir = join('l10n', 'OMWEngine');
  for (const lang of readdirSync(join(DATA, dir))) {
    const text = readFileSync(join(DATA, dir, lang), 'utf8');
    for (const key of KEYS) {
      const rows = [...text.matchAll(new RegExp(`^${key}: "([^"]+)"`, 'gm'))];
      assert.equal(rows.length, 1, `${lang}: ${key} once`);
      // "<name> (25%) - 960 x 540" has to fit a list 195 pixels wide
      if (/^RenderScale|^QualityHigh/.test(key)) assert.ok([...(rows[0]?.[1] ?? '')].length <= 7, `${lang}: ${key} is short`);
    }
    if (existsSync(PACKED)) assert.ok(readFileSync(join(PACKED, dir, lang), 'utf8') === text, `${lang}: the packed copy is the same`);
  }
});

test('OT3-1268: the list of render scales takes its names from there', opts, () => {
  const src = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui', 'settingswindow.cpp'), 'utf8');
  const tiers = src.slice(src.indexOf('} tiers[] = {'), src.indexOf('for (const auto& t : tiers)'));
  assert.deepEqual([...tiers.matchAll(/f, "(\w+)" \}/g)].map((m) => m[1]), ['RenderScaleFull', 'QualityHigh', 'RenderScaleHalf', 'RenderScaleThird', 'RenderScaleQuarter']);
  srcMatch(src, /std::string label = l10n->getMessage\("OMWEngine", t\.name\) \+ /);
});
