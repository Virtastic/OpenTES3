// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-626: a script's message box with buttons (MessageBox "..." "Yes" "No": shrines, the
// Mournhold transport, countless quest choices) is MyGUI, not DOM, and pushes no UI mode, so s450
// answered it blind with keys and could not tell which box was up. mp.testDialogue "msgbox" (test
// builds only) reads the box's text and buttons and presses one through the button's own click
// event. Source checks (the engine is C++; s450 proves it at run time); skipped where the engine
// tree is absent.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../../openmw/apps/openmw/', import.meta.url);
const u = (p: string) => new URL(p, root);
const files = {
  bindings: u('mwmp/luabindings.cpp'), boxHpp: u('mwgui/messagebox.hpp'), boxCpp: u('mwgui/messagebox.cpp'),
  wmHpp: u('mwgui/windowmanagerimp.hpp'), script: u('mwscript/interpretercontext.cpp'),
};
const opts = Object.values(files).every((f) => existsSync(f)) ? {} : { skip: 'the engine tree is not part of the server image' };
const read = (f: URL) => (existsSync(f) ? readFileSync(f, 'utf8') : '');

/** The text between `#ifdef OMW_TEST_HOOKS` and its `#endif` blocks, joined. */
function testHookRegions(src: string): string {
  return [...src.matchAll(/#ifdef OMW_TEST_HOOKS([\s\S]*?)#endif/g)].map((m) => m[1]).join('\n');
}

test('a script MessageBox with buttons is the non-blocking interactive box GetButtonPressed reads', opts, () => {
  const ctx = read(files.script);
  srcMatch(ctx, /else\s+MWBase::Environment::get\(\)\.getWindowManager\(\)->scriptQuestion\(message, buttons, getAsker\(\)\);/);
});

test('the accessors exist only in test builds', opts, () => {
  const box = testHookRegions(read(files.boxHpp));
  srcMatch(box, /std::string testMessage\(\) const;/);
  srcMatch(box, /const std::vector<MyGUI::Button\*>& testButtons\(\) const \{ return mButtons; \}/);
  srcMatch(testHookRegions(read(files.boxCpp)), /std::string InteractiveMessageBox::testMessage\(\) const/);
  srcMatch(testHookRegions(read(files.wmHpp)), /MessageBoxManager\* testMessageBoxManager\(\) \{ return mMessageBoxManager\.get\(\); \}/);
  const outside = read(files.bindings).replace(/#ifdef OMW_TEST_HOOKS[\s\S]*?#endif/g, '');
  srcNoMatch(outside, /testMessageBoxManager|testButtons|"msgbox"/, 'release builds carry none of it');
});

test('"msgbox" presses the button through its own click event, and an answered box is not offered again', opts, () => {
  const hooks = testHookRegions(read(files.bindings));
  srcMatch(hooks, /return box != nullptr && !box->mMarkedToDelete \? box : nullptr;/);
  const op = /else if \(op == "msgbox"\)\s*\{([\s\S]*?)\n            \}\n            else\n                result = "bad-op";/.exec(hooks);
  assert.ok(op, 'the msgbox op sits before bad-op');
  const body = op[1]!;
  srcMatch(body, /result = "no-msgbox";/);
  srcMatch(body, /result = "no-such-button";/);
  srcMatch(body, /button->eventMouseButtonClick\(button\);/);
  srcNoMatch(body, /setLastButtonPressed|mButtonPressed/, 'never writes the answer behind the box\'s back');
  srcMatch(hooks, /out\["msgbox"\] = s\.mMsgBox;[\s\S]*out\["msgboxText"\] = s\.mMsgBoxText;[\s\S]*out\["msgboxButtons"\] = msgboxButtons;/);
});

test('no new casts on Environment getters (the bake-5 trap)', opts, () => {
  const hooks = testHookRegions(read(files.bindings));
  srcNoMatch(hooks, /dynamic_cast<[^>]*>\(MWBase::Environment/);
});
