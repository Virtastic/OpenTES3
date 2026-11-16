// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: a server with no game data skips the vanilla manifest quietly instead of failing.
import { tmpDir } from './tmpdirs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureVanillaManifest } from '../src/data/vanilla-manifest';

test('no game data directory: no manifest, no throw', async () => {
  const dir = tmpDir('omw-vm-');
  try {
    assert.equal(await ensureVanillaManifest(dir, join(dir, 'gamedata')), false);
    assert.equal(existsSync(join(dir, 'vanilla-manifest.json')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
