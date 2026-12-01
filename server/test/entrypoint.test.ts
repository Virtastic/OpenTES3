// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-299: the container runs the gateway and nothing else. The "single" start mode (the world
// server without the gateway, chosen by OMW_DEFAULT_MODE or a <data>/.mode marker) is gone; a
// command passed to `docker run` still runs verbatim, which is how the soak starts a world alone.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ENTRY = join(process.cwd(), 'docker-entrypoint.sh');
const SOAK = join(process.cwd(), 'bots', 'run-playtest-soak.sh');
// The peer image's test stage copies src/test/bots/tools/web only, not docker-entrypoint.sh: skip
// there rather than fail the image build (CLAUDE.md: a test reading files outside its copy skips).
const SKIP = existsSync(ENTRY) ? false : 'docker-entrypoint.sh is not in this copy of server/ (the peer image test stage)';

/** Runs the entrypoint with a fake `node` on PATH that prints its arguments instead of starting. */
function boot(args: string[], env: Record<string, string>, marker?: string): string {
  const dir = tmpDir('entry-');
  try {
    const bin = join(dir, 'bin');
    spawnSync('mkdir', ['-p', bin, join(dir, 'data')]);
    writeFileSync(join(bin, 'node'), '#!/bin/sh\necho "NODE $*"\n');
    chmodSync(join(bin, 'node'), 0o755);
    if (marker !== undefined) writeFileSync(join(dir, 'data', '.mode'), marker);
    const r = spawnSync('sh', [ENTRY, ...args], {
      encoding: 'utf8',
      env: { PATH: `${bin}:${process.env.PATH ?? ''}`, OMW_DATA: join(dir, 'data'), ...env },
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.replaceAll(dir, '<tmp>');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('no mode: the entrypoint starts the gateway', { skip: SKIP }, () => {
  const out = boot([], {});
  assert.match(out, /"event":"entrypoint.mode","mode":"gateway"/);
  assert.match(out, /^NODE --max-old-space-size=256 dist\/gateway\.mjs --worlds <tmp>\/data\/worlds --shared <tmp>\/data --port 8080 --base-port 9000$/m);
  assert.doesNotMatch(out, /server\.mjs/);
});

test('a stale single marker and OMW_DEFAULT_MODE=single still start the gateway, and the marker is reported', { skip: SKIP }, () => {
  const out = boot(['--log-level', 'debug'], { OMW_DEFAULT_MODE: 'single', OMW_HEAP_MB: '512' }, 'single\n');
  assert.match(out, /"event":"entrypoint.mode_marker_ignored"/);
  assert.match(out, /^NODE --max-old-space-size=512 dist\/gateway\.mjs .* --log-level debug$/m, 'flags are forwarded to the gateway');
  assert.doesNotMatch(out, /server\.mjs|"mode":"single"/);
});

test('a command runs verbatim: the soak starts a world server alone that way', { skip: SKIP }, () => {
  const out = boot(['node', 'dist/server.mjs', '--data', '/data', '--port', '8080'], {});
  assert.equal(out.trim(), 'NODE dist/server.mjs --data /data --port 8080');
});

test('the soak script no longer relies on the removed mode', { skip: SKIP }, () => {
  const soak = readFileSync(SOAK, 'utf8');
  assert.doesNotMatch(soak, /OMW_DEFAULT_MODE/);
  assert.match(soak, /dist\/server\.mjs --data \/data --port 8080/, 'it names the world server command explicitly');
  assert.doesNotMatch(readFileSync(ENTRY, 'utf8'), /^MODE=|\$OMW_DEFAULT_MODE|\$\{OMW_DEFAULT_MODE/m);
});

// OT3-713: every variable the entrypoint reads is OPENTES3_<NAME> now, with the old OMW_<NAME>
// still read (the live compose and the image's own baked ENV lines use the old names).
test('OT3-713: the old OMW_ names still work', { skip: SKIP }, () => {
  const out = boot([], { OMW_HEAP_MB: '700', OMW_PORT: '8181', OMW_BASE_PORT: '9100' });
  assert.match(out, /^NODE --max-old-space-size=700 dist\/gateway\.mjs --worlds <tmp>\/data\/worlds --shared <tmp>\/data --port 8181 --base-port 9100$/m);
});

test('OT3-713: the new OPENTES3_ names work, and win over the old ones and the baked default', { skip: SKIP }, () => {
  // OMW_HEAP_MB=512 is what server/Dockerfile.simpeer bakes; the operator's new name beats it.
  const out = boot([], { OMW_HEAP_MB: '512', OPENTES3_HEAP_MB: '2048', OPENTES3_PORT: '8282', OMW_PORT: '8181', OPENTES3_BASE_PORT: '9200' });
  assert.match(out, /^NODE --max-old-space-size=2048 dist\/gateway\.mjs --worlds <tmp>\/data\/worlds --shared <tmp>\/data --port 8282 --base-port 9200$/m);
});

test('OT3-713: a blank new name falls through to the old one (compose passes ${X:-} as "")', { skip: SKIP }, () => {
  const out = boot([], { OPENTES3_HEAP_MB: '', OMW_HEAP_MB: '640', OPENTES3_DATA: '' });
  assert.match(out, /^NODE --max-old-space-size=640 dist\/gateway\.mjs --worlds <tmp>\/data\/worlds --shared <tmp>\/data /m);
});

test('OT3-713: OPENTES3_DATA wins over OMW_DATA', { skip: SKIP }, () => {
  const out = boot([], { OPENTES3_DATA: '/srv/elsewhere' });
  assert.match(out, /--worlds \/srv\/elsewhere\/worlds --shared \/srv\/elsewhere /);
});
