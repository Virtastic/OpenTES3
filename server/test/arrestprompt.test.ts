// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1083: a guard who has just reached a wanted avatar is still making his arrest. In single
// player the arrest dialogue opens in the arrival's frame, so no blow can land on him before it;
// on the sim peer the owner's dialogue opens a round trip later, and a swing released in that gap
// (live 2026-12-01: 0.4 s after the arrival, twice) was a fresh assault, +40, and the guard fought
// instead of arresting. openmw/apps/openmw/mwmp/arrestprompt.hpp is compiled with the host c++ on
// the live timings; the wiring checks pin where the engine asks it. Skips when openmw/ is absent
// (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const HDR = join(MWMP, 'arrestprompt.hpp');
const MECH = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'mechanicsmanagerimp.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(HDR)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "arrestprompt.hpp"
#include <cstdio>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    MWMP::ArrestPrompts<int> p;
    const int control = 577, guard = 128967, other = 128965;
    // Live 04:00:20.755: the guard reached Control (bounty 40); the next blow landed at 21.204.
    p.reached(control, guard, 20.755);
    CHECK(p.pending(control, guard, 21.204, 40));
    // Live 04:02:05.117 -> the blow at 05.518 (bounty 120).
    p.reached(control, other, 125.117);
    CHECK(p.pending(control, other, 125.518, 120));
    // Before any arrival, another guard, another avatar: an ordinary blow (a crime as in vanilla).
    CHECK(!p.pending(control, guard, 20.700, 40));
    CHECK(!p.pending(control, 42, 21.204, 40));
    CHECK(!p.pending(999, guard, 21.204, 40));
    // A paid fine closes it at once: the next blow is an assault again.
    CHECK(!p.pending(control, guard, 21.300, 0));
    // The window is short: past it the blow is a crime again, not a shield for free hits.
    CHECK(!p.pending(control, guard, 20.755 + MWMP::kArrestPromptSec, 40));
    CHECK(!p.pending(control, guard, 30.0, 40));
    CHECK(MWMP::kArrestPromptSec >= 1.0 && MWMP::kArrestPromptSec <= 5.0);
    // A new arrival opens it again, and old entries are pruned.
    p.reached(control, guard, 200.0);
    CHECK(p.pending(control, guard, 201.0, 40));
    CHECK(p.size() == 1);
    // Finding 1865: arrivals are forwarded once in eight seconds a player (several guards, one window), and a paid fine ends that:
    // the next theft, two seconds later beside the same guard, is an arrest again. For less than 1000 gold he does not come a second time.
    MWMP::ArrestForwards<int> f;
    CHECK(f.due(control, 100.0));
    CHECK(!f.due(control, 102.0)); // the second guard, the window is open
    CHECK(f.due(999, 102.0)); // somebody else's arrest is their own
    f.paid(control);
    CHECK(f.due(control, 104.0));
    CHECK(!f.due(control, 111.9));
    CHECK(!f.due(999, 109.9)); // and one player's fine ends nobody else's
    CHECK(f.due(control, 112.0));
    // Finding 3863: a guard who comes to a fight another guard has with an outlaw of 5000 or more joins it; he opens no window.
    CHECK(MWMP::joinsTheFight(6000, true) && MWMP::joinsTheFight(5000, true));
    CHECK(!MWMP::joinsTheFight(6000, false)); // the first one still says his line
    CHECK(!MWMP::joinsTheFight(4999, true)); // a fine or jail can still end it
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('OT3-1083: a blow in the gap between a guard reaching the avatar and its arrest dialogue is inside the prompt (host c++)', opts, () => {
  const out = tmpDir('omw-arrest-');
  try {
    const src = join(out, 'arrestprompt_test.cpp');
    const exe = join(out, 'arrestprompt_test');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-1083: actorAttacked asks the prompt before the assault and the fight; recordArrest opens it', existsSync(MECH) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const mech = readFileSync(MECH, 'utf8');
  const body = mech.slice(mech.indexOf('bool MechanicsManager::actorAttacked('));
  const gate = body.indexOf('MWMP::arrestPromptPending(');
  const crime = body.indexOf('commitCrime(attacker, target, MWBase::MechanicsManager::OT_Assault)');
  const fight = body.indexOf('startCombat(target, attacker');
  assert.ok(gate > 0, 'actorAttacked does not ask arrestPromptPending');
  assert.ok(crime > gate && fight > gate, 'the prompt must be asked before the assault and the fight-back');
  srcMatch(body.slice(gate, crime), /return true;/);
  const puppets = readFileSync(join(MWMP, 'puppets.cpp'), 'utf8');
  const rec = puppets.slice(puppets.indexOf('void recordArrest('));
  const cooldown = rec.indexOf('arrestForwards().due(');
  const opened = rec.indexOf('arrestPrompts().reached(');
  assert.ok(opened > 0 && opened < cooldown, 'every arrival opens the window, before the forward cooldown can return');
  const set = puppets.slice(puppets.indexOf('void setAvatarBounty('));
  srcMatch(set.slice(0, set.indexOf('\n    }\n')), /if \(bounty <= 0\)\s*arrestForwards\(\)\.paid\(ref\);/, 'finding 1865: a paid fine must end the wait between two arrests');
});

test('finding 3863: a guard who sees an outlaw fight another guard joins in, and opens no window', existsSync(MECH) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const actors = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'actors.cpp'), 'utf8');
  const body = actors.slice(actors.indexOf('void Actors::updateCrimePursuit('));
  const joins = body.indexOf('MWMP::joinsTheFight('), attack = body.indexOf('if (joins || bounty >= cutoff * iCrimeThresholdMultiplier)'), arrest = body.indexOf('stack(AiPursue(criminal), ptr)');
  assert.ok(joins > 0 && attack > joins && arrest > attack, `${joins} ${attack} ${arrest}`);
  srcMatch(body.slice(0, attack), /const bool joins = bounty >= MWMP::kDeathWarrant && MWMP::isAvatar\(criminal\.getCellRef\(\)\.getRefNum\(\)\)/, 'the local player keeps the original way');
});
