// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A stand-in host for the REAL deploy/deploy-compose.sh (release night, findings 1818 to 2038): ssh runs the command here,
// docker keeps tags, containers and whether they run, and the line can die at any ssh call. No network, no docker.
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const deploySrc = join(import.meta.dirname, '..', '..', 'deploy');
export const skipNoDeploy = existsSync(join(deploySrc, 'deploy-compose.sh')) ? {} : { skip: 'deploy/ is not part of the server image' };

// A build is its engine version; an image id says which: sha256:<version><e or f>.
export const OLDER = 'aaaaaaaaaaaa', OLD = '541aa95e601e', NEW = 'c0ffee123456';
export const img = (v: string, p: 'engine' | 'peer') => `sha256:${v}${p === 'engine' ? 'e0' : 'f0'}`;

// FAKE_DIE_AT=<n>:before|after[:<k>]  the n-th ssh call of this run does not reach the host / runs there but the answer is
// lost; so do the k-1 calls after it (no k: the line stays dead).
const SSH = `#!/usr/bin/env bash
while [ "$1" != -- ]; do shift; done; shift; host="$1"; shift
n=$(( $(cat "$FAKE_STATE/calls" 2>/dev/null || echo 0) + 1 )); echo $n > "$FAKE_STATE/calls"
IFS=: read -r at how k <<< "\${FAKE_DIE_AT:-}"
if [ -n "$at" ] && [ "$n" -ge "$at" ] && { [ -z "$k" ] || [ "$n" -lt $((at + k)) ]; }; then
  echo "LINE DEAD $n: $(printf '%s' "$*" | head -c 160 | head -n1)" >> "$FAKE_LOG"
  if [ "$n" = "$at" ] && [ "$how" = after ]; then FAKE_SIDE=host bash -c "$*" >/dev/null 2>&1; else cat >/dev/null 2>&1 & fi
  echo "ssh: connect to host $host: Connection timed out" >&2; exit 255
fi
echo "ssh $n: $(printf '%s' "$*" | head -c 900 | tr "\n" " ")" >> "$FAKE_LOG"
export FAKE_SIDE=host
# FAKE_DEAF: the line goes while the way back is under way there: nobody reads what it says any more.
case "$FAKE_DEAF:$*" in 1:*"bash -s"*opentes3:prev*) bash -c "$*" 2>&1 | head -c 5 >/dev/null; exit 255 ;; esac
exec bash -c "$*"
`;
const DOCKER = `#!/usr/bin/env bash
side="\${FAKE_SIDE:-local}"; echo "docker[$side] $*" >> "$FAKE_LOG"
S="$FAKE_STATE/$side"; mkdir -p "$S/tags" "$S/run" "$S/up"
key() { printf '%s' "$1" | tr '/:' '__'; }
resolve() { if [ -f "$S/tags/$(key "$1")" ]; then cat "$S/tags/$(key "$1")"; else case "$1" in sha256:*) printf '%s' "$1" ;; *) return 1 ;; esac; fi; }
proj() { if [ "$PWD" = "$FAKE_ENGINE_DIR" ]; then echo engine; else echo peer; fi; }
cp_of() { case "$1" in e*) echo engine ;; *) echo peer ;; esac; }
sick() { case " $FAKE_UNHEALTHY " in *" $1 "*) return 0 ;; esac; return 1; }
fails() { case " $FAKE_FAIL " in *" $1 "*) echo "docker: $1 failed" >&2; exit 1 ;; esac; }
if [ "$1" = compose ]; then
  shift; while [ "$1" = -f ]; do shift 2; done; p="$(proj)"
  case "$1" in
    config) if [ "$p" = engine ]; then echo opentes3:prod; else echo opentes3-mp:prod; fi ;;
    ps) [ -f "$S/run/$p" ] || exit 0; case "$2" in *a*) ;; *) [ -f "$S/up/$p" ] || exit 0 ;; esac
        if [ "$p" = engine ]; then echo e0000000000a; else echo f0000000000b; fi ;;
    stop) fails "stop-$p"; rm -f "$S/up/$p" ;;
    start) [ -f "$S/run/$p" ] && touch "$S/up/$p" ;;
    up) fails "up-$p-$(resolve "$([ $p = engine ] && echo opentes3:prod || echo opentes3-mp:prod)")"
        resolve "$([ $p = engine ] && echo opentes3:prod || echo opentes3-mp:prod)" > "$S/run/$p"; touch "$S/up/$p" ;;
  esac
  exit $?
fi
case "$1" in
  tag) id="$(resolve "$2")" || exit 1; printf '%s' "$id" > "$S/tags/$(key "$3")" ;;
  inspect) p="$(cp_of "\${@: -1}")"; im="$(cat "$S/run/$p" 2>/dev/null)" || exit 1
    case "$3" in *Health*) if [ ! -f "$S/up/$p" ] || sick "$im"; then echo unhealthy; else echo healthy; fi ;; *Image*) echo "$im" ;; *ExitCode*) echo "\${FAKE_ENDED:-0 false}" ;; *Running*) [ -f "$S/up/$p" ] && echo true || echo false ;; esac ;;
  exec) p="$(cp_of "$2")"; [ -f "$S/up/$p" ] || exit 1; sick "$(cat "$S/run/$p")" && exit 1
    case "$*" in */status*) if [ "$(cat "$S/run/$p")" = "$FAKE_NO_SIM" ]; then echo '{"sim":{"state":"starting","unsimulatedSec":9}}'; else echo '{"sim":{"state":"up","unsimulatedSec":0}}'; fi; echo "$FAKE_UNSAVED" ;; esac; exit 0 ;;
  image) id="$(resolve "$5")" || exit 1
    case "$4" in *Size*) echo 1048576 ;; *RootFS*) echo "[\\"$id\\"]" ;; *opentes3.commit*) cat "$FAKE_STATE/rev/$(key "$id")" 2>/dev/null || echo '' ;; *Id*) echo "$id" ;; *RepoTags*) grep -lx "$id" "$S"/tags/* 2>/dev/null | wc -l ;; esac ;;
  # deploy/lib/unsaved-host.sh asks for three minutes. FAKE_SAVES: what it is told each time (ok, bad, dumb, gone, or the name of an event), the last one from then on.
  logs) case "$*" in *"--since 3m"*)
      n="$(cat "$FAKE_STATE/asked" 2>/dev/null || echo 0)"; echo $((n + 1)) > "$FAKE_STATE/asked"; set -- \${FAKE_SAVES:-ok}; [ "$n" -lt $# ] || n=$(($# - 1)); shift "$n"
      [ "$1" != gone ] || { echo "Error response from daemon: configured logging driver does not support reading" >&2; exit 1; }
      [ "$1" = dumb ] || echo '{"ts":"2026-12-25T20:00:00.000Z","level":"info","event":"world.minute","players":0}'
      echo '{"ts":"2026-12-25T20:00:01.000Z","level":"info","event":"chat.say","text":"\\"event\\":\\"players.flush_failed\\""}'
      [ "$1" != bad ] || echo '{"ts":"2026-12-25T20:00:44.000Z","level":"error","event":"players.flush_failed","players":["Nerevar"],"error":"Error: database or disk is full"}'
      case "$1" in *.*) echo "{\\"ts\\":\\"2026-12-25T20:00:44.000Z\\",\\"level\\":\\"error\\",\\"event\\":\\"$1\\"}" ;; esac
      exit 0 ;; esac
    fails logs; echo '{"event":"simpeer.ready_to_spawn"}'; [ -z "$FAKE_SIM_LOST" ] || echo '{"event":"simpeer.spawn_failed","key":"world"}'; echo '{"event":"gateway.shutdown"}'; [ -z "$FAKE_WORLD_KILLED" ] || echo '{"event":"world.sigkill_escalated","id":"vvardenfell"}' ;;
  info) echo "$FAKE_STATE" ;;
  save) echo "$2=$(resolve "$2")" ;;
  load) fails load; while IFS='=' read -r t id; do [ -n "$t" ] && printf '%s' "$id" > "$S/tags/$(key "$t")"; done ;;
  rmi) echo "removed $2" >> "$FAKE_LOG" ;;
  run)
    case " $* " in
      *" /srv/engine-version.txt "*) prev=""; for a in "$@"; do case "$a" in /srv/*) break ;; esac; prev="$a"; done; id="$(resolve "$prev")" || exit 1; id="\${id#sha256:}"; echo "\${id:0:12}" ;;
      *check-config.mjs*) cat > "$FAKE_STATE/checked.toml" ;;
      *backup-sqlite.mjs*) fails backup; vol=""; out=""; prev=""
        for a in "$@"; do case "$prev" in -v) case "$a" in *:/backups) vol="\${a%:/backups}" ;; esac ;; --out) out="$a" ;; esac; prev="$a"; done
        mkdir -p "$vol/\${out#/backups/}" ;;
    esac ;;
esac
`;

export const CONFIG = `[server]\npassword = "s3cret"\n[sharing]\nscriptClasses = false\n[engine]\npin = "${OLD}"   # the live build\nenforce = "refuse"\n[mods]\npin = "not-this-one"\n`;
type Side = { engine: string; peer: string };
export class FakeHost {
  readonly dir = tmpDir('fakehost-'); readonly state = join(this.dir, 'state'); readonly tree = join(this.dir, 'tree');
  readonly engineDir = join(this.dir, 'opt', 'opentes3'); readonly peerDir = join(this.dir, 'opt', 'opentes3-mp');
  readonly data = join(this.peerDir, 'data'); readonly cfg = join(this.data, 'config.toml'); readonly log = join(this.dir, 'calls.log');
  gate = 0; probe = 0;
  constructor() {
    for (const d of [join(this.dir, 'bin'), join(this.tree, 'ci', 'jenkins'), this.engineDir, this.data, join(this.state, 'rev')]) mkdirSync(d, { recursive: true });
    cpSync(deploySrc, join(this.tree, 'deploy'), { recursive: true });
    for (const [n, t] of [['ssh', SSH], ['docker', DOCKER], ['sleep', '#!/bin/sh\nexec /bin/sleep 0.05\n']] as const) { writeFileSync(join(this.dir, 'bin', n), t); chmodSync(join(this.dir, 'bin', n), 0o755); }
    for (const d of [this.engineDir, this.peerDir]) writeFileSync(join(d, 'docker-compose.prod.yml'), 'services: {}\n');
    writeFileSync(join(this.data, 'players.db'), 'x'); writeFileSync(this.cfg, CONFIG, { mode: 0o600 }); writeFileSync(this.log, '');
    this.tags('host', 'prod', OLD); this.tags('host', 'prev', OLDER); this.tags('local', 'prod', NEW); this.runs({ engine: OLD, peer: OLD });
  }
  private put(p: string, v: string) { mkdirSync(join(this.state, p, '..'), { recursive: true }); writeFileSync(join(this.state, p), v); }
  tags(side: 'host' | 'local', tag: string, v: string | Side) {
    const s = typeof v === 'string' ? { engine: v, peer: v } : v;
    this.put(`${side}/tags/opentes3_${tag}`, img(s.engine, 'engine')); this.put(`${side}/tags/opentes3-mp_${tag}`, img(s.peer, 'peer'));
  }
  runs(s: Side) { for (const p of ['engine', 'peer'] as const) { this.put(`host/run/${p}`, img(s[p], p)); this.put(`host/up/${p}`, ''); } }
  revision(v: string, engine: string, peer = engine) { this.put(`rev/sha256_${v}e0`, engine); this.put(`rev/sha256_${v}f0`, peer); }
  /** The script itself, with the release's flags. */
  deploy(args: string[] = [], env: Record<string, string> = {}, flags = ['--config-path', this.cfg, '--set-pin']) {
    writeFileSync(join(this.tree, 'ci', 'jenkins', 'host-gate.sh'), `echo "host-gate" >> "$FAKE_LOG"; exit ${this.gate}\n`);
    writeFileSync(join(this.tree, 'deploy', 'mp-health.py'), `import sys\nsys.exit(${this.probe})\n`);
    writeFileSync(join(this.state, 'asked'), '0'); writeFileSync(join(this.state, 'calls'), '0'); writeFileSync(this.log, '');
    const r = spawnSync('bash', [join(this.tree, 'deploy', 'deploy-compose.sh'), '--host', 'vps', '--engine-dir', this.engineDir, '--peer-dir', this.peerDir,
      '--engine-tag', 'opentes3:prod', '--peer-tag', 'opentes3-mp:prod', '--public-host', 'play.example.org', '--skip-smoke', '--no-cdn-purge', '--no-sudo', ...flags, ...args], {
      encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, PATH: `${join(this.dir, 'bin')}:${process.env.PATH}`, HOME: this.dir, FAKE_LOG: this.log, FAKE_STATE: this.state, FAKE_ENGINE_DIR: this.engineDir,
        FAKE_UNHEALTHY: '', FAKE_FAIL: '', FAKE_DIE_AT: '', FAKE_DEAF: '', FAKE_ENDED: '', FAKE_WORLD_KILLED: '', FAKE_NO_SIM: '', FAKE_SIM_LOST: '', FAKE_SAVES: '', FAKE_UNSAVED: '', HEALTH_TIMEOUT: '1', LINE_WAIT: '1', ENGINE_TAG: '', PEER_TAG: '', ...env } });
    return { status: r.status, out: r.stdout + r.stderr, calls: readFileSync(this.log, 'utf8'), ssh: Number(readFileSync(join(this.state, 'calls'), 'utf8')) };
  }
  private get(p: string) { const f = join(this.state, 'host', p); return existsSync(f) ? readFileSync(f, 'utf8').trim() : ''; }
  /** What players meet: the build each container has, 'stopped' when it does not run. */
  serves(): Side { const s = (p: 'engine' | 'peer') => (existsSync(join(this.state, 'host', 'up', p)) ? this.get(`run/${p}`).slice(7, 19) : 'stopped'); return { engine: s('engine'), peer: s('peer') }; }
  tagged(tag: string): Side { return { engine: this.get(`tags/opentes3_${tag}`).slice(7, 19), peer: this.get(`tags/opentes3-mp_${tag}`).slice(7, 19) }; }
  config() { return readFileSync(this.cfg, 'utf8'); }
  pin() { return /\[engine\]\npin = "(\w+)"/.exec(this.config())?.[1]; }
  copies() { return readdirSync(this.data).filter((f) => f.startsWith('config.toml.pre-')); }
}
export const both = (v: string): Side => ({ engine: v, peer: v });
