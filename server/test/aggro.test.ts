// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1077: the sim peer's threat table (openmw/apps/openmw/mwmp/aggro.{hpp,cpp}) is compiled with
// the host c++ together with its driver (mwmp/test/aggro_test.cpp) and run: pulling, switching
// with 110%/130% hysteresis, decay and drops (range, invisibility, death, another room or phase,
// disconnect), owner credit for pets, split healing and buff credit, one table per actor copy,
// and the OPENMW_MP_AGGRO tunables string. Skips when openmw/ is absent (the server image) or no
// host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const SRC = join(MWMP, 'aggro.cpp');
const DRIVER = join(MWMP, 'test', 'aggro_test.cpp');
const MECH = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(SRC)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

test('OT3-1077: the threat table switches, holds, decays, drops and credits owners (host c++)', opts, () => {
  const out = tmpDir('omw-aggro-');
  try {
    const exe = join(out, 'aggro_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, DRIVER, SRC],
      { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

// The engine obeys and feeds it: a source pin, so a refactor that drops a hook fails here and not
// only in a four-hour sweep.
test('OT3-1077: the engine feeds the table (onHit, spell ticks, the fork\'s first blow) and AiSequence obeys it',
  existsSync(SRC) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
    const read = (...p: string[]) => readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', ...p), 'utf8');
    for (const f of ['npc.cpp', 'creature.cpp']) {
      const s = read('mwclass', f);
      srcMatch(s, /Threat::notePull\(ptr, attacker\)/, `${f}: a hit attempt pulls`);
      srcMatch(s, /Threat::noteDamage\(\s*ptr, attacker, healthDamage/, `${f}: health damage adds threat`);
    }
    srcMatch(read('mwmechanics', 'spelleffects.cpp'), /Threat::noteMagic\(target, caster, stats\.getHealth\(\)\.getCurrent\(\) - healthBefore/);
    srcMatch(read('mwmp', 'luabindings.cpp'), /Threat::notePull\(v, a\)/);
    const seq = read('mwmechanics', 'aisequence.cpp');
    srcMatch(seq, /Threat::chooseTarget\(actor, \*this, targets, vanilla, duration\)/);
    srcMatch(seq, /Threat::idle\(actor, \*this\)/);
    // The fight that ends under the table (its last target vanished) resets the actor too.
    assert.ok((seq.match(/Threat::idle\(actor, \*this\)/g) ?? []).length >= 3, 'idle on an empty sequence, after the vanilla loop emptied it, and out of combat');
    const glue = readFileSync(join(MECH, 'threat.cpp'), 'utf8');
    // Finding 531: out of combat, only a fight the actor fought resets (heals) it.
    srcMatch(glue, /if \(!sides\.empty\(\)\)\s+table\.noteFight\(\);/, 'a Combat package for a player side marks the fight');
    srcMatch(glue, /end = reg\.endFight\(self, calmed, [\s\S]{0,400}?if \(end != MWMP::Aggro::End::None && !seq\.isInPursuit\(\)/, 'idle resets only an ended fight');
    // Vanilla stands for guards, pursuit and crime fights; a fork's copy is its own table.
    srcMatch(glue, /isInPursuit\(\) \|\| actor\.getClass\(\)\.isClass\(actor, "Guard"\)/);
    srcMatch(glue, /!victim\.getClass\(\)\.isClass\(victim, "Guard"\)/, 'no table is kept for a guard');
    srcMatch(glue, /avatarBounty\(front\.getCellRef\(\)\.getRefNum\(\)\) > 0/);
    srcMatch(glue, /phasesMeet\(actor\.getCellRef\(\)\.getRefNum\(\), body\.getCellRef\(\)\.getRefNum\(\)\)/);
    // A disconnect (the avatar registry lets the body go a frame before the table's tick): the drop
    // names the player by the id seen while the body was there, and stops the fight with the gone
    // body by its key, so the reset forgives and heals (s1310 on fb7ea79e: pid=0, fights=1 healed=0).
    srcMatch(glue, /registry\(\)\.playerOf\(k, MWMP::avatarPlayer\(refOf\(k\)\)\)/, 'pidOf remembers the id');
    srcMatch(glue, /if \(!p\.exists\)\s+return p;\s+pidOf\(k\);/, 'the presence check refreshes the id while the body is here');
    srcMatch(glue, /if \(onSide\(target, k\)\)\s+stop\.push_back\(target\);/, 'a drop stops the fight with the gone body');
    srcMatch(glue, /keyOf\(target\) == k \|\| ownerKeyOf\(target\) == k/);
    // Finding 1144: vanilla's canFight and the weapon's reach are asked of the body it would fight; a wound-up blow or a knockdown is no standstill.
    srcMatch(glue, /own\.getAttackingOrSpell\(\) \|\| own\.getKnockedDown\(\) \|\| own\.isParalyzed\(\)\)\s+table\.noteActs\(\);/);
    srcMatch(glue, /foe = side != sides\.end\(\) \? targets\[side->second\.index\] : body;[\s\S]{0,300}?p\.fightable = isTargetMagicallyHidden\(foe\) \|\| canFight\(actor, foe\);\s+p\.inReach = getMaxAttackDistance\(actor\) > getDistanceMinusHalfExtents\(actor, foe\);/);
    // Finding 2250: a player's creature that still fights keeps the side in the table, and is struck when the player cannot be.
    srcMatch(glue, /p = MWMP::Aggro::withPet\(p, side->second\.pet < std::numeric_limits<float>::max\(\), side->second\.pet\);\s+\}\s+if \(probe && p\.alive/);
    srcMatch(glue, /keyOf\(targets\[i\]\) != owner && d < s\.pet && fights\(targets\[i\]\)\s+&& targets\[i\]\.getClass\(\)\.getCreatureStats\(targets\[i\]\)\.getAiSequence\(\)\.isInCombat\(actor\)\)/, 'a creature that does not fight holds nobody');
    srcMatch(glue, /fights\(body\) && !isTargetMagicallyHidden\(body\) && canFight\(actor, body\)/, 'no roll of the dice in the order of the bodies');
    srcMatch(glue, /betterBody\(can == 1, d, s\.fightable == 1, s\.dist\)/);
    // Finding 2251: a Calm or a Command ends the fight and leaves the wounds, as in the original.
    srcMatch(glue, /const bool calmed = [^;]*CalmHumanoid[^;]*CalmCreature[^;]*;[\s\S]{0,900}?reset\(actor, seq, end == MWMP::Aggro::End::Left\);/);
    // OT3-3409: the friends of a commanded one stop as well, and keep their wounds; a summon fights on for a player who lies dead or is through a door.
    assert.equal((seq.match(/Threat::noteTruce\(ally\);[^\n]*\n\s*ally\.getClass\(\)\.getCreatureStats\(ally\)\.getAiSequence\(\)\.stopCombat\(/g) ?? []).length, 2, 'said before the fight is taken off');
    srcMatch(glue, /onlySummons\(p, side->second\.summon && !side->second\.other\);\s+p = MWMP::Aggro::withPet\(/);
    srcMatch(glue, /summonerOf\(body\.getCellRef\(\)\.getRefNum\(\)\);\s+return master\.isSet\(\) && [^;]* == owner;/);
    // ...and a hireling the server names, by the record; everybody else who follows may be needed by a quest.
    srcMatch(glue, /for \(const std::string& id : tunables\(\)\.hired\)\s+v\.push_back\(ESM::RefId::stringRefId\(id\)\);/);
    srcMatch(glue, /\(isSummonOf\(targets\[i\], owner\) \|\| isHired\(targets\[i\]\) \? s\.summon : s\.other\) = true;/);
    const cmake = read('CMakeLists.txt');
    srcMatch(cmake, /inbounddecode aggro/);
    srcMatch(cmake, /summoning\s+threat/);
  });
