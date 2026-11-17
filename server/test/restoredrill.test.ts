// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-657: scripts/restore-drill.sh must pass from a checkout. It booted main.ts, which comes up
// in setup mode without game data and a headless openmw (/healthz 503 by design), so the plain
// round trip failed at step 1/6 and `--from` failed on every archive. `--from` also booted the
// single-world layout, so on a gateway-layout archive (production: shared stores at the root,
// the world under worlds/vvardenfell/) it opened a new empty world and never the archive's.
//
// This runs the drill itself: the plain round trip (gateway layout, seeded canary, backup,
// wipe, restore, verify), then `--from` on the archive it made (the canary is found and
// verified in worlds/vvardenfell), then `--from` on a copy with a damaged world.db (refused).
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync, openSync, writeSync, closeSync } from 'node:fs';
import { join } from 'node:path';

const SERVER = join(import.meta.dirname, '..');
const DRILL = join(SERVER, 'scripts', 'restore-drill.sh');
const hasCurl = spawnSync('sh', ['-c', 'command -v curl'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(DRILL) ? { skip: 'scripts/ is not in this copy' } : !hasCurl ? { skip: 'no curl' } : {};

function drill(tmp: string, ...args: string[]): { status: number | null; out: string } {
  const r = spawnSync('bash', [DRILL, ...args], {
    cwd: SERVER, encoding: 'utf8', timeout: 180_000,
    env: { ...process.env, TMPDIR: tmp },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}`.slice(-4000) };
}

test('restore-drill.sh: round trip, --from a gateway-layout archive, --from a corrupt one', { ...opts, timeout: 600_000 }, () => {
  const tmp = tmpDir('omw-restoredrill-');

  const plain = drill(tmp, '--keep');
  assert.equal(plain.status, 0, `the plain round trip passes:\n${plain.out}`);
  assert.match(plain.out, /gateway layout: .*worlds\/vvardenfell/);
  assert.match(plain.out, /verified: login OK, appearance \+ position/);
  assert.match(plain.out, /chat log restored with the seeded line/);

  const work = readdirSync(tmp).find((d) => d.startsWith('openmw-mp-drill.'));
  assert.ok(work, 'the kept scratch dir');
  const backups = join(tmp, work!, 'backups');
  const archive = readdirSync(backups).find((f) => /^sqlite-.*[.]tar[.]gz$/.test(f));
  assert.ok(archive, 'the drill made an archive');
  const good = join(backups, archive!);

  const from = drill(tmp, '--from', good);
  assert.equal(from.status, 0, `--from passes on the archive:\n${from.out}`);
  assert.match(from.out, /gateway layout: shared stores at the root, world\(s\): vvardenfell/);
  assert.match(from.out, /verified: login OK/, 'the canary is verified in the archive\'s own world');

  // Damage every b-tree page header of the world's database: integrity_check must refuse it.
  const unpacked = join(tmp, 'bad');
  mkdirSync(unpacked);
  assert.equal(spawnSync('tar', ['xzf', good, '-C', unpacked]).status, 0);
  const worldDb = join(unpacked, 'worlds', 'vvardenfell', 'world', 'world.db');
  assert.ok(existsSync(worldDb), 'the archive carries worlds/vvardenfell/world/world.db');
  const fd = openSync(worldDb, 'r+');
  try { for (let page = 1; page < 12; page++) writeSync(fd, Buffer.from([0x0d, 0, 0, 0xff, 0xff, 0, 0]), 0, 7, 4096 * page); } finally { closeSync(fd); }
  const bad = join(tmp, 'sqlite-bad.tar.gz');
  assert.equal(spawnSync('tar', ['czf', bad, '-C', unpacked, '.']).status, 0);
  const refused = drill(tmp, '--from', bad);
  assert.equal(refused.status, 1, `--from fails on a corrupt archive:\n${refused.out}`);
  assert.match(refused.out, /integrity_check/);

  // Not an archive at all.
  const junk = join(tmp, 'sqlite-junk.tar.gz');
  writeFileSync(junk, 'not a tarball');
  assert.notEqual(drill(tmp, '--from', junk).status, 0, '--from fails on a file that is not an archive');
});
