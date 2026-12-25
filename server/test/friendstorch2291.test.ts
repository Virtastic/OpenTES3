// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2291: the engine puts out every torch in water, and did it to a friend's copy (and the simulator's body of
// them) by where the COPY is. Their own torch burned on, so nothing ever said to put it back. By the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const FILE = new URL('../../openmw/apps/openmw/mwmechanics/actors.cpp', import.meta.url);

test('2291: only its owner puts out the torch of a mirrored body', { skip: !existsSync(FILE) }, () => {
  const src = readFileSync(FILE, 'utf8');
  const fn = src.slice(src.indexOf('static void updateEquippedLight('), src.indexOf('torch out'));
  assert.ok(fn.length > 0 && fn.length < 6000, 'updateEquippedLight ends at the sound of a torch going out');
  const removes = [...fn.matchAll(/if \(([^{]*)\)\s*\{\s*inventoryStore\.remove\(/g)].map((m) => m[1]);
  assert.deepEqual(removes, ['timeRemaining <= 0.f', '!mirrored && world->isSwimming(ptr)']);
  assert.match(fn.slice(0, fn.indexOf('timeRemaining <= 0.f')), /if \(isPlayer\)\s*\{\s*float timeRemaining/, 'and only the player\'s burns down');
});
