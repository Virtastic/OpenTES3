// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1494: LocalScripts::add of a script already running on that ref is a no-op, before any
// locals or list work (live: "tried to add local script twice" for ash_slave, BM_berserker_*,
// bm_frysehag_3, bm_reinhardt on MP re-registrations).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwworld', 'localscripts.cpp');

test('OT3-1494: add() returns early when the same script already runs on the ref', existsSync(SRC) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const s = readFileSync(SRC, 'utf8');
  const body = s.slice(s.indexOf('void MWWorld::LocalScripts::add('), s.indexOf('void MWWorld::LocalScripts::addCell('));
  const guard = body.indexOf('if (isRunning(scriptName, ptr))');
  assert.ok(guard > 0, 'no isRunning guard');
  srcMatch(body.slice(guard), /^if \(isRunning\(scriptName, ptr\)\)\s*\n\s*return;/);
  assert.ok(guard < body.indexOf('setLocals'), 'guard after setLocals');
  assert.ok(guard < body.indexOf('Log(Debug::Warning) << "Error: tried to add local script twice'), 'guard after the duplicate scan');
});
