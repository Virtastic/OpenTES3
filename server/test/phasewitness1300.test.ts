// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1300: A FIGURE FROM SOMEBODY ELSE'S STORY SEES NOTHING OF MINE. A private copy of an NPC
// (a translucent figure on the client, another phase's copy on the sim peer) does not share the
// criminal's phase. The witness test compared the witness with the VICTIM only, and the sneak sign,
// GetDetected without an observer and the werewolf witnesses compared nothing. The engine is not
// compiled in this suite, so the rule is checked by shape (as werewolfwitness.test.ts does).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { srcMatch } from './srcassert';

const MECH = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'openmw', 'apps', 'openmw', 'mwmechanics');
const MGR = join(MECH, 'mechanicsmanagerimp.cpp');
const ACT = join(MECH, 'actors.cpp');
const skip = existsSync(MGR) && existsSync(ACT) ? false : 'no engine tree here (the server image)';

function between(src: string, from: string, to: string): string {
  const i = src.indexOf(from);
  assert.ok(i >= 0, `not found: ${from}`);
  const j = src.indexOf(to, i + from.length);
  assert.ok(j > i, `no end after: ${from}`);
  return src.slice(i, j);
}

test('a witness that does not share the criminal\'s phase reports nothing; the victim itself still does', { skip }, () => {
  const cpp = readFileSync(MGR, 'utf8');
  const fn = between(cpp, 'bool MechanicsManager::canReportCrime(', '\n    }\n');
  srcMatch(fn, /if \(!ignorePhases && actor != victim && !MWMP::phasesMeet\(actorRef, criminal\.getCellRef\(\)\.getRefNum\(\)\)\)\s*return false;/);
  const calls = cpp.match(/canReportCrime\((?:neighbor|actor), victim, notWitnesses[^;{]*?\)\)/g) ?? [];
  assert.equal(calls.length, 4, 'the four witness tests');
  for (const c of calls) assert.match(c, /notWitnesses, player(, true)?\)/, `names the criminal: ${c}`);
});

test('the sneak sign, the werewolf witnesses and GetDetected skip another phase\'s actors before they look', { skip }, () => {
  const loops: [string, string, string, string][] = [
    ['sneak sign', readFileSync(ACT, 'utf8'), 'void Actors::updateSneaking(', 'getLOS(player, observer)'],
    ['GetDetected', readFileSync(ACT, 'utf8'), '// Otherwise check if any actor in AI processing range sees the target actor', 'getLOS(neighbor, actor)'],
    ['werewolf', readFileSync(MGR, 'utf8'), '// Witnesses of the player\'s transformation will make them a globally known werewolf', 'getLOS(neighbor, actor)'],
  ];
  for (const [name, src, from, los] of loops)
    assert.match(between(src, from, los), /!MWMP::phasesMeet\([^;]*\)\s*\)?\s*\n\s*continue;/, name);
});
