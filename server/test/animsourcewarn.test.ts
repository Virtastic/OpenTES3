// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1493: addAnimSource's "can't find bone" warning is said once per (mesh, kf, bone), not once
// per actor built (live: ~5,700 lines a day from meshes/r/xminescrib.nif alone).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender', 'animation.cpp');

test('OT3-1493: the missing-bone warning is gated by a once-per-(mesh, kf, bone) set', existsSync(SRC) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const s = readFileSync(SRC, 'utf8');
  const at = s.indexOf("can't find bone");
  assert.ok(at > 0);
  const block = s.slice(s.lastIndexOf('if (found == nodeMap.end())', at), at);
  srcMatch(block, /sWarned\.insert\(baseModel \+ '\|' \+ std::string\(kfname\.value\(\)\) \+ '\|' \+ bonename\)\.second/);
  srcMatch(block, /if \(first\)\s*\n\s*Log\(Debug::Warning\)/);
  srcMatch(s, /#include <set>/);
  srcMatch(s, /#include <mutex>/);
});
