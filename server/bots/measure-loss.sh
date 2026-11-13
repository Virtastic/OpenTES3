#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
#
# OT3-444 / OT3-402: behaviour under packet loss, one command. Runs the `loss` soak profile (30 in
# one town, 30 spread, with the playtest config) once per link shape and writes <out>/loss.json:
#   baseline   clean link
#   rtt150     150 ms RTT
#   loss1/2/5  150 ms RTT and 1 / 2 / 5 % loss
# Each shape is its own run-playtest-soak.sh run (<out>/<shape>/, verdict.json inside). GO for TCP in the
# beta = the baseline, loss1 and loss2 runs PASS (the soak's own gates: every bot alive, no pose or
# actor loss beyond the backpressure budget, sim/real and frame p99 within budget under the link).
# loss5 is reported, not gated.
#
# The link is shaped with the server's own netdelay (OMWMP_NET_DELAY_MS / OMWMP_NET_STALL: a TCP loss
# is a retransmit stall of ~200 ms, one every 1/(15 p) s at the 15 Hz pose rate), which needs no root.
# LINK=netem uses tc netem instead (NETEM_IMAGE needs to be pullable): loss on egress, half the RTT.
#
#   MWDATA_DIR=<retail Data Files> bots/measure-loss.sh --image openmw-mp:tier2 --out <dir> [--minutes N] [--dry-run]
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IMAGE='' OUT='' MIN=() DRY=()
while [ $# -gt 0 ]; do
  case "$1" in
    --image) IMAGE="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --minutes) MIN=(--minutes "$2"); shift 2 ;;
    --dry-run) DRY=(--dry-run); shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
[ -n "$IMAGE" ] && [ -n "$OUT" ] || { echo "usage: measure-loss.sh --image openmw-mp:<tag> --out <dir> [--minutes N] [--dry-run]" >&2; exit 2; }
LINK="${LINK:-netdelay}"

shape() { # $1 name, $2 rtt ms, $3 loss percent -> the run's link arguments on stdout (one line)
  local rtt="$2" loss="$3" stall=''
  if [ "$LINK" = netem ]; then
    local spec=''
    [ "$rtt" -gt 0 ] && spec="delay $((rtt / 2))ms"
    [ "$loss" != 0 ] && spec="$spec loss ${loss}%"
    [ -n "$spec" ] && echo "--netem $spec"
    return 0
  fi
  [ "$loss" != 0 ] && stall="$(awk -v p="$loss" 'BEGIN{printf "OMWMP_NET_STALL=200/%.2f", 1/(15*p/100)}')"
  echo "ENV:$([ "$rtt" -gt 0 ] && echo "OMWMP_NET_DELAY_MS=$rtt") $stall"
}

declare -A RC
for s in "baseline 0 0" "rtt150 150 0" "loss1 150 1" "loss2 150 2" "loss5 150 5"; do
  read -r name rtt loss <<<"$s"
  link="$(shape "$name" "$rtt" "$loss")"
  echo "[measure-loss] === $name (rtt $rtt ms, loss $loss %): ${link:-clean link}"
  args=()
  envs=''
  case "$link" in ENV:*) envs="${link#ENV:}" ;; '') ;; *) read -r -a args <<<"$link" ;; esac
  set +e
  SOAK_ENV="$envs" "$HERE/run-playtest-soak.sh" --image "$IMAGE" --out "$OUT/$name" --profile loss --capacity "${MIN[@]}" "${DRY[@]}" "${args[@]}"
  RC[$name]=$?
  set -e
done
[ "${#DRY[@]}" -gt 0 ] && exit 0
{
  printf '{"measure":"loss","ticket":"OT3-444","link":"%s","runs":{' "$LINK"
  first=1
  for n in baseline rtt150 loss1 loss2 loss5; do
    [ "$first" = 1 ] || printf ','; first=0
    printf '"%s":{"exit":%s,"pass":%s}' "$n" "${RC[$n]}" "$([ "${RC[$n]}" = 0 ] && echo true || echo false)"
  done
  go=false
  [ "${RC[baseline]}" = 0 ] && [ "${RC[loss1]}" = 0 ] && [ "${RC[loss2]}" = 0 ] && go=true
  printf '},"goTcpForBeta":%s}\n' "$go"
} > "$OUT/loss.json"
cat "$OUT/loss.json"
if grep -q '"goTcpForBeta":true' "$OUT/loss.json"; then echo "MEASURE LOSS: PASS (go for TCP)"; else echo "MEASURE LOSS: FAIL (no-go: see <out>/<shape>/verdict.txt)"; exit 1; fi
