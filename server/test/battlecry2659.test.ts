// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2659: the simulator picks what its people shout in a fight, and asked its own idle body for the race, the sex, the health and the place of "the player": the cries that are meant for
// somebody (an insult to one's race, a word to one who is nearly dead) were never heard. The wiring is read here; what is heard needs the game.
import test from 'node:test';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILTER = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwdialogue', 'filter.cpp');
const opts = existsSync(FILTER) ? {} : { skip: 'openmw/ is not part of the server image' };
const code = (): string => readFileSync(FILTER, 'utf8').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');

test('finding 2659: on the simulator the player a line asks about is the one this actor fights; anywhere else it is the player', opts, () => {
  srcMatch(code(), /MWWorld::Ptr playerMeant\(const MWWorld::Ptr& actor\) \{ MWWorld::Ptr foe; if \(MWMP::isSimPeer\(\) && [^;]*getCombatTarget\(foe\) && MWMP::isAvatar\(foe\.getCellRef\(\)\.getRefNum\(\)\)\) return foe; return MWMechanics::getPlayer\(\); \}/);
});

test('finding 2659: ...for the place, the race (the number the game\'s start script gives it), the health and the sex', opts, () => {
  const c = code();
  srcMatch(c, /getCellName\(playerMeant\(mActor\)\.getCell\(\)\)/);
  srcMatch(c, /ciEqual\(select\.getName\(\), "pcrace"\)\) return select\.selectCompare\(raceNumber\(meant\)\);/);
  srcMatch(c, /\{ "Argonian", "Breton", "Dark Elf", "High Elf", "Imperial", "Khajiit", "Nord", "Orc", "Redguard", "Wood Elf" \}/);
  srcMatch(c, /Function_PcHealthPercent: \{ MWWorld::Ptr player = playerMeant\(mActor\);/);
  srcMatch(c, /Function_PcGender: return playerMeant\(mActor\)\./);
  srcMatch(c, /Function_SameRace: [^;]*; return [^;]*== playerMeant\(mActor\)\./);
});

test('finding 2659: a page\'s own PCRace is left as its script set it', opts, () => {
  srcMatch(code(), /meant != MWMechanics::getPlayer\(\) && /);
  srcNoMatch(code(), /setGlobalInt\([^)]*pcrace/i);
});
