#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# The first evening of the WebGPU engine rebuild (OT3-2581, docs/webgpu-engine/GATE-STEP1.md "The first runs"): makes the
# one build that counts and measures, one lane, in this order. Written on 24 December 2026, never run.
#
#   bash wasm-build/wgen-evening.sh --dry-run          what it would do; touches nothing
#   bash wasm-build/wgen-evening.sh                    everything up to the gate
#   bash wasm-build/wgen-evening.sh ceiling pictures   only these steps
#
#   step      time (estimated)           what it answers
#   compile   seconds                    has wgen-compile.sh said "all compiled" for this very commit? It is run BEFORE this script, by itself: its
#                                        steps wait while QUIET is there, and this script puts it there
#   ready     5 min                      the inputs git does not hold: game data, asset pack, ICU data, demo, shader tools, npm
#   shaders   5 min                      today's shaders baked anew (they carry @invariant now) and their copies for ?wgen=1
#   bake      35 to 60 min               engine (test hooks, WebGPU) and peer, both of this commit
#   ceiling   10 min a tier, 3 tiers     how much of cull + draw can go at all: low, mid, high. Uses today's path only
#   check     7 min a tier, 2 tiers      does the new path read the same materials as today's draws; a difference stops here
#   pictures  15 min a tier, 2 tiers     old and new path from one page, the same instant, all places
#   why       5 min                      the test page: what the price of a recorded draw is made of (thread.md)
#   casters   65 min a tier, 2 tiers     Balmora street, mid and high: off, on, on with the sun's still casters (?wgenshadow=1),
#                                        and back: what the second switch brings; and out of a house onto the street: the longest
#                                        frame, and when the new path draws it again; once a side also in rain, where every
#                                        door changes the sun's maps. Then its pictures on mid
#   gate      60 min a run, 4 runs       off, on, on, off: low and mid, twice. Best left alone over night. Mid runs with the
#                                        casters when the ceiling said that step 1 cannot do it without them
#
#   parts     45 min, only when asked    ground, then ground and leaves, on mid: materials compared, then pictures of all places. NOT in the evening
#             (estimated)                by itself: docs/webgpu-engine/FIRST-RUNS.md says when
#
# So about five hours to the numbers that decide what is built next, and four more for the gate.
# A step that is done is not done again for the same commit (OUT/done-*); FORCE=1 does it again.
#
# It runs in a tree of its own, pinned to the commit to be measured (git worktree add --detach <dir> ot3-jan-wgen), and it
# refuses while the Christmas release is not out, while January still waits (hold/quiet-january-only: then other worktrees' tests
# do not heed QUIET), while somebody else measures (QUIET), and while a harness runs. It looks again before every step.
# QUIET is there only during the steps that play or measure (on_card): a bake takes the build lock and lets the others' tests run.
# When it ends, however it ends, what it started ends too. Nothing here touches the live site, pushes or deploys. It prints numbers; whether step 1 goes on is the maintainer's word.
#
# DISK: nothing starts that could bring the machine under DISK_FLOOR (16) GB free, so 24 have to be free before the engine's
# build; whatever runs when the floor is reached is stopped by the script. It never removes an image, a layer or a cache: which of them are nobody's any more
# only their owners know. What each step used is in OUT/disk.txt. The harness image is made once, not for every run.
# Room is saved best with images that exist: PEER_TAG may be a peer of another commit when only drawing differs since then.
#
# THE PIPELINE LIST (play/gpu-pipelines.txt) is stale (25 December, asked with pipeline-list.mjs check against January's shader set of 943b81a82:
# 14 of 134, 23 of 150, 41 of 231 and 50 of 241 records still name a module that exists), by all of January's looks and not only by the far leaves. The new modules
# have other names, and a first visit builds those pipelines while it draws. The numbers here are taken after the draws have
# settled, so they stand without it. Before a release: s2096 on this bake, then node wasm-build/webgpu/pipeline-list.mjs write.
#
#   REPO=<main checkout with play/mwdata>   OUT=<results, default ~/opentes3-work/wgen-evening-<commit>>   BUILD_JOBS=10
#   WGSL_FROM=<tree>                        take the shader bake of that tree instead of a new one; refused when anything that goes into it differs
#   BUILDER_TAG=openmw-builder64:bufferwalk the builder with the mend of OT3-1505: today's path must be the one that players get, or the comparison is not fair
#   LOCK_WAIT=0                             seconds to wait for /tmp/omw-build.lock
#   ENGINE_TAG=                             an engine that somebody baked from this very commit (its label is compared)
#   PEER_TAG= [PEER_COMMIT=]                a peer that somebody baked, and its commit if it has no label
#   PEER_ALSO="<file> ..."                  files that differ since that peer and that somebody has read: they change nothing in a program without a screen
#   S2581_NOPACK=1                          without the asset pack; compare with runs of the same kind only
set -euo pipefail

DRY=0; [ "${1:-}" = "--dry-run" ] && { DRY=1; shift; }
STEPS=("$@"); [ ${#STEPS[@]} -gt 0 ] || STEPS=(compile ready shaders bake ceiling check pictures why casters gate)
W=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
MARKS="${WGEN_MARKS:-$HOME/opentes3-work}"
say() { printf '%s  %s\n' "$(date -u +%H:%M)" "$*"; }
die() { say "STOP: $*" >&2; exit 1; }
run() { echo "+ $*"; [ "$DRY" = 1 ] || "$@"; }

still_mine() { [ -n "$mark" ] && [ "$(cat "$MARKS/QUIET" 2>/dev/null)" = "$mark" ]; }
# By what run-harness.sh gives every client container, whatever its image is called.
harness_runs() { local ids; ids=$(docker ps -q); [ -n "$ids" ] && docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' $ids 2>/dev/null | grep '^HARNESS_LANES=' >/dev/null; }
mark=""; child=""
end_child() {
  [ -n "$child" ] || return 0
  kill -TERM -- "-$child" 2>/dev/null || true
  wait "$child" 2>/dev/null || true
  child=""
}
on_card() { case "$1" in ceiling|check|pictures|why|casters|parts|gate) return 0;; esac; return 1; }
quiet_on() {
  [ "$DRY" = 0 ] && [ -z "$mark" ] || return 0
  mark="wgen-evening.sh $$ since $(date -u +%FT%TZ)"
  # noclobber: whoever came between the look above and this line keeps the file, and this script stops.
  ( set -C; echo "$mark" > "$MARKS/QUIET" ) 2>/dev/null || die "somebody else has just begun to measure ($MARKS/QUIET)"
}
quiet_off() { ! still_mine || rm -f "$MARKS/QUIET"; mark=""; }
alone() { # before every step and every measurement
  [ "$DRY" = 1 ] && return 0
  if [ -z "$mark" ]; then [ ! -e "$MARKS/QUIET" ] || die "somebody measures ($MARKS/QUIET)"; else still_mine || die "$MARKS/QUIET is not ours any more: $(head -c 200 "$MARKS/QUIET" 2>/dev/null || echo 'it is gone')"; fi
  [ ! -e "$MARKS/hold/quiet-january-only" ] || die "January has to wait again ($MARKS/hold/quiet-january-only)"
  ! harness_runs || die "another harness is running"
}
for s in "${STEPS[@]}"; do case "$s" in compile|ready|shaders|bake|ceiling|check|pictures|why|casters|parts|gate) ;; *) die "no step \"$s\"";; esac; done
cd "$W"
SHA=$(git rev-parse --short=12 HEAD)
REPO="${REPO:-$(cd "$(git rev-parse --git-common-dir)/.." && pwd)}"
OUT="${OUT:-$MARKS/wgen-evening-$SHA}${S2581_NOPACK:+-nopack}"
OWN_ENGINE="morrowind:wgen-$SHA"; OWN_PEER="openmw-mp:wgen-$SHA"
ENGINE_TAG="${ENGINE_TAG:-$OWN_ENGINE}"; PEER_TAG="${PEER_TAG:-$OWN_PEER}"; HARNESS_TAG="openmw-harness-peer:wgen-$SHA"

if [ "$DRY" = 0 ]; then
  [ -e "$MARKS/RELEASED" ] || die "the release is not out ($MARKS/RELEASED is missing)"
  # room.sh: while this file is there QUIET holds back the January worktrees only, and everybody else would compute beside a measurement.
  [ ! -e "$MARKS/hold/quiet-january-only" ] || die "January still waits ($MARKS/hold/quiet-january-only)"
  [ ! -e "$MARKS/QUIET" ] || die "somebody bakes or measures ($MARKS/QUIET): $(head -c 200 "$MARKS/QUIET")"
  [ -z "$(git status --porcelain --untracked-files=no)" ] || die "this tree has changes that are in no commit"
  ! git symbolic-ref -q HEAD >/dev/null || die "this tree is on a branch, and others may commit to it: use a detached tree"
  ! harness_runs || die "a harness is running"
  mkdir -p "$OUT"
  for s in "${STEPS[@]}"; do
    [ "$s" = bake ] || on_card "$s" || continue
    exec 9>/tmp/omw-build.lock
    flock -w "${LOCK_WAIT:-0}" 9 || die "somebody holds /tmp/omw-build.lock"
    break
  done
  # Other agents' tests wait while QUIET is there. Only our own is taken away again.
  # First what still runs (its whole group: the docker client under a script too), then the mark.
  trap 'end_child; ! still_mine || rm -f "$MARKS/QUIET"' EXIT
  trap 'exit 130' INT; trap 'exit 143' TERM HUP
fi
free_gb() { free -g | awk '/^Mem:/{print $7}'; }
disk_gb() { df -BG --output=avail "$W" | tail -1 | tr -dc 0-9; }
FLOOR="${DISK_FLOOR:-16}"
room() { # GB of memory, GB of disk that the step may use (estimated; OUT/disk.txt has what it did use)
  [ "$DRY" = 1 ] && return 0
  [ "$(free_gb)" -ge "$1" ] || die "$(free_gb) GB of memory available, $1 are needed"
  [ "$(disk_gb)" -ge $((FLOOR + $2)) ] || die "$(disk_gb) GB of disk free: $2 are needed and $FLOOR have to stay free"
}
# Runs it in a group of its own, ends it when the disk goes under the floor, and gives back how it ended.
long() {
  echo "+ $*"
  [ "$DRY" = 1 ] && return 0
  local was rc=0; was=$(disk_gb)
  setsid "$@" & child=$!
  while kill -0 "$child" 2>/dev/null; do
    [ "$(disk_gb)" -ge "$FLOOR" ] || { end_child; die "more disk was used than thought: $was GB were free, now $(disk_gb)"; }
    sleep 5
  done
  wait "$child" || rc=$?
  child=""
  echo "$(date -u +%H:%M) $was GB free before, $(disk_gb) after: ${*: -1}" >> "$OUT/disk.txt"
  return $rc
}
build() { long env DOCKER_BUILDKIT=1 docker build "$@" || die "the build failed"; }
is_done() { [ "$DRY" = 0 ] && [ "${FORCE:-0}" != 1 ] && [ -e "$OUT/done-$1" ] && say "$1: done before for $SHA"; }
finish() { [ "$DRY" = 1 ] || touch "$OUT/done-$1"; }

compile() { run bash wasm-build/wgen-compile.sh --verdict || die "first bash wasm-build/wgen-compile.sh, until it says \"all compiled\" for $SHA: before any bake, and before the branch goes onto ot3-january"; }
ready() {
  room 4 2
  [ "$DRY" = 1 ] || [ -s "$REPO/play/mwdata/Morrowind.esm" ] || die "no retail data in $REPO/play/mwdata (REPO=)"
  # Hard links, no copies, no symlinks: the containers see only this tree.
  for d in play/mwdata play/moddata fsroot/gamedata wasm-build/webgpu/.tools; do
    [ -e "$W/$d" ] || { [ "$d" = wasm-build/webgpu/.tools ] && [ ! -e "$REPO/$d" ]; } || run cp -al "$REPO/$d" "$W/$d"
  done
  [ -e "$W/fsroot/icudt68l.dat" ] || run cp -l "$REPO/fsroot/icudt68l.dat" "$W/fsroot/icudt68l.dat"
  [ ! -L "$W/server/node_modules" ] || run rm "$W/server/node_modules" # npm ci would empty what the link names
  long bash ci/capped.sh 4 -- env -C "$W/server" npm ci --include=dev || die "npm ci failed"
}
# What goes into the shader bake (January's own list, merge/laststep.sh). gen/ makes its copies from the finished bake.
SHADER_INPUTS=(fsroot/resources/shaders fsroot/resources/vfs/shaders openmw/files/shaders openmw/files/data/shaders openmw/files/settings-default.cfg openmw/components/shader openmw/components/fx
  play/index.html wasm-build/webgpu/{permutations,wgsl-prep,wgsl-bake,wgsl-pack}.mjs wasm-build/webgpu/{keycheck,nif-materials}.json wasm-build/webgpu/tools/{shader_expand.cpp,stub} wasm-build/webgpu/wgsl openmw/components/sceneutil/lightmanager.cpp openmw/components/terrain/material.cpp)
shaders_from() { # a bake that somebody else has made of the very same sources: copies, never links, that tree is not ours
  local from="$1" of differ d
  of=$(git -C "$from" rev-parse HEAD) || die "WGSL_FROM: no tree in $from"
  [ -z "$(git -C "$from" status --porcelain --untracked-files=no)" ] || die "WGSL_FROM: $from has changes that are in no commit"
  differ=$(git diff --name-only "$of" HEAD -- "${SHADER_INPUTS[@]}"); [ -z "$differ" ] || die "WGSL_FROM: not of these sources: $(echo "$differ" | head -5 | tr '\n' ' ')"
  cmp -s "$from"/wasm-build/webgpu/wgsl/{out,pack}/content.hash || die "WGSL_FROM: the bake in $from is not whole"
  for d in out pack corpus.host.json; do run rm -rf "wasm-build/webgpu/wgsl/$d"; run cp -r --reflink=auto "$from/wasm-build/webgpu/wgsl/$d" "wasm-build/webgpu/wgsl/$d"; done
}
shaders() {
  # The bake of before 24 December has no @invariant and gen-wgsl.mjs refuses it. As deploy/build-prod.sh does it.
  local t=wasm-build/webgpu
  if [ -n "${WGSL_FROM:-}" ]; then shaders_from "$WGSL_FROM"; else
    # The pinned tools are there already (ready): not a gigabyte of toolchain once more.
    [ -x $t/.tools/bin/naga ] && [ -x $t/.tools/bin/glslang ] && diff -q <(grep -oE '^(GLSLANG|NAGA)_SHA256=.*' $t/fetch-shader-tools.sh | cut -d= -f2) <(head -n 2 $t/.tools/VERSIONS | cut -d ' ' -f 3) >/dev/null 2>&1 || run bash $t/fetch-shader-tools.sh
    run node wasm-build/webgpu/permutations.mjs
    long bash ci/capped.sh 12 -- node wasm-build/webgpu/wgsl-bake.mjs || die "the shader bake failed"
  fi
  run node wasm-build/webgpu/gen/gen-wgsl.mjs --pack play/gen-wgsl.txt
  [ "$DRY" = 1 ] && return 0
  [ "$(head -n 1 play/gen-wgsl.txt | cut -d ' ' -f 3)" = "$(tr -d '\n' < wasm-build/webgpu/wgsl/out/content.hash)" ] || die "play/gen-wgsl.txt is not of this shader bake: ?wgen=1 would draw nothing"
}
bake() {
  if [ "$ENGINE_TAG" = "$OWN_ENGINE" ]; then
    room 28 8
    build --progress=plain --network=host --build-context "openmw-builder64:1=docker-image://${BUILDER_TAG:-openmw-builder64:bufferwalk}" --build-arg CCACHE=1 --build-arg TEST_HOOKS=1 --build-arg OMW_WEBGPU=1 \
      --build-arg "BUILD_JOBS=${BUILD_JOBS:-10}" --label "opentes3.commit=$SHA" -t "$ENGINE_TAG" -f Dockerfile .
  fi
  if [ "$PEER_TAG" = "$OWN_PEER" ]; then # the harness refuses a peer with other scripts than the tree has
    room 20 6
    build --network=host --build-arg CCACHE=1 --build-arg "BUILD_JOBS=${BUILD_JOBS:-10}" \
      --label "opentes3.commit=$SHA" -t "$PEER_TAG" -f server/Dockerfile.simpeer --target tier2 .
  fi
}
images() {
  [ "$DRY" = 1 ] && return 0
  label() { docker image inspect --format '{{index .Config.Labels "opentes3.commit"}}' "$1" 2>/dev/null || true; }
  [ "$(label "$ENGINE_TAG")" = "$SHA" ] || die "$ENGINE_TAG is missing or not of $SHA (step bake)"
  docker image inspect "$PEER_TAG" >/dev/null 2>&1 || die "$PEER_TAG is missing (step bake)"
  local of other; of="${PEER_COMMIT:-$(label "$PEER_TAG")}"
  [ -n "$of" ] || die "nobody says of which commit $PEER_TAG is (PEER_COMMIT=)"
  # The peer draws nothing: its commit may differ in what draws, and in nothing else.
  other=$(git diff --name-only "$of" HEAD -- openmw server | grep -vE '^server/test/|^openmw/(apps/openmw/mwrender|components/(sceneutil|terrain|shader|resource)|files/shaders)/' | grep -vxF -f <(tr ' ' '\n' <<< "${PEER_ALSO:-/}" | grep .) || true)
  [ -z "$other" ] || die "$PEER_TAG is of $of, and this differs since then: $(echo "$other" | head -5 | tr '\n' ' ')"
  # OT3-2589: without the copies of its own bake ?wgen=1 draws nothing, and an evening is lost.
  docker run --rm --entrypoint head "$ENGINE_TAG" -n 1 /srv/gen-wgsl.txt | grep -q '^omw-gen-wgsl 1 ' || die "$ENGINE_TAG has no /srv/gen-wgsl.txt"
}
# s2581 <name of the log> <tier> <sides> [NAME=value ...]; the log is kept; false when it did not pass.
s2581() {
  local log="$OUT/$1.log" tier="$2" sides="$3"; shift 3
  room 12 "$([ -e "$OUT/harness-image" ] && echo 1 || echo 4)"
  # run-harness.sh would make its image anew for each of these runs. It is Chrome on top of the peer: once is enough.
  local made=0 peer=""
  [ "$DRY" = 1 ] || { peer=$(docker image inspect --format '{{.Id}}' "$PEER_TAG"); docker image inspect "$HARNESS_TAG" >/dev/null 2>&1 && [ "$(cat "$OUT/harness-image" 2>/dev/null)" = "$peer" ] && made=1; }
  alone
  long env MEASURE_ON=1 "MEASURE_TIER=$tier" "S2581_SIDES=$sides" "$@" "SRC=$W" "HOST_SRC=$W" "ENGINE_TAG=$ENGINE_TAG" "PEER_TAG=$PEER_TAG" \
    "HARNESS_IMAGE=$HARNESS_TAG" "HARNESS_BUILD_IMAGE=$((1 - made))" HARNESS_GPU=intel HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2581 "LOG=$log" \
    bash ci/jenkins/run-harness.sh || true # its log says whether it passed
  [ "$DRY" = 1 ] && return 0
  ! docker image inspect "$HARNESS_TAG" >/dev/null 2>&1 || echo "$peer" > "$OUT/harness-image"
  cp -n wasm-build/harness-out/measure-wgen-*.json "$OUT/" 2>/dev/null || true
  grep -q '^PASS s2581\|^PASS  s2581' "$log"
}
ceiling() {
  images
  for tier in low mid high; do
    for try in 1 2; do # "too near to say" is asked once more
      s2581 "ceiling-$tier-$try" "$tier" ceiling S2581_STREET=1 || die "the ceiling on $tier did not pass: $OUT/ceiling-$tier-$try.log"
      [ "$DRY" = 1 ] && break
      grep -h 'S2581 decides' "$OUT/ceiling-$tier-$try.log" | tail -1 | tee -a "$OUT/numbers.txt"
      grep -q 'S2581 decides.*run it again' "$OUT/ceiling-$tier-$try.log" || break
    done
  done
}
check() {
  images
  for tier in low mid; do
    s2581 "check-$tier" "$tier" check S2581_STREET=1 || { grep -h 'S2581 check' "$OUT/check-$tier.log" | tail -40; die "the new path reads other materials than today's draws have ($OUT/check-$tier.log): pictures and gate wait for the mend"; }
    [ "$DRY" = 1 ] || grep -h 'S2581 check .*compared=' "$OUT/check-$tier.log" | tee -a "$OUT/numbers.txt"
  done
}
pictures() {
  images
  for tier in low mid; do
    s2581 "pictures-$tier" "$tier" pictures || die "no pictures on $tier: $OUT/pictures-$tier.log"
    [ "$DRY" = 1 ] && continue
    cp -r "wasm-build/harness-out/wgen-pictures-$tier" "$OUT/" 2>/dev/null || true
    grep -h 'S2581 picture' "$OUT/pictures-$tier.log" | tee -a "$OUT/numbers.txt"
  done
  say "pictures: $OUT/wgen-pictures-*. A patch that is named DIFFERENT is looked at by eye before the gate is believed"
}
why() { long bash ci/capped.sh 8 -- env -C "$W/wasm-build/webgpu/gen/thread-test" node measure.mjs --why; }
casters() {
  images
  for tier in mid high; do # low has no shadows
    s2581 "casters-$tier" "$tier" off,on,more,more,on,off S2581_STREET=1 S2581_DOOR=1 S2581_PARTS=shadow || die "the casters on $tier were not measured: $OUT/casters-$tier.log"
    [ "$DRY" = 1 ] || grep -hE 'S2581 (pair|door)' "$OUT/casters-$tier.log" | sed "s/^/$tier /" | tee -a "$OUT/numbers.txt"
  done
  s2581 pictures-mid-shadow mid pictures S2581_PARTS=shadow || die "no pictures with the casters: $OUT/pictures-mid-shadow.log"
  [ "$DRY" = 1 ] || { cp -r wasm-build/harness-out/wgen-pictures-mid "$OUT/wgen-pictures-mid-shadow" 2>/dev/null || true; grep -h 'S2581 picture' "$OUT/pictures-mid-shadow.log" | sed 's/^/with the casters: /' | tee -a "$OUT/numbers.txt"; }
}
parts() {
  images
  for p in ground ground,cut; do
    s2581 "check-mid-$p" mid check S2581_STREET=1 "S2581_PARTS=$p" || die "with $p the new path reads other materials than today's draws have: $OUT/check-mid-$p.log"
    s2581 "pictures-mid-$p" mid pictures "S2581_PARTS=$p" || die "no pictures with $p: $OUT/pictures-mid-$p.log"
    [ "$DRY" = 1 ] || { cp -r wasm-build/harness-out/wgen-pictures-mid "$OUT/wgen-pictures-mid-$p" 2>/dev/null || true; grep -hE 'S2581 (picture|check .*compared=)' "$OUT/check-mid-$p.log" "$OUT/pictures-mid-$p.log" | sed "s/^/with $p: /" | tee -a "$OUT/numbers.txt"; }
  done
}
gate() {
  images
  if [ "$DRY" = 0 ] && ! grep -q 'S2581 decides \(low\|mid\).*\(as planned\|casters of the sun\)' "$OUT/numbers.txt" 2>/dev/null && [ "${FORCE:-0}" != 1 ]; then
    die "the ceiling says that step 1 cannot reach its gate on low or mid (or it was not measured): four hours for nothing. FORCE=1 insists"
  fi
  local mid="" sides parts
  case "$(grep 'S2581 decides mid' "$OUT/numbers.txt" 2>/dev/null | tail -1)" in *"casters of the sun"*) mid=shadow;; esac
  for round in 1 2; do for tier in low mid; do
    sides=off,on,on,off; parts=""
    [ "$tier" != mid ] || [ -z "$mid" ] || { sides=off,more,more,off; parts=$mid; }
    s2581 "gate-$tier-$round" "$tier" "$sides" "S2581_PARTS=$parts" || say "gate $tier $round did not pass: $OUT/gate-$tier-$round.log"
  done; done
  [ "$DRY" = 1 ] && { echo "+ node wasm-build/wgen-bench.mjs $OUT/measure-wgen-low-*.json $OUT/measure-wgen-mid-*.json"; return 0; }
  node wasm-build/wgen-bench.mjs "--mid-parts=$mid" "$OUT"/measure-wgen-{low,mid}-*.json | tee -a "$OUT/numbers.txt" || true
}

say "$SHA, engine $ENGINE_TAG, peer $PEER_TAG, results in $OUT"
for s in "${STEPS[@]}"; do
  is_done "$s" && continue
  if on_card "$s"; then quiet_on; else quiet_off; fi
  say "== $s"
  alone
  "$s"
  finish "$s"
done
[ "$DRY" = 1 ] || { say "numbers for the maintainer:"; cat "$OUT/numbers.txt" 2>/dev/null || true; }
