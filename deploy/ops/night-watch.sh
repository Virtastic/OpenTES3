#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
#
# The three numbers of docs/RELEASE-2026-12-25.md 5.7, once a minute, each with the value at which to act. From the laptop:
#
#   ssh ovh-vps 'bash -s' < deploy/ops/night-watch.sh          Ctrl-C ends it
#
# It only reads: `docker logs` and `df`. It prints numbers, never a line of the log: no names, no addresses.
#   speed         the slowest simulator; 1.00 is full speed. From the world.minute line (finding 1817); "?" = no such line in
#                 the last three minutes: a version before the release, or a server that has stopped writing.
#   failed saves  in the last hour.
#   simulator     a line of its own: its crashes and failed starts since the last look (the first look: in the last hour), with the
#                 time (UTC), and for a crash "streak" and "backoffMs", the wait before the next start. Nothing else of those lines:
#                 their other fields hold what the simulator last wrote. "since" can be older than the container, whose log is all it knows.
#   at the valve  who comes back to a lonely place while the simulator has enough areas, and the longest wait (finding 2152).
#   limits        which limit has bitten since the last look, and how often: docs/PLAYTEST-OPS.md, "When a limit bites".
#   backup        minutes since the last good one; it is a reason to act (over 120) only where the hourly backup is installed.
set -uo pipefail
CONTAINER=${CONTAINER:-opentes3-mp} DISK=${DISK:-/} DATA=${DATA:-/opt/opentes3-mp/data} CRON=${CRON:-/etc/cron.d/opentes3-backup} EVERY=${EVERY:-60} RUNS=${RUNS:-0}
FAILED='"event":"(players\.(flush_failed|batch_with_failed|doc_unsavable|sweep_failed)|accounts\.flush_failed|persist\.intent_failed|world\.((cell|global)_flush|cells_together|kill_write)_failed|cells\.sweep_failed|records\.flush_failed|sqlite\.corrupt)"'
# From the start of the line: a chat or an error text that quotes such a line has its quotes escaped, and is no line.
SIM='^\{"ts":"[^"]*","level":"[a-z]+","event":"simpeer\.(crashed|crash_loop|disabled|start_timeout|spawn_failed)"(,"key":"[^"]*","streak":[0-9]+(,"backoffMs":[0-9]+)?)?'
LIMITS='"event":"(phase\.(capped|fork_capped|escort_capped|variant_refused|facts_full)|world\.(cell_map_full|cell_full|takes_full|tombstones_full|cell_state_trimmed|cell_vars_trimmed|container_full)|object\.(place_rate|actor_spawn_refused)|quest\.(char_member_vars_full|script_vars_full)|records\.dropped|conn\.(byte_budget_exceeded|ip_cap_refused|cell_load_flood)|auth\.invite_locked)"|"event":"conn\.disconnect"[^{}]*"code":"(RATE|BACKLOG)"'
KEEP=$(( (3600 + EVERY - 1) / (EVERY > 0 ? EVERY : 1) ))   # looks that make an hour
export LC_ALL=C

from=$(( $(date +%s) - 3600 )) fails=() low=0 silent=0 speed='?' players='?' waiting='?' loop='?' valve='' valvemin='' run=0
simsince=$(date -u -d "@$from" +%H:%M)
echo "act: speed under 0.90 for 5 minutes or under 0.70 at once; disk under 3 GB; failed saves over 0; the simulator dying again and again (see 5.7)"
while :; do
  now=$(date +%s) act=() look=() limits='' sims="" simline="simulator: not known"
  # One pass over what is new, and only what is counted is kept: an hour of a full world's log is hundreds of MB.
  if new=$(docker logs --since "$from" --until "$now" "$CONTAINER" 2>&1 | grep -aoE "$FAILED|$SIM|$LIMITS|\"event\":\"world\.minute\".*"; exit "${PIPESTATUS[0]}"); then
    fails+=("$(printf '%s\n' "$new" | grep -cE "$FAILED")")
    from=$now
    line=$(printf '%s\n' "$new" | grep '"world\.minute"' | tail -n 1)
    sims=$(printf '%s\n' "$new" | sed -nE 's/^\{"ts":"[^"]*T([0-9]{2}:[0-9]{2}:[0-9]{2})[^"]*","level":"[a-z]+","event":"simpeer\.([a-z_]+)"(,"key":"[^"]*","streak":([0-9]+)(,"backoffMs":([0-9]+))?)?$/\1 \2 \4 \6/p')
    simline="simulator: no crash since $simsince"
    # "3 phase.fork_capped, 1 RATE": the last word of each hit, counted
    limits=$(printf '%s\n' "$new" | grep -oE "$LIMITS" | grep -oE '"[A-Za-z_.]+"$' | tr -d '"' | sort | uniq -c | sort -rn | awk '{ printf "%s%s %s", n++ ? ", " : "", $1, $2 }')
    if [ -n "$line" ]; then
      silent=0
      num() { local v; v=$(printf '%s\n' "$line" | grep -oE "\"$1\":[0-9.]+"); echo "${v##*:}"; }
      speed=$(num simReal) players=$(num players) waiting=$(num waiting) loop=$(num loopP99Ms) valve=$(num atValve) valvemin=$(num valveMin)
    else
      silent=$((silent + 1))
      [ "$silent" -lt 3 ] || speed='?' players='?' waiting='?' loop='?' valve='' valvemin=''
    fi
  else
    act+=("docker does not answer for $CONTAINER: is it running?") speed='?' players='?' waiting='?' loop='?'
  fi
  [ "${#fails[@]}" -le "$KEEP" ] || fails=("${fails[@]:1}")
  failed=0; for n in "${fails[@]:-0}"; do failed=$((failed + n)); done
  free=$(df -Pm "$DISK" | awk 'NR == 2 { print $4 }')

  s=${speed:--}   # empty: nobody is in a place that has to be simulated
  below() { awk -v a="$1" -v b="$2" 'BEGIN { exit !(a ~ /^[0-9.]+$/ && a + 0 < b) }'; }
  if below "$s" 0.90; then low=$((low + 1)); else low=0; fi
  if below "$s" 0.70 || [ $((low * EVERY)) -ge 300 ]; then act+=("the world is slow: /live maxPlayers <heads now>")
  elif [ "$low" -gt 0 ]; then look+=("speed"); fi
  if [ "$free" -lt 3072 ]; then act+=("make room on the disk"); elif [ "$free" -lt 5120 ]; then look+=("disk"); fi
  [ "$failed" -eq 0 ] || act+=("saves fail: do NOT restart, read why")

  backup='?'
  if at=$(stat -c %Y "$DATA/backup-status.json" 2>/dev/null); then backup=$(( (now - at) / 60 )); fi
  if [ -e "$CRON" ] && { [ "$backup" = '?' ] || [ "$backup" -gt 120 ]; }; then act+=("the hourly backup does not run: see 1.1"); fi

  if [ -n "$sims" ]; then
    crashes=0 lines=0 said='' again=''
    while read -r at what streak wait; do
      lines=$((lines + 1)) said="$said; $at $what${streak:+ streak $streak}${wait:+ backoffMs $wait}" simsince=${at%:*}
      if [ "$what" = crashed ]; then crashes=$((crashes + 1)); [ "${wait:-0}" -lt 30000 ] || again=1; else again=1; fi
    done < <(printf '%s\n' "$sims")
    simline="simulator: $crashes crashed, $lines lines since the last look: ${said#; }"
    if [ -n "$again" ]; then act+=("the simulator does not stay up: call"); else look+=("simulator"); fi
  fi
  [ "${valvemin:-0}" -lt 15 ] || look+=("$valve wait before a quiet place, one for $valvemin min: /live")
  extra="${valve:+, $valve at the valve ($valvemin min)}${limits:+, limits: $limits}"

  end=ok
  [ "${#look[@]}" -eq 0 ] || end="look again: ${look[*]}"
  if [ "${#act[@]}" -gt 0 ]; then end="ACT:"; for a in "${act[@]}"; do end="$end $a;"; done; fi
  printf '%s  speed %-4s (0.90)  disk %5.1f GB free (3)  failed saves %s (0)  | %s players, %s waiting, loop %s ms, backup %s min ago%s | %s\n' \
    "$(date -u +%H:%M)" "$s" "$(awk -v m="$free" 'BEGIN { print m / 1024 }')" "$failed" "${players:-?}" "${waiting:-?}" "${loop:-?}" "$backup" "$extra" "$end"
  printf '       %s\n' "$simline"
  run=$((run + 1))
  [ "$run" != "$RUNS" ] || exit 0
  sleep "$EVERY"
done
