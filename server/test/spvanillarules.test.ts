// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1092: three rules the shared world needs were also taken in single player, where the original's hold. The
// engine is not compiled here, so the source is read: each asks where it runs before it leaves the original's way.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const src = { skip: existsSync(join(APP, 'mwworld', 'weather.cpp')) ? false : 'no engine tree here (the server image)' };
function body(file: string, sig: string): string {
  const s = readFileSync(join(APP, file), 'utf8').replace(/\/\/[^\n]*/g, '');
  const i = s.indexOf(sig);
  assert.ok(i >= 0, 'found: ' + sig);
  let depth = 0;
  for (let k = s.indexOf('{', i); k < s.length; k++) {
    if (s[k] === '{') depth++;
    else if (s[k] === '}' && --depth === 0) return s.slice(i, k + 1);
  }
  throw new Error('unbalanced: ' + sig);
}

test('finding 1092: the sun burns an NPC under the sky on screen, not under the last ChangeWeather', src, () => {
  srcMatch(body('mwworld/weather.cpp', 'float WeatherManager::getSunVisibilityIn('),
    /^[^{]*\{\s*if \(!MWMP::isSimPeer\(\) && !MWMP::isClient\(\)\)\s*return getSunVisibility\(\);/);
});

test('finding 1092: PlaceAtMe beside a solid object counts that object as a wall', src, () => {
  const spot = body('mwworld/worldimp.cpp', 'osg::Vec3f World::spotBeside(');
  srcMatch(spot, /const std::vector<ConstPtr> own = multiplayer \? std::vector<ConstPtr>\{ reference \} : std::vector<ConstPtr>\{\};/);
  assert.equal(spot.split(', own, {},').length - 1, 2, 'both rays');
  assert.ok(!spot.includes('{ reference }, {}'), 'no ray ignores the object itself in single player');
});

test('finding 1092: a water command moves the water of the cell the player is in', src, () => {
  srcMatch(body('mwscript/cellextensions.cpp', 'static MWWorld::CellStore* waterScriptCell('),
    /MWWorld::CellStore\* players = [^;]*;\s*if \(!MWMP::isSimPeer\(\) && !MWMP::isClient\(\)\)\s*return players;/);
});

// Finding 1095: the online game's Social hub has a key (O). In single player there is no hub: no row in Options > Controls.
test('finding 1095: single player has no Social key among its controls', src, () => {
  srcMatch(body('mwgui/settingswindow.cpp', 'void SettingsWindow::updateControlsBox('),
    /if \(desc\.empty\(\) \|\| \(action == MWInput::A_Social && !MWMP::isClient\(\)\)\)\s*continue;/);
});
