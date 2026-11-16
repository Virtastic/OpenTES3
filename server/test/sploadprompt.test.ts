// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-608: on the web the engine's interactive message box does not block
// (WindowManager::interactiveMessageBox forces block=false under __EMSCRIPTEN__), so a load that
// asks first (reordered or missing content files) read "no answer yet" as No and gave up with
// the box still up: Yes could never load the save (s304 on 34ad269c). The load is now kept and
// finished from StateManager::update when the box is answered. Source checks (the engine is
// C++; the harness's s304 proves it at run time); skipped where the engine tree is absent.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const cppUrl = new URL('../../openmw/apps/openmw/mwstate/statemanagerimp.cpp', import.meta.url);
const hppUrl = new URL('../../openmw/apps/openmw/mwstate/statemanagerimp.hpp', import.meta.url);
const wmUrl = new URL('../../openmw/apps/openmw/mwgui/windowmanagerimp.cpp', import.meta.url);
const opts = existsSync(cppUrl) && existsSync(wmUrl) ? {} : { skip: 'the engine tree is not part of the server image' };
const read = (u: URL) => (existsSync(u) ? readFileSync(u, 'utf8') : '');

function fn(src: string, head: RegExp): string {
  const m = head.exec(src);
  assert.ok(m, `${head} in the source`);
  // To the first line that closes a top-level body ("}" at column 0).
  const end = src.indexOf('\n}\n', m.index);
  return src.slice(m.index, end < 0 ? undefined : end);
}

test('the web message box does not block (the premise of OT3-608)', opts, () => {
  const wm = fn(read(wmUrl), /void WindowManager::interactiveMessageBox\(/);
  assert.match(wm, /#ifdef __EMSCRIPTEN__[\s\S]*?block = false;[\s\S]*?#endif/);
});

test('loadGame: an unanswered prompt on the web keeps the load instead of reading it as No', opts, () => {
  const cpp = read(cppUrl);
  const load = fn(cpp, /void MWState::StateManager::loadGame\(const Character\* character, const std::filesystem::path& filepath\)/);
  const site = /const bool confirmed = !mConfirmedLoadPath\.empty\(\) && mConfirmedLoadPath == filepath;\s*mConfirmedLoadPath\.clear\(\);\s*if \(!confirmed\s*&& \(missingFiles\.empty\(\) \? !confirmLoadOrder\(profile\.mContentFiles, selectedContentFiles\)\s*: !confirmLoading\(missingFiles\)\)\)\s*\{([\s\S]*?)cleanup\(true\);/.exec(load);
  assert.ok(site, 'the prompt is skipped only for the load the player already confirmed, and is cleared after one use');
  const body = site[1]!;
  assert.match(body, /#ifdef __EMSCRIPTEN__[\s\S]*mPendingLoadPrompt = PendingLoadPrompt\{ character, filepath, std::move\(copyText\) \};[\s\S]*#endif/,
    'web: the load waits for the answer');
});

test('update: Yes finishes that load past its prompt, Copy asks again, No stays at the menu', opts, () => {
  const upd = fn(read(cppUrl), /void MWState::StateManager::update\(float duration\)/);
  const blk = /if \(mPendingLoadPrompt\)\s*\{([\s\S]*?)\n {4}\}\n/.exec(upd);
  assert.ok(blk, 'update() reads the pending prompt');
  const b = blk[1]!;
  assert.match(b, /readPressedButton\(\);\s*if \(iButton != -1\)/, 'nothing happens until the box is answered');
  assert.match(b, /mPendingLoadPrompt\.reset\(\);/, 'one answer, one action');
  assert.match(b, /if \(iButton == 0\)\s*\{\s*mConfirmedLoadPath = pending\.mPath;\s*mLoadRequest\.emplace\(pending\.mCharacter, pending\.mPath\);/);
  assert.match(b, /else if \(iButton == 1 && !pending\.mCopyText\.empty\(\)\)\s*\{\s*SDL_SetClipboardText\(pending\.mCopyText\.c_str\(\)\);\s*mLoadRequest\.emplace/);
  // Before the request is served in the same frame, so Yes loads at once.
  assert.ok(upd.indexOf('if (mPendingLoadPrompt)') < upd.indexOf('if (mLoadRequest)'));
  assert.match(read(hppUrl), /std::optional<PendingLoadPrompt> mPendingLoadPrompt;[\s\S]*std::filesystem::path mConfirmedLoadPath;/);
});

test('the load-order prompt focuses Yes by index (the demo has no sYes GMST to match a caption)', opts, () => {
  const cpp = read(cppUrl);
  const order = fn(cpp, /bool confirmLoadOrder\(/);
  assert.match(order, /buttons\.emplace_back\("#\{Interface:Yes\}"\);\s*buttons\.emplace_back\("#\{Interface:No\}"\);/);
  assert.match(order, /interactiveMessageBox\(message, buttons, true, 0\);/);
});
