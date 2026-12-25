// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2658: near the spot where the simulator's own idle body stands, beasts and bandits began a fight with that body, and the companion script turned it on the nearest player, whether he was
// seen, hidden, sneaking or liked. The wiring is read here; whether somebody sneaks past needs the game.
import test from 'node:test';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..', 'openmw');
const ACTORS = join(ROOT, 'apps', 'openmw', 'mwmechanics', 'actors.cpp');
const opts = existsSync(ACTORS) ? {} : { skip: 'openmw/ is not part of the server image' };
const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');

test('finding 2658: nobody picks a fight with the simulator\'s idle body, before any other question is asked', opts, () => {
  srcMatch(code(ACTORS), /const MWWorld::Ptr& other = otherActor\.getPtr\(\); if \(other == player && MWMP::isSimPeer\(\)\) continue; if \(beyondEngageRange\(actor\.getPtr\(\), other\)\) continue;/);
});

test('finding 2658: a page, single player and every player\'s body on the simulator are judged as before', opts, () => {
  srcMatch(code(ACTORS), /engageCombat\(actor\.getPtr\(\), other, cachedAllies, other == player \|\| MWMP::isAvatar\(other\.getCellRef\(\)\.getRefNum\(\)\)\);/);
});

test('finding 2658: a script\'s "StartCombat Player" on that body is still handed to a player', opts, () => {
  srcMatch(readFileSync(join(ROOT, 'files', 'data', 'scripts', 'mp', 'companion.lua'), 'utf8'), /shared\.dummyCombatRetarget\(targets,/);
});
