// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 434: "Actors cannot catch diseases from the player" (disease.hpp) meant the engine's
// own player only. On the sim peer a player's blows come from their avatar, which carries the diseases of
// its owner's spellbook, so a sick player infected the NPCs and friends they hit, with Corprus too.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const header = join(root, 'openmw', 'apps', 'openmw', 'mwmechanics', 'disease.hpp');
const hostTest = join(root, 'wasm-build', 'disease-hosttest', 'test.cpp');
const present = existsSync(header) && existsSync(hostTest);
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = present && hasGxx ? {} : { skip: present ? 'no host g++' : 'openmw/ is not part of the server image' };

test('finding 434: nobody catches a disease from a player\'s avatar; players still catch them from creatures', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'disease-'));
  try {
    const mech = join(dir, 'a', 'mwmechanics');
    mkdirSync(mech, { recursive: true });
    copyFileSync(header, join(mech, 'disease.hpp'));
    // Its includes exist but are empty: test.cpp defines the few types it uses.
    for (const m of readFileSync(header, 'utf8').matchAll(/^#include ["<]([^">]+)[">]/gm)) {
      const f = m[1]!.startsWith('components/') ? join(dir, 'a', m[1]!) : join(mech, m[1]!);
      mkdirSync(dirname(f), { recursive: true });
      if (!existsSync(f)) writeFileSync(f, '');
    }
    const exe = join(dir, 'disease');
    execFileSync('g++', ['-std=c++20', '-O1', '-I', join(dir, 'a'), hostTest, '-o', exe], { stdio: ['ignore', 'pipe', 'pipe'] });
    const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 20 });
    assert.equal(run.status, 0, String(run.stdout ?? '').slice(0, 2000));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
