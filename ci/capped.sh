#!/usr/bin/env bash
# Run a command under a hard memory cap, inside a shared slice for all local test runs.
#   ci/capped.sh [GB] -- cmd args...        (default 4 GB per command)
# Every command in the slice shares one budget, OMW_TESTS_MAX (default 16G), so parallel agents
# cannot add up to an OOM. A runaway is killed alone, not the whole tmux scope with the session in
# it, which is what happened on 2026-11-15: a test's failure diff grew to 60 GB and systemd tore
# down the scope. Needs systemd user sessions (systemd-run --user).
# /tmp is tmpfs here, so it is RAM: what a run writes there is charged to this slice and stays
# charged after the run has exited, until the files are deleted. Server tests remove their own
# temp dirs when each test process exits (OT3-677, server/test/tmpdirs.ts; OMW_KEEP_TEST_DIRS=1
# keeps them). A run that is killed (OOM, SIGKILL) removes nothing: if the slice is full with no
# test running (memory.stat: shmem), old /tmp/openmw-mp-test-* and omw-* dirs are the cause.
set -euo pipefail
gb=4; if [[ "${1:-}" =~ ^[0-9]+$ ]]; then gb=$1; shift; fi
[ "${1:-}" = "--" ] && shift
systemctl --user set-property omw-tests.slice MemoryMax="${OMW_TESTS_MAX:-16G}" MemorySwapMax=0 >/dev/null 2>&1 || true
exec systemd-run --user --scope -q --slice=omw-tests.slice -p MemoryMax="${gb}G" -p MemorySwapMax=0 \
  --working-directory="$PWD" -- "$@"
