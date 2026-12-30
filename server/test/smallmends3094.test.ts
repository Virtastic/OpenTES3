// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3094: the number fields of a trade and of a letter had no style and stood out as the browser's white boxes.
// OT3-3221: the company's logo was fetched (4.6 MB) before the title menu and never shown in the browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..'), PAGE = join(ROOT, 'play', 'index.html'), ENGINE = join(ROOT, 'openmw', 'apps', 'openmw', 'engine.cpp');

test('the fields in a card of Social have the look of the others, ticks stay ticks', existsSync(PAGE) ? {} : { skip: 'play/ is not part of the server image' }, () => {
  const s = readFileSync(PAGE, 'utf8');
  const rule = /#omw-social \.card input:not\(\[type="checkbox"\]\), #omw-social \.card textarea\{([^}]*)\}/.exec(s)?.[1];
  assert.ok(rule, 'one rule for the fields and the letter');
  for (const part of ['color:var(--ink)', 'background:var(--mw-fill-sunken', 'color-scheme:dark']) assert.ok(rule!.includes(part), part);
  // Where the two forms are built: both in a card.
  srcMatch(s, /var wc = el\('div','card'\)/);
  srcMatch(s, /var mineCol = el\('div','card'\)/);
});

test('the browser does not ask for the company logo; the game\'s own logo still plays', existsSync(ENGINE) && existsSync(PAGE) ? {} : { skip: 'no engine tree' }, () => {
  const cpp = readFileSync(ENGINE, 'utf8'), at = cpp.indexOf('getString("Movies_Company_Logo")');
  assert.ok(at > 0 && cpp.lastIndexOf('#ifndef __EMSCRIPTEN__', at) > cpp.lastIndexOf('#endif', at), 'desktop only');
  const second = cpp.indexOf('getString("Movies_Morrowind_Logo")');
  assert.ok(second > 0 && cpp.lastIndexOf('#ifndef __EMSCRIPTEN__', second) <= cpp.lastIndexOf('#endif', second), 'the game\'s on both');
  const ahead = new RegExp(/var BOOT_MOVIES = \/(.*)\/i;/.exec(readFileSync(PAGE, 'utf8'))![1]!, 'i');
  assert.deepEqual(['bethesda logo', 'mw_logo', 'mw_intro'].map((n) => ahead.test(`/mwdata/Video/${n}.bik`)), [false, true, true]);
});
