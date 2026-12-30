// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3153: the alpha of cut-out leaves is raised with every mip level. The game's plant textures keep their cover from level to level,
// so 25% a level made far crowns 1.25 times too thick at level 3 (median of 49 textures, docs/graphics-overhaul/leaves-far-away-too-thick.md).
// 10% alone makes them flicker more, so it goes only where OT3-3219 goes; ot3-january keeps 25% (9aab6e7e0). In a merge with it
// this file and both copies of alpha.glsl conflict on purpose: this side is right as soon as the switch of 3219 is there and on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
for (const [shaders, effects] of [[['openmw', 'files', 'shaders'], ['openmw', 'files', 'data', 'shaders']],
  [['fsroot', 'resources', 'shaders'], ['fsroot', 'resources', 'vfs', 'shaders']]] as const) {
  const file = join(ROOT, ...shaders, 'lib', 'material', 'alpha.glsl');
  const opts = existsSync(file) ? {} : { skip: `${shaders[0]} is not part of the server image` };
  test(`a mip level raises alpha by a tenth: enough for chains and hair, no thicker trees (${shaders[0]})`, opts, () => {
    const fn = /float coveragePreservingAlphaScale\([\s\S]*?\n\}/.exec(readFileSync(file, 'utf8'))?.[0] ?? '';
    const step = Number(/return 1\.0 \+ mipmapLevel\(uv \* textureSize\) \* ([\d.]+);/.exec(fn)?.[1]);
    assert.ok(step >= 0.06 && step <= 0.1, `raised by ${step} a level`);
  });
  test(`and never without the softer edge pass of OT3-3219 beside it (${shaders[0]})`, opts, () => {
    srcMatch(readFileSync(join(ROOT, ...effects, 'edgeaa.omwfx'), 'utf8'), /sub \* sub \* uSubpix/);
  });
}
