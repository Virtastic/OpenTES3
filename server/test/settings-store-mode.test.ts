// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// The dashboard's config layer is owner-only (0600): it can hold SSO client secrets and the
// generated invite code (OT3-700), and the data dir sits on a shared host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';
import * as store from '../src/net/admin/settings-store';

test('config.dashboard.toml is written 0600, also over an existing 0644 file', () => {
  const dir = tmpDir('omw-settings-mode-');
  const path = join(dir, 'config.dashboard.toml');
  writeFileSync(path, '[admin]\n'); chmodSync(path, 0o644);
  const r = store.saveTree(dir, { admin: { owners: ['a'] } } as Parameters<typeof store.saveTree>[1]);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(statSync(path).mode & 0o777, 0o600);
});
