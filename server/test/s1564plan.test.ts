// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1619 (s1564): the scenario's pick must be a HAND unlock. mwscript:<chest>:Unlock runs as a
// dialogue result, so the server files it as the runner's quest fact (world.script_effect unlock),
// which a party follower viewing the runner's world shares by design: the hotfix 11 proof
// (4c0a9004) failed step 3 ("B never picked the chest but got its state") on that seam, not on
// finding 150. chest:pick unlocks the adopted chest from Lua with no script, as a lockpick does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's1564-follower-picks-own-lock.mjs');
const MP = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp');
const skip = existsSync(FILE) && existsSync(join(MP, 'global.lua')) ? false : 'wasm-build/ is not in this build context';

test('s1564: the pick is a silent hand unlock, never a scripted Unlock', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /mwscript:\$\{CHEST\}:Unlock|:Unlock`/, 'a scripted Unlock is a quest fact the follower shares');
  assert.match(code, /c\.cmd\('chest:open'\);\s*await c\.cmd\('chest:pick'\)/, 'chest:open arms the lock watch before the pick');
});

test('chest:pick: player.lua routes it, global.lua unlocks the adopted chest without a script', { skip }, () => {
  assert.match(readFileSync(join(MP, 'player.lua'), 'utf8'), /cmd == 'chest:pick' then core\.sendGlobalEvent\('mpTestChestPick'/);
  const g = readFileSync(join(MP, 'global.lua'), 'utf8');
  const body = g.slice(g.indexOf('mpTestChestPick = function'), g.indexOf('mpChestOpen = function'));
  assert.ok(body.length > 0, 'no mpTestChestPick handler');
  assert.match(body, /types\.Lockable\.unlock\(chestObj\)/);
  assert.doesNotMatch(body, /testRunResult|sendEvent/, 'nothing scripted, nothing sent: the lock watch reports it');
});

// Proof 16cdd7c5 (both tries): "B never picked the chest but got its state". The server serves an
// ordinary content chest's contents whatever its lock (lockRefused: only a lock fact or a phase-table
// lock refuses), so "no state for B" judged a rule that does not exist; B's state was B's own view.
// Finding 150's symptom is B's ENGINE showing A's pick: step 3 asks B's engine (chest:locked).
test('s1564 step 3 asks B\'s engine for the lock, not for a missing container state', { skip }, () => {
  const code = readFileSync(FILE, 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  assert.doesNotMatch(code, /B never picked the chest but got its state/);
  assert.match(code, /lockedOnB\(\), 'true', "GAME BUG \(finding 150\)/);
  assert.match(readFileSync(join(MP, 'player.lua'), 'utf8'), /cmd == 'chest:locked' then core\.sendGlobalEvent\('mpTestChestLocked'/);
  const g = readFileSync(join(MP, 'global.lua'), 'utf8');
  assert.match(g, /mpTestChestLocked = function\(\)[\s\S]{0,300}types\.Lockable\.isLocked\(chestObj\)[\s\S]{0,200}mp\.set\('chestLocked'/);
});
