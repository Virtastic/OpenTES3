#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# Does the new WebGPU path (docs/webgpu-engine) go through emscripten? The FIRST thing to run after the release, before any
# bake: the switch ?wgen=1 does not protect the build. link-openmw.sh compiles every new file in every WebGPU bake, and one that
# clang for wasm64 refuses stops the engine for everybody. So ot3-jan-wgen does not go onto ot3-january before this says "all compiled".
# Written on 24 December 2026, never run. Until then the files have only seen compilers of this machine (syn-hooks.sh), or none.
#
#   bash wasm-build/wgen-compile.sh             in the background; how long it takes nobody knows yet, the table has the seconds of each file
#   bash wasm-build/wgen-compile.sh --list      what it would look at; starts nothing
#   bash wasm-build/wgen-compile.sh --verdict   what the table of this commit says; false unless everything compiled
#
# Syntax only: no bake, no image, no object files. Every file under openmw/ and wasm-build/webgpu/ that this branch changed since BASE,
# headers too (each alone, which finds what only comes through another header), the engine's with and without the test hooks. The flags are
# those of link-openmw.sh and configure-openmw.sh; server/test/wgenbench.test.ts compares them. First it shows that it can tell good from bad.
#   One file is one short step through room.sh (4 GB, 2 cores), in one container of openmw-builder64:1 that is taken away at the end.
#   It compiles the COMMIT, from a copy (about 20 MB, taken away too), so nobody's half-written file is in it.
#   Results: one table, $MARKS/january/after/compile-<commit>.txt; the compiler's words beside it in .log. Started again it goes on: what was "ok" is not done again.
# It does not start, and stops before the next file, when RELEASED is missing, QUIET or hold/quiet-january-only is there, or less than 14 GB of disk are free.
#
# WHAT IT DOES NOT SEE: errors of the linker (a function that is declared and nowhere written; emscripten_async_wget_data, which nothing here
# used before), mistakes in the JavaScript inside EM_ASM, files that did not change but include a changed header, and anything that happens when it runs.
#   BASE=ot3-january    YAML_INC=<headers of yaml-cpp; the bake fetches them itself>
set -euo pipefail

if [ "${1:-}" = --inside ]; then # <kind> <mode> <file>, in the container
  kind="$2" mode="$3" src="$4"
  INC=/build/deps/wasm64/include; FORCE=/src/wasm-build/include; [ ! -f "$INC/gl_compat.h" ] || FORCE="$INC"
  flags=(-m64 -O2 -pthread -fwasm-exceptions -msimd128 -fsyntax-only -ferror-limit=20)
  engine_side=(-D_LIBCPP_ENABLE_CXX17_REMOVED_FEATURES -DBT_USE_DOUBLE_PRECISION -include "$FORCE/mygui_char_traits_fix.h" -include "$FORCE/gl_compat.h"
    -I/src/openmw -I"$INC" -I/build/deps/src/bullet3/src -I/build/deps/src/boost_1_85_0 -I"$INC/MYGUI" -I/yaml)
  case "$kind" in
    card) flags+=(--use-port=emdawnwebgpu -std=c++17);;
    osg) flags+=(--use-port=emdawnwebgpu -std=c++20 "${engine_side[@]}");;
    leaf) flags+=(-std=c++20 -include "$FORCE/gl_compat.h" -I"$INC");;
    engine) flags+=(-std=c++20 -DNDEBUG -DOMW_WEBGPU -D__STDC_CONSTANT_MACROS "${engine_side[@]}" -sUSE_SDL=2 -sUSE_ICU=1
      -Wno-missing-template-arg-list-after-template-kw -Wno-error=missing-template-arg-list-after-template-kw
      -I/src/openmw/apps/openmw -I/src/openmw/extern/sol3 -I/src/openmw/extern/sol_config
      -I/build/deps/src/recast/Detour/Include -I/build/deps/src/recast/Recast/Include -I/build/deps/src/recast/DetourCrowd/Include);;
    *) echo "no kind $kind"; exit 2;;
  esac
  [ "$mode" != hooks ] || flags+=(-DOMW_TEST_HOOKS)
  case "$src" in
    self:good) src=/tmp/good.cpp; printf '#include <webgpu/webgpu.h>\nstatic_assert(sizeof(void*) == 8);\nWGPUBuffer none() { return nullptr; }\n' > "$src";;
    self:bad) src=/tmp/bad.cpp; printf '#include <webgpu/webgpu.h>\nunsigned narrow(double d) { unsigned a[] = { d }; return a[0]; }\n' > "$src";;
    *.hpp) printf '#include "/src/%s"\n' "$src" > /tmp/alone.cpp; src=/tmp/alone.cpp;;
    *) src="/src/$src";;
  esac
  t0=$SECONDS rc=0
  timeout 1200 em++ "${flags[@]}" "$src" > /tmp/said 2>&1 || rc=$?
  grep -A 4 'error:' /tmp/said | cut -c1-400 | head -n 120 || true
  # An end without a word about an error is not an answer about the file (killed for memory, no network for the port).
  if [ "$rc" != 0 ] && ! grep -q 'error:' /tmp/said; then tail -n 15 /tmp/said | cut -c1-400; echo "RESULT died $((SECONDS - t0)) it ended with $rc and no error"; exit 0; fi
  [ "$rc" = 0 ] && echo "RESULT ok $((SECONDS - t0))" || echo "RESULT FAIL $((SECONDS - t0)) $(grep -m 1 'error:' /tmp/said | sed 's/^\/src\///' | cut -c1-220)"
  exit 0
fi

W=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd); cd "$W"
MARKS="${WGEN_MARKS:-$HOME/opentes3-work}"; YAML_INC="${YAML_INC:-$HOME/opentes3-work/sp1063/yaml-include}"; BASE="${BASE:-ot3-january}"
SHA=$(git rev-parse --short=12 HEAD); OUT="$MARKS/january/after"; TABLE="$OUT/compile-$SHA.txt"
die() { echo "STOP: $*" >&2; exit 1; }

kind_of() { # which of the bake's command lines a file gets
  case "$1" in
    wasm-build/webgpu/osg/fast_uniforms.* | wasm-build/webgpu/osg/osg_gl_fastleaf.*) echo leaf;;
    wasm-build/webgpu/osg/osg_wgpu_bridge.cpp | wasm-build/webgpu/osg/gen_*.cpp | wasm-build/webgpu/osg/*.hpp) echo osg;;
    wasm-build/webgpu/osg/*) die "link-openmw.sh does not compile $1, or this script does not know it";;
    wasm-build/webgpu/gen/*.cpp | wasm-build/webgpu/*.cpp | wasm-build/webgpu/*.hpp) echo card;;
    openmw/*) echo engine;;
    *) die "no kind for $1";;
  esac
}
steps() {
  local f k; echo "card self self:good"; echo "card self self:bad"
  git diff --name-only --diff-filter=d "$BASE...HEAD" -- openmw wasm-build/webgpu | grep -E '\.[ch]pp$' | grep -vE '/(test|tests|tools|thread-test)/' | while read -r f; do
    k=$(kind_of "$f")
    [ "$k" != engine ] || echo "engine plain $f"
    [ "$k" = engine ] && echo "engine hooks $f" || echo "$k plain $f"
  done
}
case "${1:-}" in
  --list) steps; exit 0;;
  --verdict) [ -s "$TABLE" ] || die "$SHA has not been through emscripten: bash wasm-build/wgen-compile.sh"; tail -n 1 "$TABLE"; tail -n 1 "$TABLE" | grep -q '^all compiled: ' || exit 1; exit 0;;
  "") ;;
  *) die "no such word: $1";;
esac

may() {
  [ -e "$MARKS/RELEASED" ] || die "the release is not out ($MARKS/RELEASED is missing)"
  [ ! -e "$MARKS/QUIET" ] || die "somebody bakes or measures ($MARKS/QUIET). Started again it goes on where it was"
  [ ! -e "$MARKS/hold/quiet-january-only" ] || die "January still waits ($MARKS/hold/quiet-january-only)"
  local gb; gb=$(df -BG --output=avail "$W" | tail -1 | tr -dc 0-9)
  [ "$gb" -ge 14 ] || die "$gb GB of disk free, 14 are asked for"
}
may
[ -d "$YAML_INC/yaml-cpp" ] || die "no yaml-cpp headers in $YAML_INC (YAML_INC=)"
docker image inspect openmw-builder64:1 >/dev/null 2>&1 || die "openmw-builder64:1 is missing"
mkdir -p "$OUT"; exec 8>"$OUT/compile.lock"; flock -n 8 || die "it runs already"
LIST=$(steps) # here, so that a file of no kind stops it

COPY=$(mktemp -d "$OUT/compile-src.XXXXXX"); BOX="wgen-compile-$$"
trap 'docker rm -f "$BOX" >/dev/null 2>&1 || true; rm -rf -- "$COPY"' EXIT
trap 'exit 130' INT; trap 'exit 143' TERM HUP
git archive HEAD openmw/apps/openmw openmw/components openmw/extern wasm-build/include wasm-build/webgpu wasm-build/wgen-compile.sh | tar -x -C "$COPY"
# It only holds the tools; the work is `docker exec`, one file at a time. Six hours at most, should nobody take it away.
docker run -d --rm --init --name "$BOX" --network=host --memory=4g --memory-swap=4g --cpus=2 -v "$COPY:/src:ro" -v "$YAML_INC:/yaml:ro" --entrypoint sleep openmw-builder64:1 21600 >/dev/null

touch "$TABLE"; sed -i '/^all compiled: \|^NOT /d' "$TABLE"
while read -r kind mode file <&3; do
  ! grep -qF -- " $kind $mode $file |" <(grep '^ok ' "$TABLE") || continue
  may
  said=$("$HOME/opentes3-work/bin/room.sh" 4 -- docker exec "$BOX" bash /src/wasm-build/wgen-compile.sh --inside "$kind" "$mode" "$file" < /dev/null 2>> "$OUT/compile-$SHA.log") || true
  read -r _ how secs why <<< "$(grep '^RESULT ' <<< "$said" | tail -n 1)" || true
  [ -n "${how:-}" ] || die "$file: no answer from the container (the end of $OUT/compile-$SHA.log says more)"
  if [ "$file" = self:bad ]; then # it has to be refused
    case "$how" in FAIL) how=ok why="refused, as it must be";; ok) die "a number that does not fit was not refused: this check would find nothing";; esac
  fi
  [ "$how" = ok ] || printf '== %s %s %s\n%s\n' "$kind" "$mode" "$file" "$said" >> "$OUT/compile-$SHA.log"
  [ "${file#self:}" = "$file" ] || [ "$how" = ok ] || die "$file: $how ${why:-}: the tools do not work here, nothing is known about the files"
  { grep -vF -- " $kind $mode $file |" "$TABLE" || true; printf '%-5s %4ss %s %s %s | %s\n' "$how" "$secs" "$kind" "$mode" "$file" "${why:-}"; } > "$TABLE.new"
  mv "$TABLE.new" "$TABLE"; tail -n 1 "$TABLE"
  how="" why=""
done 3<<< "$LIST"

want=$(grep -c . <<< "$LIST"); good=$(grep -c '^ok ' "$TABLE" || true)
if [ "$good" = "$want" ]; then echo "all compiled: $((want - 2)) steps of $SHA against $(git rev-parse --short=12 "$BASE")" >> "$TABLE"
else echo "NOT all compiled: $((want - good)) of $want steps failed" >> "$TABLE"; fi
echo; grep -v '^ok ' "$TABLE"; echo "($TABLE)"
[ "$good" = "$want" ]
