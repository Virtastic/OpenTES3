// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// One version, one source.
//
// VERSION was a hardcoded literal that sat at 1.1.0 while v1.2.0 shipped, so a freshly
// updated server kept telling its operator an update was available. It now comes from
// package.json (the release workflow that checked a tag against it went with OT3-225).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test('VERSION is package.json, not a copy of it', async () => {
  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as
    { version: string };
  const { VERSION } = await import('../src/server');
  assert.equal(VERSION, pkg.version);
  srcMatch(pkg.version, /^\d+\.\d+\.\d+$/);
});
