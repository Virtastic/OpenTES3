// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 1752 and 1753. 1752: a guard running to arrest somebody, or somebody who walks with another player, wished every bystander
// a good day on the way. The copy on a bystander's page wanders as far as it knows: the chase is on no copy (finding
// 561) and a stranger's companion reads "no package" (OT3-530). The original lets neither greet nor chat. The
// peer now says the chase (`ap.ch`; peerfights.test.ts has the server's side). Skips when openmw/ is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const OMW = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const src = existsSync(join(OMW, 'mwmechanics', 'actors.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string) => readFileSync(join(OMW, p), 'utf8');

test('finding 1752: neither a greeting nor an idle line from a copy whose real self is busy', src, () => {
  const s = read('mwmechanics/actors.cpp');
  srcMatch(s, /void Actors::playIdleDialogue\([\s\S]{0,900}?\|\| MWMP::isPuppetBusy\([^\n]*\n\s*return;/);
  srcMatch(s, /void Actors::updateGreetingState\([\s\S]{0,1400}?\|\| MWMP::isPuppetBusy\([^\n]*\n\s*\{\s*actorState\.setTurningToPlayer\(false\);/);
});

test('finding 1753: a copy of a guard starts no chase and no fight over the bounty by itself', src, () => {
  const s = read('mwmechanics/actors.cpp');
  const at = s.indexOf('void Actors::updateCrimePursuit(');
  const body = s.slice(at, s.indexOf('\n    }\n', at));
  srcMatch(body, /if \(MWMP::judgesItsFights\(ptr\.getCellRef\(\)\.getRefNum\(\)\) && actorClass\.isClass\(ptr, "Guard"\)/);
  // What ends a chase stays for everybody: a paid fine calms the copy too.
  assert.ok(body.indexOf('npcStats.getCrimeId() != -1') > body.indexOf('judgesItsFights'));
});

test('finding 1752: the peer names the player a guard goes to arrest, and tells it when it changes', src, () => {
  const s = read('mwmp/luabindings.cpp');
  srcMatch(s, /getTypeId\(\) == MWMechanics::AiPackageTypeId::Pursue\)[\s\S]{0,200}?out\.mChasesPlayer = /);
  srcMatch(s, /addInt\(running\.mChasesPlayer\);/);
  srcMatch(read('mwmp/puppets.cpp'), /isPuppetBusy[\s\S]{0,160}?mCompanion \|\| it->second\.mChasing/);
});
