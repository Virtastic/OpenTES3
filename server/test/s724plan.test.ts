// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1028 (s724 on 88b3e8a1, try 1): A DIED ALONE IN THE EMPTY BLODSKAAL'S HOUSE on the second wolf
// night. The owner's engine doubles its health maximum at the change (fWereWolfHealth) and claims
// the new base; the peer's avatar doubled ITSELF as well (MechanicsManager::setWerewolf, the avatar
// branch), so the body stood at 2060 for a 1030 wolf ("state.werewolf_health before 2060 after
// 1030"). Its report became the record, the owner's own 1030 came back as a halving, the server sent
// it to the body as g = -1030 (fixed in playerstate.ts, avatarstats.test.ts), the body already at
// 1030 went to 0, and A respawned in Seyda Neen 0.34 s later; B's puppet row of A went with it and
// the scenario timed out as "A is still a wolf in the morning". The engine is not compiled in this
// suite, so its half is checked by shape (as werewolfwitness.test.ts does); the scenario's half is
// that a death now fails by name before B's view of A is waited on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MECH = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'mechanicsmanagerimp.cpp');
const UTIL = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'actorutil.cpp');
const UTILH = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'actorutil.hpp');
const SCEN = join(ROOT, 'wasm-build', 'mp-scenarios', 's724-lycanthropy-stay-or-cure.mjs');
const noEngine = existsSync(MECH) && existsSync(UTIL) && existsSync(UTILH) ? false : 'no engine tree here (the server image)';
const noScenario = existsSync(SCEN) ? false : 'wasm-build/ is not in this build context';

test('the avatar\'s form change leaves its health maximum to the owner\'s claim', { skip: noEngine }, () => {
  const cpp = readFileSync(MECH, 'utf8');
  const i = cpp.indexOf('MWMP::isAvatar(actor.getCellRef().getRefNum()))');
  assert.ok(i >= 0, 'the avatar branch of setWerewolf is where this test expects it');
  const branch = cpp.slice(i, cpp.indexOf('if (actor == player->getPlayer())', i));
  srcMatch(branch, /applyWerewolfStats\(actor, false\);/, 'the avatar\'s change into the wolf does not scale its health');
  srcMatch(branch, /restoreWerewolfStats\(actor, false\);/, 'nor does its change back');
  // The owner's own engine still scales (its claim is what reaches the avatar).
  const own = cpp.slice(cpp.indexOf('if (actor == player->getPlayer())', i));
  srcMatch(own, /applyWerewolfStats\(actor\);/);
  srcMatch(own, /restoreWerewolfStats\(actor\);/);
  const util = readFileSync(UTIL, 'utf8');
  for (const [fn, op] of [['applyWerewolfStats', '*'], ['restoreWerewolfStats', '/']] as const) {
    const body = util.slice(util.indexOf(`void ${fn}(const MWWorld::Ptr& actor, bool scaleHealth)`));
    assert.ok(body.length < util.length, `${fn} takes scaleHealth`);
    const scale = body.slice(0, body.indexOf('fWereWolfHealth') + 40);
    srcMatch(scale, new RegExp(`if \\(scaleHealth\\)\\s*creatureStats\\.setHealth\\(health\\.getBase\\(\\) \\${op} gmst`), `${fn} scales health only when asked`);
  }
  const hpp = readFileSync(UTILH, 'utf8');
  srcMatch(hpp, /void applyWerewolfStats\(const MWWorld::Ptr& actor, bool scaleHealth = true\);/);
  srcMatch(hpp, /void restoreWerewolfStats\(const MWWorld::Ptr& actor, bool scaleHealth = true\);/);
});

test('s724 fails a wolf-night death by name before it waits on B\'s view of A', { skip: noScenario }, () => {
  const s = readFileSync(SCEN, 'utf8');
  // Each morning: the rest to 08:00, then the deaths, then B's view of A's form.
  const firstMorning = s.indexOf("await b.waitFor(`${wolfRow(idA)}.were === false`, 90_000, 'A stayed a wolf by day')");
  const firstCheck = s.lastIndexOf('noDeath(ctx, a.name', firstMorning);
  assert.ok(firstMorning > 0 && firstCheck > 0, 'the first morning checks A\'s deaths');
  assert.ok(firstCheck > s.lastIndexOf('await restTo(ctx, a, 8);', firstMorning), 'after the rest and before B\'s view');
  const second = s.indexOf('B sees A human again in the morning');
  assert.ok(second > 0, 'the second morning waits on B\'s view of A');
  const lastRest = s.lastIndexOf('await restTo(ctx, a, 8);', second);
  const deaths = s.slice(lastRest, second);
  srcMatch(deaths, /noDeath\(ctx, a\.name, 'during the wolf nights'\);/, 'A\'s deaths are checked before B\'s view of A');
  srcMatch(deaths, /noDeath\(ctx, b\.name, 'during the wolf nights'\);/, 'and B\'s');
});
