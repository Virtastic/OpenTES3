// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2653: SOMEBODY A TALK HAS SET ON THE PLAYER ATTACKS WHEN IT ENDS. A taunt and many a line only raise the Fight; the
// rest is the engine's aggression check, which a page's copy has not had since finding 1433. The page's half is in the Lua runner
// ("finding 2653"); here the engine's half, read in the source, and the lines of the three games that depend on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, morrowind } from './esmfacts';
import { srcMatch } from './srcassert';

const ENG = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const src = existsSync(ENG) ? {} : { skip: 'openmw/ is not part of the server image' };

test('finding 2653: the engine answers by the original\'s own check, for a page\'s copy only, and picks no fight itself', src, () => {
  const lua = readFileSync(join(ENG, 'mwmp', 'luabindings.cpp'), 'utf8');
  const body = /api\["wouldFightUs"\] = [\s\S]*?\n        \};/.exec(lua)?.[0] ?? '';
  srcMatch(body, /if \(!isClient\(\)/); // never the simulator, never single player: they judge every frame
  srcMatch(body, /!isPuppet\(id\) \|\| isPlayerPuppet\(id\)/);
  srcMatch(body, /isInCombat\(player\)\)\s*return false;/); // a line's own StartCombat, or a fight the simulator has said: no second one
  // Whoever goes with a player is left out: a friend's companion by bodyMaster, which is 0 for one of ours it was not told of, and
  // ours by the set, which knows no friend's. Both are needed.
  srcMatch(body, /if \(MWMechanics::bodyMaster\(ptr\) != 0\)\s*return false;/);
  srcMatch(body, /getActorsSidingWith\(player, ours\);\s*return !ours\.contains\(ptr\) && MWMechanics::isAggressive\(ptr, player\);/);
  assert.doesNotMatch(body, /startCombat|\.stack\(/);
  // Finding 1433 stands: a copy still judges nothing by itself.
  srcMatch(readFileSync(join(ENG, 'mwmechanics', 'actors.cpp'), 'utf8'), /const bool judges = MWMP::judgesItsFights\(actor\.getPtr\(\)\);/);
});

test('finding 2653: the game\'s own lines: no taunt starts a fight itself, and Foryn Gilnith\'s last word does not either', { skip: !MW && 'no retail Data Files' }, async () => {
  const { infos } = await morrowind();
  const taunts = infos.filter((i) => i.topic.toLowerCase() === 'taunt success');
  assert.ok(taunts.length > 10, `${taunts.length} lines`);
  assert.deepEqual(taunts.filter((i) => /startcombat/i.test(i.result)).map((i) => i.id), []);
  const foryn = infos.filter((i) => i.actor.toLowerCase() === 'foryn gilnith' && /MV_DeadTaxman"?\s+85/i.test(i.result));
  assert.equal(foryn.length, 1);
  assert.match(foryn[0]!.result, /SetFight\s+100[\s\S]*Goodbye/i);
  assert.doesNotMatch(foryn[0]!.result, /StartCombat/i);
});
