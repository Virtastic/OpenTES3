// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-876: deploy/deploy-compose.sh step 5b (--displaced-npcs report|apply) runs
// tools/displaced-npcs.mjs on the host while the server is stopped: report = a dry run on a COPY of
// the world databases from step 5's tarball, apply = the reviewed refs reset on the stopped data
// dir. The REAL (non-dry) script runs end to end against a fake host (ssh runs locally) whose
// docker runs the real tool, with the container paths (/scratch, /data, /backups, tools/) mapped
// onto the host dirs, over the synthetic world of displaced-fixture.ts.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FG, RETAIL, docOf, fixture } from './displaced-fixture';

const repo = join(import.meta.dirname, '..', '..');
const deploySrc = join(repo, 'deploy');
const skip = existsSync(join(deploySrc, 'deploy-compose.sh')) ? {} : { skip: 'deploy/ is not part of the server image' };

const FAKE_SSH = `#!/usr/bin/env bash
while [ "$1" != -- ]; do shift; done; shift; host="$1"; shift
echo "ssh $host $*" >> "$FAKE_LOG"
export FAKE_SIDE=host
exec bash -c "$*"
`;

// compose/tag/inspect as deploy-rollback.test.ts (minus the image bookkeeping); `run` of the tool
// goes to run-tool.mjs, the backup container just makes its --out dir.
const FAKE_DOCKER = `#!/usr/bin/env bash
echo "docker[\${FAKE_SIDE:-local}] $*" >> "$FAKE_LOG"
proj() { if [ "$PWD" = "$FAKE_ENGINE_DIR" ]; then echo engine; else echo peer; fi; }
if [ "$1" = compose ]; then
  shift; while [ "$1" = -f ]; do shift 2; done
  case "$1" in
    config) if [ "$(proj)" = engine ]; then echo "opentes3:prod"; else echo "opentes3-mp:prod"; fi ;;
    ps) [ "$(proj)" = engine ] && echo e0000000000a || echo f0000000000b ;;
  esac
  exit 0
fi
case "$1" in
  inspect) case "$3" in *Health*) echo healthy ;; *Image*) echo sha256:0000 ;; esac; exit 0 ;;
  image) case "$4" in *Size*) echo 1048576 ;; *Id*) echo sha256:0000 ;; esac; exit 0 ;;
  logs) echo '{"ts":"2026-12-25T20:00:00.000Z","level":"info","event":"world.minute","players":0}'; exit 0 ;;   # deploy/lib/unsaved-host.sh: the game runs and has saved
  info) echo "$FAKE_STATE"; exit 0 ;;
  exec) case "$*" in */status*) echo '{"sim":{"state":"up"}}' ;; esac; exit 0 ;;
  save) echo x; exit 0 ;;
  load) cat >/dev/null; exit 0 ;;
  run)
    case " $* " in *" tools/displaced-npcs.mjs "*) exec node "$FAKE_RUN_TOOL" "$@" ;; esac
    vol=""; out=""; prev=""
    for a in "$@"; do
      case "$prev" in -v) case "$a" in *:/backups) vol="\${a%:/backups}" ;; esac ;; --out) out="$a" ;; esac
      prev="$a"
    done
    [ -n "$vol" ] && [ -n "$out" ] && mkdir -p "$vol/\${out#/backups/}"
    exit 0 ;;
esac
exit 0
`;

// docker run [opts] IMAGE node-args...: maps -v HOST:CTR, --volumes-from (= /data, the peer's data
// dir) and /app/tools onto the host, then runs node on the real tool with the rewritten args.
const RUN_TOOL = `
const { spawnSync } = require('node:child_process');
const a = process.argv.slice(3); // after "run"
const maps = [['tools', process.env.FAKE_TOOLS]];
let i = 0;
for (; i < a.length; i++) {
  if (a[i] === '-v') { const [h, c] = a[++i].split(':'); maps.push([c, h]); }
  else if (a[i] === '--volumes-from') { maps.push(['/data', process.env.FAKE_DATA_DIR]); i++; }
  else if (['--user', '--entrypoint', '--network'].includes(a[i])) i++;
  else if (a[i].startsWith('--')) continue;
  else break; // the image
}
maps.sort((x, y) => y[0].length - x[0].length);
const args = a.slice(i + 1).map((s) => { for (const [c, h] of maps) if (s === c || s.startsWith(c + '/')) return h + s.slice(c.length); return s; });
const r = spawnSync(process.execPath, ['--no-warnings', ...args], { stdio: 'inherit' });
process.exit(r.status ?? 1);
`;

function setup(flags: string[], opts: { dry?: boolean; wal?: boolean } = {}) {
  const f = fixture(RETAIL, 1);
  process.on('exit', () => rmSync(f.dir, { recursive: true, force: true }));
  const dir = tmpDir('deploydisplaced-');
  const bin = join(dir, 'bin');
  const tree = join(dir, 'tree');
  const engineDir = join(dir, 'opt', 'opentes3');
  const peerDir = join(dir, 'opt', 'opentes3-mp');
  const backupDir = join(peerDir, 'backups');
  const state = join(dir, 'state');
  for (const d of [bin, join(tree, 'ci', 'jenkins'), engineDir, peerDir, state]) mkdirSync(d, { recursive: true });
  cpSync(deploySrc, join(tree, 'deploy'), { recursive: true });
  writeFileSync(join(tree, 'ci', 'jenkins', 'host-gate.sh'), 'exit 0\n');
  writeFileSync(join(tree, 'deploy', 'mp-health.py'), 'import sys\nsys.exit(0)\n');
  for (const [n, t] of [['ssh', FAKE_SSH], ['docker', FAKE_DOCKER]] as const) {
    writeFileSync(join(bin, n), t);
    chmodSync(join(bin, n), 0o755);
  }
  writeFileSync(join(bin, 'run-tool.cjs'), RUN_TOOL);
  for (const d of [engineDir, peerDir]) writeFileSync(join(d, 'docker-compose.prod.yml'), 'services: {}\n');
  // The live layout: the data dir holds the worlds and (here) the game data at gamedata/.
  cpSync(f.files, join(f.data, 'gamedata'), { recursive: true });
  writeFileSync(join(f.data, 'players.db'), 'x');
  if (opts.wal) writeFileSync(`${f.db}-wal`, 'not empty: the server did not stop cleanly');
  const log = join(dir, 'calls.log');
  writeFileSync(log, '');
  const r = spawnSync('bash', [join(tree, 'deploy', 'deploy-compose.sh'), ...(opts.dry ? ['--dry-run'] : []), '--host', 'vps',
    '--engine-dir', engineDir, '--peer-dir', peerDir, '--data-dir', f.data, '--engine-tag', 'opentes3:prod', '--peer-tag', 'opentes3-mp:prod',
    '--public-host', 'play.example.org', '--skip-smoke', '--no-cdn-purge', '--no-sudo', ...flags], {
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: dir, FAKE_LOG: log, FAKE_STATE: state,
      FAKE_ENGINE_DIR: engineDir, FAKE_RUN_TOOL: join(bin, 'run-tool.cjs'), FAKE_TOOLS: join(repo, 'server', 'tools'),
      FAKE_DATA_DIR: f.data, HEALTH_TIMEOUT: '5', ENGINE_TAG: '', PEER_TAG: '', DISPLACED_NPCS: '', DISPLACED_REFS: '',
      CF_API_TOKEN: '', CLOUDFLARE_API_TOKEN: '',
    },
  });
  const backups = existsSync(backupDir) ? readdirSync(backupDir) : [];
  return { r, out: r.stdout + r.stderr, f, backupDir, backups, calls: readFileSync(log, 'utf8'), actors: () => docOf(f.db, FG.toLowerCase()).actorOverrides.actors };
}

test('without --displaced-npcs the step does not run and the world is untouched', skip, () => {
  const s = setup([]);
  assert.equal(s.r.status, 0, s.out);
  srcNoMatch(s.out, /5b\/8/);
  srcNoMatch(s.calls, /displaced-npcs/);
  assert.equal(s.actors()[0].z, -300);
});

test('report: a dry run on a copy from the step-5 tarball, the report kept, the live world untouched', skip, () => {
  const s = setup(['--displaced-npcs', 'report']);
  assert.equal(s.r.status, 0, s.out);
  srcMatch(s.out, /5b\/8 displaced NPCs \(report\): the server is stopped and backed up/);
  srcMatch(s.out, /dry run on a copy of the world databases/);
  srcMatch(s.out, /4 displaced \(below 2, outside 3; restorable 2, manual 2\); dry run, nothing written/);
  srcMatch(s.out, /deployed opentes3:prod \+ opentes3-mp:prod/);
  // The tool read /scratch (the copy), with the peer's volumes read-only, as the data owner, offline.
  const run = s.calls.split('\n').find((l) => l.includes('tools/displaced-npcs.mjs')) ?? '';
  srcMatch(run, /--network none --user \d+:\d+ --volumes-from f0000000000b:ro -v \S+\/displaced-\S+:\/scratch .* \/scratch --data-files \/data\/gamedata$/);
  assert.equal(s.calls.split('\n').filter((l) => l.includes('tools/displaced-npcs.mjs')).length, 1, 'report only: one run');
  assert.equal(s.actors()[0].z, -300, 'the live world.db is unchanged');
  const report = s.backups.find((n) => /^displaced-npcs-\d{8}T\d{6}Z\.json$/.test(n));
  assert.ok(report, `report kept: ${s.backups.join(' ')}`);
  const json = JSON.parse(readFileSync(join(s.backupDir, report), 'utf8'));
  assert.equal(json.apply, false);
  assert.equal(json.worlds[0].contentSource, 'world');
  assert.deepEqual(json.worlds[0].findings.map((x: { refKey: string }) => x.refKey).sort(), ['c:1:1', 'c:1:2', 'c:4:1', 'n:7']);
  assert.ok(!s.backups.some((n) => /^displaced-\d{8}T\d{6}Z$/.test(n)), 'the extracted copy is removed');
});

test('apply: the report, then only the approved refs reset on the stopped data dir, the pre-apply copy in the backups', skip, () => {
  const s = setup(['--displaced-npcs', 'apply', '--displaced-refs', 'c:1:2']);
  assert.equal(s.r.status, 0, s.out);
  srcMatch(s.out, /APPLY on the stopped data dir .* refs: c:1:2/);
  srcMatch(s.out, /RESTORED 1 in 1 cells/);
  const a = s.actors();
  assert.equal(a[0].z, -300, 'c:1:1 was not approved: untouched');
  assert.deepEqual([a[2].x, a[2].y, a[2].z], [-200, -100, 0], 'c:1:2 back at its ESM placement');
  const pre = s.backups.find((n) => /^displaced-\d{8}T\d{6}Z-pre$/.test(n));
  assert.ok(pre, s.backups.join(' '));
  const copy = readdirSync(join(s.backupDir, pre)).find((n) => n.startsWith('vvardenfell-world.db.pre-displaced-'));
  assert.ok(copy);
  assert.equal(docOf(join(s.backupDir, pre, copy), FG.toLowerCase()).actorOverrides.actors[2].z, -5000, 'the copy holds the old doc');
  assert.ok(s.backups.some((n) => /^displaced-npcs-\d{8}T\d{6}Z-applied\.json$/.test(n)));
  assert.ok(!readdirSync(join(s.f.data, 'worlds', 'vvardenfell', 'world')).some((n) => n.includes('pre-displaced')), 'nothing left in the data dir');
  srcMatch(s.out, /deployed opentes3:prod/);
});

test('apply all resets every restorable entry', skip, () => {
  const s = setup(['--displaced-npcs', 'apply', '--displaced-refs', 'all']);
  assert.equal(s.r.status, 0, s.out);
  srcMatch(s.out, /RESTORED 2 in 1 cells/);
  assert.deepEqual([s.actors()[0].z, s.actors()[2].z], [10, 0]);
});

test('a refused apply (the server did not stop cleanly: a live -wal) is a WARN; the deploy goes on, the data as it was', skip, () => {
  const s = setup(['--displaced-npcs', 'apply', '--displaced-refs', 'all'], { wal: true });
  assert.equal(s.r.status, 0, s.out);
  srcMatch(s.out, /-wal is not empty/);
  srcMatch(s.out, /WARN: the displaced-NPC step did not complete/);
  srcMatch(s.out, /deployed opentes3:prod/);
  srcNoMatch(s.out, /ROLLBACK/);
  assert.equal(s.actors()[0].z, -300);
});

test('apply never defaults to everything, and the refs are checked before anything runs', skip, () => {
  for (const [flags, msg] of [
    [['--displaced-npcs', 'apply'], /needs --displaced-refs/],
    [['--displaced-npcs', 'apply', '--displaced-refs', 'c:1:2;rm -rf /'], /must be all or refKeys/],
    [['--displaced-npcs', 'report', '--displaced-refs', 'all'], /only goes with --displaced-npcs apply/],
    [['--displaced-npcs', 'yes'], /must be off, report or apply/],
  ] as const) {
    const s = setup([...flags]);
    assert.equal(s.r.status, 2, s.out);
    srcMatch(s.out, msg);
    assert.equal(s.calls, '', 'nothing ran, not even the pre-flight');
  }
});

test('--dry-run prints the step and runs none of it', skip, () => {
  const s = setup(['--displaced-npcs', 'apply', '--displaced-refs', 'all'], { dry: true });
  assert.equal(s.r.status, 0, s.out);
  srcMatch(s.out, /\+ ssh vps bash -s -- apply none 0123456789cd opentes3-mp:prod /);
  srcNoMatch(s.calls, /displaced-npcs\.mjs/);
  assert.equal(s.actors()[0].z, -300);
  assert.ok(!s.backups.some((n) => n.startsWith('displaced')));
});
