// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1601: under MSAA ([Video] antialiasing > 1 with [Shaders] antialias alpha test = true) the web
// engine must keep alpha-tested foliage on plain alpha test. Alpha-to-coverage needs a multisampled
// scene target (WebGL2 renders the scene single-sample on Emscripten) and an alphaToCoverage=1 WGSL
// module for every alpha func (the bake has GEQUAL only). Skips when openmw/ is absent (the server image).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const UTIL = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'util.cpp');
const opts = existsSync(UTIL) ? {} : { skip: 'openmw/ is not part of the server image' };

test('the web engine never converts alpha test to alpha-to-coverage (OT3-1601)', opts, () => {
  const src = readFileSync(UTIL, 'utf8');
  const fn = src.slice(src.indexOf('bool shouldConvertAlphaTestToAlphaToCoverage()'));
  assert.ok(fn.length > 0, 'shouldConvertAlphaTestToAlphaToCoverage not found');
  const body = fn.slice(0, fn.indexOf('\n    }\n'));
  const web = /#if defined\(__EMSCRIPTEN__\)\s*\n([\s\S]*?)#else/.exec(body);
  assert.ok(web, 'no plain __EMSCRIPTEN__ branch (an OMW_WEBGPU exception brings OT3-1601 back)');
  const branch = web[1] ?? '';
  srcMatch(branch, /^\s*return false;\s*$/m);
  srcNoMatch(branch, /shouldAddMSAAIntermediateTarget/);
});
