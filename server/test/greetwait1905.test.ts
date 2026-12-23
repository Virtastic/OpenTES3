// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 1905 (docs/sp-with-friends/1905-a-good-day-from-a-fighter.md): the engine's half, read in the source. That a fight marks the copy
// as busy is checked in the Lua runner ("finding 1905").
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const OMW = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const src = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string) => readFileSync(join(OMW, p), 'utf8');

test('finding 1905: nobody is wished a good day by a body before the simulator said what it is doing, 2 s at most', src, () => {
  const s = read('mwmechanics/actors.cpp');
  assert.ok(s.includes('sUpdateHelloInterval = 0.25f'), 'the greeting is looked at four times a second');
  srcMatch(s, /const int initialDelay = MWMP::doingsUnheard\(actor\) \? 8 : 2;/);
  const p = read('mwmp/puppets.cpp');
  srcMatch(p, /bool doingsUnheard\(const MWWorld::Ptr& actor\)\s*\{\s*return isHurtElsewhere\(actor\) && puppetAi\(\)\.find\(actor\.getCellRef\(\)\.getRefNum\(\)\) == puppetAi\(\)\.end\(\);/);
});
