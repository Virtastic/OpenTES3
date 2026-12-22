// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 522: A CREATURE FAR FROM EVERY PLAYER IS HIDDEN AND STILL, AS IN THE SINGLE-PLAYER GAME.
// Beyond the actors processing range the engine hides an actor and does not move it. Another player's body
// is exempt (backlog 348). The exemption asked for "a puppet with no content RefNum", which every creature
// of a levelled list is on a client: those were drawn and fell from the spawn marker, while the sim peer's
// copy slept at the marker's height, and were snapped up again every 2 s (live: 369 of 383 far-gap snaps).
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { srcMatch, srcNoMatch } from './srcassert';

const ACTORS = fileURLToPath(new URL('../../openmw/apps/openmw/mwmechanics/actors.cpp', import.meta.url));
const skip = existsSync(ACTORS) ? false : 'engine sources absent (server-only copy)';

test('finding 522: only a player\'s body is kept in range, not every puppet without a content RefNum', { skip }, () => {
  const s = readFileSync(ACTORS, 'utf8');
  srcNoMatch(s, /playerPuppet = MWMP::isPuppet\(/);
  srcMatch(s, /const bool playerPuppet = MWMP::isPlayerPuppet\(actor\.getPtr\(\)\.getCellRef\(\)\.getRefNum\(\)\);\s*const bool inRange = isPlayer \|\| alwaysActive \|\| playerPuppet \|\| inSimProcessingRange\(actor\.getPtr\(\)\);/);
});

test('finding 522: every body of another player carries that mark, whichever way its script starts', { skip }, () => {
  const p = readFileSync(fileURLToPath(new URL('../../openmw/files/data/scripts/mp/puppet.lua', import.meta.url)), 'utf8');
  srcMatch(p, /if ok and on and playerId ~= nil then[\s\S]{0,200}?mp\.setPlayerPuppet\(self\.object, true, playerId\)/);
  srcMatch(p, /onInit = function\(initData\)\s*playerId = initData and initData\.playerId[\s\S]{0,250}?markPuppet\(true\)/);
  srcMatch(p, /onLoad = function\(data\)\s*playerId = data and data\.playerId[\s\S]{0,400}?markPuppet\(true\)/);
});
