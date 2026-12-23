// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2081: new key bindings were written only when Options closes; a page reloaded with Options still open lost them,
// while the settings beside them are written by the page's flush. The engine's own code is read here, not run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const eng = { skip: existsSync(join(APP, 'engine.cpp')) ? false : 'openmw/ is not part of the server image' };
const read = (f: string): string => readFileSync(join(APP, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');

test('finding 2081: the page\'s flush writes the bindings, between frames', eng, () => {
  const src = read('engine.cpp');
  const flush = src.slice(src.indexOf('void omw_save_settings()'), src.indexOf('int omw_rescue_save()'));
  assert.match(flush, /if \(g_saveBindings && !g_inTick\) g_saveBindings\(\);/);
});

test('finding 2081: only while Options is open, and never while it waits for a key', eng, () => {
  const src = read('engine.cpp');
  const at = src.indexOf('g_saveBindings = [] {'), save = src.slice(at, src.indexOf('};', at));
  assert.match(save, /isSettingsWindowVisible\(\)/);
  assert.match(save, /!bindingsOf->mInputManager->isChoosingBinding\(\)\) bindingsOf->mInputManager->saveBindings\(\);/);
  assert.match(read('mwinput/inputmanagerimp.cpp'), /isChoosingBinding\(\) const \{ return mBindingsManager->isDetectingBindingState\(\); \}/);
});
