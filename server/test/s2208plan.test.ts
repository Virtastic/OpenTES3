// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2208 takes pictures of the windows on two real screens: the sizes are the ones the note asks for, and it has its row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCEN_DIR } from './esmfacts';

const NAME = 's2208-windows-on-real-screens.mjs', FILE = join(SCEN_DIR, NAME);

test('s2208: a small laptop, a dense 4K screen and one drawn pixel by pixel, two windows each', { skip: !existsSync(FILE) }, async () => {
  const { SCREENS } = await import(FILE);
  assert.deepEqual(Object.values(SCREENS).map((s: any) => [s.width, s.height, s.dpr, s.shots.length]), [[911, 422, 1.5, 2], [2560, 1305, 1.5, 2], [1707, 870, 1.5, 2]]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2208 | ${NAME} |`));
});
