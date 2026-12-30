// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1740 (OT3-2804): Ctrl + W, sneaking forward, is the browser's "close the tab". Everybody sneaks with C in the
// browser; keys stored before that are moved once. The source is read here, not run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..'), APP = join(ROOT, 'openmw', 'apps', 'openmw');
const eng = { skip: existsSync(join(APP, 'mwinput')) ? false : 'openmw/ is not part of the server image' };
const read = (f: string): string => readFileSync(join(APP, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');

test('finding 1740: Sneak is on C in the browser, and stored keys have it moved from the left Ctrl once', eng, () => {
  const src = read('mwinput/bindingsmanager.cpp');
  assert.match(src, /#ifdef __EMSCRIPTEN__ defaultKeyBindings\[A_Sneak\] = SDL_SCANCODE_C; #else defaultKeyBindings\[A_Sneak\] = SDL_SCANCODE_LCTRL; #endif/);
  const ctor = src.slice(src.indexOf('BindingsManager::BindingsManager('), src.indexOf('void BindingsManager::setDragDrop'));
  const at = (s: string): number => { const i = ctor.indexOf(s); assert.ok(i >= 0, s); return i; };
  // Asked before anything is saved, moved after the keys are read, and only from the left Ctrl to a C that is free.
  assert.ok(at('moveSneak = userFileExists && !std::filesystem::exists(sneakMark(mUserFile));') < at('loadKeyDefaults();'));
  const block = ctor.slice(at('if (moveSneak) {'));
  assert.ok(at('if (moveSneak) {') > at('loadControllerDefaults();'));
  assert.match(block, /if \(mInputBinder->getKeyBinding\(sneak, ICS::Control::INCREASE\) == SDL_SCANCODE_LCTRL && !mInputBinder->isKeyBound\(SDL_SCANCODE_C\)\) \{ clearAllKeyBindings\(mInputBinder\.get\(\), sneak\); mInputBinder->addKeyBinding\(sneak, SDL_SCANCODE_C, ICS::Control::INCREASE\); \} saveBindings\(\); \}/);
});

test('finding 1740: every save leaves the mark, so whoever goes back to Ctrl keeps it', eng, () => {
  const src = read('mwinput/bindingsmanager.cpp'), save = src.slice(src.indexOf('void BindingsManager::saveBindings()'));
  assert.ok(save.indexOf('std::ofstream(sneakMark(mUserFile))') > save.indexOf('std::filesystem::rename('), 'after the keys are in their file');
  assert.match(src, /sneakMark\(const std::filesystem::path& userFile\) \{ return userFile\.parent_path\(\) \/ "sneak_on_c"; \}/, 'beside them, in the browser\'s store');
});

test('finding 1740: C is nobody else\'s default key', eng, () => {
  const src = read('mwinput/bindingsmanager.cpp');
  assert.deepEqual([...src.matchAll(/defaultKeyBindings\[(\w+)\] = [^;]*SDL_SCANCODE_C\b[^;]*;/g)].map((m) => m[1]), ['A_Sneak']);
});

test('finding 1740: no language still says Sneak is on Ctrl', eng, () => {
  for (const l of ['en', 'de', 'fr', 'pl', 'ru', 'sv']) {
    const text = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'l10n', 'OMWControls', `${l}.yaml`), 'utf8');
    assert.doesNotMatch(/^toggleSneakDescription: \|\n((?: .*\n|\n)*)/m.exec(text)![1]!, /ctrl/i, l);
  }
});
