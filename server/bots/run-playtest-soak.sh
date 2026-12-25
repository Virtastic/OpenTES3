#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
#
# OT3-308 / OT3-306 / OT3-209 / OT3-139: "can this box hold the playtest", and the isolation soak,
# each as ONE command that is safe on a shared laptop. Every step gets a FRESH server+peer
# container (tier2 image, dist/server.mjs as an explicit command, no gateway) on a throwaway
# docker volume; bots run on the host with soak.ts --attach; results land in --out; bots/soak-verdict.ts judges them and sets the exit code.
#
#   MWDATA_DIR=<retail Data Files> bots/run-playtest-soak.sh --image openmw-mp:tier2 --out <dir> [--profile NAME] [--capacity|--isolation|--stage1|--stage2]
#
# Profiles (bots/soak-profiles.ts; `npx tsx bots/soak-profiles.ts list`):
#   playtest   WITH THE PLAYTEST CONFIG. capacity: town10 town30 (one Balmora cell) | spread30 | mixed30, 5 min each
#   hub        with the playtest config. capacity: hub25 hub50 (one Balmora cell), 10 min each (OT3-443)
#   default    default settings. capacity: cap15_spread cap30_spread | cap30_hub | cap30_mixed, 5 min each
#   full       default settings. 25/50/100 bots x spread20 / one cell / mixed, 10 min each (OT3-139; --full is the same)
#   scale100   OT3-699, WITH THE PLAYTEST CONFIG plus the live cap and valve ([server] maxPlayers 100, [simPeer]
#              admitHeldCellsPerPeer 72, admitMinSimReal 0.8), 10 min each, no isolation step:
#                hub100     100 bots in one Balmora cell (avatar cost, relay fan-out, the Node process)
#                towns100   100 over Seyda Neen / Balmora / Vivec Foreign Quarter, 40/35/25
#                spread100  24/21/15 in those towns + 40 over 25 separate towns and camps (bots/soak-plan.ts spread25)
#              A refused entry queues and redials (soak.ts --admit-retry); the verdict judges each peer slot
#              over the window (soak-verdict.ts SCALE_GATES). Container memory 18g, MIN_FREE_GB 26 by default
#              (the verdict's 16 GB peer RSS gate decides, not the OOM killer). Run it three times: alone,
#              --cluster 4:1, --cluster 5:1, each with --cpus 6.5 --cpuset auto (the VPS's share).
#              Alone (one peer, the shipped config) spread100 needs more areas than the valve's 72 cells:
#              judge it with --expect-queue (OT3-704), which proves the overflow is queued, not slowing the world.
#   scale200   the same places, config, valve and memory with 200 bots (maxPlayers 220), 10 min each:
#                towns200   80/70/50 in the three towns
#                spread200  48/42/30 there + 80 over the same 25 areas (about 252 held cells)
#              spread200 needs at least 4 peer slots: --cluster 5:1, then 6:1.
#   questcrowd quests in the loop (kind isolation: real tables, bots at different stages of the same quests), config and
#              memory as scale100 but maxPlayers 220, 10 min each:
#                quest30    15 in Seyda Neen, 15 over the 3 exteriors with the most quest refs
#                quest100   40 Seyda Neen, 30 Balmora, 30 quest cells          (45 held cells)
#                quest200   70 Seyda Neen, 60 Balmora, 40 Vivec, 30 quest cells (54 held cells)
#              Passes only with zero isolation violations, zero players capped to the base phase and scale100's
#              per-slot gates. These bots cannot queue: one refused at entry fails the step.
#   xmas       the Christmas release: maxPlayers 256, valve 72/0.9, 6 minutes each, container memory 6g (the live limit):
#                t100 t200 t256   the towns and the quest cells, quests of every faction   (54 held cells: one peer)
#                e100 e200 e256   an evening over 28 areas, the same quests                (about 260: --cluster only)
#                eq256            the evening without quests, refused bots queue: one peer with --expect-queue
#                s100 s200        60 % in Seyda Neen, 40 % in Balmora, one square each, the same quests; 12 of them where
#                                 a quest locks a door, leaves a body or hides somebody (37 held cells)
#                o200             all 200 in Seyda Neen: the most one area can be asked to do (9 held cells)
#                o100             all 100 in Seyda Neen: the opening evening at its worst, at the cap the release opens with
#   Every profile's isolation step is iso24: --isolation, the image's (or PHASE_TABLES') real tables, 24 bots, 5 min.
#
# The playtest config: --config <config.toml>, default deploy/config.playtest.example.toml for the
# playtest and hub profiles. Only its game tables are used ([rules], [sharing], [limits] without the
# network keys, [economy], [phases], ...); host names, client ids, tokens, the engine pin and the
# proxy keys are never copied. Each step's kept keys are written to <step>/config.kept.txt.
#
# --stage1   OT3-500 peer cluster Stage 1 (instead of the profile's steps), OSG_STATS on, 5 minutes:
#            s1_base_spread30 / s1_ring_spread30   one peer, [simPeer] ringMargin 0 vs 7168
#            s1_regions2_spread30                  2 regions (+ warm spare), ringMargin 0
#            s1_regions4_spread60                  4 regions (+ spare), ringMargin 7168: players per peer
#            s1_border                             2 regions, 16 bots on Seyda Neen's west/east border
#                                                  cells (-2,-9 | -1,-9): one simulator per actor, no lost blow
#            s1_phased100 (OT3-209)                100 bots on spread20, 2 synthetic phases per cell,
#                                                  10 minutes: peer RSS and frame p99 against 0.5 GB / 100 ms
#            The region cuts are PLACEHOLDERS around spread20 (x<=-2 | x>=-1, and y<=-1 | y>=0 for 4):
#            set STAGE1_REGIONS2 / STAGE1_REGIONS4 to [[simPeer.regions]] TOML cut from the Stage-0
#            heat map (OT3-443) when there is one. PIN_CORES="2,3,4,5,6" pins each peer to a core.
#            The profile's config (and --config) still applies; each step adds its [simPeer] keys.
# --stage2   OT3-501 peer cluster Stage 2 ([simPeer.cluster]: 4 peer slots + 1 spare, rebalance every
#            15 s), OSG_STATS on, 5 minutes:
#            s2_cluster4_spread60                  60 bots on spread20: clusters spread and migrate
#                                                  (omwmp_cluster_handovers_total, _handover_gap_seconds)
#            s2_cluster4_kill30                    30 bots; at KILL_AFTER s (default 150) one peer is
#                                                  kill -9'd (kill.txt): its clusters fail over (cluster.moved)
# --only a,b     run only the named steps of the plan (e.g. --profile playtest --capacity --only spread30)
# --cluster N[:S] (OT3-308) run the profile's own steps with [simPeer.cluster] on: N peer slots, S warm
#                spares (default 0), rebalance 60 s / imbalance 2 / cooldown 300 s (the launch candidate).
#                PIN_CORES pins the peers. Memory cap 6g.
# --cpus X       (OT3-699) a CPU BUDGET for the whole server container: gateway-less world (Node) AND every sim
#                peer process (they all run in the one container), docker --cpus X. The bots run on the host,
#                outside it: they stand in for remote players and never spend the server's budget.
# --cpuset LIST|auto  (OT3-699) also pin the container to these logical CPUs (docker --cpuset-cpus). auto = one
#                thread on each of ceil(X) physical cores, skipping the first two cores, so turbo/SMT sharing is
#                closer to a VPS's dedicated vCPUs. With a cpuset the bots are pinned (taskset) to every other
#                CPU, the sibling threads of the server's cores excluded, so they never contend with it.
#                PIN_CORES (peer cpuCores) must then be inside the cpuset.
# --expect-queue (OT3-704) the single-peer proof of the admission valve: a capacity step that queues
#                (scale100's --admit-retry) may end with bots still in the valve's queue. The verdict then
#                asks that every ADMITTED bot is in the world and moving, that every other one is queued
#                by the valve (held cells or sim/real, never maxPlayers), and that each slot still held
#                its sim/real; a dropped bot still fails. Without it a queued bot fails the step.
#
# Options:  --minutes N (capacity step length)  --iso-bots N  --iso-minutes N  --port N (127.0.0.1, default 18737)
#           --gates simRealMin=0.95,peerFrameP99MaxMs=100,loopP99MaxMs=50,bpDropMaxPct=2 (override a threshold)
#           --netem "delay 75ms loss 2%"  (OT3-444) shape every step's server link with tc netem, from a throwaway
#                     container that shares the server's network namespace (NETEM_IMAGE, default nicolaka/netshoot,
#                     needs a pull the first time). Egress only: set half the RTT. If tc cannot run the step carries
#                     on UNSHAPED and says so; use SOAK_ENV instead (below).
#           --dry-run (print the commands; touches neither docker nor the lock)
# Env:      MWDATA_DIR (required, mounted READ-ONLY, never copied)  PHASE_TABLES (optional host dir, mounted
#           read-only and used as --iso-tables; default: the tables baked into the image, docker cp'd out)
#           SOAK_MEM (container memory cap, default 3g)  SOAK_CONTENT (override the content list read from
#           the log)  ISO_CELLKEYS (isolation cells)  OSG_STATS=1 (per-frame peer timings, [simPeer] osgStatsFile)
#           FAR_ACTOR_TICK ([simPeer] farActorTick for the run, OT3-656: 0 = the peer's actor tiering off, 2..20)
#           FAR_AI ([simPeer] farAi for the run, OT3-698: 1 = far-actor AI decimation inside the processing range on,
#                  0 = off; unset = the config's own, off by default)
#           SCRIPT_CLASSES ([sharing] scriptClasses for the run: 1 = on, 0 = off; unset = the profile's or the config's own.
#                  HARNESS_SCRIPT_CLASSES is the browser harness's and does nothing here). Every step prints which it was.
#           READY_TIMEOUT (seconds to wait for the peer, default 600)  MIN_FREE_GB (default 10)
#           SOAK_ENV  extra server environment, KEY=VALUE words, e.g. "OMWMP_NET_DELAY_MS=150 OMWMP_NET_STALL=200/3.3"
#                     (src/net/netdelay.ts: an in-process delay and a stall that models TCP loss; no root needed)
# Every step also leaves db.before.json / db.after.json (bots/db-probe.mjs: file sizes, cell doc sizes,
# character counts); `npx tsx bots/measure.ts growth <out>` reads them (OT3-444).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER="$(dirname "$HERE")"

NETEM=''
IMAGE='' OUT='' DRY=0 PROFILE=default DO_CAP=1 DO_ISO=1 BASE_CONFIG='' GATES_SPEC='' STAGE1=0 STAGE2=0
MINUTES='' ISO_BOTS=24 ISO_MINUTES=5 PORT=18737 ONLY='' CLUSTER='' CPUS='' CPUSET='' EXPECT_QUEUE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --image) IMAGE="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    --full) PROFILE=full; shift ;;
    --profile) PROFILE="$2"; shift 2 ;;
    --config) BASE_CONFIG="$2"; shift 2 ;;
    --gates) GATES_SPEC="$2"; shift 2 ;;
    --stage1) STAGE1=1; shift ;; # OT3-500
    --netem) NETEM="$2"; shift 2 ;; # OT3-444
    --stage2) STAGE2=1; shift ;; # OT3-501
    --only) ONLY="$2"; shift 2 ;; # OT3-308
    --cluster) CLUSTER="$2"; shift 2 ;; # OT3-308
    --cpus) CPUS="$2"; shift 2 ;; # OT3-699
    --cpuset) CPUSET="$2"; shift 2 ;; # OT3-699
    --expect-queue) EXPECT_QUEUE=1; shift ;; # OT3-704
    --capacity) DO_ISO=0; shift ;;
    --isolation) DO_CAP=0; shift ;;
    --minutes) MINUTES="$2"; shift 2 ;;
    --iso-bots) ISO_BOTS="$2"; shift 2 ;;
    --iso-minutes) ISO_MINUTES="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    -h|--help) awk 'NR >= 4 { if (/^set -euo/) exit; print }' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
[ -n "$IMAGE" ] || { echo "--image openmw-mp:<tag> is required" >&2; exit 2; }
[ -n "$OUT" ] || { echo "--out <results dir> is required" >&2; exit 2; }
if [ -n "$CLUSTER" ] && ! [[ "$CLUSTER" =~ ^[0-9]+(:[0-9]+)?$ ]]; then echo "--cluster must look like 3 or 3:1" >&2; exit 2; fi
if [ -n "$ONLY" ] && ! [[ "$ONLY" =~ ^[a-z0-9_]+(,[a-z0-9_]+)*$ ]]; then echo "--only must look like spread30,town30" >&2; exit 2; fi
if [ -n "$CPUS" ]; then
  [[ "$CPUS" =~ ^[0-9]+(\.[0-9]+)?$ ]] && awk -v c="$CPUS" -v n="$(nproc)" 'BEGIN{exit !(c > 0 && c <= n)}' \
    || { echo "--cpus must be a number of CPUs > 0 and <= $(nproc), e.g. 6.5" >&2; exit 2; }
fi
if [ -n "$CPUSET" ]; then
  if [ "$CPUSET" = auto ]; then [ -n "$CPUS" ] || { echo "--cpuset auto needs --cpus X (it picks ceil(X) cores)" >&2; exit 2; }
  elif ! [[ "$CPUSET" =~ ^[0-9]+(-[0-9]+)?(,[0-9]+(-[0-9]+)?)*$ ]]; then echo "--cpuset must be auto or a CPU list like 2-8 or 2,3,4" >&2; exit 2; fi
fi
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
# --stage1 runs up to 4 region peers + the spare (~0.5 GB each) beside Node.
# OT3-699 scale100: up to 5 slots + a spare at 100 players; the verdict's peer RSS gate (16 GB) must be what
# fails a step, not the container's OOM killer.
if [ "$PROFILE" = scale100 ] || [ "$PROFILE" = scale200 ] || [ "$PROFILE" = questcrowd ]; then SOAK_MEM="${SOAK_MEM:-18g}"; MIN_FREE_GB="${MIN_FREE_GB:-26}"; fi
# The live container's own limit: a run that needs more has failed.
if [ "$PROFILE" = xmas ]; then SOAK_MEM="${SOAK_MEM:-6g}"; MIN_FREE_GB="${MIN_FREE_GB:-14}"; fi
if [ "$STAGE1" = 1 ] || [ "$STAGE2" = 1 ] || [ -n "$CLUSTER" ]; then SOAK_MEM="${SOAK_MEM:-6g}"; else SOAK_MEM="${SOAK_MEM:-3g}"; fi
READY_TIMEOUT="${READY_TIMEOUT:-600}"
if [ -n "$NETEM" ] && ! [[ "$NETEM" =~ ^[a-z0-9\ .%:/-]+$ ]]; then echo "--netem looks wrong: $NETEM" >&2; exit 2; fi
NETEM_IMAGE="${NETEM_IMAGE:-nicolaka/netshoot}"
ENVARGS=()
for kv in ${SOAK_ENV:-}; do
  [[ "$kv" =~ ^[A-Z0-9_]+=[A-Za-z0-9_.:/-]*$ ]] || { echo "SOAK_ENV word $kv is not KEY=VALUE" >&2; exit 2; }
  ENVARGS+=(-e "$kv")
done
MIN_FREE_GB="${MIN_FREE_GB:-10}"

say() { echo "[playtest-soak] $*"; }

# ------------------------------------------------------------------ CPU budget (OT3-699)
expand_cpus() { # "0-3,8" -> one CPU per line
  tr ',' '\n' <<<"$1" | while IFS=- read -r a b; do [ -n "$a" ] && seq "$a" "${b:-$a}"; done
}
siblings_of() { # $1 cpu -> its SMT siblings (itself included), one per line
  local f="/sys/devices/system/cpu/cpu$1/topology/thread_siblings_list"
  if [ -r "$f" ]; then expand_cpus "$(cat "$f")"; else echo "$1"; fi
}
CPUARGS=() BOT_CPUS=''
if [ -n "$CPUSET" ]; then
  if [ "$CPUSET" = auto ]; then
    NEED="$(awk -v c="$CPUS" 'BEGIN{n = int(c); if (n < c) n++; print n}')"
    # The lowest thread of each physical core, in core order; skip the first two cores (IRQs, the desktop).
    mapfile -t CORES < <(for f in /sys/devices/system/cpu/cpu[0-9]*/topology/thread_siblings_list; do l="$(cat "$f")"; echo "${l%%[,-]*}"; done | sort -n | uniq)
    CORES=("${CORES[@]:2}")
    # One NUMA node when one has enough of them (a VPS's vCPUs share a socket; the 1950X has two dies).
    PICK=()
    for nl in /sys/devices/system/node/node[0-9]*/cpulist; do
      [ -r "$nl" ] || continue
      mapfile -t IN < <(expand_cpus "$(cat "$nl")" | grep -xF -f <(printf '%s\n' "${CORES[@]}") | sort -n)
      if [ "${#IN[@]}" -ge "$NEED" ]; then PICK=("${IN[@]:0:$NEED}"); break; fi
    done
    [ "${#PICK[@]}" -eq "$NEED" ] || PICK=("${CORES[@]:0:$NEED}")
    [ "${#PICK[@]}" -eq "$NEED" ] || { say "--cpuset auto: need $NEED physical cores after the first two, found ${#PICK[@]}"; exit 2; }
    CPUSET="$(IFS=,; echo "${PICK[*]}")"
  fi
  SERVER_THREADS="$(for c in $(expand_cpus "$CPUSET"); do siblings_of "$c"; done | sort -n | uniq)"
  BOT_CPUS="$(expand_cpus "$(cat /sys/devices/system/cpu/online 2>/dev/null || echo "0-$(($(nproc) - 1))")" | grep -vxF -f <(printf '%s\n' $SERVER_THREADS) | paste -sd, -)"
  [ -n "$BOT_CPUS" ] || { say "--cpuset $CPUSET leaves no CPU for the bots"; exit 2; }
  CPUARGS+=(--cpuset-cpus "$CPUSET")
fi
[ -n "$CPUS" ] && CPUARGS+=(--cpus "$CPUS")
TASKSET=()
if [ -n "$BOT_CPUS" ]; then
  if command -v taskset >/dev/null; then TASKSET=(taskset -c "$BOT_CPUS")
  else say "WARNING: no taskset: the bots are not kept off the server's CPUs"; fi
fi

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
mapfile -t STEPS <<<"$PLAN_OUT" # "name|kind|bots|soak args[|stage-1 config]"

# OT3-500 Stage-1 region cuts: placeholders around spread20 until the Stage-0 heat map (OT3-443)
# gives real ones. The FIRST region is also the default owner of every other cell.
STAGE1_REGIONS2="${STAGE1_REGIONS2:-[[simPeer.regions]]
id = \"west\"
rects = [[-100, -100, -2, 100]]
[[simPeer.regions]]
id = \"east\"
rects = [[-1, -100, 100, 100]]}"
STAGE1_REGIONS4="${STAGE1_REGIONS4:-[[simPeer.regions]]
id = \"sw\"
rects = [[-100, -100, -2, -1]]
[[simPeer.regions]]
id = \"nw\"
rects = [[-100, 0, -2, 100]]
[[simPeer.regions]]
id = \"se\"
rects = [[-1, -100, 100, -1]]
[[simPeer.regions]]
id = \"ne\"
rects = [[-1, 0, 100, 100]]}"
if [ -n "${PIN_CORES:-}" ] && ! [[ "$PIN_CORES" =~ ^[0-9]+(,[0-9]+)*$ ]]; then echo "PIN_CORES must look like 2,3,4" >&2; exit 2; fi
if [ "$STAGE1" = 1 ]; then
  OSG_STATS=1
  M="${MINUTES:-5}"
  STEPS=(
    "s1_base_spread30|capacity|30|--cellkeys spread20 --layout spread --bots 30 --minutes $M|base"
    "s1_ring_spread30|capacity|30|--cellkeys spread20 --layout spread --bots 30 --minutes $M|ring"
    "s1_regions2_spread30|capacity|30|--cellkeys spread20 --layout spread --bots 30 --minutes $M|regions2"
    "s1_regions4_spread60|capacity|60|--cellkeys spread20 --layout spread --bots 60 --minutes $M|regions4ring"
    "s1_border|border|16|--cellkeys -2,-9;-1,-9 --layout spread --bots 16 --minutes $M|regions2"
    "s1_phased100|capacity|100|--cellkeys spread20 --layout spread --bots 100 --minutes ${MINUTES:-10}|phased"
  )
fi
if [ "$STAGE2" = 1 ]; then
  OSG_STATS=1
  M="${MINUTES:-5}"
  STEPS=(
    "s2_cluster4_spread60|capacity|60|--cellkeys spread20 --layout spread --bots 60 --minutes $M|cluster4"
    "s2_cluster4_kill30|capacity|30|--cellkeys spread20 --layout spread --bots 30 --minutes $M|cluster4kill"
  )
fi
# OT3-501: the [simPeer.cluster] table a Stage-2 step adds (after the [simPeer] keys, like the regions).
STAGE2_CLUSTER="[simPeer.cluster]
enabled = true
peers = 4
spares = 1
rebalanceSec = 15
moveCooldownSec = 60"
# OT3-308: --cluster N[:S] puts the profile's own steps on N cluster slots (the launch candidate).
if [ -n "$CLUSTER" ]; then
  CL_PEERS="${CLUSTER%%:*}"; CL_SPARES=0; [[ "$CLUSTER" == *:* ]] && CL_SPARES="${CLUSTER#*:}"
  [ "$CL_PEERS" -ge 2 ] || { echo "--cluster needs at least 2 peers" >&2; exit 2; }
  CLUSTER_TOML="[simPeer.cluster]
enabled = true
peers = $CL_PEERS
spares = $CL_SPARES
rebalanceSec = 60
imbalance = 2
moveCooldownSec = 300"
  for k in "${!STEPS[@]}"; do
    IFS='|' read -r n1 k1 b1 a1 p1 <<<"${STEPS[$k]}"
    [ -z "${p1:-}" ] && [ "$k1" = capacity ] && STEPS[$k]="$n1|$k1|$b1|$a1|clusterN"
  done
fi
if [ -n "$ONLY" ]; then
  KEEP=()
  for s1 in "${STEPS[@]}"; do [[ ",$ONLY," == *",${s1%%|*},"* ]] && KEEP+=("$s1"); done
  [ "${#KEEP[@]}" -gt 0 ] || { echo "--only $ONLY matches no step of the plan" >&2; exit 2; }
  STEPS=("${KEEP[@]}")
fi
META=(--profile "$PROFILE")
[ -n "$GATES_SPEC" ] && META+=(--gates "$GATES_SPEC")
[ -n "$BASE_CONFIG" ] && META+=(--base "$BASE_CONFIG")
say "profile $PROFILE; config: ${BASE_CONFIG:-defaults (no playtest config)}"
PROFILE_JSON="$(profiles meta "${META[@]}")" || exit 2 # prints the thresholds line itself
if [ -n "$CPUS$CPUSET" ]; then
  say "server container CPU budget: ${CPUS:+--cpus $CPUS }${CPUSET:+--cpuset-cpus $CPUSET}; bots on ${BOT_CPUS:-any CPU (no cpuset: the budget is a CFS quota only)}"
fi
# The [simPeer] / [phases] keys a Stage-1 step adds (OT3-500) to the step config $2 (a file, or
# '-' for stdin -> stdout). Keys go under an existing [simPeer] / [phases] header (TOML refuses a
# second one), else under a new one; [[simPeer.regions]] go last.
step_sim_keys() { # $1 stage-1 config name -> key lines
  [ "${OSG_STATS:-0}" = 1 ] && echo 'osgStatsFile = "/data/peer-osgstats.txt"'
  [ -n "${PIN_CORES:-}" ] && echo "cpuCores = [${PIN_CORES//,/, }]"
  case "$1" in ring|regions4ring) echo 'ringMargin = 7168' ;; esac
  return 0
}
step_regions() { case "$1" in regions2) printf '%s\n' "$STAGE1_REGIONS2" ;; regions4ring) printf '%s\n' "$STAGE1_REGIONS4" ;; cluster4|cluster4kill) printf '%s\n' "$STAGE2_CLUSTER" ;; clusterN) printf '%s\n' "$CLUSTER_TOML" ;; esac; return 0; }
add_under() { # $1 table name, $2 key lines; stdin TOML -> stdout
  local tbl="$1" keys="$2" body; body="$(cat)"
  [ -z "$keys" ] && { printf '%s\n' "$body"; return 0; }
  if grep -qx "\[$tbl\]" <<<"$body"; then
    awk -v t="[$tbl]" -v k="$keys" '{ print } $0 == t { print k }' <<<"$body"
  else printf '%s\n[%s]\n%s\n' "$body" "$tbl" "$keys"; fi
}
stage1_config() { # $1 stage-1 config name; stdin TOML -> stdout
  local prof="$1" ph=''
  [ "$prof" = phased ] && ph='soakVariantsPerCell = 2'
  add_under simPeer "$(step_sim_keys "$prof")" | add_under phases "$ph"
  step_regions "$prof"
}
region_count() { grep -c '^\[\[simPeer.regions\]\]' <<<"$1" || true; }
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
  { echo "image=$IMAGE"; echo "load=$LOAD"; echo "availGb=$AVAIL_GB"; echo "start=$(date -u +%FT%TZ)"; echo "steps=${#STEPS[@]}"
    echo "cpus=$CPUS"; echo "cpuset=$CPUSET"; echo "botCpus=$BOT_CPUS"; echo "mem=$SOAK_MEM"; echo "cluster=$CLUSTER"; } > "$OUT/preflight.txt"
fi

RUN_ID="$(date +%s)-$$"
NETEM_OK=1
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

# $3 (OT3-501): how many peers must be up before the bots attach (omwmp_peer_up ... 1), default 1.
# A cluster step waits for EVERY slot: peers cold-start one at a time (~11 s each), a cluster is
# assigned to a slot that is live when it is first asked about, and the rebalance moves one cluster
# per rebalanceSec. Bots attached at the first peer all landed on c0 and the step measured one
# overloaded engine beside idle ones, not the cluster.
wait_ready() { # $1 container $2 token [$3 peers]: peer(s) up (sim.state -> up), content pinned, world simulated
  local c="$1" tok="$2" want="${3:-1}" t=0 m up
  while [ "$t" -lt "$READY_TIMEOUT" ]; do
    [ "$(docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null)" = true ] || { say "container $c exited during start"; return 1; }
    local logs; logs="$(docker logs "$c" 2>&1)"
    m="$(curl -fsS -H "Authorization: Bearer $tok" "http://127.0.0.1:$PORT/metrics" 2>/dev/null || true)"
    up="$(grep -c '^omwmp_peer_up{[^}]*} 1$' <<<"$m" || true)"
    if grep '"event":"sim.state"' <<<"$logs" | grep -q '"to":"up"' && grep -q '"event":"content.authoritative"' <<<"$logs" \
      && grep -q '^omwmp_world_simulated 1' <<<"$m" && { [ "$want" -le 1 ] || [ "${up:-0}" -ge "$want" ]; }; then
      say "peer ready after ${t}s${want:+ ($want peer(s) wanted, ${up:-0} up)}"; return 0
    fi
    sleep 5; t=$((t + 5))
  done
  say "peer not ready after ${READY_TIMEOUT}s (${up:-0} of $want peer(s) up)"; return 1
}

ISO_TABLES_DIR=''
i=0
for s in "${STEPS[@]}"; do
  i=$((i + 1))
  IFS='|' read -r NAME KIND BOTS ARGS SPROF <<<"$s"
  NETEM_OK=1
  SPROF="${SPROF:-}" # OT3-500: the Stage-1 config of this step (empty = the profile's own)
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
  CFGARGS=(--token "$TOKEN" --profile "$PROFILE") # OT3-699: the profile's own keys (scale100: maxPlayers, valve)
  [ -n "$BASE_CONFIG" ] && CFGARGS+=(--base "$BASE_CONFIG")
  # Stage 1 writes osgStatsFile itself, beside its other [simPeer] keys.
  [ "${OSG_STATS:-0}" = 1 ] && [ -z "$SPROF" ] && CFGARGS+=(--osg-stats)
  # OT3-656: FAR_ACTOR_TICK=0 runs the step with the peer's distance-tiered actors off (the A side
  # of the A/B); unset = the config's own value (default 4).
  [ -n "${FAR_ACTOR_TICK:-}" ] && CFGARGS+=(--far-actor-tick "$FAR_ACTOR_TICK")
  # OT3-698: FAR_AI=1 is the B side of the far-AI A/B (same image, same farActorTick).
  [ -n "${FAR_AI:-}" ] && CFGARGS+=(--far-ai "$FAR_AI")
  [ -n "${SCRIPT_CLASSES:-}" ] && CFGARGS+=(--script-classes "$SCRIPT_CLASSES")
  REGIONS=1
  if [ -n "$SPROF" ]; then
    REGIONS="$(region_count "$(step_regions "$SPROF")")"; [ "$REGIONS" -ge 1 ] 2>/dev/null || REGIONS=1
    case "$SPROF" in cluster4*) REGIONS=4 ;; clusterN) REGIONS="$CL_PEERS" ;; esac # OT3-501: one peer per cluster slot
  fi
  if [ "$DRY" = 1 ]; then
    echo "+ write $CFG:${SPROF:+ (stage 1: $SPROF, $REGIONS region(s))}"
    profiles config "${CFGARGS[@]}" 2>&1 >/dev/null | sed 's/^/    /' || { say "the step config could not be made"; exit 2; }
    if [ -n "$SPROF" ]; then { step_sim_keys "$SPROF"; step_regions "$SPROF"; if [ "$SPROF" = phased ]; then echo '[phases] soakVariantsPerCell = 2'; fi; } | sed 's/^/+   /'; fi
  else
    profiles config "${CFGARGS[@]}" > "$CFG" 2> "$DIR/config.kept.txt" || { cat "$DIR/config.kept.txt" >&2; say "the step config could not be made"; exit 2; }
    if [ -n "$SPROF" ]; then stage1_config "$SPROF" < "$CFG" > "$CFG.s1" && mv "$CFG.s1" "$CFG"; fi
    sed "s/^token = .*/token = \"<redacted>\"/" "$CFG" > "$DIR/config.toml"
    say "$NAME: $(grep '^script classes: ' "$DIR/config.kept.txt")"
  fi

  PT=()
  if [ -n "${PHASE_TABLES:-}" ]; then PT=(-v "$PHASE_TABLES:/phase-tables:ro" -e OMW_PHASE_TABLES=/phase-tables); fi
  CUR_V="$V"; run docker volume create "$V" >/dev/null
  # The world server alone (dist/server.mjs, no gateway): the bots attach to its port and scrape
  # its /metrics directly. Passed as an explicit command, which the entrypoint runs verbatim after
  # its ownership repair and privilege drop; the image's own start is the gateway only (OT3-299).
  # No heap flag: OMW_HEAP_MB is the GATEWAY's. The gateway starts a world without one (gateway/worlds.ts), so live a world
  # has Node's own limit (about 2 GB in a 6 GB container), and a soak at 512 MB could die where the live world would not.
  CUR_C="$C"; run docker create --name "$C" --memory "$SOAK_MEM" --memory-swap "$SOAK_MEM" "${CPUARGS[@]}" \
    "${ENVARGS[@]}" -p "127.0.0.1:$PORT:8080" \
    -v "$V:/data" -v "$MWDATA_DIR:/data/gamedata:ro" "${PT[@]}" "$IMAGE" \
    node dist/server.mjs --data /data --port 8080 >/dev/null
  run docker cp "$CFG" "$C:/data/config.toml"
  run docker start "$C" >/dev/null
  WANT_UP=1; case "$SPROF" in cluster4*|clusterN) WANT_UP="$REGIONS" ;; esac # OT3-501: every cluster slot, before a bot attaches
  if [ "$DRY" = 1 ]; then echo "+ wait <= ${READY_TIMEOUT}s: log sim.state -> up, content.authoritative, omwmp_world_simulated 1$([ "$WANT_UP" -gt 1 ] && echo ", omwmp_peer_up 1 on all $WANT_UP cluster slots")"
  else wait_ready "$C" "$TOKEN" "$WANT_UP" || { docker logs "$C" > "$DIR/server.log" 2>&1 || true; echo '{"step":"'"$NAME"'","kind":"'"$KIND"'","bots":'"$BOTS"',"exitCode":-1,"startedAt":"","endedAt":""}' > "$DIR/meta.json"; teardown; continue; }; fi

  # On, but the image or PHASE_TABLES has no class table: every engine then runs every script, and the step would measure OFF.
  if [ "$DRY" = 0 ] && grep -q '^script classes: ON' "$DIR/config.kept.txt"; then
    CT="$(docker logs "$C" 2>&1 | grep '"event":"content_table.script_classes"' | tail -1 || true)"
    if [[ "$CT" == *'"client":'* ]]; then say "$NAME: class table: $(grep -oE '"(world|client|both)":[0-9]+' <<<"$CT" | paste -sd' ')"
    else say "REFUSING $NAME: script classes are ON but the server loaded no class table (set PHASE_TABLES)"; teardown; exit 3; fi
  fi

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
  # OT3-704: a bot still queued by the valve is judged by the verdict, not failed by soak.ts.
  if [ "$EXPECT_QUEUE" = 1 ]; then
    if [[ " $ARGS " == *" --admit-retry "* ]]; then EXTRA+=(--queue-ok)
    else say "--expect-queue: step $NAME does not queue (no --admit-retry), judged as usual"; fi
  fi

  [ "$DRY" = 1 ] || scrape "$TOKEN" "$DIR/metrics.before.txt"
  # OT3-444: the database probe, before and after (node:sqlite read-only, inside the container).
  probe() { # $1 output file
    if [ "$DRY" = 1 ]; then echo "+ docker exec $C node /tmp/db-probe.mjs /data > $1"; return 0; fi
    docker cp "$HERE/db-probe.mjs" "$C:/tmp/db-probe.mjs" >/dev/null 2>&1 \
      && docker exec "$C" node /tmp/db-probe.mjs /data > "$1" 2>/dev/null || { say "db probe failed -> $1"; : > "$1"; }
  }
  probe "$DIR/db.before.json"
  if [ -n "$NETEM" ]; then
    if [ "$DRY" = 1 ]; then echo "+ docker run --rm --cap-add NET_ADMIN --net container:$C $NETEM_IMAGE tc qdisc add dev eth0 root netem $NETEM"
    elif docker run --rm --cap-add NET_ADMIN --net "container:$C" "$NETEM_IMAGE" tc qdisc add dev eth0 root netem $NETEM >"$DIR/netem.txt" 2>&1; then
      say "link shaped: netem $NETEM"
    else say "WARNING: tc netem could not be applied (see $DIR/netem.txt): this step runs UNSHAPED. Use SOAK_ENV=\"OMWMP_NET_DELAY_MS=150 OMWMP_NET_STALL=200/3.3\" instead"; NETEM_OK=0; fi
  fi
  STARTED="$(date -u +%FT%T.%3NZ)"
  # shellcheck disable=SC2086 # ARGS is a word list by construction (no spaces inside a value)
  SOAK=("${TASKSET[@]}" npx tsx bots/soak.ts --attach "$PORT" --metrics-token "$TOKEN" --container "$C" --content "$CONTENT"
        --prefix "${NAME}_${RUN_ID//-/_}_" --json "$DIR/rows.jsonl" $ARGS "${EXTRA[@]}")
  # OT3-501 failover step: kill -9 the second peer process (not Node) part-way through.
  KILLER=''
  if [ "$SPROF" = cluster4kill ]; then
    KILL_CMD='for d in /proc/[0-9]*; do tr "\0" " " < "$d/cmdline" 2>/dev/null | grep -q -- "--skip-menu" && echo "${d#/proc/}"; done | sort -n | sed -n 2p'
    if [ "$DRY" = 1 ]; then echo "+ after ${KILL_AFTER:-150}s: docker exec $C kill -9 <second peer pid> -> kill.txt"
    else
      ( sleep "${KILL_AFTER:-150}"; P="$(docker exec "$C" sh -c "$KILL_CMD" 2>/dev/null || true)"
        if [ -n "$P" ]; then docker exec "$C" kill -9 "$P" && echo "$(date -u +%FT%T.%3NZ) killed peer pid $P" > "$DIR/kill.txt"
        else echo "no second peer process found" > "$DIR/kill.txt"; fi ) &
      KILLER=$!
    fi
  fi
  if [ "$DRY" = 1 ]; then printf '+ (cd %q &&' "$SERVER"; printf ' %q' "${SOAK[@]}"; printf ') > %q 2>&1\n' "$DIR/soak.out"; RC=0
  else
    set +e; (cd "$SERVER" && "${SOAK[@]}") > "$DIR/soak.out" 2>&1; RC=$?; set -e
    tail -n 25 "$DIR/soak.out"
  fi
  if [ -n "$KILLER" ]; then kill "$KILLER" 2>/dev/null || true; wait "$KILLER" 2>/dev/null || true; fi
  ENDED="$(date -u +%FT%T.%3NZ)"
  if [ "$DRY" = 0 ]; then
    scrape "$TOKEN" "$DIR/metrics.after.txt"
    probe "$DIR/db.after.json"
    docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}' "$C" > "$DIR/docker-stats.txt" 2>&1 || true
    # One file per peer with regions (simpeer.ts suffixes the region key): copy every one.
    if [ "${OSG_STATS:-0}" = 1 ]; then
      for f in $(docker exec "$C" sh -c 'ls /data/peer-osgstats*.txt 2>/dev/null' 2>/dev/null || true); do
        docker cp "$C:$f" "$DIR/" 2>/dev/null || true
      done
    fi
    docker logs "$C" > "$DIR/server.log" 2>&1 || true
    printf '{"step":"%s","kind":"%s","bots":%s,"regions":%s,"exitCode":%s,"startedAt":"%s","endedAt":"%s","netem":"%s","netemApplied":%s,"env":"%s","cpus":"%s","cpuset":"%s","cluster":"%s","expectQueue":%s}\n' \
      "$NAME" "$KIND" "$BOTS" "$REGIONS" "$RC" "$STARTED" "$ENDED" "${NETEM:+$NETEM}" "$NETEM_OK" "${SOAK_ENV:-}" "$CPUS" "$CPUSET" "$CLUSTER" \
      "$([[ "$EXPECT_QUEUE" = 1 && " $ARGS " == *" --admit-retry "* ]] && echo 1 || echo 0)" > "$DIR/meta.json"
  else
    echo "+ scrape /metrics -> metrics.after.txt; docker logs -> server.log; write meta.json"
  fi
  if [ "$DRY" = 1 ]; then run docker rm -f "$C" >/dev/null; run docker volume rm -f "$V" >/dev/null; CUR_C='' CUR_V='' TMPD=''
  else teardown; fi
done

if [ "$DRY" = 1 ]; then
  printf '+ (cd %q && npx tsx bots/soak-verdict.ts %q)\n' "$SERVER" "$OUT"
  printf '+ (cd %q && npx tsx bots/measure.ts census %q)   # informational: census.json\n' "$SERVER" "$OUT"
  [ "$PROFILE" = growth ] && printf '+ (cd %q && npx tsx bots/measure.ts growth %q)   # gates: growth.json\n' "$SERVER" "$OUT"
  exit 0
fi
set +e
(cd "$SERVER" && npx tsx bots/soak-verdict.ts "$OUT") | tee "$OUT/verdict.txt"
RC="${PIPESTATUS[0]}"
# OT3-440: the effect census of the run (informational: its unexpected-effect and capped-player
# figures are already gated by the verdict where they matter). OT3-444: the growth profile is
# judged by the database growth too.
(cd "$SERVER" && npx tsx bots/measure.ts census "$OUT") | tee "$OUT/census.txt" || true
if [ "$PROFILE" = growth ]; then
  (cd "$SERVER" && npx tsx bots/measure.ts growth "$OUT") | tee "$OUT/growth.txt"
  [ "${PIPESTATUS[0]}" = 0 ] || RC=1
fi
set -e
exit "$RC"
