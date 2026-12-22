// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 169 (OT3-1643): online, the client never saves, loads or starts a New Game, for
// the whole session -- a drop or a server restart's reconnect window included. The old guard read
// the socket's Joined state, so F5/F9 and the menu's Save/Load/New Game worked while it redialled.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const root = new URL('../../openmw/apps/openmw/', import.meta.url);
const opts = existsSync(root) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (f: string) => (existsSync(root) ? readFileSync(new URL(f, root), 'utf8') : '');

function body(src: string, sig: string): string {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, sig + ' present');
  const open = src.indexOf('{', i);
  let depth = 0;
  for (let k = open; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return src.slice(open, k + 1);
  }
  throw new Error('unbalanced ' + sig);
}

test('save, load and the death prompt refuse for the whole online session', opts, () => {
  const s = read('mwstate/statemanagerimp.cpp');
  srcMatch(body(s, 'bool isOnlineSession()'), /getenv\("OPENMW_MP_URL"\) != nullptr/);
  for (const sig of [
    'void MWState::StateManager::saveGame(',
    'void MWState::StateManager::loadGame(const Character* character',
    'void MWState::StateManager::askLoadRecent()',
  ]) {
    const b = body(s, sig);
    const guard = b.indexOf('if (isOnlineSession())');
    assert.ok(guard >= 0, sig + ' guards on the online session');
    srcNoMatch(b.slice(0, guard), /cleanup\(\)|writer\.|pushGuiMode/, sig + ' guards first');
    srcNoMatch(b, /State::Joined/, sig + ' no longer keys on the socket state');
  }
});

test('the main menu drops New Game, Save and Load for the whole online session', opts, () => {
  const m = read('mwgui/mainmenu.cpp');
  srcMatch(m, /const bool mpJoined = std::getenv\("OPENMW_MP_URL"\) != nullptr;/);
  srcNoMatch(m, /mpJoined = MWMP::NetManager::instance\(\)\.state\(\) == MWMP::NetManager::State::Joined/);
  for (const id of ['newgame', 'savegame', 'loadgame'])
    srcMatch(m, new RegExp('!mpJoined[\\s\\S]{0,400}buttons\\.emplace_back\\("' + id + '"\\)'), id);
});
