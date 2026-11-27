#!/usr/bin/env bash
# Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
# OT3-745: builds the inbound-decode fuzz target on a host with only g++ (no clang/libFuzzer, no
# CMake configure, no OSG or LuaJIT install): Lua 5.4 from the fetched deps sources (the version
# the browser clients run), sol3 from extern/, the OSG headers of deps/wasm64, and
# serialization.cpp and esm/formid.cpp with the stubs in host_stubs.cpp. Three binaries, all ASan + UBSan:
#   mwmp_fuzz_gcc              the coverage-guided driver (gccfuzz.cpp), trace-pc + trace-cmp coverage
#   mwmp_fuzz_replay           the standalone replay driver (fuzz_inbound.cpp MWMP_FUZZ_STANDALONE)
#   mwmp_serialization_check   host checks of serialize/deserialize (serialization_check.cpp)
#
# usage: host-gcc.sh OUT_DIR [DEPS_DIR]    (DEPS_DIR default: <repo>/deps; it needs
#        src/lua-5.4.7 and wasm64/include, from wasm-build/fetch-deps.sh + build-deps.sh)
# Run it through ci/capped.sh (CLAUDE.md), e.g. ci/capped.sh 4 -- bash openmw/apps/mwmp_fuzz/host-gcc.sh ~/fuzz/build
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OMW="$(cd "$HERE/../.." && pwd)"
OUT="${1:?usage: host-gcc.sh OUT_DIR [DEPS_DIR]}"
DEPS="${2:-$(cd "$OMW/.." && pwd)/deps}"
LUA_SRC="$DEPS/src/lua-5.4.7/src"
INC="$DEPS/wasm64/include"
[ -f "$LUA_SRC/lapi.c" ] || { echo "host-gcc.sh: no Lua sources at $LUA_SRC" >&2; exit 1; }
[ -f "$INC/osg/Matrixf" ] || { echo "host-gcc.sh: no OSG headers at $INC" >&2; exit 1; }
CXX="${CXX:-g++}"
CC="${CC:-gcc}"
JOBS="${JOBS:-8}"
SAN="-fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer -g -O1"
COV="-fsanitize-coverage=trace-pc,trace-cmp"
mkdir -p "$OUT/lua"

# Lua 5.4 as C, as the wasm build compiles it (build-deps.sh build_lua), with ASan: the Lua stack
# is heap memory, so a push past its end is a heap-buffer-overflow report.
ls "$LUA_SRC"/*.c | grep -v -E '/(lua|luac)\.c$' | xargs -P "$JOBS" -I{} sh -c \
  "$CC -std=gnu99 -O1 -g -fsanitize=address -fno-omit-frame-pointer -DLUA_USE_LINUX -c {} -o $OUT/lua/\$(basename {} .c).o"

CXXFLAGS="-std=c++20 -DNO_LUAJIT -I$OMW -I$OMW/apps/openmw -I$OMW/extern/sol3 -I$OMW/extern/sol_config -I$INC -Wno-volatile -Wno-deprecated-declarations"
build() { # out-object source extra-flags...
  local o="$1" s="$2"; shift 2
  "$CXX" $CXXFLAGS $SAN "$@" -c "$s" -o "$o"
}
build "$OUT/serialization.o" "$OMW/components/lua/serialization.cpp" $COV &
build "$OUT/inbounddecode.o" "$OMW/apps/openmw/mwmp/inbounddecode.cpp" $COV &
build "$OUT/fuzz_inbound.o" "$HERE/fuzz_inbound.cpp" $COV &
build "$OUT/fuzz_inbound_replay.o" "$HERE/fuzz_inbound.cpp" -DMWMP_FUZZ_STANDALONE &
build "$OUT/serialization_replay.o" "$OMW/components/lua/serialization.cpp" &
build "$OUT/inbounddecode_replay.o" "$OMW/apps/openmw/mwmp/inbounddecode.cpp" &
build "$OUT/host_stubs.o" "$HERE/host_stubs.cpp" &
build "$OUT/formid.o" "$OMW/components/esm/formid.cpp" &
build "$OUT/gccfuzz.o" "$HERE/gccfuzz.cpp" &
build "$OUT/serialization_check.o" "$HERE/serialization_check.cpp" &
wait
"$CXX" $SAN -o "$OUT/mwmp_fuzz_gcc" "$OUT/gccfuzz.o" "$OUT/fuzz_inbound.o" "$OUT/inbounddecode.o" \
  "$OUT/serialization.o" "$OUT/host_stubs.o" "$OUT/formid.o" "$OUT"/lua/*.o -ldl -lm
"$CXX" $SAN -o "$OUT/mwmp_fuzz_replay" "$OUT/fuzz_inbound_replay.o" "$OUT/inbounddecode_replay.o" \
  "$OUT/serialization_replay.o" "$OUT/host_stubs.o" "$OUT/formid.o" "$OUT"/lua/*.o -ldl -lm
"$CXX" $SAN -o "$OUT/mwmp_serialization_check" "$OUT/serialization_check.o" "$OUT/serialization_replay.o" \
  "$OUT/host_stubs.o" "$OUT/formid.o" "$OUT"/lua/*.o -ldl -lm
echo "host-gcc.sh: built $OUT/mwmp_fuzz_gcc, $OUT/mwmp_fuzz_replay and $OUT/mwmp_serialization_check"
