// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-825 (s718 on 780a3d98 and 991aa2e6): an area spell cast on the sim peer reached avatars of
// other phases. Almalexia (tagged base+<kA>) cast Almalexia's Wrath (target, 40 ft area) at A, and
// B's avatar (another phase), ~400 u away, took it with no melee hit at all: 335 -> 76, 335 -> 10.
// Melee and AI respect phase tags; CastSpell::explodeSpell did not. Contract check on the engine
// source (skipped in a server-only copy, e.g. the peer image's built-in npm test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = fileURLToPath(new URL('../../openmw/apps/openmw', import.meta.url));
const FILE = join(ENGINE, 'mwmechanics', 'spellcasting.cpp');
const have = existsSync(FILE);

function explodeBody(text: string): string {
  const at = text.indexOf('void CastSpell::explodeSpell(');
  assert.ok(at >= 0, 'CastSpell::explodeSpell not found');
  const end = text.indexOf('\n    void CastSpell::', at + 10);
  return text.slice(at, end > 0 ? end : undefined);
}

test('an area blast reaches only the bodies that share a phase with its caster', { skip: have ? false : 'engine sources absent (server-only copy)' }, () => {
  const text = readFileSync(FILE, 'utf8');
  srcMatch(text, /#include "\.\.\/mwmp\/phases\.hpp"/, 'spellcasting.cpp must include mwmp/phases.hpp for MWMP::phasesMeet');
  const body = explodeBody(text);
  const range = body.indexOf('getObjectsInRange(');
  const guard = body.indexOf('MWMP::phasesMeet(mCaster.getCellRef().getRefNum(), affected.getCellRef().getRefNum())');
  const push = body.indexOf('list.push_back(effectInfo)');
  assert.ok(range >= 0 && push > range, 'explodeSpell no longer collects objects in range, then queues their effects: re-check OT3-825');
  assert.ok(guard > range && guard < push, 'explodeSpell must skip an object whose phase does not meet the caster\'s before queueing the effect (OT3-825)');
  // An empty caster (a scripted ExplodeSpell with no source) keeps the old behaviour, not a crash.
  srcMatch(body.slice(range, push), /!mCaster\.isEmpty\(\)\s*&&\s*!MWMP::phasesMeet/, 'the phase check must be guarded by !mCaster.isEmpty()');
});
