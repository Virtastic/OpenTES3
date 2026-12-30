// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 522: A CREATURE FAR FROM EVERY PLAYER IS HIDDEN AND STILL, AS IN THE SINGLE-PLAYER GAME.
// Beyond the actors processing range the engine hides an actor and does not move it. Another player's body
// is exempt (backlog 348). The exemption asked for "a puppet with no content RefNum", which every creature
// of a levelled list is on a client: those were drawn and fell from the spawn marker, while the sim peer's
// copy slept at the marker's height, and were snapped up again every 2 s (live: 369 of 383 far-gap snaps).
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { srcMatch, srcNoMatch } from './srcassert';
import { tmpDir } from './tmpdirs';
import { PARTY_MAX } from '../src/core/social';

const ACTORS = fileURLToPath(new URL('../../openmw/apps/openmw/mwmechanics/actors.cpp', import.meta.url));
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const skip = existsSync(ACTORS) ? false : 'engine sources absent (server-only copy)';

test('finding 522: only a player\'s body is kept in range, not every puppet without a content RefNum', { skip }, () => {
  const s = readFileSync(ACTORS, 'utf8');
  srcNoMatch(s, /playerPuppet = MWMP::isPuppet\(/);
  srcMatch(s, /const bool playerPuppet = MWMP::isPlayerPuppet\(actor\.getPtr\(\)\.getCellRef\(\)\.getRefNum\(\)\);(?:\s*\/\/[^\n]*)*\s*const bool unseen = !isPlayer && offStage\(actor\.getPtr\(\)\);\s*const bool inRange = isPlayer\s*\|\| \(!unseen && \(alwaysActive \|\| playerPuppet \|\| inSimProcessingRange\(actor\.getPtr\(\)\)\)\);/);
});

test('finding 522: every body of another player carries that mark, whichever way its script starts', { skip }, () => {
  const p = readFileSync(fileURLToPath(new URL('../../openmw/files/data/scripts/mp/puppet.lua', import.meta.url)), 'utf8');
  srcMatch(p, /if ok and on and playerId ~= nil then[\s\S]{0,200}?mp\.setPlayerPuppet\(self\.object, true, playerId\)/);
  srcMatch(p, /onInit = function\(initData\)\s*playerId = initData and initData\.playerId[\s\S]{0,250}?markPuppet\(true\)/);
  srcMatch(p, /onLoad = function\(data\)\s*playerId = data and data\.playerId[\s\S]{0,400}?markPuppet\(true\)/);
});

test('finding 1512: past that range the own party and the nearest players are drawn, not everybody (host c++)', { skip: skip || !haveCxx && `no host C++ compiler (${CXX})` }, () => {
  const mwmp = fileURLToPath(new URL('../../openmw/apps/openmw/mwmp', import.meta.url));
  const out = tmpDir('omw-farplayers-');
  try {
    const exe = join(out, 'farplayers_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', mwmp, '-o', exe, join(mwmp, 'test', 'farplayers_test.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('finding 1512: the engine chooses once a frame, and a chosen body fades where the land ends', { skip }, () => {
  const s = readFileSync(ACTORS, 'utf8');
  assert.equal(s.split(' chooseFarPlayers();').length - 1, 1, 'called once');
  assert.ok(s.indexOf(' chooseFarPlayers();') < s.indexOf('const bool playerPuppet = MWMP::isPlayerPuppet('), 'before the actors are updated');
  const fn = s.slice(s.indexOf('void Actors::updateVisibility('), s.indexOf('void Actors::removeActor('));
  const chosen = fn.search(/if \(mFarPlayers\.shows\(ptr\.getCellRef\(\)\.getRefNum\(\)\)\)\s*actorsProcessingRange = std::max\(actorsProcessingRange, mFarPlayersLand\);/);
  assert.ok(chosen > 0 && chosen < fn.indexOf('dist > actorsProcessingRange'), 'before the range is asked'); // (OT3-3383 hides some before any range)
  // An invisible or chameleon friend stays so: the distance can only take away from what the spell leaves.
  const c = readFileSync(fileURLToPath(new URL('../../openmw/apps/openmw/mwmechanics/character.cpp', import.meta.url)), 'utf8');
  srcMatch(c.slice(c.indexOf('void CharacterController::setVisibility(')), /visibility = std::min\(visibility, alpha\);/);
});

// OT3-3529: 5 on low (8 before) and on built-in graphics (24 before): the rest of a full party.
test('finding 1512, OT3-3529: 5 places on low and on built-in graphics, 24 on mid, all on high', { skip }, () => {
  const html = readFileSync(fileURLToPath(new URL('../../play/index.html', import.meta.url)), 'utf8');
  for (const [tier, n] of [['low', 5], ['mid', 24], ['high', 256]] as const)
    srcMatch(html, new RegExp(`\\n +${tier}: +\\{ vd: [^\\n]* farPlayers: '${n}',`));
  srcMatch(html, /'far players = ' \+ TIER\.farPlayers \+/);
  srcMatch(html, /if \(\+tier\.farPlayers > 5\) t\.farPlayers = '5';/);
  assert.ok(PARTY_MAX - 1 <= 5, `a party of ${PARTY_MAX} does not fit into 5 places`);
});
