// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3644, ?onename=1: a friend's name stood there twice, on our plate and on the game's own label under the crosshair. The plate's
// side (whose goes, nobody else's moves, no flicker, the chat line and the countdown stay) runs in the Lua runner; that the page
// writes the setting is in outdoorlooks.test.ts. Here: the engine's side of the wire, whom the label names and that it is asked.
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const OMW = join(import.meta.dirname, '..', '..', 'openmw');
const read = (p: string) => readFileSync(join(OMW, ...p.split('/')), 'utf8');
const opts = existsSync(join(OMW, 'components')) ? {} : { skip: 'openmw/ is not part of the server image' };

test('the label over the picture is noted afresh every frame, and only that one, not a window\'s', opts, () => {
  const tips = read('apps/openmw/mwgui/tooltips.cpp');
  srcMatch(tips, /void ToolTips::update\(float frameDuration\)\s*\{\s*MWMP::worldLabel\(\) = \{\};/, 'forgotten first, so an old label hides nobody');
  srcMatch(tips, /void ToolTips::clear\(\)\s*\{\s*MWMP::worldLabel\(\) = \{\};/);
  srcMatch(tips, /if \(!image\)\s*info\.icon\.clear\(\);\s*else[^\n]*\s*MWMP::worldLabel\(\) = mFocusObject\.getCellRef\(\)\.getRefNum\(\);/);
});

test('Lua hears the same id as obj.id, and nothing while the switch or the HUD is off', opts, () => {
  srcMatch(read('apps/openmw/mwmp/luabindings.cpp'),
    /api\["labelled"\][^{]*\{\s*if \(!Settings::game\(\)\.mWebOneName \|\| !worldLabel\(\)\.isSet\(\)\s*\|\| !MWBase::Environment::get\(\)\.getWindowManager\(\)->isHudVisible\(\)\)\s*return sol::nullopt;\s*return worldLabel\(\)\.toString\(\);/);
  srcMatch(read('apps/openmw/mwgui/windowmanagerimp.cpp'), /mToolTips->setVisible\(mHudEnabled && /, 'the label is hidden with the HUD, and only then the plate is the one name left');
  srcMatch(read('apps/openmw/mwlua/objectbindings.cpp'), /objectT\["id"\][^\n]*o\.id\(\)\.toString\(\)/);
  srcMatch(read('components/settings/categories/game.hpp'), /mWebOneName\{ mIndex, "Game", "web one name" \}/);
  srcMatch(read('files/settings-default.cfg'), /^web one name = false$/m, 'off for everybody but who asks');
});

test('the plates ask the engine, and do without where it cannot answer', opts, () => {
  const lua = read('files/data/scripts/mp/nameplates.lua');
  srcMatch(lua, /labelled = okMp and mpapi and mpapi\.labelled and function\(\)/);
  srcMatch(lua, /pcall\(mpapi\.labelled\)/);
});
