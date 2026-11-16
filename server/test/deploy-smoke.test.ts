// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-117: deploy/deploy-compose.sh smoke-tests the new images BESIDE the live site before it
// stops anything (deploy/lib/smoke-candidate.sh, run on the host). These tests pin the order in
// the dry run, and run the host script against a fake `docker` on PATH: it passes only on a
// fully booted candidate, refuses setup mode, low memory and a timeout, never publishes a port
// or mounts the live data dir, and removes everything it made on every path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = join(import.meta.dirname, '..', '..');
const deploy = join(repo, 'deploy', 'deploy-compose.sh');
const smoke = join(repo, 'deploy', 'lib', 'smoke-candidate.sh');
const skip = existsSync(deploy) && existsSync(smoke) ? {} : { skip: 'deploy/ is not part of the server image' };

function dryRun(extra: string[] = []) {
  const r = spawnSync('bash', [deploy, '--dry-run', '--host', 'vps', '--engine-dir', '/opt/opentes3',
    '--peer-dir', '/opt/opentes3-mp', '--url', 'https://play.example.org', ...extra], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test('dry run: ship, then the smoke, then stop -- the smoke runs before anything live is touched', skip, () => {
  const out = dryRun();
  const ship = out.indexOf('==> 2/8 ship');
  const smk = out.indexOf('==> 3/8 pre-swap smoke');
  const stop = out.indexOf('==> 4/8 stop');
  const backup = out.indexOf('==> 5/8 back up');
  assert.ok(ship > 0 && smk > ship && stop > smk && backup > stop, 'order ship < smoke < stop < backup');
  // The host script, with the config COPY source, the live peer id and a unique name.
  const line = out.split('\n').find((l) => l.startsWith('+ ssh vps bash -s -- openmw-web:prod openmw-mp:prod'));
  assert.ok(line, 'smoke invocation printed');
  assert.match(line!, / \/opt\/opentes3-mp\/data\/config\.toml 0123456789cd \/opt\/opentes3-mp\/data\/gamedata opentes3-smoke-[0-9a-z]+-[0-9]+ 300 3g 3584 /);
  // The printed script is the real one.
  assert.match(out, /\| docker network create --internal/);
  assert.match(out, /\| trap cleanup EXIT/);
  // Every step before the smoke is read-only or a tag/load: no compose stop/up yet.
  assert.doesNotMatch(out.slice(0, smk), /docker compose (stop|up)/);
});

test('dry run: --config-path is what the smoke copies; --skip-smoke skips it loudly', skip, () => {
  const out = dryRun(['--config-path', '/opt/opentes3-mp/data/config.toml', '--skip-smoke']);
  assert.match(out, /3\/8 pre-swap smoke: SKIPPED \(--skip-smoke\)/);
  assert.doesNotMatch(out, /smoke-candidate|opentes3-smoke-/);
});

test('dry run: a bad smoke memory value is refused before anything runs', skip, () => {
  const r = spawnSync('bash', [deploy, '--dry-run', '--host', 'vps', '--engine-dir', '/opt/e', '--peer-dir', '/opt/p',
    '--url', 'https://x.example'], { encoding: 'utf8', env: { ...process.env, SMOKE_PEER_MEM: '3g;reboot' } });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /SMOKE_PEER_MEM/);
});

// ------------------------------------------------------------------ the host script, fake docker
const FAKE_DOCKER = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_LOG"
case "$1" in
  inspect)
    if [ "$2" = -f ]; then
      case "$3" in
        *Mounts*) printf 'bind|/srv/retail|/data/gamedata\\nbind|/opt/opentes3-mp/data|/data\\nvolume|tables|/app/phase-tables\\n' ;;
        *Running*) echo "\${FAKE_RUNNING:-true}" ;;
        *Config.Env*) printf 'PATH=/usr/bin\nOMW_PHASE_TABLES=/tables\nS3_SECRET_ACCESS_KEY=nope\nOMW_HEAP_MB=512\n' ;;
      esac
    fi
    exit 0 ;;
  run) case " $* " in *" -i "*) cat > "$FAKE_CFG_COPY" ;; esac; exit 0 ;;
  logs)
    case "$FAKE_MODE" in
      setup) echo '{"event":"server.setup_mode"}' ;;
      slow) echo '{"event":"server.boot"}' ;;
      *) echo '{"event":"simpeer.ready_to_spawn"}' ;;
    esac; exit 0 ;;
  exec)
    case "$*" in
      *healthz*) [ "$FAKE_MODE" = slow ] || echo '{"ok":true,"worlds":1}' ;;
      *index.html*) printf '  HTTP/1.1 200 OK\\n  Cross-Origin-Opener-Policy: same-origin\\n  Cross-Origin-Embedder-Policy: require-corp\\n' >&2 ;;
      *worlds*) [ "$FAKE_MODE" = noworld ] || echo '{"worlds":[{"id":"vvardenfell"}]}' ;;
    esac; exit 0 ;;
esac
exit 0
`;

function runSmoke(mode: string, opts: { memKb?: number; timeout?: string; running?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'smoke-'));
  const bin = join(dir, 'bin');
  spawnSync('mkdir', ['-p', bin]);
  writeFileSync(join(bin, 'docker'), FAKE_DOCKER);
  chmodSync(join(bin, 'docker'), 0o755);
  const meminfo = join(dir, 'meminfo');
  writeFileSync(meminfo, `MemTotal: 16000000 kB\nMemAvailable: ${opts.memKb ?? 8_000_000} kB\n`);
  const cfg = join(dir, 'config.toml');
  writeFileSync(cfg, '[server]\npassword = "s3cret"\n');
  const log = join(dir, 'docker.log');
  writeFileSync(log, '');
  const r = spawnSync('bash', [smoke, 'openmw-web:prod', 'openmw-mp:prod', cfg, '0123456789cd', '/nonexistent-gd',
    'opentes3-smoke-t1-1', opts.timeout ?? '30', '3g', '3584'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: log, FAKE_MODE: mode,
      FAKE_CFG_COPY: join(dir, 'cfg-copy'), FAKE_RUNNING: opts.running ?? 'true',
      OMW_SMOKE_POLL: '0', OMW_SMOKE_MEMINFO: meminfo },
  });
  const calls = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  return { ...r, calls, dir };
}

function assertCleanedUp(calls: string[]) {
  assert.ok(calls.some((c) => c === 'rm -f opentes3-smoke-t1-1-peer opentes3-smoke-t1-1-engine'), 'containers removed');
  assert.ok(calls.includes('network rm opentes3-smoke-t1-1-net'), 'network removed');
  assert.ok(calls.includes('volume rm opentes3-smoke-t1-1-data'), 'volume removed');
}

test('smoke host script: a booted candidate passes, isolated, and is torn down', skip, () => {
  const r = runSmoke('ok');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /ok {3}smoke passed/);
  assert.ok(r.calls.includes('network create --internal --label opentes3.smoke=1 opentes3-smoke-t1-1-net'));
  const peerRun = r.calls.find((c) => c.startsWith('run -d --name opentes3-smoke-t1-1-peer'))!;
  assert.ok(peerRun, 'candidate peer started');
  assert.match(peerRun, /--network opentes3-smoke-t1-1-net/);
  assert.match(peerRun, /--memory 3g --memory-swap 3g/);
  assert.match(peerRun, /-v opentes3-smoke-t1-1-data:\/data /);
  assert.match(peerRun, /--mount type=bind,source=\/srv\/retail,target=\/data\/gamedata,readonly/);
  assert.match(peerRun, /--mount type=volume,source=tables,target=\/app\/phase-tables,readonly/);
  assert.doesNotMatch(peerRun, /\/opt\/opentes3-mp\/data/, 'the live data dir is never mounted');
  assert.match(peerRun, /-e OMW_PHASE_TABLES=\/tables -e OMW_HEAP_MB=512 /, 'allowlisted live env copied');
  assert.doesNotMatch(peerRun, /S3_SECRET|PATH=/, 'nothing else from the live environment');
  const engRun = r.calls.find((c) => c.startsWith('run -d --name opentes3-smoke-t1-1-engine'))!;
  assert.match(engRun, /MP_UPSTREAM=opentes3-smoke-t1-1-peer:8080/);
  for (const c of r.calls.filter((x) => x.startsWith('run '))) {
    assert.doesNotMatch(c, /(^| )(-p|--publish)( |=)/, `no published port: ${c}`);
  }
  assert.equal(readFileSync(join(r.dir, 'cfg-copy'), 'utf8'), '[server]\npassword = "s3cret"\n', 'config copied');
  assert.doesNotMatch(r.stdout + r.stderr, /s3cret/, 'the config is never echoed');
  assertCleanedUp(r.calls);
});

test('smoke host script: setup mode fails the smoke and still cleans up', skip, () => {
  const r = runSmoke('setup');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /setup mode/);
  assertCleanedUp(r.calls);
});

test('smoke host script: a candidate that never gets ready fails at the timeout', skip, () => {
  const r = runSmoke('slow', { timeout: '0' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not ready after 0s \(ready_to_spawn=0 healthz=0/);
  assertCleanedUp(r.calls);
});

test('smoke host script: no world listed through the engine is a failure', skip, () => {
  const r = runSmoke('noworld', { timeout: '0' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /worlds=0/);
});

test('smoke host script: an exited candidate fails at once', skip, () => {
  const r = runSmoke('ok', { running: 'false' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /candidate peer exited/);
  assertCleanedUp(r.calls);
});

test('smoke host script: too little host memory refuses before starting anything', skip, () => {
  const r = runSmoke('ok', { memKb: 1_000_000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /only 976 MB available.*--skip-smoke/);
  assert.ok(!r.calls.some((c) => c.startsWith('run ')), 'no container started');
  assertCleanedUp(r.calls);
});
