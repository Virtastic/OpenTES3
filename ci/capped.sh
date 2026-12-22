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
# When the shared budget is nearly full (OMW_TESTS_WAIT_PCT, default 75), a new run waits for room, OMW_TESTS_WAIT
# seconds at most (default 600; 0 = never): on 2026-12-22 41 runs at once had the kernel kill each other's tests, which
# then read as failures. A run started from inside the slice never waits, or it would wait for its own parent.
set -euo pipefail
gb=4; if [[ "${1:-}" =~ ^[0-9]+$ ]]; then gb=$1; shift; fi
[ "${1:-}" = "--" ] && shift
systemctl --user set-property omw-tests.slice MemoryMax="${OMW_TESTS_MAX:-16G}" MemorySwapMax=0 >/dev/null 2>&1 || true
wait_s=${OMW_TESTS_WAIT:-600}
cg=/sys/fs/cgroup$(systemctl --user show omw-tests.slice -p ControlGroup --value 2>/dev/null || true)
if [ "$wait_s" -gt 0 ] && [ -r "$cg/memory.stat" ] && ! grep -q 'omw-tests.slice' /proc/self/cgroup; then
  max=$(cat "$cg/memory.max"); end=$((SECONDS + wait_s)); told=
  full() { [ "$max" != max ] && [ "$(awk '/^(anon|shmem) /{n+=$2} END{printf "%d", n}' "$cg/memory.stat")" -gt $((max / 100 * ${OMW_TESTS_WAIT_PCT:-75})) ]; }
  while full && [ $SECONDS -lt $end ]; do
    [ -n "$told" ] || { echo "capped.sh: the shared test budget is nearly full, waiting for room (at most ${wait_s} s)" >&2; told=1; }
    sleep $((3 + RANDOM % 8))
  done
fi
exec systemd-run --user --scope -q --slice=omw-tests.slice -p MemoryMax="${gb}G" -p MemorySwapMax=0 \
  --working-directory="$PWD" -- "$@"
