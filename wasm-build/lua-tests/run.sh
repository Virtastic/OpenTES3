#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# Logic tests for the mp/ CLIENT scripts, with the engine APIs stubbed.
#
#   ./wasm-build/lua-tests/run.sh
#
# WHY THIS EXISTS, and what it is NOT. The browser harness scenarios (wasm-build/mp-scenarios/
# s*.mjs, about 220 of them) are the real client gate and they need a built wasm engine (an
# engine bake; deps/ is a gitignored build input), so client-side changes could
# sit in the tree with nothing having executed them at all. For Lua that is the worst case: a
# mistake does not crash the game, it makes one handler throw and silently disables a whole
# subsystem while the server suite stays green — the failure mode server/docs/STATUS.md warns
# about twice.
#
# This does not replace the scenarios. It means the logic has been RUN.
#
# Uses Docker for a Lua 5.1 interpreter (matching the engine's LuaJIT) rather than requiring one
# on the host. Set LUA=... to use a local interpreter instead.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if [ -n "${LUA:-}" ]; then
  # OT3-278: the local path used to skip the browser's 5.4 compile entirely. Run it whenever a
  # luac5.4 is on PATH (set LUAC54= to point at another one). Fallback: ~/opentes3-work/bin/luac5.4
  # (host build of deps/src/lua-5.4.7: cd src && make linux-noreadline; see graphics SESSION-LOG pass 181).
  LUAC54="${LUAC54:-$(command -v luac5.4 || { [ -x "$HOME/opentes3-work/bin/luac5.4" ] && echo "$HOME/opentes3-work/bin/luac5.4"; } || true)}"
  if [ -n "$LUAC54" ]; then
    tmp="$(mktemp)"; trap 'rm -f "$tmp"' EXIT
    for f in openmw/files/data/scripts/mp/*.lua; do
      "$LUAC54" -p "$f" || { echo "FAIL $f does not compile under Lua 5.4 (the browser engine)"; exit 1; }
      awk -f wasm-build/strip-testhooks.awk "$f" > "$tmp" && "$LUAC54" -p "$tmp" \
        || { echo "FAIL $f does not compile once its @testhook regions are stripped (the release bake)"; exit 1; }
    done
    find openmw/files/data openmw/files/data-mw openmw/components/lua openmw/components/lua_ui -name '*.lua' -not -path '*/scripts/mp/*' > "$tmp"
    while read -r f; do
      "$LUAC54" -p "$f" || { echo "FAIL $f does not compile under Lua 5.4 (the browser engine)"; exit 1; }
    done < "$tmp"
    echo "  ok   every mp/*.lua compiles under Lua 5.4, with and without its test hooks; so does every omw/builtin script"
  else
    echo "  skip no luac5.4 on PATH: the browser's Lua 5.4 compile was NOT checked" >&2
  fi
  # OT3-278: and RUN the pure modules under both interpreters: the browser (5.4) and the peer
  # (LuaJIT, 5.1 semantics) must give the same answers (portable.lua), json's escaping too.
  LUA54="${LUA54:-$(command -v lua5.4 || { [ -x "$HOME/opentes3-work/bin/lua5.4" ] && echo "$HOME/opentes3-work/bin/lua5.4"; } || true)}"
  if [ -n "$LUA54" ]; then
    a="$(mktemp)"; b="$(mktemp)"
    "$LUA" wasm-build/lua-tests/portable.lua > "$a" 2>&1; "$LUA54" wasm-build/lua-tests/portable.lua > "$b" 2>&1
    if ! diff "$a" "$b"; then echo "FAIL portable.lua: Lua 5.1 and Lua 5.4 disagree (the peer and the browser would)"; rm -f "$a" "$b"; exit 1; fi
    # Finding 420: every omw/builtin script against the browser's real library, the engine's 5.1 compat
    # text executed, and the same answers from both interpreters.
    "$LUA" wasm-build/lua-tests/shipped.lua > "$a" 2>&1 || { cat "$a"; rm -f "$a" "$b"; exit 1; }
    "$LUA54" wasm-build/lua-tests/shipped.lua > "$b" 2>&1 || { cat "$b"; rm -f "$a" "$b"; exit 1; }
    if ! diff "$a" "$b"; then echo "FAIL shipped.lua: a shipped script or a 5.1 library function answers differently under Lua 5.4 (the browser)"; rm -f "$a" "$b"; exit 1; fi
    grep '^  ok ' "$b"
    rm -f "$a" "$b"
    "$LUA54" wasm-build/lua-tests/json54.lua && "$LUA" wasm-build/lua-tests/json54.lua || exit 1
    echo "  ok   portable.lua gives the same answers under $("$LUA" -v 2>&1 | cut -d' ' -f1-2) and $("$LUA54" -v 2>&1 | cut -d' ' -f1-2)"
  else
    echo "  skip no lua5.4 on PATH: the pure modules were NOT run under the browser's interpreter" >&2
  fi
  # OT3-1633: a Lua error in a test stub aborts run.lua partway, and the lines before it are all
  # "ok". Require the RUNNER COMPLETE line so a partial run can never look green.
  out="$(mktemp)"
  set +e; "$LUA" wasm-build/lua-tests/run.lua 2>&1 | tee "$out"; rc=${PIPESTATUS[0]}; set -e
  if ! grep -qx 'RUNNER COMPLETE' "$out"; then
    echo "FAIL run.lua ABORTED before its summary (rc=$rc): the counts above are a PARTIAL run, not a result"
    rm -f "$out"; exit 1
  fi
  rm -f "$out"; exit "$rc"
fi
if ! command -v docker >/dev/null 2>&1; then
  echo "need docker (or set LUA=/path/to/lua5.1)" >&2
  exit 2
fi
# -w rather than a `cd` inside the shell string: Git Bash on Windows rewrites a bare /repo in
# the command into a Windows path, and the cd then fails inside the container. Docker's own
# working-directory flag is not touched. MSYS_NO_PATHCONV covers the -v argument.
export MSYS_NO_PATHCONV=1
# AND COMPILED AS 5.4, which is what the BROWSER engine runs (the native peer is LuaJIT/5.1).
# The two count a chunk's locals differently -- a generic `for` holds one more hidden local in
# 5.4 -- so global.lua passed every 5.1 test here and refused to load in the browser ("too many
# local variables", Jenkins #263). luac5.4 -p is the engine's own compile, nothing run.
exec docker run --rm -v "$ROOT:/repo" -w /repo alpine:3 sh -c \
  'apk add --no-cache lua5.1 lua5.4 >/dev/null 2>&1 \
   && for f in openmw/files/data/scripts/mp/*.lua; do luac5.4 -p "$f" || { echo "FAIL $f does not compile under Lua 5.4 (the browser engine)"; exit 1; }; done \
   && echo "  ok   every mp/*.lua compiles under Lua 5.4" \
   && for f in openmw/files/data/scripts/mp/*.lua; do awk -f wasm-build/strip-testhooks.awk "$f" > /tmp/s.lua && luac5.4 -p /tmp/s.lua || { echo "FAIL $f does not compile once its @testhook regions are stripped (the release bake)"; exit 1; }; done \
   && echo "  ok   every mp/*.lua compiles with its test hooks stripped" \
   && lua5.4 wasm-build/lua-tests/json54.lua && lua5.1 wasm-build/lua-tests/json54.lua \
   && lua5.1 wasm-build/lua-tests/portable.lua > /tmp/p51 2>&1 && lua5.4 wasm-build/lua-tests/portable.lua > /tmp/p54 2>&1 \
   && { diff /tmp/p51 /tmp/p54 || { echo "FAIL portable.lua: Lua 5.1 and Lua 5.4 disagree"; exit 1; }; } \
   && echo "  ok   portable.lua gives the same answers under Lua 5.1 and Lua 5.4" \
   && for f in $(find openmw/files/data openmw/files/data-mw openmw/components/lua openmw/components/lua_ui -name "*.lua" -not -path "*/scripts/mp/*"); do luac5.4 -p "$f" || { echo "FAIL $f does not compile under Lua 5.4 (the browser engine)"; exit 1; }; done \
   && { lua5.1 wasm-build/lua-tests/shipped.lua > /tmp/s51 2>&1 || { cat /tmp/s51; exit 1; }; } \
   && { lua5.4 wasm-build/lua-tests/shipped.lua > /tmp/s54 2>&1 || { cat /tmp/s54; exit 1; }; } \
   && { diff /tmp/s51 /tmp/s54 || { echo "FAIL shipped.lua: a shipped script or a 5.1 library function answers differently under Lua 5.4 (the browser)"; exit 1; }; } \
   && grep "^  ok " /tmp/s54 \
   && { lua5.1 wasm-build/lua-tests/run.lua > /tmp/run.out 2>&1; rc=$?; cat /tmp/run.out; \
        grep -qx "RUNNER COMPLETE" /tmp/run.out || { echo "FAIL run.lua ABORTED before its summary (rc=$rc): the counts above are a PARTIAL run, not a result"; exit 1; }; \
        exit $rc; }'
