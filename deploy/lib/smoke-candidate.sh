#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-117: pre-swap smoke of the images about to go live. deploy/deploy-compose.sh runs this ON
# THE HOST (ssh HOST bash -s -- ARGS < this file) after the new images are loaded and BEFORE the
# live containers are stopped. A non-zero exit refuses the deploy with the live site untouched.
#
#   smoke-candidate.sh ENGINE_IMAGE PEER_IMAGE CONFIG_SRC LIVE_PEER_CID GAMEDATA_FALLBACK
#                      NAME TIMEOUT_SEC PEER_MEM MIN_FREE_MB [SUDO]
#
#   CONFIG_SRC         host path of the live config.toml; it is COPIED into a scratch volume
#   SUDO               "sudo" (deploy-compose.sh's default, OT3-544): CONFIG_SRC is owner-only
#                      (uid 1001) and the ssh user is not its owner, so it is read with `sudo -n`
#                      (and only piped into the scratch volume). "none" or absent: read directly.
#   LIVE_PEER_CID      the running peer container ('-' on a first deploy). Its bind mounts other
#                      than /data itself (the game data, host phase tables, ...) are given to the
#                      candidate READ-ONLY, so it sees the same files without being able to write
#                      a byte of them. Its {OPENTES3,OMW}_PHASE_TABLES/_HEAP_MB/_CONFIG_PROFILE/
#                      _ENGINE_PIN and LOG_LEVEL are copied too (an allowlist; nothing else).
#   GAMEDATA_FALLBACK  host dir mounted read-only at /data/gamedata when the live container has
#                      no separate /data/gamedata mount (game data kept inside the data dir)
#   NAME               unique prefix (opentes3-smoke-<stamp>); every object made here carries it
#                      and the label opentes3.smoke=1
#   PEER_MEM           docker --memory for the candidate peer (the live one keeps running)
#   MIN_FREE_MB        MemAvailable the host must have before the candidate starts
#
# What the candidate gets, and does not:
#   - its own docker network, created --internal: no published port, no route out of the box,
#     so a copied config cannot reach the bucket, webhooks or OAuth providers
#   - a scratch docker volume at /data holding only the config copy: never the live data dir,
#     never the live SQLite stores (two servers on one store is how stores get corrupted)
#   - a memory cap, and a teardown as soon as the checks pass: it is not left to simulate the
#     whole world beside the live peer
# Passes when, before TIMEOUT_SEC: the world process logged simpeer.ready_to_spawn (written before
# anything is spawned) AND simpeer.ready (the simulator's own hello; the default region's one starts
# at boot, with nobody in the world), none of simpeer.spawn_failed / start_timeout / crashed, and no
# server.setup_mode, the gateway's /healthz says ok, and the candidate engine's Caddy serves
# /index.html with COOP same-origin and COEP require-corp and proxies /worlds to the candidate
# gateway, which lists vvardenfell. Everything is removed on every exit path (trap).
set -u

if [ $# -ne 9 ] && [ $# -ne 10 ]; then echo "usage: smoke-candidate.sh ENGINE PEER CONFIG LIVE_CID GAMEDATA NAME TIMEOUT MEM MIN_FREE_MB [SUDO]" >&2; exit 2; fi
ENG="$1" PEER="$2" CFG="$3" LIVE="$4" GD_FALLBACK="$5" NAME="$6" TIMEOUT="$7" MEM="$8" MIN_FREE_MB="$9" SUDO_MODE="${10:-none}"
NET="$NAME-net" VOL="$NAME-data" PC="$NAME-peer" EC="$NAME-engine"
LABEL=opentes3.smoke=1
POLL="${OMW_SMOKE_POLL:-5}"
MEMINFO="${OMW_SMOKE_MEMINFO:-/proc/meminfo}"

case "$NAME" in opentes3-smoke-*) ;; *) echo "FAIL smoke name '$NAME' must start with opentes3-smoke-" >&2; exit 2 ;; esac

cleanup() {
  docker rm -f "$PC" "$EC" >/dev/null 2>&1
  docker network rm "$NET" >/dev/null 2>&1
  docker volume rm "$VOL" >/dev/null 2>&1
  echo "    smoke: removed $PC, $EC, $NET, $VOL"
}
trap cleanup EXIT
# A dropped ssh (HUP) or ^C still runs the EXIT trap.
trap 'exit 130' INT TERM HUP

fail() {
  echo "FAIL smoke: $*" >&2
  if docker inspect "$PC" >/dev/null 2>&1; then
    echo "--- $PC (candidate peer) log tail" >&2
    docker logs --tail 60 "$PC" 2>&1 | sed 's/^/    /' >&2
  fi
  exit 1
}

# Leftovers of an earlier smoke whose host side was killed hard (only objects carrying OUR label).
docker ps -aq --filter "label=$LABEL" | xargs -r docker rm -f >/dev/null 2>&1
docker network ls -q --filter "label=$LABEL" | xargs -r docker network rm >/dev/null 2>&1
docker volume ls -q --filter "label=$LABEL" | xargs -r docker volume rm >/dev/null 2>&1

# Memory guard: the live peer keeps running beside the candidate.
avail_mb="$(awk '/^MemAvailable:/ { print int($2 / 1024) }' "$MEMINFO" 2>/dev/null)"
if [ -z "$avail_mb" ] || [ "$avail_mb" -lt "$MIN_FREE_MB" ]; then
  fail "only ${avail_mb:-?} MB available on the host, the smoke needs $MIN_FREE_MB MB beside the live world (--skip-smoke deploys without it)"
fi
echo "ok   host memory: $avail_mb MB available (need $MIN_FREE_MB)"

# The config is read as its owner through sudo -n; its mode is never changed.
read_cfg() { if [ "$SUDO_MODE" = sudo ]; then sudo -n cat -- "$CFG"; else cat -- "$CFG"; fi; }
if [ "$SUDO_MODE" = sudo ]; then
  sudo -n sh -c 'test -r "$1"' _ "$CFG" 2>/dev/null || fail "cannot read $CFG through sudo -n" # shell builtin: see preflight-host.sh
else
  [ -r "$CFG" ] || fail "cannot read $CFG"
fi

# Read-only copies of the live container's mounts, except /data itself (that is the scratch volume).
mounts=() have_gd=0
if [ "$LIVE" != - ]; then
  while IFS='|' read -r typ src dst; do
    [ -n "$dst" ] || continue
    [ "$dst" = /data ] && continue
    case "$typ" in bind|volume) ;; *) continue ;; esac
    [ "$dst" = /data/gamedata ] && have_gd=1
    mounts+=(--mount "type=$typ,source=$src,target=$dst,readonly")
  done < <(docker inspect -f '{{range .Mounts}}{{.Type}}|{{if eq .Type "volume"}}{{.Name}}{{else}}{{.Source}}{{end}}|{{.Destination}}{{"\n"}}{{end}}' "$LIVE" 2>/dev/null)
fi
# The live container's non-secret settings that change what boots (host phase tables, heap,
# profile). An allowlist: the rest of its environment may hold credentials and is not copied.
envs=()
if [ "$LIVE" != - ]; then
  while IFS= read -r kv; do
    # OT3-713: both spellings (OPENTES3_* is the new name, OMW_* the old one, still read), or the
    # candidate would be smoke-tested with a different heap, tables, profile or pin than will run.
    case "$kv" in OMW_PHASE_TABLES=*|OMW_HEAP_MB=*|OMW_CONFIG_PROFILE=*|OMW_ENGINE_PIN=*|LOG_LEVEL=*) envs+=(-e "$kv") ;;
      OPENTES3_PHASE_TABLES=*|OPENTES3_HEAP_MB=*|OPENTES3_CONFIG_PROFILE=*|OPENTES3_ENGINE_PIN=*) envs+=(-e "$kv") ;; esac
  done < <(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$LIVE" 2>/dev/null)
fi
if [ "$have_gd" = 0 ]; then
  [ -d "$GD_FALLBACK" ] || fail "no game data: the live peer has no /data/gamedata mount and $GD_FALLBACK is not a directory"
  mounts+=(--mount "type=bind,source=$GD_FALLBACK,target=/data/gamedata,readonly")
fi

echo "==> smoke: candidate $PEER + $ENG on the internal network $NET (no published port)"
docker network create --internal --label "$LABEL" "$NET" >/dev/null || fail "docker network create $NET"
docker volume create --label "$LABEL" "$VOL" >/dev/null || fail "docker volume create $VOL"
# The config copy, owner-only (it holds the gateway token). Never echoed.
# OWNED BY THE IMAGE'S RUNTIME USER. The image starts as root and its entrypoint drops to
# $OMW_RUN_AS (uid 1001) after repairing the ownership of DIRECTORIES only; the fresh volume's
# /data already belongs to that user (copied from the image), so a root-owned 600 copy stayed
# unreadable and the candidate died on "EACCES: permission denied, open '/data/config.toml'"
# (release deploy, 2026-11-16 18:36 UTC: refused, live site untouched). The live file is owned by
# that user already; this makes the copy match it. No OMW_RUN_AS (an image that pins USER) leaves
# the copy as written, by that user.
read_cfg | docker run --rm -i --network none --label "$LABEL" -v "$VOL:/data" --entrypoint sh "$PEER" \
  -c 'umask 077 && cat > /data/config.toml && test -s /data/config.toml && { [ -z "${OMW_RUN_AS:-}" ] || [ "$(id -u)" != 0 ] || chown "$OMW_RUN_AS:" /data/config.toml; }' \
  || fail "could not copy the config into the scratch volume"
docker run -d --name "$PC" --label "$LABEL" --network "$NET" --restart no \
  --memory "$MEM" --memory-swap "$MEM" \
  -v "$VOL:/data" "${mounts[@]}" "${envs[@]}" "$PEER" >/dev/null || fail "docker run $PEER"
docker run -d --name "$EC" --label "$LABEL" --network "$NET" --restart no --memory 512m \
  -e "MP_UPSTREAM=$PC:8080" "$ENG" >/dev/null || fail "docker run $ENG"

ready=0 sim=0 health=0 page=0 worlds=0
deadline=$((SECONDS + TIMEOUT))
while :; do
  [ "$(docker inspect -f '{{.State.Running}}' "$PC" 2>/dev/null)" = true ] || fail "the candidate peer exited"
  [ "$(docker inspect -f '{{.State.Running}}' "$EC" 2>/dev/null)" = true ] || fail "the candidate engine exited"
  logs="$(docker logs "$PC" 2>&1)"
  if printf '%s' "$logs" | grep -q 'server.setup_mode'; then
    fail "the world booted in setup mode (no game data, no peer binary or no [server].password)"
  fi
  if [ "$ready" = 0 ] && printf '%s' "$logs" | grep -q 'simpeer.ready_to_spawn'; then
    ready=1; echo "ok   world logged simpeer.ready_to_spawn"
  fi
  # With the closing quote: "simpeer.ready" alone is a prefix of ready_to_spawn.
  if [ "$sim" = 0 ]; then
    bad="$(printf '%s\n' "$logs" | grep -oE '"event":"simpeer\.(spawn_failed|start_timeout|crashed|crash_loop|no_binary)"' | sort -u | tr '\n' ' ')"
    [ -z "$bad" ] || fail "the candidate's simulator did not start: $bad"
    if printf '%s\n' "$logs" | grep -q '"event":"simpeer\.ready"'; then
      sim=1; echo "ok   the simulator is up: simpeer.ready"
    fi
  fi
  if [ "$health" = 0 ]; then
    h="$(docker exec "$PC" wget -qO- -T 5 http://127.0.0.1:8080/healthz 2>/dev/null)"
    case "$h" in *'"ok":true'*) health=1; echo "ok   gateway /healthz: $h" ;; esac
  fi
  if [ "$page" = 0 ]; then
    hdr="$(docker exec "$EC" wget -S -O /dev/null -T 5 http://127.0.0.1:8080/index.html 2>&1)"
    if printf '%s' "$hdr" | grep -q ' 200' \
      && printf '%s' "$hdr" | grep -qi 'cross-origin-opener-policy: *same-origin' \
      && printf '%s' "$hdr" | grep -qi 'cross-origin-embedder-policy: *require-corp'; then
      page=1; echo "ok   engine /index.html 200 with COOP same-origin + COEP require-corp"
    fi
  fi
  if [ "$worlds" = 0 ]; then
    w="$(docker exec "$EC" wget -qO- -T 5 http://127.0.0.1:8080/worlds 2>/dev/null)"
    case "$w" in *'"vvardenfell"'*) worlds=1; echo "ok   engine proxies /worlds to the candidate gateway: vvardenfell listed" ;; esac
  fi
  if [ "$ready" = 1 ] && [ "$sim" = 1 ] && [ "$health" = 1 ] && [ "$page" = 1 ] && [ "$worlds" = 1 ]; then
    echo "ok   smoke passed"
    exit 0
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    fail "not ready after ${TIMEOUT}s (ready_to_spawn=$ready simulator=$sim healthz=$health index.html=$page worlds=$worlds)"
  fi
  sleep "$POLL"
done
