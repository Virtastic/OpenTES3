#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
#
# Restore drill: proves the documented backup procedure (README.md "Backups") actually
# round-trips. Configuring a backup and KNOWING it restores are two different exercises —
# this is the second one, and it is the only evidence that the cron in README.md is worth
# anything.
#
# THE LAYOUT IS PRODUCTION'S (OT3-657): the gateway layout, shared stores (accounts.db,
# players.db, config.toml, logs/, ...) at the root of the data dir and the one world's own
# data under worlds/<id>/ (world/world.db, admin_audit.db, schedule.db). The world is booted
# the way the gateway boots it: --data <root>/worlds/<id> --shared <root>, OMW_WORLD_ID=<id>
# (characters are keyed by the world id).
#
# WHY testhost.ts AND NOT main.ts. A checkout has no game data and no headless openmw, so
# main.ts comes up in setup mode and /healthz answers 503 by design: the drill could never
# pass. Game data is never in a backup anyway. src/testhost.ts is the code-only seam the
# harnesses use (requireGameData:false): the same startServer, the same stores and
# migrations, no sim peer. That is what a restore drill tests: that the archive's databases
# open, migrate and serve the state that was backed up. A boot WITH the sim peer is the peer
# image's job (docs/PLAYTEST-OPS.md "Backups and restore").
#
# What it does, end to end:
#   1. boots a world on an ephemeral port with a scratch data dir (gateway layout)
#   2. drives a real omw-mp/1 client to create an account + a known character/world state
#   3. SIGUSR1 (flush), then tools/backup-sqlite.mjs EXACTLY as the documented hourly cron does
#   4. deletes the data dir completely
#   5. restores with tools/restore-sqlite.mjs --apply (integrity check of every database,
#      exactly as an operator restores), boots again, and ASSERTS the state came back:
#      the account logs in, and the character doc (appearance + cell + coords) is intact
#   6. OT3-1719: every item is conserved across players.db and world.db (tools/item-census.mjs)
#
# OT3-66 --from <archive>: drill a REAL backup instead (fetch last hour's archive from off-box
# storage first, with the same tool that shipped it). Steps 1-4 are skipped; the archive is
# restored into a scratch dir with tools/restore-sqlite.mjs (a corrupt or foreign archive is
# refused there), every world in it is booted on its own data (worlds/<id>; an archive from
# the old single-world layout, world/world.db at the root, boots that), and the seeded
# character is checked when the archive carries the drill canary account (seed it once on
# that server).
#
# Exit 0 = the backup procedure works. Any nonzero exit means it does not — this is
# designed to be a CI gate, so it never prints "probably fine".
#
# Usage: server/scripts/restore-drill.sh [--keep] [--from <sqlite-*.tar.gz>]

set -euo pipefail

cd "$(dirname "$0")/.."   # server/

KEEP=0
FROM=""
while (( $# )); do
  case "$1" in
    --keep) KEEP=1 ;;
    --from) FROM="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"; shift ;;
  esac
  shift
done

WORK="$(mktemp -d "${TMPDIR:-/tmp}/openmw-mp-drill.XXXXXX")"
# tsx opens an IPC socket at $TMPDIR/tsx-<uid>/<pid>.pipe, and a unix socket path is at most 107
# bytes: under a long TMPDIR (an agent scratchpad, 2026-11-17) every `npx tsx` here died with
# "listen EINVAL" and the drill failed at boot. The drill's own scratch ($WORK) stays where
# TMPDIR says; the processes it starts get a short one.
T="${TMPDIR:-}"; if (( ${#T} > 70 )); then export TMPDIR=/tmp; fi
DATA="$WORK/data"          # the shared dir: production's /data
WORLD_ID="vvardenfell"     # the one world (gateway/worlds.ts WORLD_ID)
BACKUPS="$WORK/backups"
LOG1="$WORK/server-1.log"
LOG2="$WORK/server-2.log"
PORT=""
PID=""

step() { printf '\n=== %s\n' "$*"; }
fail() { printf 'restore-drill FAIL: %s\n' "$*" >&2; exit 1; }

# OT3-727: THE SERVER IS A PROCESS GROUP, AND IT IS KILLED AS ONE. `npx tsx src/testhost.ts` is
# three processes (npx, the tsx cli, the node that runs the server), and $! is npx's pid: killing
# that pid alone let npx exit while tsx and the server lived on, so every drill (a pass too) left
# its servers running for hours (16 of them, 2.8 GB, on 2026-11-17). boot() starts the server as
# the leader of its own group (setsid), and everything here signals the group (-$PID).
group_alive() { [[ -n "$PID" ]] && kill -0 -- "-$PID" 2>/dev/null; }
kill_group() { # kill_group <signal>
  [[ -n "$PID" ]] && kill "-$1" -- "-$PID" 2>/dev/null || true
}

cleanup() {
  local rc=$?
  trap - EXIT INT TERM HUP
  if group_alive; then
    kill_group TERM
    for _ in $(seq 1 25); do group_alive || break; sleep 0.2; done
    kill_group KILL
  fi
  wait "$PID" 2>/dev/null || true
  if (( KEEP )); then
    printf '\n(scratch kept: %s)\n' "$WORK"
  else
    rm -rf "$WORK"
  fi
  exit $rc
}
trap cleanup EXIT
# A signal (spawnSync's timeout, a Ctrl-C, the capped.sh scope being stopped) ends the drill
# through the same cleanup: bash runs no EXIT trap when a signal kills it outright.
trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP

# Ephemeral port: ask the kernel for a free one rather than guessing, so concurrent drills
# (and a busy CI box) cannot collide.
free_port() {
  node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'
}

boot() { # boot <logfile> <world id, or "" for the single-world layout>
  PORT="$(free_port)"
  if [[ -n "$2" ]]; then
    OMW_WORLD_ID="$2" setsid npx tsx src/testhost.ts --data "$DATA/worlds/$2" --shared "$DATA" --port "$PORT" >"$1" 2>&1 &
  else
    setsid npx tsx src/testhost.ts --data "$DATA" --port "$PORT" >"$1" 2>&1 &
  fi
  PID=$!
  # setsid did not fork (a background job of a non-interactive shell is not a group leader), so
  # $! leads the server's own group. Anything else and the group kill below would miss it.
  [[ "$(ps -o pgid= -p "$PID" 2>/dev/null | tr -d ' ')" == "$PID" ]] || { kill "$PID" 2>/dev/null; fail "the server is not the leader of its own process group (setsid)"; }
  for _ in $(seq 1 150); do
    if ! kill -0 "$PID" 2>/dev/null; then
      cat "$1" >&2
      fail "server exited during boot"
    fi
    # /healthz answers as soon as the server listens, but server.start (the line check_opened
    # reads: dataDir, sharedDir) is logged after the rest of startServer's setup. On a loaded box
    # that gap ran past the check and failed the drill with a healthy server (2026-12-04, full
    # suite): up means both.
    if curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1 && grep -q '"event":"server.start"' "$1"; then
      printf 'server up on port %s (pid %s, world %s)\n' "$PORT" "$PID" "${2:-<single layout>}"
      return 0
    fi
    sleep 0.2
  done
  cat "$1" >&2
  fail "server did not answer /healthz and log server.start within 30s"
}

stop() {
  [[ -z "$PID" ]] && return 0
  kill_group TERM
  # SIGTERM broadcasts SessionDisconnect SHUTDOWN and flushes; give it the same grace the
  # production compose does (stop_grace_period: 45s). Done when the whole group is gone, not
  # just npx (OT3-727).
  for _ in $(seq 1 225); do
    group_alive || { wait "$PID" 2>/dev/null || true; PID=""; return 0; }
    sleep 0.2
  done
  fail "server did not exit within 45s of SIGTERM"
}

# Restore <archive> into $DATA the way an operator does (docs/OPS-RECOVERY.md): the tool
# integrity-checks every database and refuses a corrupt or foreign archive before it moves
# anything.
restore() { # restore <archive>
  mkdir -p "$DATA"
  node tools/restore-sqlite.mjs --archive "$1" --data "$DATA" --apply || fail "tools/restore-sqlite.mjs refused $1"
}

# The worlds a restored data dir holds: every worlds/<id>/ with a world database.
worlds_in() {
  local d
  for d in "$DATA"/worlds/*/; do
    [[ -f "$d/world/world.db" ]] && basename "$d"
  done
  return 0
}

# A world must have opened ITS data, not a fresh one: the boot line names both dirs, and the
# root of a gateway-layout dir must not have grown a world/world.db of its own.
check_opened() { # check_opened <logfile> <world id>
  grep -q "\"dataDir\":\"$DATA/worlds/$2\"" "$1" || { tail -40 "$1" >&2; fail "world $2 did not boot on $DATA/worlds/$2"; }
  grep -q "\"sharedDir\":\"$DATA\"" "$1" || { tail -40 "$1" >&2; fail "world $2 did not read the shared stores at $DATA"; }
  [[ ! -e "$DATA/world/world.db" ]] || fail "a world/world.db appeared at the root of a gateway-layout dir: something booted the single-world layout"
}

mkdir -p "$DATA" "$BACKUPS"

# Is the drill account in this data dir's accounts.db? Accounts are keyed by the lowercased
# account name. (OT3-657: this used to read the usernames table, which since onboarding holds
# the public handles a player picks, not account names, so a restored canary was never seen.)
has_canary() {
  node -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1]+"/accounts.db",{readOnly:true});process.exit(d.prepare("SELECT 1 FROM accounts WHERE key=?").get(process.argv[2])?0:1)' "$1" restoredrill 2>/dev/null
}

if [[ -n "$FROM" ]]; then
  step "restore $FROM into a scratch data dir and boot every world in it"
  [[ -s "$FROM" ]] || fail "no such archive: $FROM"
  restore "$FROM"
  mapfile -t WORLDS < <(worlds_in)
  if (( ${#WORLDS[@]} == 0 )); then
    # The single-world layout (before the gateway): world/world.db at the root.
    [[ -f "$DATA/world/world.db" ]] || fail "the archive holds no world database (worlds/<id>/world/world.db, or world/world.db)"
    printf 'single-world layout (world/world.db at the root)\n'
    boot "$LOG2" ""
    if has_canary "$DATA"; then
      npx tsx scripts/drill-bot.ts verify "$PORT" || fail "restored server does not have the canary character"
    else
      printf 'no drill canary in this archive: boot-only check\n'
    fi
    stop
  else
    printf 'gateway layout: shared stores at the root, world(s): %s\n' "${WORLDS[*]}"
    for w in "${WORLDS[@]}"; do
      boot "$LOG2" "$w"
      check_opened "$LOG2" "$w"
      if has_canary "$DATA"; then
        npx tsx scripts/drill-bot.ts verify "$PORT" || fail "restored world $w does not have the canary character"
      else
        printf 'no drill canary in this archive: boot-only check of world %s\n' "$w"
      fi
      stop
    done
  fi
  printf '\nrestore-drill PASS: %s restores and boots\n' "$FROM"
  exit 0
fi

# ---------------------------------------------------------------- 1. seed
step "1/6 boot a world on a scratch data dir (gateway layout: $DATA + worlds/$WORLD_ID)"
mkdir -p "$DATA/worlds/$WORLD_ID"
boot "$LOG1" "$WORLD_ID"
check_opened "$LOG1" "$WORLD_ID"

# OT3-727: a test seam: fail with the first server up, so the test can see the cleanup path.
[[ "${OMW_DRILL_FAIL_AFTER_BOOT:-}" == 1 ]] && fail "OMW_DRILL_FAIL_AFTER_BOOT set: failing with the server up"

step "2/6 create known state (account + character + cell + chat line)"
npx tsx scripts/drill-bot.ts seed "$PORT" || fail "seeding failed"

# ---------------------------------------------------------------- 2. back up
step "3/6 flush (SIGUSR1) + back up exactly as the documented cron does"
kill -USR1 "$PID"
sleep 2   # same 2s the cron allows the flush; if that is too short, the drill must fail
node tools/backup-sqlite.mjs --data "$DATA" --out "$BACKUPS" || fail "backup-sqlite failed"
TARBALL="$(ls -t "$BACKUPS"/sqlite-*.tar.gz | head -1)"
[[ -s "$TARBALL" ]] || fail "backup archive is empty"

step "4/6 stop the server and DESTROY the data dir"
stop
# OT3-1719 (finding 256): how many of each item the data holds, across players.db and world.db,
# before the wipe; the restored data must hold exactly as many (tools/item-census.mjs).
CENSUS="$WORK/census-before.json"
node tools/item-census.mjs --data "$DATA" > "$CENSUS" || fail "item census of the live data failed"
rm -rf "$DATA"
[[ -e "$DATA" ]] && fail "data dir still exists after wipe"
printf 'data dir wiped: %s\n' "$DATA"

# ---------------------------------------------------------------- 3. restore
step "5/6 restore from the tarball (tools/restore-sqlite.mjs --apply) and boot again"
restore "$TARBALL"
[[ -f "$DATA/worlds/$WORLD_ID/world/world.db" ]] || fail "the archive did not bring back worlds/$WORLD_ID/world/world.db"
has_canary "$DATA" || fail "restored accounts.db has no drill account"
boot "$LOG2" "$WORLD_ID"
check_opened "$LOG2" "$WORLD_ID"

step "6/6 ASSERT the known state came back"
npx tsx scripts/drill-bot.ts verify "$PORT" || fail "restored server does not have the seeded state"

# The A4 moderation trail is part of the backup too: a restore that loses the chat log
# loses the evidence an operator restored the server to look at.
# The chat log is the chat_lines table of the shared moderation.db (it was logs/chat-*.jsonl).
[[ -f "$DATA/moderation.db" ]] || fail "moderation.db (the chat log) missing after restore"
node -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1],{readOnly:true});process.exit(d.prepare("SELECT 1 FROM chat_lines WHERE text=?").get(process.argv[2])?0:1)' \
  "$DATA/moderation.db" 'restore-drill marker line' || fail "chat log survived but the seeded line did not"
printf 'chat log restored with the seeded line\n'

stop
# OT3-1719: after the restore, the boot (intent/redo replay) and the flush on exit, every item is
# where it was: none lost, none duplicated between the databases.
node tools/item-census.mjs --data "$DATA" --compare "$CENSUS" || fail "items not conserved across the databases after the restore"
printf '\nrestore-drill PASS: backup -> wipe -> restore round-trips with state intact\n'
