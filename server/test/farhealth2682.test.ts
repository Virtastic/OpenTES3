// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 2682): Svenja, Bereditte Jastal and Thormoor stand twice in the game's files, in the mead hall of Thirsk and
// outside it, and the script of each asks the other's GetHealth so that the dead one does not come back as the other. The page has no
// save: after a login its copy in the place that is not loaded was whole again. The rule, and a static check that GetHealth uses it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const stats = join(ROOT, 'openmw', 'apps', 'openmw', 'mwscript', 'statsextensions.cpp');
const pup = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'puppets.cpp');
const engine = existsSync(stats) && existsSync(pup) ? {} : { skip: 'openmw/ is not part of the server image' };

test('finding 2682: who is dead by the character\'s own count is dead in a place that is not loaded', engine, () => {
  const m = /float farHealth\(float own, float full, int deaths\)\s*\{\s*return ([^;]+);/.exec(readFileSync(pup, 'utf8'));
  assert.ok(m, 'farHealth missing from puppets.cpp');
  const f = new Function('own', 'full', 'deaths', `return ${m[1]!.replaceAll('0.f', '0')};`);
  assert.equal(f(150, 150, 1), 0, 'killed, and whole again after the login: dead');
  assert.equal(f(150, 150, 0), 150, 'nobody has killed her: alive');
  assert.equal(f(40, 150, 0), 40, 'wounded when we left: as she was');
  assert.equal(f(0, 150, 0), 150, 'a friend killed her and it does not count for us: alive, though our old copy lies there');
});

test('finding 2682: GetHealth asks it for people of the files in places that are not loaded, on a page only', engine, () => {
  const src = readFileSync(stats, 'utf8');
  const op = src.slice(src.indexOf('class OpGetDynamic '), src.indexOf('class OpSetDynamic '));
  srcMatch(op, /mIndex == 0 && MWMP::isClient\(\) && ptr\.isInCell\(\) && ptr\.getCellRef\(\)\.getRefNum\(\)\.hasContentFile\(\)\s*&& !MWBase::Environment::get\(\)\.getWorldScene\(\)->isCellActive\(\*ptr\.getCell\(\)\)\)\s*value = MWMP::farHealth\(/);
  srcMatch(op, /getMechanicsManager\(\)->countDeaths\(ptr\.getCellRef\(\)\.getRefId\(\)\)/);
});
