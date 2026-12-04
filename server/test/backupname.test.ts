// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-713 (rename phase 2): the dashboard's data backup downloads as opentes3-backup-<date>.tar.gz
// (it was openmw-web-backup-...). Nothing parses the name; this pins it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { PassThrough } from 'node:stream';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ServerResponse } from 'node:http';
import { exportDataDir } from '../src/net/admin/ops';
import { tmpDir } from './tmpdirs';

test('the backup download is named opentes3-backup-<date>.tar.gz', async () => {
  const data = join(tmpDir('backupname-'), 'data');
  mkdirSync(data);
  writeFileSync(join(data, 'note.txt'), 'x');
  const res = new PassThrough() as PassThrough & { headersSent: boolean; headers?: Record<string, string>; writeHead: (c: number, h: Record<string, string>) => void };
  res.headersSent = false;
  res.writeHead = (code, h) => { assert.equal(code, 200); res.headers = h; res.headersSent = true; };
  res.resume(); // drain the archive
  await exportDataDir(data, res as unknown as ServerResponse);
  srcMatch(res.headers!['content-disposition']!, /^attachment; filename="opentes3-backup-\d{4}-\d{2}-\d{2}\.tar\.gz"$/);
});
