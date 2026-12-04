// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-304: deploy/ops/offbox-backup-host.sh (root's hourly cron on the game host) snapshots in the
// container and ships from the host, because the peer image has no rclone. A stub `docker` on
// PATH stands in for both the container and the rclone image.
// deploy/ is outside server/, so this skips in the peer image build.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const script = join(import.meta.dirname, '..', '..', 'deploy', 'ops', 'offbox-backup-host.sh');
const skip = !existsSync(script) && 'deploy/ absent';

function run(backupLine: string, withErasures: boolean): { code: number | null; out: string; calls: string[] } {
  const dir = tmpDir('offbox-');
  try {
    const log = join(dir, 'calls');
    const data = join(dir, 'data');
    spawnSync('mkdir', ['-p', data]);
    if (withErasures) writeFileSync(join(data, 'erasures.jsonl'), '{}\n');
    const stub = join(dir, 'docker');
    writeFileSync(stub, `#!/bin/sh\necho "$*" >> ${JSON.stringify(log)}\nif [ "$1" = exec ]; then printf '%s\\n' ${JSON.stringify(backupLine)}; fi\n`);
    chmodSync(stub, 0o755);
    const r = spawnSync('sh', [script], {
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REMOTE: 'off:bucket/sqlite/', DATA_DIR: data },
      encoding: 'utf8',
    });
    const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
    return { code: r.status, out: r.stdout + r.stderr, calls };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('ships the archive the backup tool names, and erasures.jsonl when present', { skip }, () => {
  const r = run('backup ok: 9 dbs -> /data/backups/sqlite-2026-11-17T03-17-00-123Z.tar.gz (123456 bytes)', true);
  assert.equal(r.code, 0, r.out);
  srcMatch(r.calls[0] ?? '', /^exec opentes3-mp node tools\/backup-sqlite\.mjs --data \/data --keep 48$/);
  srcMatch(r.calls[1] ?? '', /rclone\/rclone:1\.68\.2 copy \/data\/backups\/sqlite-2026-11-17T03-17-00-123Z\.tar\.gz off:bucket\/sqlite\/$/);
  srcMatch(r.calls[2] ?? '', / copy \/data\/erasures\.jsonl off:bucket\/sqlite\/$/);
  srcMatch(r.calls[1] ?? '', /:\/data:ro /, 'the rclone container mounts the data read-only');
});

test('no erasures.jsonl: only the archive is shipped', { skip }, () => {
  const r = run('backup ok: 9 dbs -> /data/backups/sqlite-2026-11-17T03-17-00-123Z.tar.gz (1 bytes)', false);
  assert.equal(r.code, 0, r.out);
  assert.equal(r.calls.length, 2);
});

test('fails, and ships nothing, when the backup output names no archive', { skip }, () => {
  const r = run('backup FAILED: integrity_check', false);
  assert.notEqual(r.code, 0);
  srcMatch(r.out, /no archive path/);
  assert.equal(r.calls.length, 1, 'only the docker exec ran');
});
