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
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = join(import.meta.dirname, '..', '..');
const deploy = join(repo, 'deploy', 'deploy-compose.sh');
const smoke = join(repo, 'deploy', 'lib', 'smoke-candidate.sh');
const skip = existsSync(deploy) && existsSync(smoke) ? {} : { skip: 'deploy/ is not part of the server image' };

// ------------------------------------------------------------------ a fake host (OT3-544)
// ssh runs the remote command locally; sudo logs and runs it (simulating root's read access to
// owner-only files by lending u+rwx to the paths it is handed, then restoring their modes);
// docker answers the pre-flight's questions from the environment.
const FAKE_SSH = `#!/usr/bin/env bash
while [ "$1" != -- ]; do shift; done; shift; host="$1"; shift
echo "ssh $host $*" >> "$FAKE_LOG"
exec bash -c "$*"
`;
const FAKE_SUDO = `#!/usr/bin/env bash
echo "sudo $*" >> "$FAKE_LOG"
[ "$1" = -n ] || { echo "fake sudo: only -n" >&2; exit 1; }
shift
[ "$FAKE_SUDO" = fail ] && { echo "sudo: a password is required" >&2; exit 1; }
restore=()
for a in "$@"; do
  if [ -e "$a" ] && { [ ! -r "$a" ] || { [ -d "$a" ] && [ ! -x "$a" ]; }; }; then
    restore+=("$(stat -c %a "$a")" "$a"); chmod u+rwx "$a"
  fi
done
"$@"; rc=$?
i=0; while [ $i -lt \${#restore[@]} ]; do chmod "\${restore[$i]}" "\${restore[$((i+1))]}"; i=$((i+2)); done
exit $rc
`;
const FAKE_HOST_DOCKER = `#!/usr/bin/env bash
echo "docker $*" >> "$FAKE_LOG"
case "$1 $2" in
  "compose config")
    if [ "$PWD" = "$FAKE_ENGINE_DIR" ]; then echo "$FAKE_ENGINE_IMAGES"; else echo "$FAKE_PEER_IMAGES"; fi; exit 0 ;;
  "info -f") echo "$FAKE_DOCKER_ROOT"; exit 0 ;;
  "image inspect")
    case "$4" in
      *Size*) [ -n "$FAKE_SIZE" ] && echo "$FAKE_SIZE" && exit 0; exit 1 ;;
      *Id*) for kv in $FAKE_EXISTING; do [ "\${kv%%=*}" = "$5" ] && { echo "\${kv#*=}"; exit 0; }; done; exit 1 ;;
    esac ;;
esac
exit 0
`;

function fakeHost() {
  const dir = mkdtempSync(join(tmpdir(), 'deployhost-'));
  const bin = join(dir, 'bin');
  for (const d of [bin, join(dir, 'opt', 'opentes3'), join(dir, 'opt', 'opentes3-mp', 'data', 'worlds')]) mkdirSync(d, { recursive: true });
  for (const [n, t] of [['ssh', FAKE_SSH], ['sudo', FAKE_SUDO], ['docker', FAKE_HOST_DOCKER]] as const) {
    writeFileSync(join(bin, n), t);
    chmodSync(join(bin, n), 0o755);
  }
  const engineDir = join(dir, 'opt', 'opentes3');
  const peerDir = join(dir, 'opt', 'opentes3-mp');
  const dataDir = join(peerDir, 'data');
  // The VPS's modes: the config and the secrets owner-only, the ssh user not the owner (000 here).
  writeFileSync(join(dataDir, 'config.toml'), '[server]\npassword = "s3cret"\n');
  chmodSync(join(dataDir, 'config.toml'), 0o000);
  writeFileSync(join(dataDir, 'gateway-token'), 'tok');
  chmodSync(join(dataDir, 'gateway-token'), 0o600);
  const log = join(dir, 'host.log');
  writeFileSync(log, '');
  return { dir, bin, engineDir, peerDir, dataDir, log };
}
type Host = ReturnType<typeof fakeHost>;

function deployRun(h: Host, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync('bash', [deploy, '--dry-run', '--host', 'vps', '--engine-dir', h.engineDir,
    '--peer-dir', h.peerDir, '--url', 'https://play.example.org', ...args], {
    encoding: 'utf8',
    env: {
      ...process.env, PATH: `${h.bin}:${process.env.PATH}`, FAKE_LOG: h.log,
      FAKE_ENGINE_DIR: h.engineDir, FAKE_ENGINE_IMAGES: 'opentes3:prod', FAKE_PEER_IMAGES: 'opentes3-mp:prod',
      FAKE_DOCKER_ROOT: h.dir, FAKE_SIZE: '1048576',
      FAKE_EXISTING: 'openmw-mp:prev=sha256:19d896f73cdd opentes3-mp:prev=sha256:a4768da6927c opentes3:prev=sha256:5835c81a5712',
      ENGINE_TAG: '', PEER_TAG: '', ...env,
    },
  });
  return { ...r, calls: readFileSync(h.log, 'utf8').split('\n').filter(Boolean) };
}
const TAGS = ['--engine-tag', 'opentes3:prod', '--peer-tag', 'opentes3-mp:prod'];

function dryRun(extra: string[] = []) {
  const h = fakeHost();
  const r = deployRun(h, [...TAGS, ...extra]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}

test('dry run: ship, then the smoke, then stop -- the smoke runs before anything live is touched', skip, () => {
  const out = dryRun();
  const ship = out.indexOf('==> 2/8 ship');
  const smk = out.indexOf('==> 3/8 pre-swap smoke');
  const stop = out.indexOf('==> 4/8 stop');
  const backup = out.indexOf('==> 5/8 back up');
  assert.ok(ship > 0 && smk > ship && stop > smk && backup > stop, 'order ship < smoke < stop < backup');
  // The host script, with the config COPY source, the live peer id, a unique name, and sudo.
  const line = out.split('\n').find((l) => l.startsWith('+ ssh vps bash -s -- opentes3:prod opentes3-mp:prod'));
  assert.ok(line, 'smoke invocation printed');
  assert.match(line!, / \S+\/opt\/opentes3-mp\/data\/config\.toml 0123456789cd \S+\/opt\/opentes3-mp\/data\/gamedata opentes3-smoke-[0-9a-z]+-[0-9]+ 300 3g 3584 sudo /);
  // The printed script is the real one.
  assert.match(out, /\| docker network create --internal/);
  assert.match(out, /\| trap cleanup EXIT/);
  // Every step before the smoke is read-only or a tag/load: no compose stop/up yet.
  assert.doesNotMatch(out.slice(0, smk), /docker compose (stop|up)/);
});

test('dry run: --config-path is what the smoke copies; --skip-smoke skips it loudly', skip, () => {
  const h = fakeHost();
  const r = deployRun(h, [...TAGS, '--config-path', join(h.dataDir, 'config.toml'), '--skip-smoke']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /3\/8 pre-swap smoke: SKIPPED \(--skip-smoke\)/);
  assert.doesNotMatch(r.stdout, /smoke-candidate|opentes3-smoke-/);
  // OT3-544 G1: the owner-only config is read through sudo -n, never chmod-ed.
  assert.match(r.stdout, /\+ ssh vps -- sudo -n cat \S+\/data\/config\.toml \| docker run/);
});

test('dry run: a bad smoke memory value is refused before anything runs', skip, () => {
  const r = spawnSync('bash', [deploy, '--dry-run', '--host', 'vps', '--engine-dir', '/opt/e', '--peer-dir', '/opt/p',
    '--engine-tag', 'opentes3:prod', '--peer-tag', 'opentes3-mp:prod',
    '--url', 'https://x.example'], { encoding: 'utf8', env: { ...process.env, SMOKE_PEER_MEM: '3g;reboot' } });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /SMOKE_PEER_MEM/);
});

// ------------------------------------------------------------------ OT3-544 host pre-flight
test('OT3-544: no implicit tags -- a deploy without --engine-tag/--peer-tag is refused', skip, () => {
  const h = fakeHost();
  const r = deployRun(h, []);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /--engine-tag/);
  assert.equal(r.calls.length, 0, 'nothing reached the host');
  const r2 = deployRun(h, ['--engine-tag', 'opentes3:prod']);
  assert.notEqual(r2.status, 0);
  assert.match(r2.stderr, /--peer-tag/);
});

test('OT3-544: the pre-flight summary, with the owner-only config read through sudo -n', skip, () => {
  const h = fakeHost();
  const r = deployRun(h, [...TAGS, '--config-path', join(h.dataDir, 'config.toml')]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const re of [/host +vps \(sudo: ok\)/, /engine dir +\S+opentes3 runs: opentes3:prod/, /peer dir +\S+opentes3-mp runs: opentes3-mp:prod/,
    /ship +opentes3:prod -> opentes3:prod, opentes3-mp:prod -> opentes3-mp:prod/, /config +\S+config\.toml: ok/,
    /data dir +\S+data: ok \(owner \d+:\d+\)/, /backup dir +\S+backups: create/, /disk +\d+ KiB free, need 4096 KiB/,
    /:prev +opentes3:prev will be OVERWRITTEN \(now sha256:5835c81a5712\)/,
    /:prev +opentes3-mp:prev will be OVERWRITTEN \(now sha256:a4768da6927c\)/, /ok {3}host pre-flight/]) {
    assert.match(r.stdout, re);
  }
  assert.ok(r.calls.includes('sudo -n true'), 'sudo -n checked');
  assert.ok(r.calls.some((c) => /^sudo -n test -r \S+config\.toml$/.test(c)), 'config checked through sudo');
  // The config file was never made readable: still 000 afterwards, and never printed.
  assert.equal(statSync(join(h.dataDir, 'config.toml')).mode & 0o777, 0);
  assert.doesNotMatch(r.stdout + r.stderr, /s3cret/);
  // The pre-flight comes before the image checks and before step 1.
  assert.ok(r.stdout.indexOf('host pre-flight') < r.stdout.indexOf('==> 1/8'));
});

test('OT3-544: without sudo the owner-only config is unreadable and the deploy is refused up front', skip, () => {
  const h = fakeHost();
  const r = deployRun(h, [...TAGS, '--no-sudo']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /cannot read \S+config\.toml on vps/);
  assert.match(r.stderr, /refusing to deploy\. Nothing was changed/);
  assert.doesNotMatch(r.stdout, /==> 1\/8/);
});

test('OT3-544: sudo -n not working refuses before anything changes', skip, () => {
  const h = fakeHost();
  const r = deployRun(h, TAGS, { FAKE_SUDO: 'fail' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /sudo -n does not work for the ssh user on vps/);
  assert.doesNotMatch(r.stdout, /==> (1|2|3|4|5)\/8/);
  assert.ok(!r.calls.some((c) => /docker (tag|load|compose (stop|up))/.test(c)), 'nothing changed on the host');
});

test('OT3-544: a tag no compose file runs is refused; v1\'s openmw-mp:prev is never written', skip, () => {
  const h = fakeHost();
  // The old defaults: the v2 compose files run opentes3*, not openmw-*.
  const r = deployRun(h, ['--engine-tag', 'openmw-web:prod', '--peer-tag', 'openmw-mp:prod']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no compose file in \S+opentes3 runs openmw-web:prod \(it runs: opentes3:prod\)/);
  assert.match(r.stderr, /no compose file in \S+opentes3-mp runs openmw-mp:prod \(it runs: opentes3-mp:prod\)/);
  assert.doesNotMatch(r.stdout, /==> 1\/8/);
  assert.ok(!r.calls.some((c) => /docker tag/.test(c)));
  // A correct deploy names only the v2 repositories, anywhere in the plan.
  const ok = deployRun(fakeHost(), TAGS);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.doesNotMatch(ok.stdout, /openmw-mp:|openmw-web:|morrowind:/);
  assert.match(ok.stdout, /docker tag \$\(docker inspect [^)]+\) opentes3:prev && docker tag \$\(docker inspect [^)]+\) opentes3-mp:prev/);
  // The engine dir running the peer tag (dirs swapped) is a mismatch too.
  const sw = deployRun(fakeHost(), TAGS, { FAKE_ENGINE_IMAGES: 'opentes3-mp:prod', FAKE_PEER_IMAGES: 'opentes3:prod' });
  assert.equal(sw.status, 1);
  // docker.io/library/ and an implicit :latest are the same image to compose and docker.
  const dl = deployRun(fakeHost(), ['--engine-tag', 'opentes3:latest', '--peer-tag', 'opentes3-mp:prod'],
    { FAKE_ENGINE_IMAGES: 'docker.io/library/opentes3' });
  assert.equal(dl.status, 0, dl.stderr);
});

test('OT3-544: :prev as the shipped tag, or one repository for both, is refused', skip, () => {
  const a = deployRun(fakeHost(), ['--engine-tag', 'opentes3:prev', '--peer-tag', 'opentes3-mp:prod']);
  assert.equal(a.status, 2);
  assert.match(a.stderr, /ENGINE_TAG 'opentes3:prev'/);
  const b = deployRun(fakeHost(), ['--engine-tag', 'opentes3:prod', '--peer-tag', 'opentes3:peer']);
  assert.equal(b.status, 2);
  assert.match(b.stderr, /both would share one :prev/);
});

test('OT3-544: --engine-image/--peer-image ship a local build under the compose tags', skip, () => {
  const r = deployRun(fakeHost(), [...TAGS, '--engine-image', 'openmw-web:prod', '--peer-image', 'openmw-mp:prod']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\+ docker tag openmw-web:prod opentes3:prod/);
  assert.match(r.stdout, /\+ docker tag openmw-mp:prod opentes3-mp:prod/);
  assert.match(r.stdout, /docker save opentes3-mp:prod/);
});

test('OT3-544: too little docker disk on the host refuses', skip, () => {
  const r = deployRun(fakeHost(), TAGS, { FAKE_SIZE: String(2 ** 52) });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not enough disk on vps for the images/);
});

test('OT3-544 G2: the backup dir is made through sudo (700, data owner) and the tarball reads owner-only files', skip, () => {
  const h = fakeHost();
  const r = deployRun(h, TAGS);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const lines = r.stdout.split('\n').filter((l) => l.startsWith('+ ssh vps -- umask 077 && owner='));
  assert.equal(lines.length, 2, 'sqlite backup and tarball both create the dir through sudo');
  assert.doesNotMatch(r.stdout, /mkdir -p -m 700/);
  for (const l of lines) assert.match(l, /sudo -n install -d -m 700 -o "\$\{owner%:\*\}" -g "\$\{owner#\*:\}" \S+\/backups/);
  assert.match(lines[0]!, /&& sudo -n chmod -R go-rwx /);
  assert.match(lines[1]!, /sudo -n tar -C \S+\/data --exclude=\.\/gamedata --exclude=\.\/backups -czf \S+\/backups\/data-\S+\.tar\.gz \. && sudo -n test -s \S+ && sudo -n chmod 600 /);
  // Run the printed tarball command on the fake host: the dir appears mode 700, the tarball is
  // 600 and holds the owner-only files, and their modes are what they were.
  // (The fake sudo cannot read a whole tree as root, so the 000 stand-in for "not the ssh
  // user's" becomes the VPS's real 600, still unreadable to anyone but its owner.)
  chmodSync(join(h.dataDir, 'config.toml'), 0o600);
  writeFileSync(h.log, '');
  const cmd = lines[1]!.slice('+ ssh vps -- '.length);
  const x = spawnSync('bash', ['-c', cmd], { encoding: 'utf8', env: { ...process.env, PATH: `${h.bin}:${process.env.PATH}`, FAKE_LOG: h.log } });
  assert.equal(x.status, 0, x.stderr);
  const bdir = join(h.peerDir, 'backups');
  assert.equal(statSync(bdir).mode & 0o777, 0o700);
  const tarball = readdirSync(bdir).find((f) => f.endsWith('.tar.gz'))!;
  assert.equal(statSync(join(bdir, tarball)).mode & 0o777, 0o600);
  const list = spawnSync('tar', ['-tzf', join(bdir, tarball)], { encoding: 'utf8' }).stdout;
  assert.match(list, /\.\/gateway-token/);
  assert.match(list, /\.\/config\.toml/);
  assert.equal(statSync(join(h.dataDir, 'gateway-token')).mode & 0o777, 0o600);
  assert.equal(statSync(join(h.dataDir, 'config.toml')).mode & 0o777, 0o600);
  const calls = readFileSync(h.log, 'utf8');
  assert.match(calls, /^sudo -n install -d -m 700 -o \d+ -g \d+ /m);
  assert.match(calls, /^sudo -n tar -C /m);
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

function runSmoke(mode: string, opts: { memKb?: number; timeout?: string; running?: string; sudo?: string; cfgMode?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'smoke-'));
  const bin = join(dir, 'bin');
  spawnSync('mkdir', ['-p', bin]);
  writeFileSync(join(bin, 'docker'), FAKE_DOCKER);
  chmodSync(join(bin, 'docker'), 0o755);
  writeFileSync(join(bin, 'sudo'), FAKE_SUDO);
  chmodSync(join(bin, 'sudo'), 0o755);
  const meminfo = join(dir, 'meminfo');
  writeFileSync(meminfo, `MemTotal: 16000000 kB\nMemAvailable: ${opts.memKb ?? 8_000_000} kB\n`);
  const cfg = join(dir, 'config.toml');
  writeFileSync(cfg, '[server]\npassword = "s3cret"\n');
  if (opts.cfgMode !== undefined) chmodSync(cfg, opts.cfgMode);
  const log = join(dir, 'docker.log');
  writeFileSync(log, '');
  const r = spawnSync('bash', [smoke, 'opentes3:prod', 'opentes3-mp:prod', cfg, '0123456789cd', '/nonexistent-gd',
    'opentes3-smoke-t1-1', opts.timeout ?? '30', '3g', '3584', ...(opts.sudo ? [opts.sudo] : [])], {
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

test('OT3-544 G1: the smoke reads an owner-only config through sudo -n, and only pipes it into the scratch volume', skip, () => {
  const r = runSmoke('ok', { sudo: 'sudo', cfgMode: 0o000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.calls.some((c) => /^sudo -n test -r \S+config\.toml$/.test(c)));
  assert.ok(r.calls.some((c) => /^sudo -n cat -- \S+config\.toml$/.test(c)));
  assert.equal(readFileSync(join(r.dir, 'cfg-copy'), 'utf8'), '[server]\npassword = "s3cret"\n', 'config copied');
  assert.equal(statSync(join(r.dir, 'config.toml')).mode & 0o777, 0, 'mode unchanged');
  assert.doesNotMatch(r.stdout + r.stderr, /s3cret/);
  assertCleanedUp(r.calls);
});

test('OT3-544 G1: without sudo an owner-only config fails the smoke before anything starts', skip, () => {
  const r = runSmoke('ok', { sudo: 'none', cfgMode: 0o000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /cannot read \S+config\.toml/);
  assert.ok(!r.calls.some((c) => c.startsWith('run ')), 'no container started');
});
