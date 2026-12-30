// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2782: the sounds of an area (wind, howls, falling rocks) fell silent for as long as a torch burned or it
// rained. The manager asks "is the last one still playing?" of a pointer whose object had long gone back to the pool
// and been given to a looping sound. Whatever sound the manager remembers by pointer is forgotten when it ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const DIR = new URL('../../openmw/apps/openmw/mwsound/', import.meta.url);
const CPP = new URL('soundmanagerimp.cpp', DIR), HPP = new URL('soundmanagerimp.hpp', DIR);

test('2782: a sound that has ended is forgotten by everything that remembers it', { skip: !existsSync(CPP) }, () => {
  const src = readFileSync(CPP, 'utf8');
  const kept = [...readFileSync(HPP, 'utf8').matchAll(/^\s*Sound\*\s+(m\w+)/gm)].map((m) => m[1]!);
  assert.ok(kept.includes('mCurrentRegionSound') && kept.includes('mNearWaterSound'), `remembered: ${kept.join(' ')}`);
  const body = (from: string, to: string): string => {
    const a = src.indexOf(from), b = src.indexOf(to, a);
    assert.ok(a > 0 && b > a, `${from} is where this test expects it`);
    return src.slice(a, b);
  };
  const ended = body('// Check if any sounds are finished playing', 'mSoundBuffers.release(');
  const cleared = body('void SoundManager::clear()', 'mSaySoundsQueue');
  const flat = (s: string): string => s.replace(/\s+/g, ' ');
  assert.deepEqual(kept.filter((k) => !flat(ended).includes(`if (sound == ${k}) ${k} = nullptr;`)), [], 'still remembered after it ended');
  assert.deepEqual(kept.filter((k) => !flat(cleared).includes(`${k} = nullptr;`)), [], 'still remembered after everything was stopped');
});
