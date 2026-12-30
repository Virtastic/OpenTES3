#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# Findings 1819, 2035: the way back, as ONE script on the host (ssh HOST bash -s -- ARGS < this file), for
# deploy-compose.sh's own rollback and for its --rollback. Once it has started it finishes without the laptop: a line that
# dies then costs the messages, not the site. Run twice it waits for the first and finds nothing left to do.
#
#   rollback-host.sh SUDO ENGINE_DIR PEER_DIR ENGINE_TAG PEER_TAG ENGINE_PREV PEER_PREV CONFIG BACKUP_DIR GRACE TIMEOUT
#                    COMPOSE_FILE STAMP WANT
#
#   CONFIG   the live config.toml: its engine pin becomes that of the build that comes back ('-': left alone)
#   WANT     the engine build to go back to; anything else under ENGINE_PREV is refused ('-': whatever :prev holds)
#
# Stops both (GRACE), keeps a copy of the players' records for after-rollback.mjs, puts the pin back, moves the tags, starts
# both, and waits until both RUN the old images and answer, the simulator too. IMAGES AND PIN ONLY: the data stays as the new server left it.
# Exit: 0 the old build runs. 3 it does not, or its simulator does not: nobody can play. 4 refused, nothing was changed.
main() {
  set -u
  [ $# -eq 14 ] || { echo "usage: rollback-host.sh SUDO ENGINE_DIR PEER_DIR ENGINE_TAG PEER_TAG ENGINE_PREV PEER_PREV CONFIG BACKUP_DIR GRACE TIMEOUT COMPOSE_FILE STAMP WANT" >&2; return 4; }
  local S="$1" ED="$2" PD="$3" ET="$4" PT="$5" EP="$6" PP="$7" CFG="$8" BD="$9" GRACE="${10}" TIMEOUT="${11}" CF="${12}" STAMP="${13}" WANT="${14}"
  trap '' PIPE HUP
  exec 9>"/tmp/opentes3-rollback-$(id -u)-$(printf %s "$PD" | cksum | cut -d' ' -f1).lock" && flock -w 600 9

  sud() { if [ "$S" = sudo ]; then sudo -n "$@"; else "$@"; fi; }
  # Its output is kept back and printed by us: docker dies when it writes to a line that is gone.
  dc() { ( cd "$1" || exit 1; shift; f=(); if [ "$CF" != - ]; then f=(-f "$CF"); elif [ -f docker-compose.prod.yml ]; then f=(-f docker-compose.prod.yml); fi
           out="$(docker compose "${f[@]}" "$@" 2>&1)"; rc=$?; [ -z "$out" ] || printf '%s\n' "$out"; exit $rc ); }
  id_of() { docker image inspect -f '{{.Id}}' "$1" 2>/dev/null; }
  cid() { dc "$1" ps -aq | grep -E '^[0-9a-f]{12,64}$' | head -n1; }
  image() { local c; c="$(cid "$1")"; [ -z "$c" ] || docker inspect -f '{{.Image}}' "$c" 2>/dev/null; }
  up() { local c; c="$(cid "$1")"; [ -n "$c" ] && [ "$(docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null)" = true ]; }
  version() { docker run --rm --network none --entrypoint cat "$1" /srv/engine-version.txt 2>/dev/null | tr -d ' \r\n'; }
  pin_of() { sud sed -n -E '/^[[:space:]]*\[engine\]/,/^[[:space:]]*\[/ s/^[[:space:]]*pin[[:space:]]*=[[:space:]]*"([^"]*)".*/\1/p' "$1" 2>/dev/null | head -n1; }

  local e_id p_id ver e_now p_now
  e_id="$(id_of "$EP")" p_id="$(id_of "$PP")" e_now="$(image "$ED")" p_now="$(image "$PD")"
  # Not swapped yet: what runs is the build asked for, and :prev is still the one before it. Going to :prev would be one too far.
  if [ "$WANT" != - ] && [ -n "$e_now" ] && [ "$e_now" != "$e_id" ] && [ "$(version "$e_now")" = "$WANT" ]; then
    docker tag "$e_now" "$ET"; docker tag "$p_now" "$PT"
    echo "ok   the containers are still those of $WANT; $ET and $PT name them again"
    fix_pin "$WANT" || return 3
    if up "$ED" && up "$PD"; then return 0; fi
    dc "$PD" start; dc "$ED" start; wait_for "$e_now" "$p_now"; return
  fi
  [ -n "$e_id" ] && [ -n "$p_id" ] || { echo "FAIL $EP or $PP is not on this host: there is nothing to go back to. Nothing was changed" >&2; return 4; }
  ver="$(version "$EP")"
  if [ "$WANT" != - ] && [ "$ver" != "$WANT" ]; then
    echo "FAIL $EP is build ${ver:-unknown}, not $WANT. Nothing was changed" >&2; return 4
  fi
  if [ "$e_now" = "$e_id" ] && [ "$p_now" = "$p_id" ] && up "$ED" && up "$PD" && { [ "$CFG" = - ] || [ -z "$(pin_of "$CFG")" ] || [ "$(pin_of "$CFG")" = "$ver" ]; }; then
    docker tag "$EP" "$ET"; docker tag "$PP" "$PT"; echo "ok   build $ver runs already; nothing was stopped"; wait_for "$e_id" "$p_id"; return
  fi
  dc "$PD" stop -t "$GRACE" || echo "WARN the game container did not stop cleanly" >&2
  dc "$ED" stop -t "$GRACE" || echo "WARN the front page did not stop cleanly" >&2
  # OT3-3012: what the new build keeps and the old one drops, for tools/after-rollback.mjs. Never a reason to wait.
  if [ -n "$p_now" ] && [ "$p_now" != "$p_id" ]; then
    out="$(docker run --rm --network none --user 1001:1001 --volumes-from "$(cid "$PD")" -v "$BD:/backups" --entrypoint node "$p_now" \
      tools/after-rollback.mjs --copy --data /data --out "/backups/players-before-rollback-$STAMP.db" 2>&1)" \
      && echo "ok   $BD/players-before-rollback-$STAMP.db: for after-rollback.mjs, when the release is back" \
      || echo "WARN no copy of the players' records for after-rollback.mjs: $(printf '%s' "$out" | tail -n1 | cut -c1-200)" >&2
  fi
  local bad=0
  fix_pin "$ver" || bad=1
  docker tag "$EP" "$ET" && docker tag "$PP" "$PT" || { echo "FAIL could not move the tags" >&2; bad=1; }
  dc "$PD" up -d || bad=1
  dc "$ED" up -d || bad=1
  wait_for "$e_id" "$p_id" && [ "$bad" = 0 ] || return 3
}
# The pin of the build that comes back, or it refuses every player. The whole file as that build last ran with it, when a
# deploy kept one (config.toml.pre-<stamp>); else the one line.
fix_pin() {
  [ "$CFG" != - ] || return 0
  local want="$1" now old f p own; now="$(pin_of "$CFG")"
  [ -n "$now" ] && [ "$now" != "$want" ] || return 0
  old=""
  # The old image does not say its build: then the newest copy with another pin than today's.
  while read -r f; do
    p="$(pin_of "$f")"; if [ -n "$p" ] && { [ "$p" = "$want" ] || { [ -z "$want" ] && [ "$p" != "$now" ]; }; }; then old="$f" want="$p"; break; fi
  done \
    < <(sud ls -1 "$(dirname "$CFG")" | grep -E "^$(basename "$CFG" | sed 's/[.]/[.]/g')[.]pre-[0-9]{8}T[0-9]{6}Z$" | sort -r | sed "s#^#$(dirname "$CFG")/#")
  own="$(sud stat -c '%u:%g %a' "$CFG")"
  [ -n "$want" ] || { echo "FAIL the old image does not say its build and no copy of $CFG has another pin: put the old pin there by hand, or nobody can join" >&2; return 1; }
  if [ -n "$old" ]; then sud cp -p -- "$old" "$CFG"
  else sud sed -E -i '/^[[:space:]]*\[engine\]/,/^[[:space:]]*\[/ s/^([[:space:]]*pin[[:space:]]*=[[:space:]]*)"[^"]*"/\1"'"$want"'"/' "$CFG"; fi
  if [ "$(pin_of "$CFG")" = "$want" ] && [ "$(sud stat -c '%u:%g %a' "$CFG")" = "$own" ]; then echo "ok   [engine] pin = $want again${old:+ (the whole file, from $old)}"
  else echo "FAIL THE OLD PIN IS NOT BACK in $CFG: put pin = \"$want\" there by hand and restart the game container, or nobody can join" >&2; return 1; fi
}
wait_for() {
  local end=$((SECONDS + TIMEOUT)) h p s
  while :; do
    h="$(docker inspect -f '{{.State.Health.Status}}' "$(cid "$PD")" 2>/dev/null)" p=no
    docker exec "$(cid "$ED")" wget -qO /dev/null http://127.0.0.1:8080/ >/dev/null 2>&1 && p=ok
    [ "$(image "$ED")" = "$1" ] && [ "$(image "$PD")" = "$2" ] || { echo "FAIL the containers do not run the old images" >&2; return 3; }
    # OT3-3654: "healthy" is the gateway's word alone. The world says whether its simulator runs (deploy-compose.sh wait_healthy).
    s="$(docker exec "$(cid "$PD")" sh -c 'b="${OPENTES3_BASE_PORT:-${OMW_BASE_PORT:-9000}}"; for i in 0 1 2 3; do wget -qO- -T 3 "http://127.0.0.1:$((b + i))/status"; done' 2>/dev/null | grep -o '"sim":{"state":"[a-z]*' | head -n1 | sed 's/.*"//')"
    [ "$h" = healthy ] && [ "$p" = ok ] && [ "$s" = up ] && { echo "ok   both containers run the old build and answer, and its simulator runs"; return 0; }
    [ "$SECONDS" -lt "$end" ] || { echo "FAIL not healthy after ${TIMEOUT}s (game $h, front page $p, simulator ${s:-no answer})" >&2; return 3; }
    sleep 3
  done
}
main "$@"; exit
