// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1814: the age of the last backup is read where the backup tool writes it: in the data folder the worlds share.
import test from 'node:test';
import assert from 'node:assert/strict';
import { utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { metrics } from '../src/metrics';
import { startServer } from '../src/server';
import { tmpDataDir } from './helpers';

test('finding 1814: a world under the gateway knows how old the last backup is', async (t) => {
  const shared = tmpDataDir(), own = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir: own, sharedDir: shared, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const age = (): number => {
    const out: string[] = []; metrics.backupAgeSec.render(out);
    return Number(/^opentes3_backup_age_seconds (\S+)$/m.exec(out.join('\n'))?.[1]);
  };
  assert.equal(age(), -1, 'none yet');
  const status = join(shared, 'backup-status.json'), at = Date.now() / 1000 - 3 * 3600;
  writeFileSync(status, '{}'); utimesSync(status, at, at);
  assert.ok(Math.abs(age() - 3 * 3600) < 60, 'three hours');
});
