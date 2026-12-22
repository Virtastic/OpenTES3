// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-619: a scroll or book open to read is drawn in MyGUI's scaled JournalBooks layer (600x520,
// fitted to the screen), so its Take button is not where the window's own coordinates put it:
// s590 clicked five points of the "centred 512x372 window" and missed every time. mp.testDialogue
// "take" (test builds only) presses the button through its own click event. Source checks (the
// engine is C++; s590 proves it at run time); skipped where the engine tree is absent.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../../openmw/', import.meta.url);
const u = (p: string) => new URL(p, root);
const files = {
  bindings: u('apps/openmw/mwmp/luabindings.cpp'), wmHpp: u('apps/openmw/mwgui/windowmanagerimp.hpp'),
  scrollHpp: u('apps/openmw/mwgui/scrollwindow.hpp'), scrollCpp: u('apps/openmw/mwgui/scrollwindow.cpp'),
  bookHpp: u('apps/openmw/mwgui/bookwindow.hpp'), bookCpp: u('apps/openmw/mwgui/bookwindow.cpp'),
  layers: u('files/data/mygui/openmw_layers.xml'), scrollLayout: u('files/data/mygui/openmw_scroll.layout'),
  questbot: u('files/data/scripts/mp/questbot.lua'),
};
const opts = Object.values(files).every((f) => existsSync(f)) ? {} : { skip: 'the engine tree is not part of the server image' };
const read = (f: URL) => (existsSync(f) ? readFileSync(f, 'utf8') : '');

/** The text between `#ifdef OMW_TEST_HOOKS` and its `#endif` blocks, joined. */
function testHookRegions(src: string): string {
  return [...src.matchAll(/#ifdef OMW_TEST_HOOKS([\s\S]*?)#endif/g)].map((m) => m[1]).join('\n');
}

test('the scroll window is where s590 computes it: a 512x372 window in the 600x520 scaling layer, Take at 12,14', opts, () => {
  srcMatch(read(files.layers), /<Layer name="JournalBooks" type="ScalingLayer" pick="true">\s*<Property key="Size" value="600 520"\/>/);
  const layout = read(files.scrollLayout);
  srcMatch(layout, /layer="JournalBooks" position="0 0 512 372" name="_Main"/);
  srcMatch(layout, /position="12 14 128 32" name="TakeButton"/);
});

test('testTake exists only in test builds and presses the button\'s own click event', opts, () => {
  for (const [hpp, cpp, cls] of [[files.scrollHpp, files.scrollCpp, 'ScrollWindow'], [files.bookHpp, files.bookCpp, 'BookWindow']] as const) {
    srcMatch(testHookRegions(read(hpp)), /bool testTake\(\);/, `${cls} declares testTake`);
    const body = new RegExp(`bool ${cls}::testTake\\(\\)\\s*\\{([\\s\\S]*?)\\n    \\}`).exec(testHookRegions(read(cpp)));
    assert.ok(body, `${cls}::testTake is defined inside OMW_TEST_HOOKS`);
    srcMatch(body[1]!, /if \(!mTakeButton->getVisible\(\)\)\s*return false;/, 'a hidden Take button is not pressed');
    srcMatch(body[1]!, /take->eventMouseButtonClick\(take\);/);
    srcNoMatch(body[1]!, /ActionTake|removeGuiMode/, 'the window\'s own handler does the take');
    srcNoMatch(read(hpp).replace(/#ifdef OMW_TEST_HOOKS[\s\S]*?#endif/g, ''), /testTake/, 'release builds carry none of it');
  }
  const wm = testHookRegions(read(files.wmHpp));
  srcMatch(wm, /ScrollWindow\* testScrollWindow\(\) \{ return mScrollWindow; \}/);
  srcMatch(wm, /BookWindow\* testBookWindow\(\) \{ return mBookWindow; \}/);
});

test('"take" answers no-book / no-take-button, and sits with the other steps', opts, () => {
  const src = read(files.bindings);
  const hooks = testHookRegions(src);
  const op = /else if \(op == "take"\)\s*\{([\s\S]*?)\n            \}\n            else if \(op == "msgbox"\)/.exec(hooks);
  assert.ok(op, 'the take op sits before msgbox (which sits before bad-op)');
  const body = op[1]!;
  srcMatch(body, /if \(mode != MWGui::GM_Scroll && mode != MWGui::GM_Book\)\s*result = "no-book";/);
  srcMatch(body, /wm->testScrollWindow\(\)->testTake\(\) : wm->testBookWindow\(\)->testTake\(\)/);
  srcMatch(body, /result = "no-take-button";/);
  srcMatch(src, /#include "\.\.\/mwgui\/scrollwindow\.hpp"/);
  srcMatch(src, /#include "\.\.\/mwgui\/bookwindow\.hpp"/);
  srcNoMatch(src.replace(/#ifdef OMW_TEST_HOOKS[\s\S]*?#endif/g, ''), /testScrollWindow|testBookWindow|"take"/, 'release builds carry none of it');
  srcNoMatch(hooks, /dynamic_cast<[^>]*>\(MWBase::Environment/, 'no cast on an Environment getter (the bake-5 trap)');
});

test('the quest bot has bot:take', opts, () => {
  const qb = read(files.questbot);
  srcMatch(qb, /if text == 'take'(?: or text == '\w+')* then return \{ kind = text \} end/);
  srcMatch(qb, /function steps\.take\(p\)[\s\S]*?cppCall\('take'\)/);
});
