#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-278: deploy the two locally built images to the compose layout (deploy/edge/README.md):
# one host, an engine/static compose project and a gateway+peer compose project, each in its
# own directory, each compose file referencing the image by the tags given here.
#
#   deploy/deploy-compose.sh [--dry-run] --host ALIAS --engine-dir DIR --peer-dir DIR
#                            --engine-tag TAG --peer-tag TAG
#                            [--engine-image IMG] [--peer-image IMG] [--url URL]
#                            [--public-host NAME] [--apex-host NAME] [--data-dir DIR] [--no-cdn-purge]
#                            [--allow-test-env] [--skip-smoke] [--lose-unsaved] [--no-sudo] [--compose-file NAME]
#                            [--config-path PATH [--config-profile playtest|production]
#                             [--allow-config-errors] [--set-pin [--script-classes on|off]]] [--mixed-commits]
#                            [--displaced-npcs report|apply [--displaced-refs all|REFKEYS]]
#   deploy/deploy-compose.sh <the same arguments> --rollback BUILD
#
# GO ON / GO BACK (findings 1818, 1819, 2035). Whatever a run was cut off in the middle of, there are two commands: the same
# one again goes on (it finds out what is done already and keeps :prev), the same one with --rollback BUILD goes back to the
# images under :prev, which must be engine build BUILD (12 hex: the pin before the release), with that build's pin.
# deploy/lib/rollback-host.sh does it, in one piece on the host. It needs neither the images here nor a backup.
#
# Exit: 0 live. 1 not live, the version from before runs. 3 THE SITE IS DOWN, or the line is gone and nobody knows.
# 4 the new version runs and is healthy, but the line went before the gates: run them (the message says how).
# With --rollback: 0 the old build runs, 1 refused and nothing changed, 3 the site is down.
#
# Every flag has an environment equivalent (HOST, ENGINE_DIR, PEER_DIR, ENGINE_TAG, PEER_TAG,
# ENGINE_IMAGE, PEER_IMAGE, GATE_URL, PUBLIC_HOST, APEX_HOST, DATA_DIR, BACKUP_DIR, STOP_GRACE,
# HEALTH_TIMEOUT, LINE_WAIT (seconds to wait for a lost line, default 120), PHASE_TABLES, ALLOW_TEST_ENV=1, CONFIG_PATH, CONFIG_PROFILE,
# ALLOW_CONFIG_ERRORS=1, SET_PIN=1, SKIP_SMOKE=1, LOSE_UNSAVED=1, SMOKE_TIMEOUT, SMOKE_PEER_MEM, SMOKE_MIN_FREE_MB,
# GAMEDATA_DIR, HOST_SUDO=sudo|none, COMPOSE_FILE_NAME, DISPLACED_NPCS, DISPLACED_REFS).
#   HOST        ssh alias of the server (from your ~/.ssh/config; never a literal address here)
#   ENGINE_DIR  remote directory of the engine compose project
#   PEER_DIR    remote directory of the gateway+peer compose project
#   ENGINE_TAG / PEER_TAG  REQUIRED, no default (OT3-544): the tags the compose files in
#               ENGINE_DIR / PEER_DIR run (play.opentes3.com: opentes3:prod / opentes3-mp:prod).
#               The pre-flight refuses a tag no compose file there references. The rollback tag
#               is the same repository with :prev (opentes3-mp:prod -> opentes3-mp:prev), so a
#               v2 deploy never writes another repository's :prev (v1's openmw-mp:prev lives on
#               the same host).
#   ENGINE_IMAGE / PEER_IMAGE  local image to ship under ENGINE_TAG / PEER_TAG (default: the tag
#               itself). Given and different, it is `docker tag`ged to the tag locally first.
#   HOST_SUDO   sudo (default) or none. The ssh user is not the data owner (the peer runs as uid
#               1001; config.toml and the secrets are owner-only), so every host-side read of the
#               config and the data dir, the backup dir creation and the backup run with
#               `sudo -n` (passwordless; checked in the pre-flight, before anything changes).
#               File modes on the host are never loosened. --no-sudo = HOST_SUDO=none (ssh as the
#               data owner or root).
#   DATA_DIR    remote host path mounted at /data in the peer container (default $PEER_DIR/data)
#   BACKUP_DIR  remote directory for the pre-deploy backups (default $PEER_DIR/backups).
#               PRIVATE: it holds players.db (accounts, TOTP secrets) and config.toml (the gateway
#               server token), so every backup step runs under umask 077 and the directory is
#               mode 700. Backups are never pruned by this script; delete old ones by hand.
#   GATE_URL    public base URL the gates run against (default https://<PUBLIC_HOST>)
#   PUBLIC_HOST / APEX_HOST  for ci/jenkins/host-gate.sh (APEX_HOST optional); one of
#               --url / --public-host is required
#   COMPOSE_FILE_NAME  compose file in ENGINE_DIR and PEER_DIR (--compose-file). Default: each
#               project's docker-compose.prod.yml when it exists (the play.opentes3.com layout),
#               otherwise compose's own default file (compose.yaml / docker-compose.yml).
#   PHASE_TABLES  image (default) or host, as for build-prod.sh
#   CONFIG_PATH   remote host path of the config.toml the peer container mounts (optional; e.g.
#               $DATA_DIR/config.toml). Given: pre-flight checks it (OT3-304, below).
#   CONFIG_PROFILE  playtest or production (default production)
#               (overlays: deploy/config.production.example.toml, deploy/config.playtest.example.toml)
#   SET_PIN       1 (--set-pin, OT3-2126; needs CONFIG_PATH): the deploy writes [engine] pin itself.
#               Step 5c, server stopped and backed up: CONFIG_PATH is copied to
#               CONFIG_PATH.pre-<stamp> and the pin becomes the build of ENGINE_IMAGE; a rollback
#               puts the copy back before the old build starts. Without it the operator edits the
#               pin by hand first, and then (1) a crash restart before the swap and (2) a rollback
#               both run the OLD engine under the NEW pin: enforce = "refuse" lets nobody in.
#   SCRIPT_CLASSES on or off (--script-classes, needs --set-pin): [sharing] scriptClasses, written in step 5c too. By hand
#               before the deploy the old build ran with it after a crash or a rollback, and it has faults with it on (2037).
#   MIXED_COMMITS 1 (--mixed-commits): ship two images of different commits (a repair of one half, on purpose). Without it a
#               pair whose labels opentes3.commit (build-prod.sh) differ is refused: page, simulator and server speak one
#               protocol, and the engine pin only knows the page (finding 2036).
#   DISPLACED_NPCS  off (default), report or apply: OT3-876 step 5b, see below. Needs the
#               maintainer's go-ahead for THIS deploy (docs/OPS-RECOVERY.md section 6).
#   DISPLACED_REFS  with apply, REQUIRED: "all" (every restorable entry of the report) or the
#               refKeys the maintainer approved from an earlier report, comma-separated
#               (c:<index>:<contentFile> / n:<netId>).
#
# Pre-flight, before anything running is touched. Host pre-flight (OT3-544,
# deploy/lib/preflight-host.sh, read-only, run over ssh by --dry-run TOO): `sudo -n` works, the
# compose files in ENGINE_DIR/PEER_DIR reference ENGINE_TAG/PEER_TAG, the config (CONFIG_PATH or
# the smoke's default) and the data dir are readable through sudo, the docker disk has at least
# 2x the size of the two images free, 2x the data the backup copies (finding 2813), plus a floor (OT3-1484: --disk-floor-gb, default 5 GiB), and
# which :prev images step 1 will overwrite. After the gates, step 9 keeps the newest --keep-backups
# (default 8) deploy backups of each kind and removes the old :prev image ids left untagged. It prints a
# summary and refuses on any mismatch. Also when the running game has play it could not save, or nobody can say (finding 2834,
# deploy/lib/unsaved-host.sh): a stop loses that. Asked once more just before the stop; --lose-unsaved goes on. --rollback asks neither this nor for room: nothing may hold the way back up.
# Image pre-flight (OT3-322): the tags about to be shipped get the
# same image checks as build-prod.sh (deploy/lib/verify-images.sh: no test hooks in the engine,
# non-empty phase tables in the peer unless PHASE_TABLES=host), and `docker compose config` of
# both projects on the host must not set any TEST_ONLY_ENV switch below; --allow-test-env skips
# only the latter, for a deliberate test deployment.
# With --config-path, the host's config.toml is read (cat over ssh, nothing written) and checked
# by dist/tools/check-config.mjs inside the peer image about to ship (its real config loader and
# its phase tables, --network none); the report is printed. An ERROR refuses the deploy unless
# --allow-config-errors; a file the loader refuses (the server would not boot) always refuses.
#
# Steps: tag the running images :prev on the host -> ship both images (docker save | gzip | ssh
# docker load; the live containers keep running on their image ids) -> pre-swap smoke (OT3-117,
# below) -> stop both (grace period) -> back up the data dir (tools/backup-sqlite.mjs in the
# previous peer image + a tarball; any failure stops the deploy, with the old containers started
# again) -> docker compose up -d in each dir -> wait for health -> gates (host-gate.sh, which runs
# sp-gate.sh, and mp-health.py --probe) -> on a failure, retag :prev and compose up again.
# A failed ship or smoke retags :prev onto the shipped tags and exits; nothing was stopped.
#
# Step 5b, displaced NPCs (OT3-876, deploy/lib/displaced-npcs-host.sh; off unless
# --displaced-npcs): while both projects are stopped, after the backup. report = a dry run of
# server/tools/displaced-npcs.mjs (in the peer image about to ship) on a COPY of the world
# databases taken from step 5's tarball; the summary is printed and the JSON report is kept in
# BACKUP_DIR. apply = that report, then the tool's --apply on the stopped data dir, limited to
# DISPLACED_REFS. Either failing is a WARN: the deploy goes on with the data as it was.
#
# Pre-swap smoke (OT3-117, deploy/lib/smoke-candidate.sh, run on the host): the new peer and
# engine images start BESIDE the live ones as opentes3-smoke-<stamp>-*, on their own --internal
# docker network (no published port, no route out), the peer with a scratch volume at /data that
# holds only a COPY of the config (CONFIG_PATH, default $DATA_DIR/config.toml; the live data dir
# is never mounted) and the live peer's other mounts (game data, ...) read-only, capped at
# SMOKE_PEER_MEM (default 3g) and refused unless the host has SMOKE_MIN_FREE_MB (default 3584)
# available. It must log simpeer.ready_to_spawn and the simulator's own simpeer.ready, no setup mode, answer /healthz ok, and the
# candidate engine must serve /index.html with COOP/COEP and proxy /worlds to it (vvardenfell)
# within SMOKE_TIMEOUT (default 300 s). Then all of it is removed (trap, on every path).
# GAMEDATA_DIR: host game data for the smoke when the live peer has no /data/gamedata mount
# (default $DATA_DIR/gamedata). --skip-smoke skips it (a box too tight on memory); say why.
#
# ROLLBACK IS IMAGES ONLY. If the new server already migrated or wrote the data, rolling the
# images back does NOT roll the data back. That needs the backup taken in step 5, restored by
# hand (server/README.md, restore runbook). This script never restores data automatically.
#
# --dry-run prints every command (local and remote) and runs none of them.
set -euo pipefail

DRY=0
ROLLBACK_TO=""
AGAIN="$(printf '%q ' "$0" "$@")"   # this very command, for the messages
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --host) HOST="$2"; shift ;;
    --engine-dir) ENGINE_DIR="$2"; shift ;;
    --peer-dir) PEER_DIR="$2"; shift ;;
    --engine-tag) ENGINE_TAG="$2"; shift ;;
    --peer-tag) PEER_TAG="$2"; shift ;;
    --engine-image) ENGINE_IMAGE="$2"; shift ;;
    --peer-image) PEER_IMAGE="$2"; shift ;;
    --no-sudo) HOST_SUDO=none ;;
    --url) GATE_URL="$2"; shift ;;
    --public-host) PUBLIC_HOST="$2"; shift ;;
    --apex-host) APEX_HOST="$2"; shift ;;
    --data-dir) DATA_DIR="$2"; shift ;;
    --allow-test-env) ALLOW_TEST_ENV=1 ;;
    --config-path) CONFIG_PATH="$2"; shift ;;
    --config-profile) CONFIG_PROFILE="$2"; shift ;;
    --allow-config-errors) ALLOW_CONFIG_ERRORS=1 ;;
    --set-pin) SET_PIN=1 ;;
    --script-classes) SCRIPT_CLASSES="$2"; shift ;;
    --mixed-commits) MIXED_COMMITS=1 ;;
    --skip-smoke) SKIP_SMOKE=1 ;;
    --lose-unsaved) LOSE_UNSAVED=1 ;;
    --compose-file) COMPOSE_FILE_NAME="$2"; shift ;;
    --no-cdn-purge) CDN_PURGE=0 ;;
    --rollback) ROLLBACK_TO="${2:?--rollback needs the engine build to go back to (12 hex), e.g. the pin before the release}"; shift ;;
    --displaced-npcs) DISPLACED_NPCS="$2"; shift ;;
    --displaced-refs) DISPLACED_REFS="$2"; shift ;;
    --keep-backups) KEEP_BACKUPS="$2"; shift ;;
    --disk-floor-gb) DISK_FLOOR_GB="$2"; shift ;;
    -h|--help) sed -n '5,/^set -euo pipefail/p' "$0" | sed '$d'; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

REPO="$(cd "$(dirname "$0")/.." && pwd)"
HOST="${HOST:?set HOST (an ssh alias) or --host}"
ENGINE_DIR="${ENGINE_DIR:?set ENGINE_DIR or --engine-dir}"
PEER_DIR="${PEER_DIR:?set PEER_DIR or --peer-dir}"
# OT3-544: no default tags. The old defaults (openmw-web:prod / openmw-mp:prod) matched no v2
# compose file and made step 1 overwrite v1's openmw-mp:prev on the shared host.
ENGINE_TAG="${ENGINE_TAG:?set --engine-tag (the image the compose file in ENGINE_DIR runs, e.g. opentes3:prod)}"
PEER_TAG="${PEER_TAG:?set --peer-tag (the image the compose file in PEER_DIR runs, e.g. opentes3-mp:prod)}"
ENGINE_IMAGE="${ENGINE_IMAGE:-$ENGINE_TAG}"
PEER_IMAGE="${PEER_IMAGE:-$PEER_TAG}"
HOST_SUDO="${HOST_SUDO:-sudo}"
case "$HOST_SUDO" in sudo|none) ;; *) echo "HOST_SUDO must be sudo or none" >&2; exit 2 ;; esac
if [ -z "${GATE_URL:-}" ] && [ -n "${PUBLIC_HOST:-}" ]; then GATE_URL="https://$PUBLIC_HOST"; fi
GATE_URL="${GATE_URL:?set GATE_URL or --url (https://<PUBLIC_HOST>), or --public-host}"
PUBLIC_HOST="${PUBLIC_HOST:-$(echo "$GATE_URL" | sed -E 's#^[a-z]+://##; s#/.*$##')}"
APEX_HOST="${APEX_HOST-}"
DATA_DIR="${DATA_DIR:-$PEER_DIR/data}"
BACKUP_DIR="${BACKUP_DIR:-$PEER_DIR/backups}"
STOP_GRACE="${STOP_GRACE:-60}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-180}"
LINE_WAIT="${LINE_WAIT:-120}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ENGINE_PREV="${ENGINE_TAG%:*}:prev"
PEER_PREV="${PEER_TAG%:*}:prev"
PHASE_TABLES="${PHASE_TABLES:-image}"
ALLOW_TEST_ENV="${ALLOW_TEST_ENV:-0}"
CONFIG_PATH="${CONFIG_PATH-}"
CONFIG_PROFILE="${CONFIG_PROFILE:-production}"
ALLOW_CONFIG_ERRORS="${ALLOW_CONFIG_ERRORS:-0}"
SET_PIN="${SET_PIN:-0}"
SCRIPT_CLASSES="${SCRIPT_CLASSES-}"
case "$SCRIPT_CLASSES" in '') ;; on|off) [ "$SET_PIN" = 1 ] || { echo "--script-classes needs --set-pin (one step writes both)" >&2; exit 2; } ;; *) echo "--script-classes must be on or off" >&2; exit 2 ;; esac
SKIP_SMOKE="${SKIP_SMOKE:-0}"
SMOKE_TIMEOUT="${SMOKE_TIMEOUT:-300}"
SMOKE_PEER_MEM="${SMOKE_PEER_MEM:-3g}"
SMOKE_MIN_FREE_MB="${SMOKE_MIN_FREE_MB:-3584}"
GAMEDATA_DIR="${GAMEDATA_DIR:-$DATA_DIR/gamedata}"
COMPOSE_FILE_NAME="${COMPOSE_FILE_NAME-}"
case "$CONFIG_PROFILE" in playtest|production) ;; *) echo "CONFIG_PROFILE must be playtest or production" >&2; exit 2 ;; esac
case "$PHASE_TABLES" in image|host) ;; *) echo "PHASE_TABLES must be image or host" >&2; exit 2 ;; esac
# OT3-1484: retention and the disk floor. KEEP_BACKUPS deploy backups of each kind stay in
# BACKUP_DIR after a healthy deploy (older sqlite-<stamp>/ and data-<stamp>.tar.gz are removed),
# and the pre-flight refuses when the free disk minus the images' need is under DISK_FLOOR_GB
# (the box is shared: SQLite, its WAL and the logs need room after the load).
KEEP_BACKUPS="${KEEP_BACKUPS:-8}"
DISK_FLOOR_GB="${DISK_FLOOR_GB:-5}"
[[ "$KEEP_BACKUPS" =~ ^[0-9]{1,4}$ ]] && [ "$KEEP_BACKUPS" -ge 2 ] || { echo "--keep-backups must be an integer >= 2" >&2; exit 2; }
[[ "$DISK_FLOOR_GB" =~ ^[0-9]{1,4}$ ]] || { echo "--disk-floor-gb must be an integer" >&2; exit 2; }
DISPLACED_NPCS="${DISPLACED_NPCS:-off}"
DISPLACED_REFS="${DISPLACED_REFS-}"
case "$DISPLACED_NPCS" in off|report|apply) ;; *) echo "--displaced-npcs must be off, report or apply" >&2; exit 2 ;; esac
# OT3-876: an apply never defaults to "everything": the operator names what was approved.
if [ "$DISPLACED_NPCS" = apply ] && [ -z "$DISPLACED_REFS" ]; then
  echo "--displaced-npcs apply needs --displaced-refs: all, or the refKeys approved from a report (c:<index>:<file>,...)" >&2; exit 2
fi
if [ -n "$DISPLACED_REFS" ]; then
  [ "$DISPLACED_NPCS" = apply ] || { echo "--displaced-refs only goes with --displaced-npcs apply" >&2; exit 2; }
  [[ "$DISPLACED_REFS" =~ ^(all|[cn]:[0-9]+(:[0-9]+)?(,[cn]:[0-9]+(:[0-9]+)?)*)$ ]] \
    || { echo "--displaced-refs '$DISPLACED_REFS' must be all or refKeys c:<index>:<file> / n:<netId>, comma-separated" >&2; exit 2; }
fi

# OT3-322: every value that reaches a remote shell is validated against a conservative pattern
# here, and is also %q-quoted where it is interpolated (q below). Nothing secret is echoed.
bad_arg() { echo "deploy-compose: $1 '$2' does not match $3" >&2; exit 2; }
check() { [[ "$2" =~ $3 ]] || bad_arg "$1" "$2" "$3"; }
RE_HOST='^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$'
RE_DIR='^/[A-Za-z0-9._/-]+$'
RE_TAG='^[a-z0-9][a-z0-9._/-]{0,127}(:[A-Za-z0-9_][A-Za-z0-9._-]{0,127})?$'
RE_INT='^[0-9]{1,5}$'
RE_URL='^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~/-]*)?$'
RE_CID='^[0-9a-f]{12,64}$'
check HOST "$HOST" "$RE_HOST"
for v in ENGINE_DIR PEER_DIR DATA_DIR BACKUP_DIR GAMEDATA_DIR; do
  check "$v" "${!v}" "$RE_DIR"
  case "/${!v}/" in */../*|*/./*) bad_arg "$v" "${!v}" "a path without . or .. components" ;; esac
done
for v in ENGINE_TAG PEER_TAG ENGINE_PREV PEER_PREV ENGINE_IMAGE PEER_IMAGE; do check "$v" "${!v}" "$RE_TAG"; done
# The rollback tag must be a different tag of the SAME repository as the one shipped.
for v in ENGINE_TAG PEER_TAG; do
  case "${!v}" in *:prev) bad_arg "$v" "${!v}" "a tag other than :prev (step 1 writes :prev)" ;; esac
done
[ "${ENGINE_TAG%:*}" != "${PEER_TAG%:*}" ] || bad_arg PEER_TAG "$PEER_TAG" "a repository other than the engine's (${ENGINE_TAG%:*}): both would share one :prev"
check STOP_GRACE "$STOP_GRACE" "$RE_INT"
check HEALTH_TIMEOUT "$HEALTH_TIMEOUT" "$RE_INT"
check LINE_WAIT "$LINE_WAIT" "$RE_INT"
[ -z "$ROLLBACK_TO" ] || check ROLLBACK_TO "$ROLLBACK_TO" '^[0-9a-f]{12}$'
check SMOKE_TIMEOUT "$SMOKE_TIMEOUT" "$RE_INT"
check SMOKE_MIN_FREE_MB "$SMOKE_MIN_FREE_MB" "$RE_INT"
check SMOKE_PEER_MEM "$SMOKE_PEER_MEM" '^[0-9]{1,6}[kmg]$'
check GATE_URL "$GATE_URL" "$RE_URL"
check PUBLIC_HOST "$PUBLIC_HOST" "$RE_HOST"
[ -z "$APEX_HOST" ] || check APEX_HOST "$APEX_HOST" "$RE_HOST"
[ -z "$COMPOSE_FILE_NAME" ] || check COMPOSE_FILE_NAME "$COMPOSE_FILE_NAME" '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
[ "$SET_PIN" != 1 ] || [ -n "$CONFIG_PATH" ] || { echo "--set-pin needs --config-path (the file that holds [engine] pin)" >&2; exit 2; }
if [ -n "$CONFIG_PATH" ]; then
  check CONFIG_PATH "$CONFIG_PATH" "$RE_DIR"
  case "/$CONFIG_PATH/" in */../*|*/./*) bad_arg CONFIG_PATH "$CONFIG_PATH" "a path without . or .. components" ;; esac
fi

q() { printf '%q' "$1"; }
qENGINE_DIR="$(q "$ENGINE_DIR")"; qPEER_DIR="$(q "$PEER_DIR")"
qDATA_DIR="$(q "$DATA_DIR")"; qBACKUP_DIR="$(q "$BACKUP_DIR")"
qENGINE_TAG="$(q "$ENGINE_TAG")"; qPEER_TAG="$(q "$PEER_TAG")"
qENGINE_PREV="$(q "$ENGINE_PREV")"; qPEER_PREV="$(q "$PEER_PREV")"
qSQLITE_OUT="$(q "$BACKUP_DIR/sqlite-$STAMP")"; qTARBALL="$(q "$BACKUP_DIR/data-$STAMP.tar.gz")"

# Environment switches that weaken production checks (server/src/config.ts, server/src/core/,
# server/docker-entrypoint.sh). The deploy refuses a compose config that sets any of them to a
# value other than empty or 0, unless --allow-test-env.
TEST_ONLY_ENV=(
  OMW_ALLOW_TEST_BUILDS   # config.ts: engine.refuseTestBuilds=false, serves a TEST_HOOKS=1 engine
  OMW_ALLOW_HARNESS_AUTH  # config.ts: login.allowHarnessAuth (harness login) and probation 0
  OMW_NO_PROBATION        # config.ts: probationHours 0 and global chat cooldown 0 (test suite)
  OMW_DEV_BOTS            # config.ts: fake players holding real roster/friend/party rows
  OMW_TRIAGE_DIAG         # core/triage.ts: harness-only per-swing diagnostic log lines
  OMWMP_NET_DELAY_MS      # net/netdelay.ts: every message is held back
  OMWMP_NET_STALL         # net/netdelay.ts: every connection stands still now and then
  OMW_PEER_FRAME_CAPTURE  # net/framecapture.ts: writes the simulator's messages to disk
)
# docker-entrypoint.sh reads only {OPENTES3,OMW}_DATA/CLIENT/RUN_AS/HEAP_MB/PORT/BASE_PORT,
# none of which disables a check.

# Finding 1819: ssh by itself waits for ever on a line that is gone (no keep-alive by default). Half a minute here.
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=5 -o ServerAliveCountMax=6)
line_back() {
  [ "$DRY" != 1 ] || return 0
  local end=$((SECONDS + LINE_WAIT))
  until "${SSH[@]}" -- "$HOST" true </dev/null 2>/dev/null; do
    [ "$SECONDS" -lt "$end" ] || return 1
    echo "    no line to $HOST; trying again" >&2; sleep 3
  done
}
# The two ways out, printed wherever a run ends without knowing how the site is. $1: what is known.
REPORTED=0 STOPPED=0
two_ways() {
  REPORTED=1
  { echo "FAILED: $1"
    echo "    Go on:   $AGAIN"
    echo "    Go back: $AGAIN--rollback ${PREV_BUILD:-<the build before this deploy>}"
    echo "    Both are right from here, whatever is stopped or started now. No line? The same from any machine with this checkout and the key."; } >&2
}

# Whatever ends a run without a word of its own: a line that died in a quiet command, ^C.
at_exit() {
  local rc=$?
  [ "$rc" != 0 ] && [ "$REPORTED" = 0 ] || exit "$rc"
  if [ "$STOPPED" = 1 ]; then two_ways "cut off after the game was stopped. TAKE THE SITE TO BE DOWN until $GATE_URL/worlds answers"; exit 3; fi
  if [ "$rc" = 255 ] || [ "$rc" = 130 ]; then echo "FAILED: cut off before anything was stopped: the site is as it was. Start the same command again." >&2; exit 1; fi
  exit "$rc"
}
trap at_exit EXIT
# Every end that has said how the site is goes through here.
leave() { REPORTED=1; exit "$1"; }

say() { echo "==> $*"; }
# local command
run() { echo "+ $*"; [ "$DRY" = 1 ] || "$@"; }
# remote command (one string, run by the remote shell)
remote() { echo "+ ssh $HOST -- $1"; [ "$DRY" = 1 ] || "${SSH[@]}" -- "$HOST" "$1"; }
# remote command whose output is captured; prints a placeholder in a dry run
remote_out() { if [ "$DRY" = 1 ]; then echo "+ ssh $HOST -- $1" >&2; echo "$3"; else "${SSH[@]}" -- "$HOST" "$1"; fi; }

# OT3-302: `docker compose` as the remote shell runs it, after `cd` into a project dir. The live
# projects keep their file as docker-compose.prod.yml, which compose does not find by itself, so
# without --compose-file it is picked when present (expanded remotely, per directory).
if [ -n "$COMPOSE_FILE_NAME" ]; then
  DC="docker compose -f $(q "$COMPOSE_FILE_NAME")"
else
  # shellcheck disable=SC2016
  DC='docker compose $(test -f docker-compose.prod.yml && echo "-f docker-compose.prod.yml")'
fi

# OT3-544: the prefix of every privileged host command (config reads, data dir, backup).
SUDO=""; [ "$HOST_SUDO" = sudo ] && SUDO="sudo -n "

# A read-only remote script that runs in --dry-run TOO (the host pre-flight); the script text is
# not echoed (it is a file in this repo), the arguments are %q-quoted.
remote_script_ro() {
  local file="$1" args=() a; shift
  for a in "$@"; do args+=("$(printf '%q' "$a")"); done
  echo "+ ssh $HOST bash -s -- ${args[*]} < ${file#"$REPO"/}   (read-only; runs in --dry-run too)" >&2
  "${SSH[@]}" -- "$HOST" bash -s -- "${args[@]}" < "$file"
}

# Finding 2834: 0 when nothing would be lost by stopping the game now; else 1, with the reason in UNSAVED (deploy/lib/unsaved-host.sh).
saved() {
  local a; UNSAVED=""
  a="$(remote_script_ro "$REPO/deploy/lib/unsaved-host.sh" "$PEER_DIR" "${COMPOSE_FILE_NAME:--}")" || a="unknown: no answer from $HOST"
  case "$a" in
    ok) echo "    unsaved play    none" ;;
    none) echo "    unsaved play    none (no game runs there)" ;;
    "unsaved "*) UNSAVED="the running game holds play it could not save (${a#unsaved }): leave it running, make room on the disk of $HOST (docs/FULL-EVENING.md, row 6), and start this again once three minutes have gone by without a failed save"; return 1 ;;
    *) UNSAVED="nobody could say whether the running game has saved everything (${a#unknown: }): leave it running, look yourself with \"ssh $HOST docker logs --since 3m <the game container>\", and start this again when its log can be read and has no flush_failed"; return 1 ;;
  esac
}
# The one who runs this decides: --lose-unsaved goes on, and says what it does.
lose() { [ "${LOSE_UNSAVED:-0}" = 1 ] || return 1; echo "    WARN: $UNSAVED. --lose-unsaved: the deploy goes on, and that play is lost." >&2; }

# compose DIR ARGS: DIR is %q-quoted here; ARGS are literal words or already-validated integers.
compose() { remote "cd $(q "$1") && $DC $2"; }

# Run a script (stdin) on the host with positional arguments; the script text is never
# interpolated, every argument is %q-quoted for the remote shell.
remote_script() {
  local script args=() a
  script="$(cat)"
  for a in "$@"; do args+=("$(printf '%q' "$a")"); done
  echo "+ ssh $HOST bash -s -- ${args[*]} <<'EOF'"; printf '%s\n' "$script" | sed 's/^/    | /'; echo "  EOF"
  [ "$DRY" = 1 ] || "${SSH[@]}" -- "$HOST" bash -s -- "${args[@]}" <<<"$script"
}

# Findings 1819, 2035: the way back in one piece on the host. $1 the engine pin's file or -, $2 the build or -.
rollback_host() {
  local args=() a
  for a in "$HOST_SUDO" "$ENGINE_DIR" "$PEER_DIR" "$ENGINE_TAG" "$PEER_TAG" "$ENGINE_PREV" "$PEER_PREV" "$1" "$BACKUP_DIR" \
    "$STOP_GRACE" "$HEALTH_TIMEOUT" "${COMPOSE_FILE_NAME:--}" "$STAMP" "$2"; do args+=("$(q "$a")"); done
  echo "+ ssh $HOST bash -s -- ${args[*]} < deploy/lib/rollback-host.sh"
  [ "$DRY" = 1 ] || "${SSH[@]}" -- "$HOST" bash -s -- "${args[@]}" < "$REPO/deploy/lib/rollback-host.sh"
}
# Two at once would stop and start each other's containers. Gone with this process, however it ends.
if [ "$DRY" != 1 ]; then
  exec 8>"${HOME:-/tmp}/.opentes3-deploy-$HOST.lock"
  flock -n 8 || { echo "FAILED: a deploy or rollback to $HOST is running on this machine already. Nothing was changed." >&2; exit 1; }
fi
if [ -n "$ROLLBACK_TO" ]; then
  PREV_BUILD="$ROLLBACK_TO"; AGAIN="${AGAIN/--rollback $ROLLBACK_TO /}"
  say "ROLLBACK of $HOST to engine build $ROLLBACK_TO ($ENGINE_PREV / $PEER_PREV)"
  [ -n "$CONFIG_PATH" ] || echo "    WARN: no --config-path: the engine pin is not looked at; under enforce = \"refuse\" a wrong one lets nobody in" >&2
  # The way back asks nothing about unsaved play or room on the disk: the site may be down, and nothing may hold it up.
  for try in 1 2; do
    line_back || break
    rb_rc=0; rollback_host "${CONFIG_PATH:--}" "$ROLLBACK_TO" || rb_rc=$?
    [ "$DRY" != 1 ] || { say "dry run: nothing was done"; exit 0; }
    case "$rb_rc" in
      0) say "build $ROLLBACK_TO runs. Images and pin only: the data is as the new server left it (docs/OPS-RECOVERY.md section 8)"; exit 0 ;;
      4) exit 1 ;;
      255) echo "    the line went while the host was at it; it goes on there by itself. Asking again." >&2 ;;
      *) echo "THE SITE IS DOWN: see above, then: ssh $HOST docker logs --tail 80 <the game container>" >&2; exit 3 ;;
    esac
  done
  two_ways "no line to $HOST. If the rollback had started there, it finishes by itself; the same command tells"; exit 3
fi

# ---------------------------------------------------------------- 0. pre-flight
# Local images under the tags the host's compose files run (OT3-544: build-prod.sh may have
# built them under another name; --engine-image/--peer-image name it).
for pair in "$ENGINE_IMAGE $ENGINE_TAG" "$PEER_IMAGE $PEER_TAG"; do
  read -r src dst <<<"$pair"
  [ "$src" = "$dst" ] || run docker tag "$src" "$dst"
done

# OT3-544: host pre-flight (read-only, also in --dry-run), then one summary, then a verdict.
say "0/8 pre-flight: $HOST (read-only: sudo, compose images, config, data dir, disk, :prev tags)"
PF_CONFIG="${CONFIG_PATH:-}"
[ -n "$PF_CONFIG" ] || { [ "$SKIP_SMOKE" = 1 ] && PF_CONFIG=- || PF_CONFIG="$DATA_DIR/config.toml"; }
pf_out="$(remote_script_ro "$REPO/deploy/lib/preflight-host.sh" "$HOST_SUDO" "$ENGINE_DIR" "$PEER_DIR" \
  "$PF_CONFIG" "$DATA_DIR" "$BACKUP_DIR" "$ENGINE_PREV" "$PEER_PREV" "${COMPOSE_FILE_NAME:--}")" \
  || { echo "FAILED: the host pre-flight could not run on $HOST (ssh?); refusing to deploy" >&2; exit 1; }
pf() { printf '%s\n' "$pf_out" | sed -n "s/^$1 //p" | head -n1; }
# A compose image reference as docker names it: no docker.io/library/ prefix, :latest if untagged.
norm_img() {
  local i="${1#docker.io/}"; i="${i#library/}"
  case "${i##*/}" in *:*) ;; *) i="$i:latest" ;; esac
  printf '%s' "$i"
}
in_images() {
  local want img; want="$(norm_img "$1")"
  for img in $2; do [ "$(norm_img "$img")" = "$want" ] && return 0; done
  return 1
}
img_bytes() { docker image inspect -f '{{.Size}}' "$1" 2>/dev/null || true; }
pf_bad=()
pf_sudo="$(pf sudo)"; pf_eimgs="$(pf images_engine)"; pf_pimgs="$(pf images_peer)"
pf_cfg="$(pf config)"; pf_data="$(pf data)"; pf_owner="$(pf data_owner)"; pf_bdir="$(pf backup_dir)"
pf_disk="$(pf disk_kb)"; pf_dkb="$(pf data_kb)"; pf_pin_env="$(pf engine_pin_env)"
# OT3-942: the engine build this deploy serves (read-only, from the local engine image), so the
# config check can judge the pin against it.
SERVED_ENGINE="$(docker run --rm --entrypoint cat "$ENGINE_IMAGE" /srv/engine-version.txt 2>/dev/null | tr -d ' \r\n' || true)"
[[ "$SERVED_ENGINE" =~ ^[0-9a-f]{12}$ ]] || SERVED_ENGINE=""
case "$pf_sudo" in ok|none) ;; *) pf_bad+=("sudo -n does not work for the ssh user on $HOST (passwordless sudo is required to read the owner-only config and back up the data dir; --no-sudo when ssh runs as the data owner)") ;; esac
in_images "$ENGINE_TAG" "$pf_eimgs" || pf_bad+=("no compose file in $ENGINE_DIR runs $ENGINE_TAG (it runs: ${pf_eimgs:-nothing})")
in_images "$PEER_TAG" "$pf_pimgs" || pf_bad+=("no compose file in $PEER_DIR runs $PEER_TAG (it runs: ${pf_pimgs:-nothing})")
case "$pf_cfg" in ok|none) ;; *) pf_bad+=("cannot read $PF_CONFIG on $HOST${SUDO:+ through sudo -n}") ;; esac
[ "$pf_data" = ok ] || pf_bad+=("$DATA_DIR is not a directory on $HOST${SUDO:+ (checked through sudo -n)}")
e_b="$(img_bytes "$ENGINE_IMAGE")"; p_b="$(img_bytes "$PEER_IMAGE")"
need_kb=""; disk_line="${pf_disk:-?} KiB free"
if [[ "$e_b" =~ ^[0-9]+$ && "$p_b" =~ ^[0-9]+$ ]]; then
  need_kb=$(( (e_b + p_b) * 2 / 1024 ))
  floor_kb=$(( DISK_FLOOR_GB * 1048576 ))
  # Finding 2813: step 5's backup refuses without 2x the data free, and by then the game has been stopped for nothing. Asked here,
  # on docker's disk: with a backup folder on another disk this asks for too much, never for too little.
  back_kb=0 back_line="the backup (the data's size is not known)"
  if [[ "$pf_dkb" =~ ^[0-9]+$ ]]; then back_kb=$(( pf_dkb * 2 )); back_line="$back_kb KiB for the backup (2x the data, $(( pf_dkb / 1024 )) MiB)"; fi
  disk_line="$disk_line, need $need_kb KiB (2x the two images, $(( (e_b + p_b) / 1048576 )) MiB) + $back_line + floor $DISK_FLOOR_GB GiB"
  if ! [[ "$pf_disk" =~ ^[0-9]+$ ]]; then
    pf_bad+=("not enough disk on $HOST: $disk_line: nobody could say how much is free, so look yourself with \"ssh $HOST df -h\" and start this again")
  elif [ "$pf_disk" -lt "$(( need_kb + back_kb + floor_kb ))" ]; then
    pf_bad+=("not enough disk on $HOST: $disk_line: make $(( (need_kb + back_kb + floor_kb - pf_disk) / 1024 + 1 )) MiB of room there (only things of opentes3, never its :prev images) and start this again (--disk-floor-gb lowers the floor)")
  fi
elif [ "$DRY" = 1 ]; then
  disk_line="$disk_line, need unknown (an image is not built here yet; the real run checks)"
else
  pf_bad+=("cannot size $ENGINE_IMAGE / $PEER_IMAGE locally (not built?)")
fi
echo "    host            $HOST (sudo: $pf_sudo)"
echo "    engine dir      $ENGINE_DIR ($(pf file_engine)) runs: ${pf_eimgs:-nothing}"
echo "    peer dir        $PEER_DIR ($(pf file_peer)) runs: ${pf_pimgs:-nothing}"
echo "    ship            $ENGINE_IMAGE -> $ENGINE_TAG, $PEER_IMAGE -> $PEER_TAG"
echo "    config          $PF_CONFIG: $pf_cfg"
echo "    data dir        $DATA_DIR: $pf_data (owner $pf_owner)"
echo "    backup dir      $BACKUP_DIR: ${pf_bdir:-?}"
echo "    disk            $disk_line"
# OT3-1486: production ran from 2026-11-16 to 2026-12-03 with no off-box backup at all (the cron of
# deploy/ops/offbox-backup-host.sh was never installed). A WARN, not a refusal: the deploy's own
# backup still runs, and a fix-forward deploy must not wait on the off-site bucket.
pf_bcron="$(pf backup_cron)"
echo "    off-box backup  /etc/cron.d/opentes3-backup: ${pf_bcron:-?}"
[ "$pf_bcron" = present ] || echo "    WARN: no hourly off-box backup cron on $HOST: backups never leave the box (OT3-1486, docs/OPS-RECOVERY.md section 1)" >&2
echo "    engine build    ${SERVED_ENGINE:-unknown} ($ENGINE_IMAGE); compose env pin: ${pf_pin_env:-?}"
OLD_PREV_IDS=()
while read -r t id; do
  [ -n "$t" ] || continue
  if [ "$id" = none ]; then echo "    :prev           $t (new)"; else echo "    :prev           $t will be OVERWRITTEN (now $id)"; OLD_PREV_IDS+=("$id"); fi
done < <(printf '%s\n' "$pf_out" | sed -n 's/^prev //p')
commit_of() { docker image inspect -f '{{with .Config.Labels}}{{index . "opentes3.commit"}}{{end}}' "$1" 2>/dev/null | tr -d ' \r\n' || true; }
e_c="$(commit_of "$ENGINE_IMAGE")"; p_c="$(commit_of "$PEER_IMAGE")"
if [ "$e_c" != "$p_c" ]; then
  if [ "${MIXED_COMMITS:-0}" = 1 ]; then echo "    commits         engine ${e_c:-unknown}, server ${p_c:-unknown} (--mixed-commits)"
  else pf_bad+=("$ENGINE_IMAGE is commit ${e_c:-unknown}, $PEER_IMAGE is commit ${p_c:-unknown}: not one release. Build both with deploy/build-prod.sh (--mixed-commits if only one half is meant to change)"); fi
elif [[ "$e_c" =~ ^unknown|-dirty$ ]] && [ "${ALLOW_DIRTY:-0}" != 1 ]; then   # OT3-3656
  pf_bad+=("both images are commit $e_c: nobody can say what they were built from (ALLOW_DIRTY=1 insists)")
elif [ -n "$e_c" ]; then echo "    commits         both images are commit $e_c"
else echo "    WARN: the images do not say their commit (not built by deploy/build-prod.sh?): nothing shows that they belong together" >&2; fi
if [ "$SET_PIN" = 1 ]; then
  if [ -z "$SERVED_ENGINE" ] && [ "$DRY" = 1 ]; then
    echo "    WARN: --set-pin: the engine build of $ENGINE_IMAGE is unknown here (not built yet?); the real run refuses" >&2
  elif [ -z "$SERVED_ENGINE" ]; then
    pf_bad+=("--set-pin: cannot read the engine build out of $ENGINE_IMAGE (/srv/engine-version.txt)")
  fi
  case "$pf_pin_env" in none|"") ;; *) pf_bad+=("--set-pin: the compose env of $PEER_DIR sets the engine pin and wins over $CONFIG_PATH; change it there, and leave --set-pin out") ;; esac
fi
saved || lose || pf_bad+=("$UNSAVED (--lose-unsaved throws that play away)")
if [ "${#pf_bad[@]}" -gt 0 ]; then
  for m in "${pf_bad[@]}"; do echo "FAILED: $m" >&2; done
  echo "FAILED: host pre-flight; refusing to deploy. Nothing was changed." >&2
  exit 1
fi
echo "ok   host pre-flight"

# shellcheck source=deploy/lib/verify-images.sh
. "$REPO/deploy/lib/verify-images.sh"
say "0/8 pre-flight: verify the images about to be shipped"
verify_engine_image "$ENGINE_TAG" || { echo "FAILED: $ENGINE_TAG is not a production engine; refusing to deploy" >&2; exit 1; }
verify_peer_image "$PEER_TAG" "$PHASE_TABLES" || { echo "FAILED: $PEER_TAG has no usable phase tables; refusing to deploy" >&2; exit 1; }

say "0/8 pre-flight: effective compose config on $HOST sets no test-only switch (${TEST_ONLY_ENV[*]})"
if [ "$ALLOW_TEST_ENV" = 1 ]; then
  echo "    --allow-test-env: SKIPPED. This is a test deployment, not a production one."
else
  # Prints only the NAMES of offending variables: compose config also holds secrets.
  # shellcheck disable=SC2016
  if ! remote_script "${COMPOSE_FILE_NAME:--}" "$ENGINE_DIR" "$PEER_DIR" -- "${TEST_ONLY_ENV[@]}" <<'EOF'
set -u
cf="$1"; shift
dirs=(); while [ "$1" != -- ]; do dirs+=("$1"); shift; done; shift
bad=0
for d in "${dirs[@]}"; do
  f=(); if [ "$cf" != - ]; then f=(-f "$cf"); elif [ -f "$d/docker-compose.prod.yml" ]; then f=(-f docker-compose.prod.yml); fi
  cfg="$(cd "$d" && docker compose "${f[@]}" config)" || { echo "FAIL docker compose config failed in $d" >&2; exit 1; }
  for v in "$@"; do
    # environment as a map (KEY: value) or a list (- KEY=value); value quotes stripped
    val="$(printf '%s\n' "$cfg" | sed -nE "s/^[[:space:]]*(-[[:space:]]*)?[\"']?$v[[:space:]]*[:=][[:space:]]*//p" | head -n1 | tr -d "\"' \r")"
    if [ -n "$val" ] && [ "$val" != 0 ] && [ "$val" != null ] && [ "$val" != "''" ]; then
      echo "FAIL $d: compose config sets $v (test-only)" >&2; bad=1
    fi
  done
done
[ "$bad" = 0 ] && echo "ok   no test-only switch in the compose config"
exit "$bad"
EOF
  then
    echo "FAILED: a test-only environment switch is set; refusing to deploy (--allow-test-env to override)" >&2; exit 1
  fi
fi

# OT3-304: the operator's config.toml, checked by the image about to ship. Read-only on the host.
if [ -n "$CONFIG_PATH" ]; then
  say "0/8 pre-flight: check $CONFIG_PATH on $HOST (profile $CONFIG_PROFILE) with $PEER_TAG"
  # PHASE_TABLES=host: the tables are on the host, not in the image; run from / so the checker
  # does not judge the image's ./phase-tables (it then says it cannot see them).
  cc_workdir=/app; [ "$PHASE_TABLES" = host ] && cc_workdir=/
  # OT3-942: the engine build being shipped, and the compose env's pin (it wins over the file's),
  # as environment: an older image's checker ignores both.
  cc_env=()
  [ -z "$SERVED_ENGINE" ] || cc_env+=(-e "OPENTES3_SERVED_ENGINE=$SERVED_ENGINE")
  if [[ "$pf_pin_env" =~ ^[0-9a-fA-F]{12}$ ]]; then cc_env+=(-e "OPENTES3_ENGINE_PIN=$pf_pin_env")
  elif [ -n "$pf_pin_env" ] && [ "$pf_pin_env" != none ]; then
    echo "    WARN: the compose env of $PEER_DIR sets an engine pin that is not 12 hex; the check judges the file's pin" >&2
  fi
  echo "+ ssh $HOST -- ${SUDO}cat $(q "$CONFIG_PATH") | docker run --rm -i --network none ${cc_env[*]} -w $cc_workdir --entrypoint node $(q "$PEER_TAG") /app/dist/tools/check-config.mjs - --profile $CONFIG_PROFILE"
  if [ "$DRY" != 1 ]; then
    # Held in memory only (it carries tokens); never echoed.
    cc_text="$("${SSH[@]}" -- "$HOST" "${SUDO}cat $(q "$CONFIG_PATH")")" \
      || { echo "FAILED: cannot read $CONFIG_PATH on $HOST; refusing to deploy" >&2; exit 1; }
    # The pin as the file has it (not a secret), and with --set-pin the text as step 5c will leave it.
    FILE_PIN="$(printf '%s\n' "$cc_text" | sed -n -E '/^[[:space:]]*\[engine\]/,/^[[:space:]]*\[/ s/^[[:space:]]*pin[[:space:]]*=[[:space:]]*"([^"]*)".*/\1/p' | head -n1)"
    if [ "$SET_PIN" = 1 ]; then
      [ -n "$FILE_PIN" ] || { echo "FAILED: --set-pin: no pin line in [engine] of $CONFIG_PATH; add pin = \"<the live build>\" first, or leave --set-pin out. Nothing was changed." >&2; exit 1; }
      echo "    --set-pin: [engine] pin $FILE_PIN -> $SERVED_ENGINE at step 5c; checked as it will be"
      [ -z "$SCRIPT_CLASSES" ] || echo "    --script-classes: [sharing] scriptClasses $SCRIPT_CLASSES at step 5c"
      cc_text="$(printf '%s\n' "$cc_text" | bash "$REPO/deploy/lib/engine-pin-host.sh" edit "$SERVED_ENGINE" $SCRIPT_CLASSES)"
    fi
    cc_rc=0
    printf '%s\n' "$cc_text" | docker run --rm -i --network none "${cc_env[@]}" -w "$cc_workdir" --entrypoint node "$PEER_TAG" \
      /app/dist/tools/check-config.mjs - --profile "$CONFIG_PROFILE" || cc_rc=$?
    unset cc_text
    case "$cc_rc" in
      0) ;;
      1) if [ "$ALLOW_CONFIG_ERRORS" = 1 ]; then
           echo "    --allow-config-errors: deploying with the ERRORs above"
         else
           echo "FAILED: $CONFIG_PATH has ERRORs for the $CONFIG_PROFILE profile; refusing to deploy (--allow-config-errors to override)" >&2; exit 1
         fi ;;
      *) echo "FAILED: the config loader refuses $CONFIG_PATH (the server would not boot) or the check could not run; refusing to deploy" >&2; exit 1 ;;
    esac
  fi
fi

# OT3-2127: step 4 disconnects whoever is on, without a word. Not done from here: an announcement is an owner's.
say "0/8 the players are not told by this script: step 4 stops the game about a minute from here"
echo "    If anybody is on, an owner tells them first: dashboard, Broadcasts & maintenance, Send to everyone."
echo "    Not /restart: it restarts the old server by itself at the end of its countdown."

# ---------------------------------------------------------------- 1. remember what runs now
say "1/8 tag the running images :prev on $HOST"
# The dry run stands in a placeholder id that passes the same check as a real one.
# -a: a run that was cut off after step 4 left them stopped. They are still what ran before (finding 1818).
ENGINE_CID="$(remote_out "cd $qENGINE_DIR && $DC ps -aq | head -n1" engine-container 0123456789ab)"
PEER_CID="$(remote_out "cd $qPEER_DIR && $DC ps -aq | head -n1" peer-container 0123456789cd)"
[ -z "$ENGINE_CID" ] || check ENGINE_CID "$ENGINE_CID" "$RE_CID"
[ -z "$PEER_CID" ] || check PEER_CID "$PEER_CID" "$RE_CID"
HAVE_PREV=1
if [ -z "$ENGINE_CID" ] || [ -z "$PEER_CID" ]; then
  echo "    no container in one of the projects: first deploy, no rollback target"
  HAVE_PREV=0
else
  ENGINE_RAN="\$(docker inspect -f '{{.Image}}' $(q "$ENGINE_CID"))" PEER_RAN="\$(docker inspect -f '{{.Image}}' $(q "$PEER_CID"))"
  # Finding 1818: this deploy run a second time (it was cut off, or by mistake). The new build runs already, so :prev
  # holds the version from before the release and must keep it; tagged anew there would be no way back, and step 9 would
  # delete the old images. One of the two is new and the other is what :prev holds: cut off between the two starts.
  layers='{{json .RootFS.Layers}}' again=""
  if [ "$DRY" != 1 ]; then
    is_new() { local l r; l="$(docker image inspect -f "$layers" "$1" 2>/dev/null)"; r="$(remote_out "docker image inspect -f '$layers' $2" "" "")"; [ -n "$l" ] && [ "$l" = "$r" ]; }
    is_prev() { [ "$(remote_out "docker image inspect -f '{{.Id}}' $1" "" "" 2>/dev/null)" = "$(remote_out "echo $2" "" "")" ]; }
    en=0 pn=0; if is_new "$ENGINE_IMAGE" "$ENGINE_RAN"; then en=1; fi; if is_new "$PEER_IMAGE" "$PEER_RAN"; then pn=1; fi
    if [ "$en$pn" = 11 ] || { [ "$en$pn" = 01 ] && is_prev "$qENGINE_PREV" "$ENGINE_RAN"; } || { [ "$en$pn" = 10 ] && is_prev "$qPEER_PREV" "$PEER_RAN"; }; then again=1; fi
  fi
  if [ -n "$again" ]; then
    echo "    this build was started here before: $ENGINE_PREV and $PEER_PREV stay, they are the way back"
    OLD_PREV_IDS=()
  else
    remote "docker tag $ENGINE_RAN $qENGINE_PREV && docker tag $PEER_RAN $qPEER_PREV"
  fi
  PREV_BUILD="$(remote_out "docker run --rm --network none --entrypoint cat $qENGINE_PREV /srv/engine-version.txt" "" 0123456789ef 2>/dev/null | tr -d ' \r\n' || true)"
  [[ "$PREV_BUILD" =~ ^[0-9a-f]{12}$ ]] || PREV_BUILD=""
  echo "    the way back: ${PREV_BUILD:-unknown build} (--rollback ${PREV_BUILD:-BUILD})"
fi

# ---------------------------------------------------------------- 2. ship
# Before anything stops: `docker load` moves the tags, but the live containers keep running on
# their image ids, and the smoke below needs the images on the host.
restore_tags() {
  if [ "$HAVE_PREV" = 1 ]; then
    remote "docker tag $ENGINE_RAN $qENGINE_TAG && docker tag $PEER_RAN $qPEER_TAG" || true
  fi
}
say "2/8 ship $ENGINE_TAG and $PEER_TAG (the live containers keep running)"
for tag in "$ENGINE_TAG" "$PEER_TAG"; do
  # A pipeline, not a string: nothing here is re-parsed by a local shell.
  echo "+ docker save $(q "$tag") | gzip | ssh -o BatchMode=yes -- $HOST 'gunzip | docker load'"
  if [ "$DRY" != 1 ] && ! { docker save "$tag" | gzip | "${SSH[@]}" -- "$HOST" 'gunzip | docker load'; }; then
    echo "FAILED: could not ship $tag; nothing was stopped" >&2
    restore_tags; exit 1
  fi
done

# ---------------------------------------------------------------- 3. pre-swap smoke (OT3-117)
SMOKE_NAME="opentes3-smoke-$(echo "$STAMP" | tr '[:upper:]' '[:lower:]')-$$"
if [ "$SKIP_SMOKE" = 1 ]; then
  say "3/8 pre-swap smoke: SKIPPED (--skip-smoke). The new images go live unproven."
else
  say "3/8 pre-swap smoke: $ENGINE_TAG + $PEER_TAG beside the live site on $HOST (scratch data, internal network)"
  # --dry-run prints the script; the live peer id is the placeholder from step 1.
  if ! remote_script "$ENGINE_TAG" "$PEER_TAG" "${CONFIG_PATH:-$DATA_DIR/config.toml}" "${PEER_CID:--}" \
       "$GAMEDATA_DIR" "$SMOKE_NAME" "$SMOKE_TIMEOUT" "$SMOKE_PEER_MEM" "$SMOKE_MIN_FREE_MB" "$HOST_SUDO" \
       < "$REPO/deploy/lib/smoke-candidate.sh"; then
    echo "FAILED: the new images did not pass the pre-swap smoke; refusing to deploy. The live site was not touched." >&2
    restore_tags; exit 1
  fi
fi

# Finding 2834: asked again, for the shipping and the smoke took minutes. Nothing has been stopped yet.
if [ "$DRY" != 1 ] && ! saved && ! lose; then
  echo "FAILED: $UNSAVED (--lose-unsaved throws that play away)." >&2
  echo "FAILED: refusing to deploy. Nothing was stopped, the live game runs on." >&2
  restore_tags; exit 1
fi

# ---------------------------------------------------------------- 4. stop
PIN_COPY="$CONFIG_PATH.pre-$STAMP" PIN_FILE=-; [ "$SET_PIN" != 1 ] || PIN_FILE="$CONFIG_PATH"
# Finding 1819: from here to step 6 the game is stopped. Whatever fails, the version from before must run again, and be SEEN
# to; and when the line is what failed, nobody may read "nothing was deployed" while the site is down.
not_swapped() {
  if [ "$HAVE_PREV" != 1 ]; then echo "FAILED: $1; refusing to deploy" >&2; leave 1; fi
  echo "FAILED: $1; refusing to deploy" >&2
  line_back || { two_ways "NO LINE TO $HOST after ${LINE_WAIT}s, and the game is stopped there. THE SITE IS DOWN"; exit 3; }
  echo "    starting the previous containers again; nothing was deployed"
  # The pin too: a run that was cut off may have written the new one already. (Both new: they run under it, as before.)
  if [ "${en-0}${pn-0}" != 11 ]; then
    if rollback_host "$PIN_FILE" -; then echo "    the version from before runs again and answers" >&2; leave 1; fi
  else
    restore_tags
    compose "$PEER_DIR" "start" || true; compose "$ENGINE_DIR" "start" || true
    if wait_healthy; then echo "    the version from before runs again and answers" >&2; leave 1; fi
  fi
  two_ways "the version from before did not come up again. THE SITE IS DOWN"; exit 3
}
# The peer image has a HEALTHCHECK (/healthz); the engine (caddy) image does not, so its front
# page is fetched from inside the container. Both must run the image their tag names: a start that failed leaves the other
# build's container there, healthy, and one old and one new let nobody in (finding 2036).
# /healthz speaks for the gateway alone, and "up" in /worlds for the world's process: both are well beside a simulator that never
# came up (OT3-3654). So the world is asked (its /status, sim.state); the simulator starts with it, with nobody on. A start that
# failed ends the wait, and so does "recovering", which comes after 120 s without one ([simPeer] refuseJoinsAfterSec). A server with
# [simPeer] enabled = false never says "up" and cannot be deployed with this script. In the log simpeer.ready_to_spawn proves nothing: it is written before the start.
# shellcheck disable=SC2016
SIM_ASK='docker exec "$c" sh -c '\''b="${OPENTES3_BASE_PORT:-${OMW_BASE_PORT:-9000}}"; for i in 0 1 2 3; do wget -qO- -T 3 "http://127.0.0.1:$((b + i))/status"; done'\'' 2>/dev/null | grep -o '\''"sim":{"state":"[a-z]*'\'' | head -n1 | sed '\''s/.*"//'\'''
# shellcheck disable=SC2016
SIM_LOST='docker logs --since "$(docker inspect -f "{{.State.StartedAt}}" "$c")" "$c" 2>&1 | grep -oE "\"event\":\"simpeer\.(no_binary|spawn_failed|start_timeout|crash_loop|disabled)\"" | head -n1 | tr -d "\""'
wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT))
  if [ "$DRY" = 1 ]; then
    remote "cd $qPEER_DIR && docker inspect -f '{{.State.Health.Status}}' \$($DC ps -q | head -n1)"
    remote "cd $qENGINE_DIR && docker exec \$($DC ps -q | head -n1) wget -qO /dev/null http://127.0.0.1:8080/"
    return 0
  fi
  while :; do
    local peer eng
    peer="$("${SSH[@]}" -- "$HOST" "cd $qPEER_DIR && c=\$($DC ps -q | head -n1) && docker inspect -f '{{.State.Health.Status}}' \$c && { [ \"\$(docker inspect -f '{{.Image}}' \$c)\" = \"\$(docker image inspect -f '{{.Id}}' $qPEER_TAG)\" ] || echo not-$PEER_TAG; } && { s=\$($SIM_ASK); [ \"\$s\" = up ] || echo simulator:\${s:-no-answer} \$($SIM_LOST); }" 2>/dev/null | tr '\n' ' ' || true)"
    eng="$("${SSH[@]}" -- "$HOST" "cd $qENGINE_DIR && c=\$($DC ps -q | head -n1) && docker exec \$c wget -qO /dev/null http://127.0.0.1:8080/ && echo ok && { [ \"\$(docker inspect -f '{{.Image}}' \$c)\" = \"\$(docker image inspect -f '{{.Id}}' $qENGINE_TAG)\" ] || echo not-$ENGINE_TAG; }" 2>/dev/null | tr '\n' ' ' || true)"
    peer="${peer% }" eng="${eng% }"
    echo "    peer=$peer engine=$eng"
    [ "$peer" = healthy ] && [ "$eng" = ok ] && return 0
    case "$peer" in *event:simpeer.*|*simulator:recovering*) echo "    the simulator does not start: not waiting any longer" >&2; return 1 ;; esac
    [ "$SECONDS" -lt "$deadline" ] || return 1
    sleep 5
  done
}
say "4/8 stop both projects (grace ${STOP_GRACE}s)"
STOPPED=1
compose "$PEER_DIR" "stop -t $STOP_GRACE" || not_swapped "could not stop the game container"
compose "$ENGINE_DIR" "stop -t $STOP_GRACE" || not_swapped "could not stop the front page's container"
# Finding 2128: how the game ended, while its container is still there to ask. Exit 0 is not enough: the gateway kills a world that takes
# over 20 s to save, and ends with 0 itself. A log without the gateway's own goodbye says nothing (OT3-3656). Only a line to read: whatever it says, or if nobody answers, the deploy goes on.
if [ "$HAVE_PREV" = 1 ]; then
  HOW="$(remote_out "docker inspect -f '{{.State.ExitCode}} {{.State.OOMKilled}}' $(q "$PEER_CID") && docker logs --since 10m $(q "$PEER_CID") 2>&1 | awk '/\"event\":\"world.sigkill_escalated\"/{k++} /\"event\":\"gateway.shutdown\"/{s=1} END{print (s ? k+0 : \"no-last-word\")}'" stopped "0 false
0")" || true
  HOW="${HOW//$'\n'/ }"
  case "$HOW" in
    "0 false 0") echo "    the game stopped cleanly" ;;
    [0-9]*" "[tf]*" "[0-9]*)
      echo "    WARN: the game was KILLED, it did not stop cleanly (exit code, out of memory, worlds killed: $HOW). The deploy goes on. The last seconds of play may" >&2
      echo "    WARN: be missing. A werewolf whose hunt then does not end: /quest set <player> BM_Ceremony2 50 or BM_BearHunt2 30 (docs/PLAYTEST-OPS.md, \"The hunters are dead\")." >&2 ;;
    *) echo "    WARN: nobody could say whether the game stopped cleanly (${HOW:-no answer}). The deploy goes on." >&2 ;;
  esac
fi

# ---------------------------------------------------------------- 5. backup
say "5/8 back up $DATA_DIR on $HOST (cold: the server is stopped)"
# OT3-544: the ssh user cannot create BACKUP_DIR (its parent is root-owned) nor read the
# owner-only entries of the data dir; both go through sudo -n. The directory is mode 700 and
# owned by the data dir's owner (uid 1001 on the VPS), so the backup container can write it.
# Nothing on the host is made more readable than it was.
if [ -n "$SUDO" ]; then
  MKBACKUP="owner=\$(${SUDO}stat -c %u:%g $qDATA_DIR) && ${SUDO}install -d -m 700 -o \"\${owner%:*}\" -g \"\${owner#*:}\" $qBACKUP_DIR"
else
  MKBACKUP="mkdir -p -m 700 $qBACKUP_DIR && chmod 700 $qBACKUP_DIR"
fi
if [ "$HAVE_PREV" = 1 ]; then
  # The previous peer image ships tools/backup-sqlite.mjs (WORKDIR /app); --volumes-from gives
  # it the stopped container's /data. Every .db must pass integrity_check or it exits non-zero.
  if ! remote "umask 077 && $MKBACKUP && docker run --rm --volumes-from $(q "$PEER_CID") -v $qBACKUP_DIR:/backups --entrypoint node $qPEER_PREV tools/backup-sqlite.mjs --data /data --out $(q "/backups/sqlite-$STAMP") --keep 1000 && ${SUDO}chmod -R go-rwx $qSQLITE_OUT"; then
    not_swapped "the SQLite backup failed"
  fi
fi
# A plain tarball of the whole data dir too (excluding the retail data and older backups).
if ! remote "umask 077 && $MKBACKUP && ${SUDO}test -d $qDATA_DIR && ${SUDO}tar -C $qDATA_DIR --exclude=./gamedata --exclude=./playorder --exclude=./backups -czf $qTARBALL . && ${SUDO}test -s $qTARBALL && ${SUDO}chmod 600 $qTARBALL"; then
  not_swapped "the data tarball failed"
fi
echo "    backup on $HOST: $BACKUP_DIR/sqlite-$STAMP/ and $BACKUP_DIR/data-$STAMP.tar.gz"
echo "    PRIVATE (dir 700, files owner-only): accounts, TOTP secrets, the gateway token. Copy off-box"
echo "    over an encrypted channel only. Retention (OT3-1484): after the gates pass, the newest"
echo "    $KEEP_BACKUPS sqlite-<stamp>/ and data-<stamp>.tar.gz are kept, older ones are removed."

# ---------------------------------------------------------------- 5b. displaced NPCs (OT3-876)
if [ "$DISPLACED_NPCS" != off ]; then
  if [ "$HAVE_PREV" != 1 ]; then
    say "5b/8 displaced NPCs: skipped (no previous peer container: no world to check)"
  else
    say "5b/8 displaced NPCs ($DISPLACED_NPCS${DISPLACED_REFS:+, refs $DISPLACED_REFS}): the server is stopped and backed up"
    remote_script "$DISPLACED_NPCS" "$HOST_SUDO" "$PEER_CID" "$PEER_TAG" "$DATA_DIR" "$BACKUP_DIR" \
        "$BACKUP_DIR/data-$STAMP.tar.gz" "$STAMP" "${DISPLACED_REFS:--}" < "$REPO/deploy/lib/displaced-npcs-host.sh" \
      || echo "    WARN: the displaced-NPC step did not complete (above); the deploy goes on with the world data as it was" >&2
  fi
fi

# ---------------------------------------------------------------- 5c. the engine pin (OT3-2126)
if [ "$SET_PIN" = 1 ]; then
  say "5c/8 [engine] pin = ${SERVED_ENGINE:-<engine build>}${SCRIPT_CLASSES:+, scriptClasses $SCRIPT_CLASSES} in $CONFIG_PATH (the old file is kept as $PIN_COPY)"
  if ! remote_script set "$HOST_SUDO" "$CONFIG_PATH" "$PIN_COPY" "$SERVED_ENGINE" $SCRIPT_CLASSES < "$REPO/deploy/lib/engine-pin-host.sh"; then
    not_swapped "could not write the engine pin"
  fi
fi

# ---------------------------------------------------------------- 6. up
up_both() { compose "$PEER_DIR" "up -d" && compose "$ENGINE_DIR" "up -d"; }
say "6/8 docker compose up -d"

# ---------------------------------------------------------------- 7. health
rollback() {
  echo "FAILED: $*" >&2
  line_back || { two_ways "NO LINE TO $HOST after ${LINE_WAIT}s; the new containers were being started there. NOBODY KNOWS WHETHER THE SITE IS UP: look at $GATE_URL/worlds from a phone"; exit 3; }
  remote "cd $qPEER_DIR && $DC logs --tail 60" || true
  if [ "$HAVE_PREV" != 1 ]; then
    echo "ROLLBACK: impossible, there was no previous deployment. The new images are left running." >&2
    leave 1
  fi
  say "ROLLBACK to $ENGINE_PREV / $PEER_PREV"
  local rc=0
  rollback_host "$PIN_FILE" - || rc=$?
  if [ "$rc" = 255 ]; then  # the line: the host goes on by itself, and a second call waits for the first
    line_back || { two_ways "NO LINE TO $HOST after ${LINE_WAIT}s, in the middle of the rollback. It finishes there by itself; nobody has seen it do so"; exit 3; }
    rc=0; rollback_host "$PIN_FILE" - || rc=$?
  fi
  echo "ROLLBACK: DATA IS NOT ROLLED BACK. What the old version does with what the new one wrote: docs/OPS-RECOVERY.md section 8." >&2
  echo "The backup from before: $BACKUP_DIR/sqlite-$STAMP and data-$STAMP.tar.gz. Putting it back deletes everything played since." >&2
  if [ "$SET_PIN" != 1 ] && { [ -z "${FILE_PIN-}" ] || [ "$FILE_PIN" = "$SERVED_ENGINE" ]; }; then
    echo "ROLLBACK: if [engine] pin was set to the new build (${SERVED_ENGINE:-?}) for this deploy, the old build now" >&2
    echo "refuses every player: put the old pin back and restart the peer project. --set-pin does both by itself." >&2
  fi
  if [ "$rc" = 0 ]; then echo "ROLLBACK: previous images healthy" >&2; leave 1; fi
  two_ways "ROLLBACK: the previous images did not become healthy either. THE SITE IS DOWN"; exit 3
}

up_both || rollback "docker compose up -d failed"

say "7/8 wait for health (up to ${HEALTH_TIMEOUT}s)"
wait_healthy || rollback "the new containers did not become healthy"

# ---------------------------------------------------------------- 7b. CDN purge (OT3-694)
# Purge the edge copy of the stable-named page files (index.html, launcher.html, the root .js,
# /ui/*) now that the new containers are healthy, before the gates read them. Token and zone come
# from the environment (CF_API_TOKEN / CLOUDFLARE_API_TOKEN, CF_ZONE_ID / CLOUDFLARE_ZONE_ID) or
# ~/.config/opentes3/cf-purge-token, never the repo; without a token it warns and goes on.
# FAILS SOFT: the new containers are already healthy, so nothing in this step may stop the deploy
# or roll it back. Called in an `||` list, so `set -e` does not apply inside it either: any
# failure (no python3, the API unreachable or refusing, a bad token, a missing zone) is a WARN
# and the gates run next, as they would after a hand purge.
# shellcheck source=deploy/lib/cdn-purge.sh
. "$REPO/deploy/lib/cdn-purge.sh"
cdn_purge || echo "    WARN: the CDN purge step failed (above); the deploy goes on. Purge the page URLs by hand if the gates read a stale copy." >&2

# ---------------------------------------------------------------- 8. gates
say "8/8 gates against $GATE_URL"
# The gates ask from here. If it is our own line that is gone they say nothing about the site, which step 7 found healthy.
gate_failed() {
  line_back && rollback "$1"
  { echo "NOT CHECKED: no line to $HOST, so $1 says nothing. The new version runs and was healthy at step 7; nothing was rolled back."
    echo "    When the line is back: EXPECT_ENGINE=$SERVED_ENGINE bash $REPO/ci/jenkins/host-gate.sh $PUBLIC_HOST $APEX_HOST && python3 $REPO/deploy/mp-health.py --data /nonexistent-omw-data --probe $GATE_URL"; } >&2
  two_ways "the gates did not run"; exit 4
}
# OT3-3655: what the public page must be, or the gate passes on the page of the version from before.
export EXPECT_ENGINE="$SERVED_ENGINE" EXPECT_PAGE=""
[ "$DRY" = 1 ] || EXPECT_PAGE="$(docker run --rm --network none --entrypoint sha256sum "$ENGINE_IMAGE" /srv/index.html 2>/dev/null | cut -d' ' -f1 || true)"
run bash "$REPO/ci/jenkins/host-gate.sh" "$PUBLIC_HOST" ${APEX_HOST:+"$APEX_HOST"} \
  || gate_failed "host-gate.sh failed for $PUBLIC_HOST"
# --data at an empty path: probe-only mode, whose exit status is the verdict (mp-health.py).
run python3 "$REPO/deploy/mp-health.py" --data /nonexistent-omw-data --probe "$GATE_URL" \
  || gate_failed "mp-health.py --probe failed for $GATE_URL"

# ---------------------------------------------------------------- 9. retention (OT3-1484)
# Only after the gates: a rollback above still has every backup and the old :prev image. FAILS
# SOFT. Touches only opentes3's own deploy backups and the image ids :prev pointed at before
# step 1 (removed only if now untagged and unused): never a prune on the shared box.
say "9/8 retention on $HOST: keep $KEEP_BACKUPS deploy backups of each kind; drop untagged old :prev ids"
remote_script "$HOST_SUDO" "$BACKUP_DIR" "$KEEP_BACKUPS" "$STAMP" ${OLD_PREV_IDS[@]+"${OLD_PREV_IDS[@]}"} \
    < "$REPO/deploy/lib/retention-host.sh" \
  || echo "    WARN: the retention step failed (above); the deploy stands. Prune $BACKUP_DIR by hand." >&2

say "deployed $ENGINE_TAG + $PEER_TAG to $HOST (backup $BACKUP_DIR/*-$STAMP)"
