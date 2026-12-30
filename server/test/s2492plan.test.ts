// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2492 (OT3-3825, finding 2906) without a browser: its judge, and the line it reads is the one actors.lua writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

const file = scenarioFile('s2492');

test('s2492: the judge, and the line it reads', { skip: skipWithout(file) }, async () => {
  await checkParts('s2492');
  const { judge } = await scenarioExports(file!) as unknown as { judge(lines: string[]): string | null };
  const src = readFileSync(join(ROOT, 'openmw/files/data/scripts/mp/actors.lua'), 'utf8');
  const [, f, held, begun] = /'(\[mp\] voice told for [^']*)', tostring\(obj\.recordId\), held and '([^']+)' or '([^']+)'/.exec(src)!;
  const line = (what: string): string => `[log] ${f!.replace('%s', 'eldafire').replace('%s', what)}`;
  assert.equal(judge([line(begun!), line(held!)]), null);
  assert.throws(() => judge([line(begun!)]), /none while its speaker/);
  assert.throws(() => judge([]), /no line/);
});
