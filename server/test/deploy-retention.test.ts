// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1484: the deploy keeps a bounded number of backups, drops only its own untagged :prev ids,
// and refuses below a disk floor. retention-host.sh runs here against a scratch dir and a fake
// `docker` on PATH: nothing real is touched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const deployDir = join(import.meta.dirname, '..', '..', 'deploy');
const deploy = join(deployDir, 'deploy-compose.sh');
const lib = join(deployDir, 'lib', 'retention-host.sh');
const skip = (!existsSync(deploy) || !existsSync(lib)) && 'deploy/ not in this tree';

function run(args: string[], setup: (bd: string) => void, docker: string) {
  const dir = mkdtempSync(join(tmpdir(), 'retention-'));
  try {
    const bin = join(dir, 'bin'); const bd = join(dir, 'backups');
    mkdirSync(bin); mkdirSync(bd);
    writeFileSync(join(bin, 'docker'), docker); chmodSync(join(bin, 'docker'), 0o755);
    writeFileSync(join(dir, 'other.txt'), 'x');
    setup(bd);
    const r = spawnSync('bash', [lib, 'none', bd, ...args], { env: { PATH: `${bin}:/usr/bin:/bin`, LOG: join(dir, 'docker.log') }, encoding: 'utf8', timeout: 20_000 });
    const log = existsSync(join(dir, 'docker.log')) ? readFileSync(join(dir, 'docker.log'), 'utf8') : '';
    return { code: r.status, out: r.stdout, err: r.stderr, left: readdirSync(bd).sort(), log };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const stamps = Array.from({ length: 6 }, (_, i) => `2026120${i + 1}T120000Z`);
function fill(bd: string): void {
  for (const st of stamps) {
    mkdirSync(join(bd, `sqlite-${st}`)); writeFileSync(join(bd, `sqlite-${st}`, 'a.tar.gz'), 'x');
    writeFileSync(join(bd, `data-${st}.tar.gz`), 'x');
  }
  mkdirSync(join(bd, 'displaced-20261101T000000Z')); writeFileSync(join(bd, 'notes.txt'), 'keep me');
}
const noDocker = '#!/bin/sh\nexit 1\n';

test('keeps the newest KEEP of each kind, never touches other names', { skip }, () => {
  const r = run(['3', stamps[5]!], fill, noDocker);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.left, [
    'data-20261204T120000Z.tar.gz', 'data-20261205T120000Z.tar.gz', 'data-20261206T120000Z.tar.gz',
    'displaced-20261101T000000Z', 'notes.txt',
    'sqlite-20261204T120000Z', 'sqlite-20261205T120000Z', 'sqlite-20261206T120000Z',
  ]);
  srcMatch(r.out, /removed backup sqlite-20261201T120000Z/);
});

test('refuses a KEEP below 2 or a malformed stamp, removing nothing', { skip }, () => {
  for (const a of [['1', stamps[5]!], ['3', 'now']]) {
    const r = run(a, fill, noDocker);
    assert.equal(r.code, 2);
    assert.equal(r.left.length, 14);
  }
});

test('removes an old :prev id only when untagged and unused', { skip }, () => {
  // Fake docker: id aaa... untagged/unused, bbb... still tagged, ccc... used by a container.
  const docker = `#!/bin/sh
echo "$*" >> "$LOG"
case "$1 $2" in
  "image inspect") case "$5" in aaaaaaaaaaaa) echo 0 ;; bbbbbbbbbbbb) echo 1 ;; cccccccccccc) echo 0 ;; *) exit 1 ;; esac ;;
  "ps -aq") case "$4" in *cccccccccccc) echo deadbeef ;; esac ;;
  rmi*) exit 0 ;;
esac
`;
  const r = run(['3', stamps[5]!, 'aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc', 'dddddddddddd', 'x;rm -rf /'], () => {}, docker);
  assert.equal(r.code, 0, r.err);
  srcMatch(r.out, /removed image aaaaaaaaaaaa/);
  srcMatch(r.out, /kept image bbbbbbbbbbbb \(still tagged\)/);
  srcMatch(r.out, /kept image cccccccccccc \(a container uses it\)/);
  srcMatch(r.out, /kept image dddddddddddd \(already gone\)/);
  srcMatch(r.out, /not an image id/);
  assert.deepEqual(r.log.split('\n').filter((l) => l.startsWith('rmi')), ['rmi aaaaaaaaaaaa']);
  srcNoMatch(readFileSync(lib, 'utf8').split('\n').filter((l) => !l.startsWith('#')).join('\n'), /docker[^\n]*prune/);
});

test('deploy-compose: disk floor in the pre-flight, retention after the gates, fail-soft', { skip }, () => {
  const s = readFileSync(deploy, 'utf8');
  srcMatch(s, /DISK_FLOOR_GB="\$\{DISK_FLOOR_GB:-5\}"/);
  srcMatch(s, /KEEP_BACKUPS="\$\{KEEP_BACKUPS:-8\}"/);
  srcMatch(s, /\[ "\$pf_disk" -lt "\$\(\( need_kb \+ back_kb \+ floor_kb \)\)" \]/);
  const gates = s.indexOf('mp-health.py --probe failed');
  const ret = s.indexOf('< "$REPO/deploy/lib/retention-host.sh"');
  assert.ok(gates > 0 && ret > gates, 'retention runs after the gates');
  srcMatch(s, /retention-host\.sh" \\\n  \|\| echo "    WARN: the retention step failed/);
  const dry = spawnSync('bash', [deploy, '--dry-run', '--keep-backups', '1'], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOST: 'h', ENGINE_DIR: '/a', PEER_DIR: '/b', ENGINE_TAG: 'e:prod', PEER_TAG: 'p:prod', GATE_URL: 'https://x.test' } });
  assert.equal(dry.status, 2); srcMatch(dry.stderr, /--keep-backups must be an integer >= 2/);
});
