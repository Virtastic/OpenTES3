// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-121: deploy/deploy-compose.sh tags the running images :prev before the swap and, when a
// post-swap gate fails, puts :prev back under the live tags, starts it, and exits non-zero.
// deploy-smoke.test.ts covers the dry run, the pre-flight and the smoke; this runs the REAL
// (non-dry) script end to end against a fake host whose docker keeps image tags and the image
// each project's container runs, so the test can tell which build serves after the rollback.
//
// The repo's deploy/ is copied into a scratch tree beside a fake ci/jenkins/host-gate.sh and a
// fake deploy/mp-health.py (the script finds both relative to itself), so no network is used.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = join(import.meta.dirname, '..', '..');
const deploySrc = join(repo, 'deploy');
const skip = existsSync(join(deploySrc, 'deploy-compose.sh')) ? {} : { skip: 'deploy/ is not part of the server image' };

const OLD_ENGINE = 'sha256:0e0e0e0e0e0e0e0e';
const OLD_PEER = 'sha256:0f0f0f0f0f0f0f0f';
const NEW_ENGINE = 'sha256:1e1e1e1e1e1e1e1e';
const NEW_PEER = 'sha256:1f1f1f1f1f1f1f1f';

// ssh runs the remote command locally, on the "host" side of the fake docker's state.
const FAKE_SSH = `#!/usr/bin/env bash
while [ "$1" != -- ]; do shift; done; shift; host="$1"; shift
echo "ssh $host $*" >> "$FAKE_LOG"
export FAKE_SIDE=host
exec bash -c "$*"
`;

// A docker with state: $FAKE_STATE/<side>/tags/<tag> holds an image id; on the host,
// run/<project> holds the image id the project's container runs (set by compose up -d).
const FAKE_DOCKER = `#!/usr/bin/env bash
echo "docker[\${FAKE_SIDE:-local}] $*" >> "$FAKE_LOG"
S="$FAKE_STATE/\${FAKE_SIDE:-local}"; mkdir -p "$S/tags" "$S/run"
key() { printf '%s' "$1" | tr '/:' '__'; }
resolve() { if [ -f "$S/tags/$(key "$1")" ]; then cat "$S/tags/$(key "$1")"; else printf '%s' "$1"; fi; }
proj() { if [ "$PWD" = "$FAKE_ENGINE_DIR" ]; then echo engine; else echo peer; fi; }
cid_proj() { case "$1" in e*) echo engine ;; *) echo peer ;; esac; }
unhealthy() { case " $FAKE_UNHEALTHY " in *" $1 "*) return 0 ;; esac; return 1; }
if [ "$1" = compose ]; then
  shift; while [ "$1" = -f ]; do shift 2; done
  p="$(proj)"
  case "$1" in
    config) if [ "$p" = engine ]; then echo "$FAKE_ENGINE_TAG"; else echo "$FAKE_PEER_TAG"; [ "$2" != --images ] && [ -n "$FAKE_COMPOSE_PIN" ] && echo "      OMW_ENGINE_PIN: $FAKE_COMPOSE_PIN"; fi; exit 0 ;;
    ps) [ -f "$S/run/$p" ] && { [ "$p" = engine ] && echo e0000000000a || echo f0000000000b; } ;;
    up) [ "$p" = peer ] && [ -f "$PWD/data/config.toml" ] && echo "peer starts with $(grep '^pin' "$PWD/data/config.toml")" >> "$FAKE_LOG"
        if [ "$p" = engine ]; then resolve "$FAKE_ENGINE_TAG" > "$S/run/$p"; else resolve "$FAKE_PEER_TAG" > "$S/run/$p"; fi ;;
    stop|start|logs) ;;
  esac
  exit 0
fi
case "$1" in
  tag) id="$(resolve "$2")"; printf '%s' "$id" > "$S/tags/$(key "$3")"; exit 0 ;;
  inspect)
    cid="\${@: -1}"; img="$(cat "$S/run/$(cid_proj "$cid")" 2>/dev/null)"
    case "$3" in
      *Health*) if unhealthy "$img"; then echo unhealthy; else echo healthy; fi ;;
      *Image*) echo "$img" ;;
    esac
    exit 0 ;;
  exec) img="$(cat "$S/run/$(cid_proj "$2")" 2>/dev/null)"; unhealthy "$img" && exit 1; case "$*" in */status*) echo '{"sim":{"state":"up"}}' ;; esac; exit 0 ;;
  image)
    case "$4" in
      *Size*) echo 1048576 ;;
      *Id*) [ -f "$S/tags/$(key "$5")" ] && cat "$S/tags/$(key "$5")" && echo && exit 0; exit 1 ;;
    esac
    exit 0 ;;
  logs) echo '{"ts":"2026-12-25T20:00:00.000Z","level":"info","event":"world.minute","players":0}'; exit 0 ;;   # deploy/lib/unsaved-host.sh: the game runs and has saved
  info) echo "$FAKE_STATE"; exit 0 ;;
  save) echo "$2=$(resolve "$2")"; exit 0 ;;
  load) while IFS='=' read -r t id; do [ -n "$t" ] && printf '%s' "$id" > "$S/tags/$(key "$t")"; done; exit 0 ;;
  run)
    case " $* " in *":prev /srv/engine-version.txt "*) echo 541aa95e601e; exit 0 ;; *" /srv/engine-version.txt "*) echo "$FAKE_ENGINE_VER"; exit 0 ;; esac
    case " $* " in *check-config.mjs*) echo "config check sees $(grep '^pin')" >> "$FAKE_LOG"; exit 0 ;; esac
    # The backup container: make the --out dir under the -v host:/backups mount.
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

// OT3-694: `purge` runs the CDN purge step with a token and a python3 whose API call fails.
// OT3-2126: `config` is the live config.toml, passed with --config-path and the extra arguments.
function setup(gate: 'pass' | 'fail', probe: 'pass' | 'fail' = 'pass', unhealthy: string[] = [], purge = false, config?: { text: string; args: string[]; env?: Record<string, string> }) {
  const dir = tmpDir('deployrollback-');
  const bin = join(dir, 'bin');
  const tree = join(dir, 'tree');
  const engineDir = join(dir, 'opt', 'opentes3');
  const peerDir = join(dir, 'opt', 'opentes3-mp');
  const dataDir = join(peerDir, 'data');
  const state = join(dir, 'state');
  for (const d of [bin, join(tree, 'ci', 'jenkins'), engineDir, dataDir, state]) mkdirSync(d, { recursive: true });
  cpSync(deploySrc, join(tree, 'deploy'), { recursive: true });
  writeFileSync(join(tree, 'ci', 'jenkins', 'host-gate.sh'), `echo "host-gate $*" >> "$FAKE_LOG"; exit ${gate === 'pass' ? 0 : 1}\n`);
  writeFileSync(join(tree, 'deploy', 'mp-health.py'), `import sys\nopen(__import__('os').environ['FAKE_LOG'], 'a').write('mp-health\\n')\nsys.exit(${probe === 'pass' ? 0 : 1})\n`);
  for (const [n, t] of [['ssh', FAKE_SSH], ['docker', FAKE_DOCKER]] as const) {
    writeFileSync(join(bin, n), t);
    chmodSync(join(bin, n), 0o755);
  }
  if (purge) {
    // The purge's API call is `python3 -I -`; mp-health.py still runs on the real python3.
    const real = spawnSync('sh', ['-c', 'command -v python3'], { encoding: 'utf8' }).stdout.trim() || '/usr/bin/python3';
    writeFileSync(join(bin, 'python3'), `#!/bin/sh\nif [ "$1" = -I ]; then cat >/dev/null; echo "POST /zones/z/purge_cache: <urlopen error unreachable>" >&2; exit 1; fi\nexec ${real} "$@"\n`);
    chmodSync(join(bin, 'python3'), 0o755);
  }
  for (const d of [engineDir, peerDir]) writeFileSync(join(d, 'docker-compose.prod.yml'), 'services: {}\n');
  writeFileSync(join(dataDir, 'players.db'), 'x');
  const cfgFile = join(dataDir, 'config.toml');
  if (config) { writeFileSync(cfgFile, config.text); chmodSync(cfgFile, 0o600); }
  // The host runs the old build; the laptop holds the new one under the same tags.
  const tags = (side: string, kv: Record<string, string>) => {
    mkdirSync(join(state, side, 'tags'), { recursive: true });
    mkdirSync(join(state, side, 'run'), { recursive: true });
    for (const [t, id] of Object.entries(kv)) writeFileSync(join(state, side, 'tags', t.replace(/[/:]/g, '_')), id);
  };
  tags('host', { 'opentes3:prod': OLD_ENGINE, 'opentes3-mp:prod': OLD_PEER });
  writeFileSync(join(state, 'host', 'run', 'engine'), OLD_ENGINE);
  writeFileSync(join(state, 'host', 'run', 'peer'), OLD_PEER);
  tags('local', { 'opentes3:prod': NEW_ENGINE, 'opentes3-mp:prod': NEW_PEER });
  const log = join(dir, 'calls.log');
  writeFileSync(log, '');
  const r = spawnSync('bash', [join(tree, 'deploy', 'deploy-compose.sh'), '--host', 'vps',
    '--engine-dir', engineDir, '--peer-dir', peerDir, '--engine-tag', 'opentes3:prod', '--peer-tag', 'opentes3-mp:prod',
    '--public-host', 'play.example.org', '--skip-smoke', ...(purge ? [] : ['--no-cdn-purge']), '--no-sudo',
    ...(config ? ['--config-path', cfgFile, ...config.args] : [])], {
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: dir, FAKE_LOG: log, FAKE_STATE: state,
      FAKE_ENGINE_DIR: engineDir, FAKE_ENGINE_TAG: 'opentes3:prod', FAKE_PEER_TAG: 'opentes3-mp:prod',
      FAKE_UNHEALTHY: unhealthy.join(' '), HEALTH_TIMEOUT: '1', ENGINE_TAG: '', PEER_TAG: '',
      CF_API_TOKEN: '', CLOUDFLARE_API_TOKEN: purge ? 'tok_fake_never_sent' : '', CLOUDFLARE_ZONE_ID: purge ? 'zone123' : '', ...config?.env,
    },
  });
  const host = (p: string) => readFileSync(join(state, 'host', p), 'utf8').trim();
  return { r, out: r.stdout + r.stderr, host, calls: readFileSync(log, 'utf8'), dataDir, cfgFile };
}

test('a passing deploy serves the new images and keeps the old ones as :prev', skip, () => {
  const { r, out, host } = setup('pass');
  assert.equal(r.status, 0, out);
  assert.equal(host('run/engine'), NEW_ENGINE);
  assert.equal(host('run/peer'), NEW_PEER);
  assert.equal(host('tags/opentes3_prev'), OLD_ENGINE, 'the running engine image was tagged :prev before the swap');
  assert.equal(host('tags/opentes3-mp_prev'), OLD_PEER, 'the running peer image was tagged :prev before the swap');
  srcMatch(out, /deployed opentes3:prod \+ opentes3-mp:prod/);
});

test('a failed host gate after the swap: the previous images serve again and the run fails', skip, () => {
  const { r, out, host, calls } = setup('fail');
  assert.equal(r.status, 1, out);
  srcMatch(out, /FAILED: host-gate\.sh failed for play\.example\.org/);
  srcMatch(out, /ROLLBACK: previous images healthy/);
  assert.equal(host('run/engine'), OLD_ENGINE, 'the previous engine image serves');
  assert.equal(host('run/peer'), OLD_PEER, 'the previous peer image serves');
  assert.equal(host('tags/opentes3_prod'), OLD_ENGINE, ':prev is back under the live engine tag');
  assert.equal(host('tags/opentes3-mp_prod'), OLD_PEER, ':prev is back under the live peer tag');
  // The new build did go live first (the gate ran against it), then was rolled back.
  srcMatch(calls, /host-gate play\.example\.org/);
  srcNoMatch(out, /deployed opentes3:prod/);
  // OT3-1700 (finding 250): the rollback stops the live (new) peer with the deploy's grace before
  // recreating it, never with docker's default 10 s through up -d.
  const after = calls.slice(calls.indexOf('host-gate play.example.org'));
  srcMatch(after, /compose[^\n]* stop -t 60[\s\S]*compose[^\n]* up -d/);
});

test('a failed mp-health probe rolls back the same way', skip, () => {
  const { r, out, host } = setup('pass', 'fail');
  assert.equal(r.status, 1, out);
  srcMatch(out, /FAILED: mp-health\.py --probe failed/);
  srcMatch(out, /ROLLBACK: previous images healthy/);
  assert.equal(host('run/engine'), OLD_ENGINE);
  assert.equal(host('run/peer'), OLD_PEER);
});

test('new containers that never get healthy roll back before any gate runs', skip, () => {
  const { r, out, host, calls } = setup('pass', 'pass', [NEW_PEER]);
  assert.equal(r.status, 1, out);
  srcMatch(out, /FAILED: the new containers did not become healthy/);
  srcMatch(out, /ROLLBACK: previous images healthy/);
  assert.equal(host('run/peer'), OLD_PEER);
  srcNoMatch(calls, /host-gate/);
});

test('a rollback whose previous images are unhealthy too says the site is down (exit 3)', skip, () => {
  const { r, out } = setup('fail', 'pass', [OLD_PEER]);
  assert.equal(r.status, 3, out);
  srcMatch(out, /THE SITE IS DOWN/);
});

test('OT3-694: a CDN purge that fails after the swap does not roll back a good deploy', skip, () => {
  const { r, out, host, calls } = setup('pass', 'pass', [], true);
  assert.equal(r.status, 0, out);
  srcMatch(out, /7b\/8 CDN purge of/);
  srcMatch(out, /WARN: CDN purge failed/);
  srcNoMatch(out, /ROLLBACK/);
  srcMatch(calls, /host-gate play\.example\.org/, 'the gates still ran');
  assert.equal(host('run/engine'), NEW_ENGINE, 'the new engine serves');
  assert.equal(host('run/peer'), NEW_PEER, 'the new peer serves');
  srcMatch(out, /deployed opentes3:prod \+ opentes3-mp:prod/);
  assert.ok(!out.includes('tok_fake_never_sent'), 'the token is never printed');
});

// ------------------------------------------------------------------ OT3-2126: the engine pin
// Live has [engine] enforce = "refuse". The pin used to be edited by hand before the deploy, so a
// rollback started the old engine under the new engine's pin: the site up, every player refused.
const OLD_PIN = '541aa95e601e', NEW_PIN = 'c0ffee123456';
const CONFIG = `[server]\npassword = "s3cret"\n[engine]\npin = "${OLD_PIN}"   # the live build\nenforce = "refuse"\n[mods]\npin = "not-this-one"\n`;
const pinned = (args = ['--set-pin'], text = CONFIG, env: Record<string, string> = {}) => ({ text, args, env: { FAKE_ENGINE_VER: NEW_PIN, ...env } });
const cfgNow = (f: string) => readFileSync(f, 'utf8');

test('OT3-2126: --set-pin writes the shipped engine\'s pin while the server is stopped, and only that', skip, () => {
  const { r, out, calls, cfgFile, dataDir } = setup('pass', 'pass', [], false, pinned());
  assert.equal(r.status, 0, out);
  assert.equal(cfgNow(cfgFile), CONFIG.replace(OLD_PIN, NEW_PIN), 'the pin moved, the rest of the file did not');
  assert.equal(statSync(cfgFile).mode & 0o777, 0o600, 'still owner-only');
  const copy = readdirSync(dataDir).filter((f) => /^config\.toml\.pre-\d{8}T\d{6}Z$/.test(f));
  assert.equal(copy.length, 1, 'one dated copy');
  assert.equal(cfgNow(join(dataDir, copy[0]!)), CONFIG);
  assert.equal(statSync(join(dataDir, copy[0]!)).mode & 0o777, 0o600);
  srcMatch(calls, new RegExp(`config check sees pin = "${NEW_PIN}"`), 'the pre-flight judges the file as it will be');
  srcMatch(calls, new RegExp(`stop -t 60[\\s\\S]*peer starts with pin = "${NEW_PIN}"`));
  assert.ok(!out.includes('s3cret'), 'nothing of the config is printed');
});

test('OT3-2126: a rollback puts the old pin back before the old build starts', skip, () => {
  const { r, out, host, calls, cfgFile } = setup('fail', 'pass', [], false, pinned());
  assert.equal(r.status, 1, out);
  assert.equal(host('run/engine'), OLD_ENGINE);
  assert.equal(cfgNow(cfgFile), CONFIG, 'the file is as it was before the deploy');
  const starts = calls.split('\n').filter((l) => l.startsWith('peer starts with'));
  assert.deepEqual(starts, [`peer starts with pin = "${NEW_PIN}"   # the live build`, `peer starts with pin = "${OLD_PIN}"   # the live build`]);
});

test('OT3-2126: a rollback after a hand-edited pin says that nobody can join', skip, () => {
  const { r, out } = setup('fail', 'pass', [], false, pinned([], CONFIG.replace(OLD_PIN, NEW_PIN)));
  assert.equal(r.status, 1, out);
  srcMatch(out, /\[engine\] pin/);
  srcMatch(out, /--set-pin/);
});

test('OT3-2126: --set-pin refuses up front when it could not do its job', skip, () => {
  const cases: [string, ReturnType<typeof pinned>, RegExp][] = [
    ['no pin line', pinned(['--set-pin'], '[server]\npassword = "s3cret"\n[mods]\npin = "x"\n'), /no pin line in \[engine\]/],
    ['unknown engine build', pinned(['--set-pin'], CONFIG, { FAKE_ENGINE_VER: '' }), /engine build/],
    ['the compose env holds the pin', pinned(['--set-pin'], CONFIG, { FAKE_COMPOSE_PIN: 'abcdefabcdef' }), /compose env/],
  ];
  for (const [what, c, why] of cases) {
    const { r, out, calls, cfgFile } = setup('pass', 'pass', [], false, c);
    assert.equal(r.status, 1, `${what}: ${out}`);
    srcMatch(out, why, what);
    assert.equal(cfgNow(cfgFile), c.text, `${what}: the file is untouched`);
    srcNoMatch(calls, /docker\[host\] (tag|load)|compose[^\n]* stop/, `${what}: nothing was touched`);
  }
});
