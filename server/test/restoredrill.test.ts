// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-657: scripts/restore-drill.sh must pass from a checkout. It booted main.ts, which comes up
// in setup mode without game data and a headless openmw (/healthz 503 by design), so the plain
// round trip failed at step 1/6 and `--from` failed on every archive. `--from` also booted the
// single-world layout, so on a gateway-layout archive (production: shared stores at the root,
// the world under worlds/vvardenfell/) it opened a new empty world and never the archive's.
//
// This runs the drill itself: the plain round trip (gateway layout, seeded canary, backup,
// wipe, restore, verify), then `--from` on the archive it made (the canary is found and
// verified in worlds/vvardenfell), then `--from` on a copy with a damaged world.db (refused).
//
// OT3-727: and it leaves no server behind. The drill killed npx's pid only, so tsx and the
// server outlived every run (16 of them, 2.8 GB, hours later). Every drill run here is followed
// by a check that no `testhost.ts --data <its tmp dir>` process survives -- on a pass, on a
// failure with the server up, and when the drill is killed with SIGTERM (spawnSync's timeout,
// the capped.sh scope) -- and the test's finally kills any that did, so a red test leaks nothing.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, openSync, writeSync, closeSync } from 'node:fs';
import { join } from 'node:path';

const SERVER = join(import.meta.dirname, '..');
const DRILL = join(SERVER, 'scripts', 'restore-drill.sh');
const hasCurl = spawnSync('sh', ['-c', 'command -v curl'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(DRILL) ? { skip: 'scripts/ is not in this copy' } : !hasCurl ? { skip: 'no curl' } : {};

/** The live processes running testhost.ts on a data dir under `tmp` (Linux /proc; [] elsewhere). */
function servers(tmp: string): number[] {
  if (!existsSync('/proc/self/cmdline')) return [];
  const found: number[] = [];
  for (const d of readdirSync('/proc')) {
    if (!/^\d+$/.test(d) || Number(d) === process.pid) continue;
    let argv: string[];
    try { argv = readFileSync(`/proc/${d}/cmdline`, 'utf8').split('\0'); } catch { continue; }
    if (argv.some((a) => a.endsWith('testhost.ts')) && argv.some((a) => a.startsWith(tmp))) found.push(Number(d));
  }
  return found;
}

/** Kill whatever survived (the test's own cleanup, so a failing test leaks nothing either). */
function reap(tmp: string): void {
  for (const pid of servers(tmp)) { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
}

/** Runs the drill and asserts its servers are gone once it has exited. */
function drill(tmp: string, ...args: string[]): { status: number | null; out: string } {
  const r = spawnSync('bash', [DRILL, ...args], {
    cwd: SERVER, encoding: 'utf8', timeout: 180_000,
    env: { ...process.env, TMPDIR: tmp },
  });
  const left = servers(tmp);
  reap(tmp);
  assert.deepEqual(left, [], `restore-drill.sh ${args.join(' ')} left its testhost server(s) running (OT3-727)`);
  return { status: r.status, out: `${r.stdout}${r.stderr}`.slice(-4000) };
}

test('restore-drill.sh: round trip, --from a gateway-layout archive, --from a corrupt one', { ...opts, timeout: 600_000 }, () => {
  const tmp = tmpDir('omw-restoredrill-');
  try { roundTrip(tmp); } finally { reap(tmp); }
});

function roundTrip(tmp: string): void {

  const plain = drill(tmp, '--keep');
  assert.equal(plain.status, 0, `the plain round trip passes:\n${plain.out}`);
  srcMatch(plain.out, /gateway layout: .*worlds\/vvardenfell/);
  srcMatch(plain.out, /verified: login OK, appearance \+ position/);
  srcMatch(plain.out, /chat log restored with the seeded line/);

  const work = readdirSync(tmp).find((d) => d.startsWith('openmw-mp-drill.'));
  assert.ok(work, 'the kept scratch dir');
  const backups = join(tmp, work!, 'backups');
  const archive = readdirSync(backups).find((f) => /^sqlite-.*[.]tar[.]gz$/.test(f));
  assert.ok(archive, 'the drill made an archive');
  const good = join(backups, archive!);

  const from = drill(tmp, '--from', good);
  assert.equal(from.status, 0, `--from passes on the archive:\n${from.out}`);
  srcMatch(from.out, /gateway layout: shared stores at the root, world\(s\): vvardenfell/);
  srcMatch(from.out, /verified: login OK/, 'the canary is verified in the archive\'s own world');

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
  srcMatch(refused.out, /integrity_check/);

  // Not an archive at all.
  const junk = join(tmp, 'sqlite-junk.tar.gz');
  writeFileSync(junk, 'not a tarball');
  assert.notEqual(drill(tmp, '--from', junk).status, 0, '--from fails on a file that is not an archive');
}

test('restore-drill.sh: a drill that fails with its server up leaves no server behind (OT3-727)', { ...opts, timeout: 120_000 }, () => {
  const tmp = tmpDir('omw-restoredrill-fail-');
  try {
    const r = spawnSync('bash', [DRILL], {
      cwd: SERVER, encoding: 'utf8', timeout: 90_000,
      env: { ...process.env, TMPDIR: tmp, OMW_DRILL_FAIL_AFTER_BOOT: '1' },
    });
    const out = `${r.stdout}${r.stderr}`.slice(-4000);
    assert.equal(r.status, 1, `the drill fails:\n${out}`);
    srcMatch(out, /server up on port/, 'the server was up when it failed');
    assert.deepEqual(servers(tmp), [], `the failed drill left its server running:\n${out}`);
  } finally { reap(tmp); }
});

test('restore-drill.sh: a drill killed with SIGTERM mid-run leaves no server behind (OT3-727)', { ...opts, timeout: 120_000 }, async () => {
  const tmp = tmpDir('omw-restoredrill-term-');
  try {
    const child = spawn('bash', [DRILL], { cwd: SERVER, env: { ...process.env, TMPDIR: tmp }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const up = new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`no server came up in 60 s:\n${out.slice(-4000)}`)), 60_000);
      const seen = (d: Buffer): void => { out += String(d); if (/server up on port/.test(out)) { clearTimeout(t); resolve(); } };
      child.stdout.on('data', seen);
      child.stderr.on('data', seen);
      child.on('exit', () => { clearTimeout(t); reject(new Error(`the drill ended before its server came up:\n${out.slice(-4000)}`)); });
    });
    const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
    await up;
    assert.ok(servers(tmp).length > 0, 'the server is seen running before the kill (the check can see one)');
    child.kill('SIGTERM');
    const code = await exited;
    assert.notEqual(code, 0, 'a killed drill does not pass');
    assert.deepEqual(servers(tmp), [], `the killed drill left its server running:\n${out.slice(-2000)}`);
  } finally { reap(tmp); }
});
