#!/bin/bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-2211: builds and runs objectcache_test.cpp from this tree on the host: no container, no bake.
#   wasm-build/host-lua/build.sh
# HP: the Makefile of wasm-build/host-physics (OT3-2212), built once: its engine objects and its Bullet
# and OSG libraries (in W) are linked here. LUA: a Lua 5.4 source tree, built.
set -euo pipefail
T=$(cd "$(dirname "$0")/../.." && pwd); A=$T/openmw/apps/openmw
W=${W:-$HOME/opentes3-work/b6-lightsim}; HP=${HP:-$T/wasm-build/host-physics/Makefile}; L=${LUA:-$HOME/opentes3-work/build-lua54/src}
[ -f "$HP" ] && [ -f "$W/lib/libbullet.a" ] && [ -f "$L/liblua.a" ] || { echo "needs HP, W and LUA: see the head of this file"; exit 2; }
O=$W/luaobj; mkdir -p "$O"
FLAGS=$(printf 'include %s\npr:\n\t@echo $(CXXF)\n' "$HP" | make -s -f - T="$T" pr | tail -1)
pids=()
for f in "$T/wasm-build/host-lua/objectcache_test.cpp" "$A/mwlua/objectcache.cpp" "$A"/mwworld/{ptr,worldmodel,livecellref}.cpp; do
  # shellcheck disable=SC2086
  g++ -I "$L" -I "$T/openmw/extern/sol_config" -DNO_LUAJIT $FLAGS -c "$f" -o "$O/$(basename "$f" .cpp).o" & pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
mapfile -t X < <(find "$W/obj/apps" "$W/obj/components" "$W/obj/extern" -name '*.o' | grep -vE 'mwworld/(ptr|livecellref|worldmodel)\.o|mwphysics/|filestdio\.o|geniconv\.o')
g++ -no-pie -Wl,--gc-sections -Wl,--unresolved-symbols=ignore-all -o "$O/objectcache_test" "$O"/{objectcache_test,objectcache,ptr,worldmodel,livecellref}.o \
  "$W/lib/colour.o" "${X[@]}" "$W/lib/libosg.a" "$W/lib/libbullet.a" "$L/liblua.a" -lpthread -ldl
"$O/objectcache_test" "$T/openmw/files/settings-default.cfg"
