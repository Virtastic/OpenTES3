#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
#
# OT3-308 / OT3-306 / OT3-209 / OT3-139: "can this box hold the playtest", and the isolation soak,
# each as ONE command that is safe on a shared laptop. Every step gets a FRESH server+peer
# container (tier2 image, single mode) on a throwaway docker volume; bots run on the host with
# soak.ts --attach; results land in --out; bots/soak-verdict.ts judges them and sets the exit code.
#
#   MWDATA_DIR=<retail Data Files> bots/run-playtest-soak.sh --image openmw-mp:tier2 --out <dir> [--profile NAME] [--capacity|--isolation]
#
# Profiles (bots/soak-profiles.ts; `npx tsx bots/soak-profiles.ts list`):
#   playtest   WITH THE PLAYTEST CONFIG. capacity: town10 town30 (one Balmora cell) | spread30 | mixed30, 5 min each
#   hub        with the playtest config. capacity: hub25 hub50 (one Balmora cell), 10 min each (OT3-443)
#   default    default settings. capacity: cap15_spread cap30_spread | cap30_hub | cap30_mixed, 5 min each
#   full       default settings. 25/50/100 bots x spread20 / one cell / mixed, 10 min each (OT3-139; --full is the same)
#   Every profile's isolation step is iso24: --isolation, the image's (or PHASE_TABLES') real tables, 24 bots, 5 min.
#
# The playtest config: --config <config.toml>, default deploy/config.playtest.example.toml for the
# playtest and hub profiles. Only its game tables are used ([rules], [sharing], [limits] without the
# network keys, [economy], [phases], ...); host names, client ids, tokens, the engine pin and the
# proxy keys are never copied. Each step's kept keys are written to <step>/config.kept.txt.
#
# Options:  --minutes N (capacity step length)  --iso-bots N  --iso-minutes N  --port N (127.0.0.1, default 18737)
#           --gates simRealMin=0.95,peerFrameP99MaxMs=50,loopP99MaxMs=50,bpDropMaxPct=2 (override a threshold)
#           --dry-run (print the commands; touches neither docker nor the lock)
# Env:      MWDATA_DIR (required, mounted READ-ONLY, never copied)  PHASE_TABLES (optional host dir, mounted
#           read-only and used as --iso-tables; default: the tables baked into the image, docker cp'd out)
#           SOAK_MEM (container memory cap, default 3g)  SOAK_CONTENT (override the content list read from
#           the log)  ISO_CELLKEYS (isolation cells)  OSG_STATS=1 (per-frame peer timings, [simPeer] osgStatsFile)
#           READY_TIMEOUT (seconds to wait for the peer, default 600)  MIN_FREE_GB (default 10)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER="$(dirname "$HERE")"

IMAGE='' OUT='' DRY=0 PROFILE=default DO_CAP=1 DO_ISO=1 BASE_CONFIG='' GATES_SPEC=''
MINUTES='' ISO_BOTS=24 ISO_MINUTES=5 PORT=18737
while [ $# -gt 0 ]; do
  case "$1" in
    --image) IMAGE="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    --full) PROFILE=full; shift ;;
    --profile) PROFILE="$2"; shift 2 ;;
    --config) BASE_CONFIG="$2"; shift 2 ;;
    --gates) GATES_SPEC="$2"; shift 2 ;;
    --capacity) DO_ISO=0; shift ;;
    --isolation) DO_CAP=0; shift ;;
    --minutes) MINUTES="$2"; shift 2 ;;
    --iso-bots) ISO_BOTS="$2"; shift 2 ;;
    --iso-minutes) ISO_MINUTES="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    -h|--help) sed -n '4,31p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
[ -n "$IMAGE" ] || { echo "--image openmw-mp:<tag> is required" >&2; exit 2; }
[ -n "$OUT" ] || { echo "--out <results dir> is required" >&2; exit 2; }
if [ "$DO_CAP" = 0 ] && [ "$DO_ISO" = 0 ]; then echo "--capacity and --isolation exclude each other; pass neither for both" >&2; exit 2; fi
for n in "$ISO_BOTS" "$ISO_MINUTES" "$PORT" ${MINUTES:+"$MINUTES"}; do
  [[ "$n" =~ ^[0-9]+$ ]] || { echo "not a number: $n" >&2; exit 2; }
done
if [ -z "${MWDATA_DIR:-}" ]; then
  if [ "$DRY" = 1 ]; then MWDATA_DIR='<MWDATA_DIR>'; else echo "MWDATA_DIR=<retail Data Files> is required (mounted read-only)" >&2; exit 2; fi
elif [ ! -d "$MWDATA_DIR" ] && [ "$DRY" = 0 ]; then
  echo "MWDATA_DIR=$MWDATA_DIR is not a directory" >&2; exit 2
fi
if [ -n "${PHASE_TABLES:-}" ] && [ "$DRY" = 0 ] && [ ! -f "$PHASE_TABLES/phase-refs.json" ]; then
  echo "PHASE_TABLES=$PHASE_TABLES has no phase-refs.json" >&2; exit 2
fi
SOAK_MEM="${SOAK_MEM:-3g}"
READY_TIMEOUT="${READY_TIMEOUT:-600}"
MIN_FREE_GB="${MIN_FREE_GB:-10}"

say() { echo "[playtest-soak] $*"; }

# ------------------------------------------------------------------ the plan
# Steps, thresholds and the step config all come from bots/soak-profiles.ts (unit-tested), so the
# host needs `npm ci` in server/ even for --dry-run.
TSX="$SERVER/node_modules/.bin/tsx"
[ -x "$TSX" ] || { say "run npm ci in $SERVER first (the plan and the bots run on the host)"; exit 3; }
profiles() { (cd "$SERVER" && "$TSX" bots/soak-profiles.ts "$@"); }
WANTS="$(profiles wants --profile "$PROFILE")" || exit 2
if [ -z "$BASE_CONFIG" ] && [ "$WANTS" = playtest ]; then BASE_CONFIG="$(dirname "$SERVER")/deploy/config.playtest.example.toml"; fi
if [ -n "$BASE_CONFIG" ]; then
  [ -f "$BASE_CONFIG" ] || { say "--config $BASE_CONFIG is not a file"; exit 2; }
  BASE_CONFIG="$(cd "$(dirname "$BASE_CONFIG")" && pwd)/$(basename "$BASE_CONFIG")"
fi
PLAN=(--profile "$PROFILE" --iso-bots "$ISO_BOTS" --iso-minutes "$ISO_MINUTES")
[ "$DO_ISO" = 0 ] && PLAN+=(--capacity)
[ "$DO_CAP" = 0 ] && PLAN+=(--isolation)
[ -n "$MINUTES" ] && PLAN+=(--minutes "$MINUTES")
[ -n "${ISO_CELLKEYS:-}" ] && PLAN+=(--iso-cellkeys "$ISO_CELLKEYS")
PLAN_OUT="$(profiles steps "${PLAN[@]}")" || exit 2
mapfile -t STEPS <<<"$PLAN_OUT" # "name|kind|bots|soak args"
META=(--profile "$PROFILE")
[ -n "$GATES_SPEC" ] && META+=(--gates "$GATES_SPEC")
[ -n "$BASE_CONFIG" ] && META+=(--base "$BASE_CONFIG")
say "profile $PROFILE; config: ${BASE_CONFIG:-defaults (no playtest config)}"
PROFILE_JSON="$(profiles meta "${META[@]}")" || exit 2 # prints the thresholds line itself
run() { # print, then run unless --dry-run
  { printf '+'; printf ' %q' "$@"; printf '\n'; } >&2
  [ "$DRY" = 1 ] || "$@"
}

# ------------------------------------------------------------------ preflight
LOAD="$(cut -d' ' -f1-3 /proc/loadavg)"
AVAIL_GB="$(free -g | awk '/^Mem:/{print $7}')"
say "load average $LOAD; available memory ${AVAIL_GB} GB; image $IMAGE; ${#STEPS[@]} steps"
if awk -v l="${LOAD%% *}" 'BEGIN{exit !(l > 8)}'; then
  say "WARNING: load average ${LOAD%% *} > 8 -- the peer is mostly one thread, so frame p99 and sim/real under this load are NOT trustworthy as a capacity"
fi
if [ "$DRY" = 0 ]; then
  if [ "$AVAIL_GB" -lt "$MIN_FREE_GB" ]; then
    say "REFUSING: only ${AVAIL_GB} GB available (< ${MIN_FREE_GB}); see CLAUDE.md 'Building on a shared machine'"; exit 3
  fi
  # The same lock every docker build and harness sweep takes: held for the WHOLE run, so nothing
  # heavy starts mid-soak and the soak never starts mid-build.
  exec 9>/tmp/omw-build.lock
  if ! flock -n 9; then say "REFUSING: /tmp/omw-build.lock is held (a docker build or harness run is going)"; exit 3; fi
  command -v docker >/dev/null && command -v curl >/dev/null || { say "need docker and curl"; exit 3; }
  docker image inspect "$IMAGE" >/dev/null || { say "no image $IMAGE (build: CLAUDE.md 'peer image')"; exit 3; }
  if ss -ltn 2>/dev/null | awk '{print $4}' | grep -q ":$PORT\$"; then say "REFUSING: port $PORT is in use"; exit 3; fi
  mkdir -p "$OUT"
  OUT="$(cd "$OUT" && pwd)"
  printf '%s\n' "$PROFILE_JSON" > "$OUT/profile.json"
  { echo "image=$IMAGE"; echo "load=$LOAD"; echo "availGb=$AVAIL_GB"; echo "start=$(date -u +%FT%TZ)"; echo "steps=${#STEPS[@]}"; } > "$OUT/preflight.txt"
fi

RUN_ID="$(date +%s)-$$"
CUR_C='' CUR_V='' TMPD=''
teardown() {
  [ "$DRY" = 1 ] && return 0
  if [ -n "$CUR_C" ]; then docker rm -f "$CUR_C" >/dev/null 2>&1 || true; fi
  if [ -n "$CUR_V" ]; then docker volume rm -f "$CUR_V" >/dev/null 2>&1 || true; fi
  if [ -n "$TMPD" ]; then rm -rf "$TMPD"; fi
  CUR_C='' CUR_V='' TMPD=''
}
trap 'teardown' EXIT
trap 'teardown; exit 130' INT TERM

scrape() { # $1 token $2 file
  curl -fsS -H "Authorization: Bearer $1" "http://127.0.0.1:$PORT/metrics" > "$2" || { say "metrics scrape failed -> $2 left empty"; : > "$2"; }
}

wait_ready() { # $1 container $2 token: peer up (sim.state -> up), content pinned, world simulated
  local c="$1" tok="$2" t=0
  while [ "$t" -lt "$READY_TIMEOUT" ]; do
    [ "$(docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null)" = true ] || { say "container $c exited during start"; return 1; }
    local logs; logs="$(docker logs "$c" 2>&1)"
    if grep '"event":"sim.state"' <<<"$logs" | grep -q '"to":"up"' && grep -q '"event":"content.authoritative"' <<<"$logs" \
      && curl -fsS -H "Authorization: Bearer $tok" "http://127.0.0.1:$PORT/metrics" 2>/dev/null | grep -q '^omwmp_world_simulated 1'; then
      say "peer ready after ${t}s"; return 0
    fi
    sleep 5; t=$((t + 5))
  done
  say "peer not ready after ${READY_TIMEOUT}s"; return 1
}

ISO_TABLES_DIR=''
i=0
for s in "${STEPS[@]}"; do
  i=$((i + 1))
  IFS='|' read -r NAME KIND BOTS ARGS <<<"$s"
  DIR="$OUT/$(printf '%02d' "$i")_$NAME"
  C="omw-soak-$RUN_ID"
  V="omw-soak-$RUN_ID-$i"
  say "=== step $i/${#STEPS[@]}: $NAME ($KIND, $BOTS bots) -> $DIR"
  if [ "$DRY" = 1 ]; then TOKEN="<per-run-token>"; else TOKEN="$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')"; fi
  if [ "$DRY" = 0 ]; then mkdir -p "$DIR"; TMPD="$(mktemp -d)"; else TMPD='<tmp>'; fi
  CFG="$TMPD/config.toml"
  # The soak config (bots/soak-profiles.ts soakConfig): the game tables of the playtest config when
  # there is one, then everything a fleet from one address trips raised, metrics on with a per-run
  # token, harness auth on (the bots arrive through docker's NAT, not loopback, so password login
  # needs it; the port is published on 127.0.0.1 only). No [server] password: the peer's own is
  # generated in the volume. No phases.soakVariantsPerCell: the bots' own isolation cohorts phase.
  CFGARGS=(--token "$TOKEN")
  [ -n "$BASE_CONFIG" ] && CFGARGS+=(--base "$BASE_CONFIG")
  [ "${OSG_STATS:-0}" = 1 ] && CFGARGS+=(--osg-stats)
  if [ "$DRY" = 1 ]; then
    echo "+ write $CFG:"
    profiles config "${CFGARGS[@]}" 2>&1 >/dev/null | sed 's/^/    /' || { say "the step config could not be made"; exit 2; }
  else
    profiles config "${CFGARGS[@]}" > "$CFG" 2> "$DIR/config.kept.txt" || { cat "$DIR/config.kept.txt" >&2; say "the step config could not be made"; exit 2; }
    sed "s/^token = .*/token = \"<redacted>\"/" "$CFG" > "$DIR/config.toml"
  fi

  PT=()
  if [ -n "${PHASE_TABLES:-}" ]; then PT=(-v "$PHASE_TABLES:/phase-tables:ro" -e OMW_PHASE_TABLES=/phase-tables); fi
  CUR_V="$V"; run docker volume create "$V" >/dev/null
  CUR_C="$C"; run docker create --name "$C" --memory "$SOAK_MEM" --memory-swap "$SOAK_MEM" \
    -e OMW_DEFAULT_MODE=single -p "127.0.0.1:$PORT:8080" \
    -v "$V:/data" -v "$MWDATA_DIR:/data/gamedata:ro" "${PT[@]}" "$IMAGE" >/dev/null
  run docker cp "$CFG" "$C:/data/config.toml"
  run docker start "$C" >/dev/null
  if [ "$DRY" = 1 ]; then echo "+ wait <= ${READY_TIMEOUT}s: log sim.state -> up, content.authoritative, omwmp_world_simulated 1"
  else wait_ready "$C" "$TOKEN" || { docker logs "$C" > "$DIR/server.log" 2>&1 || true; echo '{"step":"'"$NAME"'","kind":"'"$KIND"'","bots":'"$BOTS"',"exitCode":-1,"startedAt":"","endedAt":""}' > "$DIR/meta.json"; teardown; continue; }; fi

  if [ -n "${SOAK_CONTENT:-}" ]; then CONTENT="$SOAK_CONTENT"
  elif [ "$DRY" = 1 ]; then CONTENT='<content.authoritative files>'
  else CONTENT="$(docker logs "$C" 2>&1 | grep '"event":"content.authoritative"' | tail -1 | sed -E 's/.*"files":"([^"]*)".*/\1/')"; fi
  EXTRA=()
  if [ "$KIND" = isolation ]; then
    if [ -n "${PHASE_TABLES:-}" ]; then ISO_TABLES_DIR="$PHASE_TABLES"
    elif [ -z "$ISO_TABLES_DIR" ]; then
      ISO_TABLES_DIR="$OUT/phase-tables"
      run docker cp "$C:/app/phase-tables" "$ISO_TABLES_DIR"
      if [ "$DRY" = 0 ] && [ ! -s "$ISO_TABLES_DIR/phase-refs.json" ]; then
        say "the image has no phase tables (built without --build-context mwdata); set PHASE_TABLES"; fi
    fi
    EXTRA=(--iso-tables "$ISO_TABLES_DIR")
  fi

  [ "$DRY" = 1 ] || scrape "$TOKEN" "$DIR/metrics.before.txt"
  STARTED="$(date -u +%FT%T.%3NZ)"
  # shellcheck disable=SC2086 # ARGS is a word list by construction (no spaces inside a value)
  SOAK=(npx tsx bots/soak.ts --attach "$PORT" --metrics-token "$TOKEN" --container "$C" --content "$CONTENT"
        --prefix "${NAME}_${RUN_ID//-/_}_" --json "$DIR/rows.jsonl" $ARGS "${EXTRA[@]}")
  if [ "$DRY" = 1 ]; then printf '+ (cd %q &&' "$SERVER"; printf ' %q' "${SOAK[@]}"; printf ') > %q 2>&1\n' "$DIR/soak.out"; RC=0
  else
    set +e; (cd "$SERVER" && "${SOAK[@]}") > "$DIR/soak.out" 2>&1; RC=$?; set -e
    tail -n 25 "$DIR/soak.out"
  fi
  ENDED="$(date -u +%FT%T.%3NZ)"
  if [ "$DRY" = 0 ]; then
    scrape "$TOKEN" "$DIR/metrics.after.txt"
    docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}' "$C" > "$DIR/docker-stats.txt" 2>&1 || true
    [ "${OSG_STATS:-0}" = 1 ] && { docker cp "$C:/data/peer-osgstats.txt" "$DIR/" 2>/dev/null || true; }
    docker logs "$C" > "$DIR/server.log" 2>&1 || true
    printf '{"step":"%s","kind":"%s","bots":%s,"exitCode":%s,"startedAt":"%s","endedAt":"%s"}\n' \
      "$NAME" "$KIND" "$BOTS" "$RC" "$STARTED" "$ENDED" > "$DIR/meta.json"
  else
    echo "+ scrape /metrics -> metrics.after.txt; docker logs -> server.log; write meta.json"
  fi
  if [ "$DRY" = 1 ]; then run docker rm -f "$C" >/dev/null; run docker volume rm -f "$V" >/dev/null; CUR_C='' CUR_V='' TMPD=''
  else teardown; fi
done

if [ "$DRY" = 1 ]; then printf '+ (cd %q && npx tsx bots/soak-verdict.ts %q)\n' "$SERVER" "$OUT"; exit 0; fi
set +e
(cd "$SERVER" && npx tsx bots/soak-verdict.ts "$OUT") | tee "$OUT/verdict.txt"
RC="${PIPESTATUS[0]}"
set -e
exit "$RC"
