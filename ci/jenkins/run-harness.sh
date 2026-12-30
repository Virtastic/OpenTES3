#!/usr/bin/env bash
# Run the multiplayer browser harness locally (the developer laptop, in Docker) against the
# engine and peer images just baked there (CLAUDE.md "Build and sweep commands"). Test only: it
# never touches production, which is deployed by hand with deploy/deploy-compose.sh.
#
#   [SRC=$PWD HOST_SRC=$PWD] ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 \
#     SCENARIOS="s98 s99" LOG=<file> [HARNESS_LANES=n] [HARNESS_RENDERER=webgl2|webgpu|both] bash ci/jenkins/run-harness.sh
#
# What it does, in order:
#   1. copies the engine artifacts out of the engine image into play/ -- client Lua is baked
#      into openmw.data, so the harness serves the engine as BUILT, not the tree;
#   2. rebuilds the harness image (sim peer + Chrome) on top of the peer image just built.
#      --no-cache on purpose: BuildKit has reused a stale base after a retag;
#   3. runs the scenarios ($SCENARIOS, empty = the whole suite) with the peer binary managed
#      by the server.
#
# SRC is the checkout as this script sees it; HOST_SRC is the same checkout as the Docker daemon
# sees it (the -v source of the harness container). Run from a plain shell on the laptop both
# are the checkout itself, which is the default (the repo this script lives in); set them only
# when the daemon sees the checkout under another path. The directory lives under ci/jenkins/
# only for history.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SELF="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
SRC="${SRC:-$REPO_ROOT}"
HOST_SRC="${HOST_SRC:-$SRC}"
ENGINE="${ENGINE_TAG:-morrowind:test}"
PEER="${PEER_TAG:-openmw-mp:tier2}"
# HARNESS_OUT_DIR (OT3-1065 pass 292): where this run writes its log, shots and client logs.
# Default unchanged (wasm-build/harness-out under SRC). Another dir (absolute, or relative to SRC)
# is bind-mounted over /repo/wasm-build/harness-out in every lane, so two run-harness.sh
# invocations side by side keep their outputs apart. Two runs on one dir are refused (below).
OUT="${HARNESS_OUT_DIR:-wasm-build/harness-out}"
LOG="${LOG:-$OUT/jenkins-${BUILD_NUMBER:-local}.log}"

cd "$SRC"
[ -d play/mwdata ] || { echo "FATAL: play/mwdata (game data for the peer) is missing"; exit 1; }
# THE ASSET PACK (finding 2134), play/moddata/openmw-web-assets.bsa: 3199 of its files are meshes, and a page that does not find it goes
# on without a word. Runs from pinned worktrees, where only play/mwdata was linked, showed other models than the players see.
# HARNESS_PACK=on (the default: what the live site has) needs it; off hides it from the clients, for a build that ships without it.
# A symlink will not do: the containers mount only this tree.
PACK=play/moddata/openmw-web-assets.bsa PACK_ARGS=""
case "${HARNESS_PACK:-on}" in
  on)
    if [ -s "$PACK" ] && [ ! -L "$PACK" ] && [ ! -L play/moddata ]; then
      echo "==> asset pack: ON ($(stat -c %s "$PACK") bytes)"
    elif [ -z "${HARNESS_PACK:-}" ] && [ ! -f play/mwdata/Morrowind.esm ]; then
      echo "==> asset pack: OFF (no retail data here either)"
    else
      echo "FATAL: no asset pack: $PACK is missing or a symlink, and the live site has it. cp -al <main checkout>/play/moddata $SRC/play/moddata, or say HARNESS_PACK=off to run without it"; exit 1
    fi;;
  off)
    if [ -d play/moddata ]; then PACK_ARGS="--tmpfs /repo/play/moddata"; fi
    echo "==> asset pack: OFF (HARNESS_PACK=off): other models than with it";;
  *) echo "FATAL: HARNESS_PACK must be on or off (got $HARNESS_PACK)"; exit 1;;
esac

# OT3-256: HARNESS_RENDERER=webgpu adds the Vulkan loader + Mesa ICDs to the image (WEBGPU=1) and
# runs the clients on WebGPU (SMOKE_GL=webgpu-gpu with any GPU, nvidia or the DRI node such as the
# laptop's Arc; webgpu-swiftshader without one: see THE CHROME MODE below). It
# needs an engine baked with OMW_WEBGPU=1; the harness stops a client that fell back to WebGL2.
# Unset or webgl2 (the default): the image and every flag are exactly as before.
# HARNESS_RENDERER=both: the same scenarios twice on one engine and one WEBGPU=1 image, a webgl2
# pass then a webgpu pass (RENDERER PASSES below), each with its own log and verdicts, then the
# scenarios whose verdict differs by renderer. The webgl2 pass in that image is angle-gpu exactly
# as before (ANGLE gl-egl on Mesa; the Vulkan ICDs are not used by WebGL2, docs/WEBGPU.md WG14).
# Every game client's '[harness] <client>: renderer <tag>' line and every verdict line say what
# really ran ('webgpu adapter=intel/gen-12hp', 'webgl2'); a client on the other renderer fails.
# After it, per WebGPU client, the number of WebGPU validation errors in its console and the first text;
# the ones that have a ticket are counted apart as known (gpu-modes.mjs KNOWN_GPU_ERRORS). A note only.
HARNESS_RENDERER="${HARNESS_RENDERER:-webgl2}"
case "$HARNESS_RENDERER" in webgl2|webgpu|both) ;; *) echo "FATAL: HARNESS_RENDERER must be webgl2, webgpu or both (got $HARNESS_RENDERER)"; exit 1;; esac
# HARNESS_BROWSER=firefox: every client runs in Mozilla's Firefox instead of Chrome, driven over WebDriver BiDi
# (wasm-build/firefox-cdp.mjs: which prefs are set, and what a player does not have). It adds Firefox and weston to the
# image (FIREFOX=1). Both on a weston display (without one Firefox has no WebGL2, which the page needs).
# Firefox does not say which adapter it has, so the software one (lavapipe) is kept out of its sight.
HARNESS_BROWSER="${HARNESS_BROWSER:-chrome}"
case "$HARNESS_BROWSER" in chrome|firefox) ;; *) echo "FATAL: HARNESS_BROWSER must be chrome or firefox (got $HARNESS_BROWSER)"; exit 1;; esac
export HARNESS_BROWSER
# HARNESS_IMAGE: the harness image to build and run (default openmw-harness-peer:local).
# HARNESS_BUILD_IMAGE=0 runs that image as it is (one already built with WEBGPU=1, e.g.
# openmw-harness-peer:webgpu on top of the same peer) instead of rebuilding it.
# HARNESS_PREPARED=1 (set by the RENDERER PASSES for their children): the engine artifacts and
# the image are already in place; skip both.
HARNESS_IMAGE="${HARNESS_IMAGE:-openmw-harness-peer:local}"

if [ "${HARNESS_PREPARED:-0}" != 1 ]; then
  echo "==> engine artifacts from $ENGINE -> play/"
  hash=$(docker run --rm --entrypoint sh "$ENGINE" -c 'ls /srv/e | head -1')
  [ -n "$hash" ] || { echo "FATAL: no /srv/e/<hash> in $ENGINE"; exit 1; }
  cid=$(docker create "$ENGINE")
  for f in openmw.wasm openmw.data openmw.js openmw.wasm.br openmw.data.br openmw.js.br; do
    docker cp "$cid:/srv/e/$hash/$f" "play/$f.new" && mv "play/$f.new" "play/$f"
  done
  # OT3-1029 (round 10): the wasm symbol map (--emit-symbol-map), when the image has one: names the
  # wasm functions of a HARNESS_WG_PROFILE capture (wasm-build/frame-profile.mjs). Optional.
  { docker cp "$cid:/srv/e/$hash/openmw.js.symbols" play/openmw.js.symbols.new 2>/dev/null \
      && mv play/openmw.js.symbols.new play/openmw.js.symbols; } || rm -f play/openmw.js.symbols
  # OT3-1072: the free ?nomw demo is its own package (/srv/demo/<its hash>/), no longer inside
  # openmw.data. play/index.html is unstamped here, so it loads both from play/ (flat), like the
  # engine. Every ?nomw scenario (s300-s304, s781, ...) needs it.
  dhash=$(docker run --rm --entrypoint sh "$ENGINE" -c 'ls /srv/demo 2>/dev/null | head -1')
  [ -n "$dhash" ] || { docker rm "$cid" >/dev/null; echo "FATAL: no /srv/demo/<hash> (the demo package) in $ENGINE"; exit 1; }
  for f in openmw-demo.js openmw-demo.data openmw-demo.js.br openmw-demo.data.br; do
    docker cp "$cid:/srv/demo/$dhash/$f" "play/$f.new" && mv "play/$f.new" "play/$f"
  done
  docker rm "$cid" >/dev/null
  ls -la play/openmw.wasm play/openmw.data play/openmw-demo.data

  if [ "${HARNESS_BUILD_IMAGE:-1}" = 0 ]; then
    echo "==> harness image $HARNESS_IMAGE as it is (HARNESS_BUILD_IMAGE=0)"
  else
    echo "==> harness image $HARNESS_IMAGE on top of $PEER"
    docker tag "$PEER" openmw-simpeer:local
    WEBGPU_BUILD_ARG=""
    FIREFOX_BUILD_ARG=""; [ "$HARNESS_BROWSER" = firefox ] && FIREFOX_BUILD_ARG="--build-arg FIREFOX=1"
    [ "$HARNESS_RENDERER" != webgl2 ] && WEBGPU_BUILD_ARG="--build-arg WEBGPU=1"
    docker build --no-cache ${WEBGPU_BUILD_ARG} ${FIREFOX_BUILD_ARG} -t "$HARNESS_IMAGE" -f wasm-build/Dockerfile.harness-peer . >/dev/null
  fi
fi

# RENDERER PASSES (OT3-256): HARNESS_RENDERER=both runs this script once per renderer.
if [ "$HARNESS_RENDERER" = both ]; then
  both_rc=0
  for r in webgl2 webgpu; do
    echo "==> renderer pass: $r (log: ${LOG%.log}-$r.log)"
    HARNESS_PREPARED=1 HARNESS_RENDERER="$r" HARNESS_IMAGE="$HARNESS_IMAGE" LOG="${LOG%.log}-$r.log" \
      bash "${HARNESS_SELF:-$SELF}" || both_rc=1
  done
  # The final verdict of each scenario per pass (the mp-harness summary lines), side by side.
  for r in webgl2 webgpu; do
    { grep -hE '^(PASS|FAIL|FLAKY|SKIP|DIAG)  s' "${LOG%.log}-$r.log" 2>/dev/null || true; } \
      | awk '{print $2, $1}' | sort -u | awk '!seen[$1]++' > "$OUT/verdicts-$r.txt"
  done
  echo "==> both renderers:"
  for r in webgl2 webgpu; do
    echo "    $r: $(grep -c ' PASS$' "$OUT/verdicts-$r.txt" || true) passed, $(grep -c ' FAIL$' "$OUT/verdicts-$r.txt" || true) failed, $(grep -c ' FLAKY$' "$OUT/verdicts-$r.txt" || true) flaky (${LOG%.log}-$r.log)"
  done
  differ="$(join -a1 -a2 -e '-' -o 0,1.2,2.2 "$OUT/verdicts-webgl2.txt" "$OUT/verdicts-webgpu.txt" | awk '$2 != $3 {print "    " $1 ": webgl2 " $2 ", webgpu " $3}')"
  if [ -n "$differ" ]; then echo "==> verdict differs by renderer:"; echo "$differ"; else echo "==> no scenario's verdict differs by renderer"; fi
  exit "$both_rc"
fi
# END RENDERER PASSES

mkdir -p "$OUT"
# ONE RUN PER OUTPUT DIR (OT3-1065 pass 292): an atomic mkdir claim, held until this run exits.
# A claim whose pid is gone (a killed run) is taken over.
OUT_CLAIM="$OUT/.run-claim"
if ! mkdir "$OUT_CLAIM" 2>/dev/null; then
  held=$(cat "$OUT_CLAIM/pid" 2>/dev/null || true)
  if [ -n "$held" ] && kill -0 "$held" 2>/dev/null; then
    echo "REFUSED: another run-harness.sh (pid $held) writes to $OUT; set HARNESS_OUT_DIR to a dir of its own"; exit 3
  fi
  echo "==> taking over a stale output claim on $OUT (pid ${held:-?} is gone)"
fi
echo $$ > "$OUT_CLAIM/pid"
RM_BOOT_LOCK_DIR=0
trap 'rm -rf "$OUT_CLAIM"; [ "$RM_BOOT_LOCK_DIR" = 1 ] && rm -rf "$BOOT_LOCK_DIR"' EXIT
OUT_MOUNT=""
if [ "$OUT" != wasm-build/harness-out ]; then
  OUT_ABS="$(cd "$OUT" && pwd)"; mkdir -p wasm-build/harness-out  # the mount point, owned by you
  OUT_MOUNT="-v $OUT_ABS:/repo/wasm-build/harness-out"
  echo "==> output dir: $OUT_ABS (mounted as wasm-build/harness-out in every lane)"
fi
echo "==> scenarios: ${SCENARIOS:-<full suite>} (log: $LOG)"
# --user: files the run writes into /repo must stay owned by you, or the next checkout/build fails.
# That uid cannot write the root-owned resources tree, so mp-harness.mjs's syncPeerScripts
# cannot copy the repo's mp scripts into the peer: mount them over the image path instead
# (the peer then runs the checkout's Lua, and syncPeerScripts verifies by hash that it does —
# a mismatch fails the run, backlog 184).
# The harness itself exits 1 on any FAIL, and so does this script.
# HARNESS_DOCKER_ARGS: extra `docker run` flags for a wrapper that needs more environment in
# the container (run-fresh-install.sh points the play server at its own gateway).
# OT3-307: HARNESS_SCRIPT_CLASSES=1 (the "script classes ON" pass), HARNESS_PHASE_TABLES and
# HARNESS_EXTRA_CONFIG are passed through by name when set on the host, so a pass needs no
# hand-quoted TOML in HARNESS_DOCKER_ARGS:
#   HARNESS_SCRIPT_CLASSES=1 SCENARIOS="s184 s206" ... bash ci/jenkins/run-harness.sh
#
# PHASE TABLES ON BY DEFAULT (DECISIONS-V2 OT3-535 decision 12): production always runs with the
# scanner's tables, and sweeps without them tested a different world (s472, s486). With retail
# data in play/mwdata, HARNESS_PHASE_TABLES defaults to "auto" (mp-harness.mjs builds them once
# per lane from play/mwdata, ~5 s). A scenario that brings its own OMW_PHASE_TABLES keeps them
# (mp-harness.mjs startGameServer); a scenario whose clients boot the ?nomw demo gets none (they
# are retail tables; wasm-build/scenario-content.mjs). HARNESS_PHASE_TABLES=off (or 0/none/"") runs without tables;
# a directory path uses tables built elsewhere. s170/s241 start their own gateway from an empty
# data dir and are not affected.
if [ -z "${HARNESS_PHASE_TABLES+set}" ] && [ -f play/mwdata/Morrowind.esm ]; then
  HARNESS_PHASE_TABLES=auto
fi
case "${HARNESS_PHASE_TABLES:-}" in off|0|none|false) HARNESS_PHASE_TABLES="" ;; esac
export HARNESS_PHASE_TABLES
echo "==> phase tables: ${HARNESS_PHASE_TABLES:-OFF}"
# QUEST_OUT (OT3-865): the matrix is written inside the harness container, which sees the checkout
# as /repo and nothing else, so the 349d6da7 run's QUEST_OUT=/home/.../logs/x.json failed with
# EACCES. A path inside the checkout is handed over as its /repo twin; any other absolute path has
# its directory mounted at the same path.
QUEST_OUT_MOUNT=""
if [ -n "${QUEST_OUT:-}" ] && [ "${QUEST_OUT#/}" != "$QUEST_OUT" ]; then
  case "$QUEST_OUT" in
    "$SRC"/*) QUEST_OUT="/repo/${QUEST_OUT#"$SRC"/}" ;;
    *) mkdir -p "$(dirname "$QUEST_OUT")" && QUEST_OUT_MOUNT="-v $(dirname "$QUEST_OUT"):$(dirname "$QUEST_OUT")" ;;
  esac
  export QUEST_OUT
fi
PASS_ENV=""
# HARNESS_RETRY=0 (OT3-407): the playtest gate runs without the one retry, so a first failure counts.
# HARNESS_GPU_ERRORS=note (finding 1771): refused draws and flat outdoor pictures are printed and fail nothing (not valid gate evidence).
# HARNESS_KEEP_SERVER_LOG=1 (OT3-2245): the whole server log of a PASSED run is kept too (wasm-build/harness-out/<scenario>-a1-server.log).
# HARNESS_WGBATCH=0|1 (OT3-1017): ?wgbatch= on every game page (WebGPU pass calls direct / replayed).
# HARNESS_WGARENA=0|1 (OT3-1020): ?wgarena= on every game page (WebGPU geometry in buffers of its own / arenas).
# HARNESS_WGLEAF=0|1 (OT3-1029): ?wgleaf= on every game page (OSG's leaves / the bridge's WebGPU leaf).
# HARNESS_WGKEEP=0|1 (OT3-1029 round 11): ?wgkeep= on every game page (every draw in full / kept draws).
# MEASURE_* (docs/MEASUREMENTS.md): the measurement scenarios s470 / s471 skip unless MEASURE_ON=1.
# QUEST_* (OT3-645): the quest matrix s710 skips unless QUEST_MATRIX=1 (QUESTBOT.md "The matrix");
# QUEST_PRESET names a slice of it (ci/jenkins/run-quest-matrix.sh runs them all), QUEST_KEEPALIVE=0
# lets its character and the escorts die (OT3-892, OT3-936).
for v in HARNESS_SHADERLOG HARNESS_WG_PROFILE HARNESS_WG_PROFILE_S HARNESS_WGBATCH HARNESS_WGARENA HARNESS_WGLEAF HARNESS_WGKEEP HARNESS_SCRIPT_CLASSES HARNESS_PHASE_TABLES HARNESS_EXTRA_CONFIG HARNESS_RETRY HARNESS_KEEP_SERVER_LOG HARNESS_GPU_ERRORS MEASURE_ON MEASURE_THROTTLE MEASURE_RTT_MS MEASURE_LOSS_PCT MEASURE_STEPS MEASURE_STEP_MIN MEASURE_MIN_FPS \
    QUEST_MATRIX QUEST_MODE QUEST_FILTER QUEST_KINDS QUEST_LIMIT QUEST_BUDGET_MIN QUEST_PLANS QUEST_OUT QUEST_FRESH QUEST_KEEPALIVE QUEST_PRESET; do
  eval "[ -n \"\${$v:-}\" ]" && PASS_ENV="$PASS_ENV -e $v"
done
# OT3-257: EVERY MEASURE_* the host sets reaches the container. The list above named only s470's
# and s471's, so s742's MEASURE_TIER, s850's MEASURE_NET_*, s905's and s989's knobs were dropped
# silently and each ran its defaults (PERF_MACHINE too, for s989's machine tag).
# OT3-159: PLAYTEST_* likewise (s995, the agent-run playtest: PLAYTEST_ON, _PARTIES, _SIZE,
# _SEQUENTIAL, _DOWNED, _TIMEOUT_MIN, _OUT; docs/MEASUREMENTS.md).
# OT3-978: and a scenario's own knobs (S<id>_*: S994_CAPACITY_OK, S994_TIERS, S177_BOTS, ...), which
# reached no container before: s994's documented S994_CAPACITY_OK=1 was never seen by it.
# DRAWUP_* (s1280's draw-up knobs: _PLACES, _HOURS, _KEEP, _QUERY, _VD, _TIER, ...) likewise: they
# were dropped, so every s1280 A/B silently ran its defaults (found by OT3-1065 pass 62).
# OMW_* knobs the harness and scenarios read (OT3-1065 pass 123): OMW_PERF_REBASELINE (s90 rewrites
# its baseline), OMW_ALLOW_SKIP, OMW_HARNESS_WINDOW, OMW_CHAT_BUDGET_MS, OMW_STEP_TIMEOUT_MS and the
# per-scenario OMW_S<id>_* never reached the container. Named one by one on purpose: OMW_SIM_PEER_BIN
# and OMW_FRESH_DATA carry container paths set above / by run-fresh-install.sh, never the host's.
for v in $(compgen -e | grep -E '^(MEASURE_[A-Z0-9_]+|PLAYTEST_[A-Z0-9_]+|DRAWUP_[A-Z0-9_]+|(OUTDOOR|ACCEPT|EDGEAA|LAMPWALK|HOUSES|NETIND|OT3)_[A-Z0-9_]+|JOIN_TIMEOUT_MS|LOADING_CLEAR_MS|OMW_BOOTSET_OUT|OMW_TRY_UNREACHABLE|PERF_MACHINE|FIREFOX_PREFS|S[0-9]+_[A-Z0-9_]+|OMW_PERF_REBASELINE|OMW_ALLOW_SKIP|OMW_HARNESS_WINDOW|OMW_CHAT_BUDGET_MS|OMW_STEP_TIMEOUT_MS|OMW_S[0-9]+_[A-Z0-9_]+)$' || true); do
  case " $PASS_ENV " in *" -e $v "*) ;; *) PASS_ENV="$PASS_ENV -e $v" ;; esac
done
PEER_RES=/usr/local/share/openmw/resources/vfs
# THE BOX'S GPU, when it has one. Without it every client renders on SwiftShader at a frame
# every 2-4 s, and scenarios fail on the box's pace rather than the game's (#152: s59, s175's
# weather, s10; the laptop's 2026-11-16 sweeps at 0.25-0.5 fps).
# HARNESS_GPU (default auto):
#   auto/1   NVIDIA when Docker has the nvidia runtime, else the box's DRI render node
#            (/dev/dri/renderD128, HARNESS_DRI_NODE) when it has one, else software GL.
#   intel    (also dri, mesa) the DRI render node through Mesa: the laptop's Arc A750 (iris).
#            The container gets /dev/dri plus the host's render and video groups (it runs as
#            --user, so the device's group must be a supplementary one). The image's Mesa
#            (libegl-mesa0, libgl1-mesa-dri, 50_mesa.json) is the only EGL vendor, so glvnd
#            picks it with no override. ANGLE runs on Mesa's GLES through EGL (SMOKE_GL=angle-gpu,
#            --use-angle=gl-egl): measured renderer "ANGLE (Intel, Mesa Intel(R) Arc(tm) A750
#            Graphics (DG2), OpenGL ES 3.2)". --use-angle=vulkan gave no GL context here.
#   nvidia   the nvidia runtime (the retired build server's Tesla M40). The container gets the
#            device but not NVIDIA's EGL vendor file -- ci/jenkins/nvidia supplies it, or glvnd
#            picks Mesa's llvmpipe.
#   0/off    software GL (SwiftShader), the old default.
# An explicit intel/nvidia the box cannot honour stops the run rather than silently sweeping in
# software.
HARNESS_GPU="${HARNESS_GPU:-auto}"
DRI_NODE="${HARNESS_DRI_NODE:-/dev/dri/renderD128}"
DOCKER_INFO="$(docker info 2>/dev/null || true)"
HAS_NVIDIA=0; case "$DOCKER_INFO" in *Runtimes:*nvidia*) HAS_NVIDIA=1 ;; esac
case "$HARNESS_GPU" in
  0|off|no|none|false) GPU_KIND="" ;;
  nvidia) GPU_KIND=nvidia ;;
  intel|dri|mesa) GPU_KIND=dri ;;
  *) if [ "$HAS_NVIDIA" = 1 ]; then GPU_KIND=nvidia; elif [ -e "$DRI_NODE" ]; then GPU_KIND=dri; else GPU_KIND=""; fi ;;
esac
GPU_ARGS=""
if [ "$GPU_KIND" = nvidia ]; then
  [ "$HAS_NVIDIA" = 1 ] || { echo "HARNESS_GPU=nvidia but Docker has no nvidia runtime" >&2; exit 1; }
  GPU_ARGS="--gpus all -e NVIDIA_DRIVER_CAPABILITIES=all -v $HOST_SRC/ci/jenkins/nvidia:/nvjson:ro -e __EGL_VENDOR_LIBRARY_FILENAMES=/nvjson/10_nvidia.json"
  echo "==> GPU: the harness renders on the box's NVIDIA GPU (HARNESS_GPU=0 to turn off)"
elif [ "$GPU_KIND" = dri ]; then
  [ -e "$DRI_NODE" ] || { echo "HARNESS_GPU=$HARNESS_GPU but there is no render node at $DRI_NODE" >&2; exit 1; }
  GPU_ARGS="--device $(dirname "$DRI_NODE")"
  for g in render video; do
    gid="$(getent group "$g" | cut -d: -f3 || true)"
    if [ -n "$gid" ]; then GPU_ARGS="$GPU_ARGS --group-add $gid"; fi
  done
  echo "==> GPU: the harness renders on the box's DRI GPU through Mesa ($DRI_NODE; HARNESS_GPU=0 to turn off)"
else
  echo "==> GPU: none, the harness renders in software (SwiftShader)"
fi
# THE CHROME MODE (SMOKE_GL, wasm-build/gpu-modes.mjs and mp-harness.mjs), one value from the GPU
# decision and HARNESS_RENDERER. Any GPU (nvidia or DRI) gets the GPU mode: WebGL2 angle-gpu, or
# OT3-256's webgpu-gpu (Dawn on the box's Vulkan driver: Mesa ANV for the laptop's Arc A750, from
# the WEBGPU=1 image's mesa-vulkan-drivers; NVIDIA's ICD from the nvidia runtime). No GPU: the
# image's default (angle-swiftshader) or webgpu-swiftshader. Checked on the Arc with
# wasm-build/webgpu-probe.mjs: webgpu-gpu gives adapter intel/gen-12hp, presents a WebGPU canvas
# and keeps WebGL2 on "ANGLE (Intel, Mesa ... A750 ..., OpenGL ES 3.2)", the angle-gpu path.
HARNESS_SMOKE_GL=""
if [ "$HARNESS_RENDERER" = webgpu ]; then
  if [ -n "$GPU_KIND" ]; then
    HARNESS_SMOKE_GL=webgpu-gpu; echo "==> renderer: WebGPU on the box's GPU through Vulkan ($GPU_KIND)"
  else
    HARNESS_SMOKE_GL=webgpu-swiftshader; echo "==> renderer: WebGPU on SwiftShader Vulkan (CPU)"
  fi
elif [ -n "$GPU_KIND" ]; then
  HARNESS_SMOKE_GL=angle-gpu
fi
if [ "$HARNESS_BROWSER" = firefox ]; then
  GPU_ARGS="${GPU_ARGS:+$GPU_ARGS }-e HARNESS_BROWSER=firefox --shm-size=1g"
  [ -z "$GPU_KIND" ] || GPU_ARGS="$GPU_ARGS -e VK_LOADER_DRIVERS_DISABLE=*lvp*"
  echo "==> browser: Firefox (HARNESS_BROWSER=firefox)"
fi
if [ -n "$HARNESS_SMOKE_GL" ]; then GPU_ARGS="${GPU_ARGS:+$GPU_ARGS }-e SMOKE_GL=$HARNESS_SMOKE_GL"; fi
# OT3-960: an explicit HARNESS_GPU names the GPU, so every WebGPU client must be on that vendor's
# adapter (gpu-modes.mjs rendererVerdict): intel -> the laptop's Arc A750 (adapter intel/gen-12hp),
# nvidia -> NVIDIA. auto/dri/mesa name no vendor. HARNESS_GPU_VENDOR set by hand wins. Software
# adapters fail every webgpu-gpu client whatever this says (the page refuses them without
# ?gpufallback=1, which only the webgpu-swiftshader mode adds).
if [ -z "${HARNESS_GPU_VENDOR:-}" ]; then
  case "$HARNESS_GPU" in intel) HARNESS_GPU_VENDOR=intel ;; nvidia) HARNESS_GPU_VENDOR=nvidia ;; *) HARNESS_GPU_VENDOR="" ;; esac
fi
if [ -n "$HARNESS_GPU_VENDOR" ] && [ -n "$GPU_KIND" ]; then
  GPU_ARGS="${GPU_ARGS:+$GPU_ARGS }-e HARNESS_GPU_VENDOR=$HARNESS_GPU_VENDOR"
  echo "==> GPU vendor: WebGPU clients must be on a $HARNESS_GPU_VENDOR adapter (HARNESS_GPU=$HARNESS_GPU)"
fi
# PARALLEL LANES (HARNESS_LANES, default 1). Each lane is its own container -- its own network
# namespace, play server, game servers and ports -- running every Nth scenario of the list.
# DEFAULT 1: the engine, the sim peer and the browsers all simulate on the CPU, and two lanes
# drove a 16-core box to a load of 57 (#157) -- the slow-box timing failures all over again (s131
# missed a death). On the 32-core laptop 5 lanes reached a load of 118 with clients at 1-2 fps
# (2026-11-16): SwiftShader renders on every core it can find, and below 5 fps the engine's 200 ms
# frame cap makes the game run slower than real time, so puppets lag and walks stall. Triage
# sweeps take 2 lanes at most; the OT3-407 gate run stays at 1.
HARNESS_LANES="${HARNESS_LANES:-1}"
# Each lane container gets an even share of the cores (HARNESS_CPUS overrides it), so lanes and
# whatever else runs on the box cannot oversubscribe the CPU into timing failures.
# HARNESS_BOOT_STAGGER (OT3-1065, default auto = on when lanes > 1 render on a GPU): one boot at
# a time ACROSS lanes. Two lanes on the Arc (hotfix 13, its larger boot shader set) hung a client
# at boot for 9+ min at 100% CPU; one lane joined in ~17 s. Each lane mounts the same host dir and
# a boot holds HARNESS_BOOT_LOCK in it until Joined (mp-harness.mjs withBootLock). Scenarios still
# run in parallel once their clients are up. 0 turns it off; 1 forces it (SwiftShader too).
HARNESS_BOOT_STAGGER="${HARNESS_BOOT_STAGGER:-auto}"
BOOT_LOCK_MOUNT=""
# HARNESS_BOOT_LOCK_DIR (OT3-1065 pass 292): a host dir shared by several run-harness.sh
# invocations that run side by side; set, it is mounted on ANY lane count (two 1-lane runs then
# boot one client at a time between them) and is left in place. Unset: a per-run mktemp, as before.
if [ -n "${HARNESS_BOOT_LOCK_DIR:-}" ] && [ "$HARNESS_BOOT_STAGGER" != 0 ]; then
  mkdir -p "$HARNESS_BOOT_LOCK_DIR"
  BOOT_LOCK_DIR="$(cd "$HARNESS_BOOT_LOCK_DIR" && pwd)"
  BOOT_LOCK_MOUNT="-v $BOOT_LOCK_DIR:/bootlock -e HARNESS_BOOT_LOCK=/bootlock/held"
  echo "==> boot stagger: shared lock dir $BOOT_LOCK_DIR (one client boot at a time across every run using it)"
elif [ "$HARNESS_LANES" -gt 1 ] && { [ "$HARNESS_BOOT_STAGGER" = 1 ] || { [ "$HARNESS_BOOT_STAGGER" = auto ] && [ -n "$GPU_KIND" ]; }; }; then
  BOOT_LOCK_DIR=$(mktemp -d "${TMPDIR:-/tmp}/omw-bootlock.XXXXXX")
  RM_BOOT_LOCK_DIR=1
  BOOT_LOCK_MOUNT="-v $BOOT_LOCK_DIR:/bootlock -e HARNESS_BOOT_LOCK=/bootlock/held"
  echo "==> boot stagger: one client boot at a time across $HARNESS_LANES lanes (HARNESS_BOOT_STAGGER=0 to turn off)"
fi
HARNESS_CPUS="${HARNESS_CPUS:-$(( $(nproc) / (HARNESS_LANES > 0 ? HARNESS_LANES : 1) ))}"
# The list, expanded here so it can be dealt out: the named scenarios, or the whole suite minus
# the standalone scenarios (s170 runs through run-fresh-install.sh), as mp-harness.mjs does.
ALL=()
if [ -n "${SCENARIOS:-}" ]; then
  for w in $SCENARIOS; do
    # A bare id (s98) is that scenario only, not s987-s989, as mp-harness.mjs reads it; with a dash it is a prefix.
    case "$w" in *-*) ;; *) w="$w-" ;; esac
    for f in wasm-build/mp-scenarios/"$w"*.mjs; do
      [ -e "$f" ] || continue
      # A standalone scenario (s170) runs through run-fresh-install.sh, which sets HARNESS_STANDALONE. Named in
      # a targeted run beside others it is left out HERE, or it SKIPs, the stage exits 1 and the rehearsal
      # stage never runs (#189).
      if [ -z "${HARNESS_STANDALONE:-}" ] && grep -q 'export const standalone = true' "$f"; then continue; fi
      ALL+=("$(basename "$f" .mjs)")
    done
  done
else
  for f in wasm-build/mp-scenarios/s*.mjs; do
    grep -q 'export const standalone = true' "$f" || ALL+=("$(basename "$f" .mjs)")
  done
fi
mapfile -t ALL < <(printf '%s\n' "${ALL[@]}" | awk 'NF && !seen[$0]++')
[ "${#ALL[@]}" -gt 0 ] || { echo "FATAL: no scenarios matched: ${SCENARIOS:-<full suite>}"; exit 2; }
[ "${#ALL[@]}" -lt "$HARNESS_LANES" ] && HARNESS_LANES=${#ALL[@]}

# THE PEER RUNS THE SCRIPTS ITS IMAGE INSTALLED. Mounting the repo's scripts/mp over them hid a
# missing CMake install entry (reconcile.lua, 1.5.0): every sweep passed while every production
# peer died at start. The image was just built from this branch, so its scripts are this
# branch's. HARNESS_MOUNT_SCRIPTS=1 restores the mount for a run against an older image.
SCRIPT_MOUNTS=""
if [ "${HARNESS_MOUNT_SCRIPTS:-0}" = "1" ]; then
  SCRIPT_MOUNTS="-v $HOST_SRC/openmw/files/data/scripts/mp:$PEER_RES/scripts/mp:ro -v $HOST_SRC/openmw/files/data/mp.omwscripts:$PEER_RES/mp.omwscripts:ro"
fi

run_lane() { # the scenario names; output on stdout
  # HARNESS_LANES / HARNESS_CPUS (OT3-978): a timing scenario logs what ran beside it (s994).
  # shellcheck disable=SC2086
  # --init: a real PID 1 that REAPS. Without it every Chrome and sim peer the harness kills
  # becomes a zombie under the container's `sh`, and a full sweep ended with 2422 of them and a
  # load average of 39 on a 32-core box (#107) -- every timing assertion in the back half of the
  # run failed for reasons that had nothing to do with the code under test.
  docker run --rm --init --cpus="$HARNESS_CPUS" --entrypoint sh --user "$(id -u):$(id -g)" -e HOME=/tmp   -e OMW_SIM_PEER_BIN=/usr/local/bin/openmw -e HARNESS_LANES="$HARNESS_LANES" -e HARNESS_CPUS="$HARNESS_CPUS" ${GPU_ARGS} ${BOOT_LOCK_MOUNT} ${OUT_MOUNT} ${PASS_ENV} ${HARNESS_DOCKER_ARGS:-}   -v "$HOST_SRC:/repo" ${PACK_ARGS} ${SCRIPT_MOUNTS} ${QUEST_OUT_MOUNT}   "$HARNESS_IMAGE"   -c '[ -x server/node_modules/.bin/tsc ] || (cd server && npm ci); exec node wasm-build/mp-harness.mjs "$@"' \
    -- "$@" 2>&1
}

set +e
if [ "$HARNESS_LANES" -le 1 ]; then
  run_lane "${ALL[@]}" | tee "$LOG"
  rc=${PIPESTATUS[0]}
else
  # BUILD THE SERVER ONCE, before the lanes: mp-harness.mjs rebuilds server/dist when it is
  # stale, and two lanes compiling the one shared checkout at once would race on the files.
  docker run --rm --entrypoint sh --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$HOST_SRC:/repo" "$HARNESS_IMAGE" \
    -c 'cd server && { [ -x node_modules/.bin/tsc ] || npm ci; } && npm run build' > "$OUT/build-${BUILD_NUMBER:-local}.log" 2>&1 \
    || { echo "FATAL: the server build failed"; cat "$OUT/build-${BUILD_NUMBER:-local}.log"; exit 1; }
  echo "==> ${#ALL[@]} scenarios over $HARNESS_LANES lanes"
  pids=(); logs=()
  for ((k = 0; k < HARNESS_LANES; k++)); do
    lane=(); for ((i = k; i < ${#ALL[@]}; i += HARNESS_LANES)); do lane+=("${ALL[$i]}"); done
    lane_log="${LOG%.log}-lane$((k + 1)).log"
    logs+=("$lane_log")
    : > "$lane_log"
    echo "==> lane $((k + 1)): ${#lane[@]} scenarios (log: $lane_log)"
    run_lane "${lane[@]}" > "$lane_log" 2>&1 &
    pids+=($!)
  done
  # Live progress in the stage log: every lane's lines as they come (verdicts, failures).
  # --pid=$$: the tail ends with this script (a kill would reach only the grep after it).
  tail -n +1 -F --pid=$$ "${logs[@]}" 2>/dev/null | grep --line-buffered -vE '^==> .* <==$' &
  rc=0
  for pid in "${pids[@]}"; do wait "$pid" || rc=1; done
  sleep 2 # the last lines reach the stage log
  cat "${logs[@]}" > "$LOG"
fi
set -e
# Verdict lines print twice in the raw log (see harness-log-and-build-context); dedupe here.
echo "==> verdicts:"; grep -E '^(PASS|FAIL|SKIP) s' "$LOG" | sort -u || true
# OT3-256: what the game clients really ran ('[harness] <client>: renderer <tag> ... (engine up)').
ran="$(grep -E '^\[harness\] .*: renderer .*\(engine up\)$' "$LOG" | sed -E 's/.*: renderer ([^ ]+( adapter=[^ ]+| fallback=[^ ]+)?) asked=.*/\1/' | sort | uniq -c || true)"
echo "==> renderer $HARNESS_RENDERER asked; clients ran:"; [ -n "$ran" ] && echo "$ran" || echo "      (no game client reported a renderer)"
pass=$(grep -E '^PASS s' "$LOG" | sort -u | wc -l || true); fail=$(grep -E '^FAIL s' "$LOG" | sort -u | wc -l || true)
echo "==> ${pass} passed, ${fail} failed over ${HARNESS_LANES} lane(s)"
flaky=$(grep -E '^FLAKY  s' "$LOG" | sort -u || true); [ -n "$flaky" ] && { echo "==> FLAKY (failed once, passed on the immediate retry; counted green, each one a lead):"; echo "$flaky"; echo "==> (the 'failed' count above includes those first attempts)"; } || true
exit "$rc"
