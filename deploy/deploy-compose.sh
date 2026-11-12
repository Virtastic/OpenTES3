#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
#
# OT3-278: deploy the two locally built images to the compose layout (deploy/edge/README.md):
# one host, an engine/static compose project and a gateway+peer compose project, each in its
# own directory, each compose file referencing the image by the tags given here.
#
#   deploy/deploy-compose.sh [--dry-run] [--host ALIAS] [--engine-dir DIR] [--peer-dir DIR]
#                            [--engine-tag TAG] [--peer-tag TAG] [--url URL]
#                            [--public-host NAME] [--apex-host NAME] [--data-dir DIR]
#
# Every flag has an environment equivalent (HOST, ENGINE_DIR, PEER_DIR, ENGINE_TAG, PEER_TAG,
# GATE_URL, PUBLIC_HOST, APEX_HOST, DATA_DIR, BACKUP_DIR, STOP_GRACE, HEALTH_TIMEOUT).
#   HOST        ssh alias of the server (from your ~/.ssh/config; never a literal address here)
#   ENGINE_DIR  remote directory of the engine compose project
#   PEER_DIR    remote directory of the gateway+peer compose project
#   DATA_DIR    remote host path mounted at /data in the peer container (default $PEER_DIR/data)
#   BACKUP_DIR  remote directory for the pre-deploy backups (default $PEER_DIR/backups).
#               PRIVATE: it holds players.db (accounts, TOTP secrets) and config.toml (the gateway
#               server token), so every backup step runs under umask 077 and the directory is
#               mode 700. Backups are never pruned by this script; delete old ones by hand.
#   GATE_URL    public base URL the gates run against (https://<PUBLIC_HOST>)
#   PUBLIC_HOST / APEX_HOST  for ci/jenkins/host-gate.sh (APEX_HOST optional)
#
# Steps: tag the running images :prev on the host -> stop both (grace period) -> back up the data
# dir (tools/backup-sqlite.mjs in the previous peer image + a tarball; any failure stops the
# deploy, with the old containers started again) -> ship both images (docker save | gzip | ssh
# docker load) -> docker compose up -d in each dir -> wait for health -> gates (host-gate.sh,
# which runs sp-gate.sh, and mp-health.py --probe) -> on a failure, retag :prev and compose up
# again.
#
# ROLLBACK IS IMAGES ONLY. If the new server already migrated or wrote the data, rolling the
# images back does NOT roll the data back. That needs the backup taken in step 3, restored by
# hand (server/README.md, restore runbook). This script never restores data automatically.
#
# --dry-run prints every command (local and remote) and runs none of them.
set -euo pipefail

DRY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --host) HOST="$2"; shift ;;
    --engine-dir) ENGINE_DIR="$2"; shift ;;
    --peer-dir) PEER_DIR="$2"; shift ;;
    --engine-tag) ENGINE_TAG="$2"; shift ;;
    --peer-tag) PEER_TAG="$2"; shift ;;
    --url) GATE_URL="$2"; shift ;;
    --public-host) PUBLIC_HOST="$2"; shift ;;
    --apex-host) APEX_HOST="$2"; shift ;;
    --data-dir) DATA_DIR="$2"; shift ;;
    -h|--help) sed -n '5,35p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

REPO="$(cd "$(dirname "$0")/.." && pwd)"
HOST="${HOST:?set HOST (an ssh alias) or --host}"
ENGINE_DIR="${ENGINE_DIR:?set ENGINE_DIR or --engine-dir}"
PEER_DIR="${PEER_DIR:?set PEER_DIR or --peer-dir}"
ENGINE_TAG="${ENGINE_TAG:-openmw-web:prod}"
PEER_TAG="${PEER_TAG:-openmw-mp:prod}"
GATE_URL="${GATE_URL:?set GATE_URL or --url (https://<PUBLIC_HOST>)}"
PUBLIC_HOST="${PUBLIC_HOST:-$(echo "$GATE_URL" | sed -E 's#^[a-z]+://##; s#/.*$##')}"
APEX_HOST="${APEX_HOST-}"
DATA_DIR="${DATA_DIR:-$PEER_DIR/data}"
BACKUP_DIR="${BACKUP_DIR:-$PEER_DIR/backups}"
STOP_GRACE="${STOP_GRACE:-60}"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-180}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ENGINE_PREV="${ENGINE_TAG%:*}:prev"
PEER_PREV="${PEER_TAG%:*}:prev"

say() { echo "==> $*"; }
# local command
run() { echo "+ $*"; [ "$DRY" = 1 ] || "$@"; }
# local pipeline / compound command
runsh() { echo "+ $1"; [ "$DRY" = 1 ] || bash -c "$1"; }
# remote command (one string, run by the remote shell)
remote() { echo "+ ssh $HOST '$1'"; [ "$DRY" = 1 ] || ssh -o BatchMode=yes "$HOST" "$1"; }
# remote command whose output is captured; prints a placeholder in a dry run
remote_out() { if [ "$DRY" = 1 ]; then echo "+ ssh $HOST '$1'" >&2; echo "<$2>"; else ssh -o BatchMode=yes "$HOST" "$1"; fi; }

compose() { remote "cd '$1' && docker compose $2"; }

# ---------------------------------------------------------------- 1. remember what runs now
say "1/7 tag the running images :prev on $HOST"
ENGINE_CID="$(remote_out "cd '$ENGINE_DIR' && docker compose ps -q | head -n1" engine-container)"
PEER_CID="$(remote_out "cd '$PEER_DIR' && docker compose ps -q | head -n1" peer-container)"
HAVE_PREV=1
if [ -z "$ENGINE_CID" ] || [ -z "$PEER_CID" ]; then
  echo "    no running container in one of the projects: first deploy, no rollback target"
  HAVE_PREV=0
else
  remote "docker tag \$(docker inspect -f '{{.Image}}' $ENGINE_CID) $ENGINE_PREV && docker tag \$(docker inspect -f '{{.Image}}' $PEER_CID) $PEER_PREV"
fi

# ---------------------------------------------------------------- 2. stop
say "2/7 stop both projects (grace ${STOP_GRACE}s)"
compose "$PEER_DIR" "stop -t $STOP_GRACE"
compose "$ENGINE_DIR" "stop -t $STOP_GRACE"

restart_old() {
  echo "    starting the previous containers again; nothing was deployed"
  compose "$ENGINE_DIR" "start" || true
  compose "$PEER_DIR" "start" || true
}

# ---------------------------------------------------------------- 3. backup
say "3/7 back up $DATA_DIR on $HOST (cold: the server is stopped)"
if [ "$HAVE_PREV" = 1 ]; then
  # The previous peer image ships tools/backup-sqlite.mjs (WORKDIR /app); --volumes-from gives
  # it the stopped container's /data. Every .db must pass integrity_check or it exits non-zero.
  if ! remote "umask 077 && mkdir -p -m 700 '$BACKUP_DIR' && chmod 700 '$BACKUP_DIR' && docker run --rm --volumes-from $PEER_CID -v '$BACKUP_DIR':/backups --entrypoint node $PEER_PREV tools/backup-sqlite.mjs --data /data --out /backups/sqlite-$STAMP --keep 1000 && chmod -R go-rwx '$BACKUP_DIR/sqlite-$STAMP'"; then
    echo "FAILED: the SQLite backup failed; refusing to deploy" >&2; restart_old; exit 1
  fi
fi
# A plain tarball of the whole data dir too (excluding the retail data and older backups).
if ! remote "umask 077 && mkdir -p -m 700 '$BACKUP_DIR' && chmod 700 '$BACKUP_DIR' && test -d '$DATA_DIR' && tar -C '$DATA_DIR' --exclude=./gamedata --exclude=./backups -czf '$BACKUP_DIR/data-$STAMP.tar.gz' . && test -s '$BACKUP_DIR/data-$STAMP.tar.gz' && chmod 600 '$BACKUP_DIR/data-$STAMP.tar.gz'"; then
  echo "FAILED: the data tarball failed; refusing to deploy" >&2; restart_old; exit 1
fi
echo "    backup on $HOST: $BACKUP_DIR/sqlite-$STAMP/ and $BACKUP_DIR/data-$STAMP.tar.gz"
echo "    PRIVATE (dir 700, files owner-only): accounts, TOTP secrets, the gateway token. Copy off-box"
echo "    over an encrypted channel only. Retention: nothing is deleted automatically; prune old"
echo "    $BACKUP_DIR/*-<stamp> by hand once a newer deploy has proven healthy."

# ---------------------------------------------------------------- 4. ship
say "4/7 ship $ENGINE_TAG and $PEER_TAG"
for tag in "$ENGINE_TAG" "$PEER_TAG"; do
  if ! runsh "docker save '$tag' | gzip | ssh -o BatchMode=yes '$HOST' 'gunzip | docker load'"; then
    echo "FAILED: could not ship $tag" >&2
    [ "$HAVE_PREV" = 1 ] && remote "docker tag $ENGINE_PREV $ENGINE_TAG && docker tag $PEER_PREV $PEER_TAG" || true
    restart_old; exit 1
  fi
done

# ---------------------------------------------------------------- 5. up
up_both() {
  compose "$PEER_DIR" "up -d"
  compose "$ENGINE_DIR" "up -d"
}
say "5/7 docker compose up -d"

# ---------------------------------------------------------------- 6. health
# The peer image has a HEALTHCHECK (/healthz); the engine (caddy) image does not, so its front
# page is fetched from inside the container.
wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT))
  if [ "$DRY" = 1 ]; then
    remote "cd '$PEER_DIR' && docker inspect -f '{{.State.Health.Status}}' \$(docker compose ps -q | head -n1)"
    remote "cd '$ENGINE_DIR' && docker exec \$(docker compose ps -q | head -n1) wget -qO /dev/null http://127.0.0.1:8080/"
    return 0
  fi
  while [ "$SECONDS" -lt "$deadline" ]; do
    local peer eng
    peer="$(ssh -o BatchMode=yes "$HOST" "cd '$PEER_DIR' && docker inspect -f '{{.State.Health.Status}}' \$(docker compose ps -q | head -n1)" 2>/dev/null || true)"
    eng="$(ssh -o BatchMode=yes "$HOST" "cd '$ENGINE_DIR' && docker exec \$(docker compose ps -q | head -n1) wget -qO /dev/null http://127.0.0.1:8080/ && echo ok" 2>/dev/null || true)"
    echo "    peer=$peer engine=$eng"
    [ "$peer" = healthy ] && [ "$eng" = ok ] && return 0
    sleep 5
  done
  return 1
}

rollback() {
  echo "FAILED: $*" >&2
  remote "cd '$PEER_DIR' && docker compose logs --tail 60" || true
  if [ "$HAVE_PREV" != 1 ]; then
    echo "ROLLBACK: impossible, there was no previous deployment. The new images are left running." >&2
    exit 1
  fi
  say "ROLLBACK to $ENGINE_PREV / $PEER_PREV"
  remote "docker tag $ENGINE_PREV $ENGINE_TAG && docker tag $PEER_PREV $PEER_TAG" || true
  up_both || true
  echo "ROLLBACK: images restored. DATA IS NOT ROLLED BACK: if the new server wrote or migrated" >&2
  echo "the data, restore $BACKUP_DIR/sqlite-$STAMP (or data-$STAMP.tar.gz) by hand (server/README.md)." >&2
  if wait_healthy; then echo "ROLLBACK: previous images healthy" >&2; exit 1; fi
  echo "ROLLBACK: the previous images did not become healthy either. THE SITE IS DOWN." >&2
  exit 3
}

up_both || rollback "docker compose up -d failed"

say "6/7 wait for health (up to ${HEALTH_TIMEOUT}s)"
wait_healthy || rollback "the new containers did not become healthy"

# ---------------------------------------------------------------- 7. gates
say "7/7 gates against $GATE_URL"
run bash "$REPO/ci/jenkins/host-gate.sh" "$PUBLIC_HOST" ${APEX_HOST:+"$APEX_HOST"} \
  || rollback "host-gate.sh failed for $PUBLIC_HOST"
# --data at an empty path: probe-only mode, whose exit status is the verdict (mp-health.py).
run python3 "$REPO/deploy/mp-health.py" --data /nonexistent-omw-data --probe "$GATE_URL" \
  || rollback "mp-health.py --probe failed for $GATE_URL"

say "deployed $ENGINE_TAG + $PEER_TAG to $HOST (backup $BACKUP_DIR/*-$STAMP)"
