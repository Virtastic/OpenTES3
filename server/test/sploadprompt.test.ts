// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-608: a single-player load that has to ask first (reordered or missing content files) could
// never be answered in the browser. Two facts of the web build are behind it:
//   1. its interactive message box does not block (WindowManager::interactiveMessageBox forces
//      block=false under __EMSCRIPTEN__), so loadGame read "no answer yet" as No and gave up;
//   2. giving up runs cleanup(true) -> WindowManager::clear -> MessageBoxManager::clear, which
//      destroyed the box the prompt had just put up. The first fix kept the load but still asked
//      inside loadGame, so there was never a box to answer (s304 on fa334381: the same failure).
// Now loadGame keeps the load and its question and shows nothing; StateManager::update puts the
// box up on the next frame and finishes the load when it is answered Yes. Source checks (the
// engine is C++; the harness's s304 proves it at run time); skipped where the engine tree is
// absent.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../../openmw/apps/openmw/', import.meta.url);
const u = (p: string) => new URL(p, root);
const files = {
  cpp: u('mwstate/statemanagerimp.cpp'), hpp: u('mwstate/statemanagerimp.hpp'), wm: u('mwgui/windowmanagerimp.cpp'),
  box: u('mwgui/messagebox.cpp'), engine: u('engine.cpp'),
};
const opts = Object.values(files).every((f) => existsSync(f)) ? {} : { skip: 'the engine tree is not part of the server image' };
const read = (f: URL) => (existsSync(f) ? readFileSync(f, 'utf8') : '');

/** A top-level function's text: from its head to the first "}" at column 0. */
function fn(src: string, head: RegExp): string {
  const m = head.exec(src);
  assert.ok(m, `${head} in the source`);
  const end = src.indexOf('\n}\n', m.index);
  return src.slice(m.index, end < 0 ? undefined : end);
}
/** A function indented inside a namespace: from its head to the first "    }" line. */
function inner(src: string, head: RegExp): string {
  const m = head.exec(src);
  assert.ok(m, `${head} in the source`);
  const end = src.indexOf('\n    }\n', m.index);
  return src.slice(m.index, end < 0 ? undefined : end);
}
const loadGame = () => fn(read(files.cpp), /void MWState::StateManager::loadGame\(const Character\* character, const std::filesystem::path& filepath\)/);
const update = () => fn(read(files.cpp), /void MWState::StateManager::update\(float duration\)/);
/** The web half of loadGame's prompt site: between its #ifdef __EMSCRIPTEN__ and #else. */
function webBranch(): string {
  const m = /if \(!confirmed && \(!missingFiles\.empty\(\) \|\| orderPrompt\.has_value\(\)\)\)\s*\{\s*#ifdef __EMSCRIPTEN__([\s\S]*?)#else([\s\S]*?)#endif/.exec(loadGame());
  assert.ok(m, 'the prompt site has a web half and a desktop half');
  return m[1]!;
}

test('premise: the web message box does not block', opts, () => {
  const wm = fn(read(files.wm), /void WindowManager::interactiveMessageBox\(/);
  assert.match(wm, /#ifdef __EMSCRIPTEN__[\s\S]*?block = false;[\s\S]*?#endif/);
});

test('premise: giving a load up clears the window manager, and with it any interactive box', opts, () => {
  const cleanup = fn(read(files.cpp), /void MWState::StateManager::cleanup\(bool force\)/);
  assert.match(cleanup, /getWindowManager\(\)->clear\(\);/);
  const clear = inner(read(files.wm), /void WindowManager::clear\(\)/);
  assert.match(clear, /mMessageBoxManager->clear\(\);/);
  const boxes = inner(read(files.box), /void MessageBoxManager::clear\(\)/);
  assert.match(boxes, /mInterMessageBoxe\.reset\(\);/);
  assert.match(boxes, /mLastButtonPressed = -1;/);
});

test('loadGame on the web: no box inside the load; the load and its question are kept past the cleanup', opts, () => {
  const web = webBranch();
  const code = web.replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(code, /confirmLoadOrder\(|confirmLoading\(|interactiveMessageBox\(/, 'a box put up here is destroyed by the cleanup below');
  assert.match(code, /pending\.mCharacter = character;\s*pending\.mPath = filepath;/, 'copies, taken before the cleanup');
  assert.match(code, /pending\.mMissingFiles\.emplace_back\(file\);/);
  assert.match(code, /pending\.mOrderMessage = \*orderPrompt;/);
  const order = ['pending.mPath = filepath;', 'cleanup(true);', 'pushGuiMode(MWGui::GM_MainMenu);', 'mPendingLoadPrompt = std::move(pending);', 'return;'].map((t) => code.indexOf(t));
  assert.ok(order.every((i) => i >= 0), 'every step is there');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'copy, clean up, main menu, keep the prompt, return');
});

test('loadGame: the question is worked out once, and a confirmed load is not asked again', opts, () => {
  const load = loadGame();
  assert.match(load, /const bool confirmed = !mConfirmedLoadPath\.empty\(\) && mConfirmedLoadPath == filepath;\s*mConfirmedLoadPath\.clear\(\);/, 'one Yes, one load');
  assert.match(load, /if \(!confirmed && missingFiles\.empty\(\)\)\s*orderPrompt = loadOrderPrompt\(profile\.mContentFiles, selectedContentFiles\);/);
  // Desktop keeps asking in place (its box blocks) and gives up only on No.
  const desk = /#else([\s\S]*?)#endif/.exec(/if \(!confirmed && \(!missingFiles\.empty\(\) \|\| orderPrompt\.has_value\(\)\)\)[\s\S]*?#endif/.exec(load)![0])![1]!;
  assert.match(desk, /orderPrompt\.has_value\(\) \? confirmLoadOrder\(\*orderPrompt\) : confirmLoading\(missingFiles\);\s*if \(!loadAnyway\)\s*\{\s*cleanup\(true\);/);
});

test('loadOrderPrompt only builds the text; confirmLoadOrder shows it with Yes as the default button', opts, () => {
  const cpp = read(files.cpp);
  const text = inner(cpp, /std::optional<std::string> loadOrderPrompt\(/);
  assert.doesNotMatch(text, /interactiveMessageBox|readPressedButton/);
  assert.match(text, /getenv\("OPENMW_HEADLESS"\) != nullptr\)\s*return std::nullopt;/, 'a headless peer never asks');
  assert.match(text, /State::Offline\)\s*return std::nullopt;/, 'nor does a multiplayer client');
  assert.match(text, /message \+= "\\nLoad anyway\?";\s*return message;/);
  const show = inner(cpp, /bool confirmLoadOrder\(const std::string& message\)/);
  assert.match(show, /buttons\.emplace_back\("#\{Interface:Yes\}"\);\s*buttons\.emplace_back\("#\{Interface:No\}"\);/);
  // By index: the caption match falls back on the sYes GMST, which the free demo does not have.
  assert.match(show, /interactiveMessageBox\(message, buttons, true, 0\);\s*return windowManager->readPressedButton\(\) == 0;/);
});

test('update: shows the box first, on a later frame, then reads the answer', opts, () => {
  const upd = update();
  const a = upd.indexOf('if (mPendingLoadPrompt)');
  const b = upd.indexOf('if (mNewGameRequest)');
  assert.ok(a >= 0 && b > a, 'the prompt is handled before this frame\'s new-game and load requests');
  const blk = upd.slice(a, b);
  const shown = /if \(!mPendingLoadPrompt->mShown\)\s*\{([\s\S]*?)\n {8}\}\n {8}else\n {8}\{([\s\S]*)\n {8}\}\n {4}\}/.exec(blk);
  assert.ok(shown, 'show, else read');
  const show = shown[1]!, readAnswer = shown[2]!;
  assert.match(show, /mPendingLoadPrompt->mShown = true;/);
  assert.match(show, /if \(mPendingLoadPrompt->mMissingFiles\.empty\(\)\)\s*confirmLoadOrder\(mPendingLoadPrompt->mOrderMessage\);/);
  assert.match(show, /missing\.push_back\(file\);\s*confirmLoading\(missing\);/);
  assert.doesNotMatch(show, /readPressedButton|mLoadRequest|cleanup\(/, 'the frame that shows the box neither reads an answer nor loads');
  // Yes: that load, past its prompt, served by the mLoadRequest block later in this same update.
  assert.match(readAnswer, /if \(iButton == 0\)\s*\{\s*mConfirmedLoadPath = pending\.mPath;\s*mLoadRequest\.emplace\(pending\.mCharacter, pending\.mPath\);/);
  assert.ok(upd.indexOf('if (mLoadRequest)') > b);
  // Copy (missing files): copy the list and ask again; nothing loads.
  const copy = /else if \(iButton == 1 && !pending\.mMissingFiles\.empty\(\)\)\s*\{([\s\S]*?)\n {16}\}/.exec(readAnswer);
  assert.ok(copy, 'the Copy button of the missing-files prompt');
  assert.match(copy[1]!, /SDL_SetClipboardText\(copyText\.c_str\(\)\);\s*pending\.mShown = false;\s*mPendingLoadPrompt = std::move\(pending\);/);
  assert.doesNotMatch(copy[1]!, /mLoadRequest/);
  // No: nothing (the main menu is already up). An answer is taken once.
  assert.match(readAnswer, /PendingLoadPrompt pending = std::move\(\*mPendingLoadPrompt\);\s*mPendingLoadPrompt\.reset\(\);/);
  // A box cleared unanswered drops its question, so another box's answer is never taken for it.
  assert.match(readAnswer, /if \(iButton == -1\)\s*\{\s*if \(!windowManager->isInteractiveMessageBoxActive\(\)\)\s*mPendingLoadPrompt\.reset\(\);/);
});

test('the pending prompt is a plain value: copies of the path and names, nothing borrowed from the load', opts, () => {
  const hpp = read(files.hpp);
  const st = /struct PendingLoadPrompt\s*\{([\s\S]*?)\n {4}\};/.exec(hpp);
  assert.ok(st, 'PendingLoadPrompt');
  assert.match(st[1]!, /const Character\* mCharacter = nullptr;/);
  assert.match(st[1]!, /std::filesystem::path mPath;/);
  assert.match(st[1]!, /std::vector<std::string> mMissingFiles;/);
  assert.match(st[1]!, /std::string mOrderMessage;/);
  assert.match(st[1]!, /bool mShown = false;/);
  assert.doesNotMatch(st[1]!, /string_view|&/, 'no views or references: the load that made them is over');
  // Declared before the class that holds it (a nested struct with default member initialisers
  // cannot be used by std::optional inside its enclosing class).
  assert.ok(hpp.indexOf('struct PendingLoadPrompt') < hpp.indexOf('class StateManager : public MWBase::StateManager'));
  assert.match(hpp, /std::optional<PendingLoadPrompt> mPendingLoadPrompt;\s*std::filesystem::path mConfirmedLoadPath;/);
  for (const inc of ['<optional>', '<string>', '<vector>', '<filesystem>']) assert.ok(hpp.includes(`#include ${inc}`), inc);
});

test('omw_debug_msgbox: test builds only, ints only, presses through the button\'s own click', opts, () => {
  const eng = read(files.engine);
  const regions = [...eng.matchAll(/#ifdef OMW_TEST_HOOKS([\s\S]*?)#endif/g)].map((m) => m[1]).join('\n');
  const hook = /extern "C" EMSCRIPTEN_KEEPALIVE int omw_debug_msgbox\(int press\)\s*\{([\s\S]*?)\n\}/.exec(regions);
  assert.ok(hook, 'inside OMW_TEST_HOOKS');
  const h = hook[1]!;
  assert.match(h, /MWBase::WindowManager\* base = &\*MWBase::Environment::get\(\)\.getWindowManager\(\);\s*MWGui::WindowManager\* wm = static_cast<MWGui::WindowManager\*>\(base\);/,
    'the NotNullPtr is unwrapped before the cast (the bake-5 trap)');
  assert.match(h, /if \(box == nullptr \|\| box->mMarkedToDelete\)\s*return -1;/, 'an answered box is not offered again');
  assert.match(h, /if \(press >= count\)\s*return -2;/);
  assert.match(h, /button->eventMouseButtonClick\(button\);/);
  assert.match(h, /return count;/);
  assert.match(regions, /#include <MyGUI_Button\.h>[\s\S]*#include "mwgui\/messagebox\.hpp"/);
  const outside = eng.replace(/#ifdef OMW_TEST_HOOKS[\s\S]*?#endif/g, '');
  assert.doesNotMatch(outside, /omw_debug_msgbox\(|testMessageBoxManager|testButtons/, 'release builds carry none of it');
});

test('s304 answers the prompt once and checks the box is on screen', () => {
  const f = new URL('../../wasm-build/mp-scenarios/s304-sp-load-order-prompt.mjs', import.meta.url);
  if (!existsSync(f)) return;
  const s = readFileSync(f, 'utf8');
  const run = s.slice(s.indexOf('export default async function run(ctx)'));
  const step4 = run.slice(run.indexOf('// 4. Boot again'));
  assert.doesNotMatch(step4, /pressUntilRunning\(/, 'no key repeated until the game runs: at the main menu that re-triggers the load');
  assert.equal((step4.match(/c\.key\(ENTER\)/g) || []).length, 2, 'one Enter per branch, never in a loop');
  assert.doesNotMatch(step4, /for \(|while \(/);
  assert.match(s, /Module\._omw_debug_msgbox\(-1\)/);
  assert.match(s, /Module\._omw_debug_msgbox\(0\)/);
  assert.match(s, /waitFor\(`\$\{BOX\} !== -1`/, 'the box is waited for, not assumed from the log line');
  assert.match(s, /assert\.equal\(\(await promptLines\(c\)\)\.length, asked,/, 'a confirmed load does not ask again');
});
