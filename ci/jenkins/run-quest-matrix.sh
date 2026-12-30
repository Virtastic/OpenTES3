#!/usr/bin/env bash
# OT3-645: THE FULL QUEST-COMPLETABILITY MATRIX, in slices. Plays every slice (QUEST_PRESET, the
# named selections in wasm-build/mp-scenarios/_qmrun.mjs PRESETS: together they hold all 772 retail
# plans exactly once) through s710, solo first and then pair, one slice per run-harness.sh call
# (one lane, no retry), and merges each mode's slice JSONs into one report with A's totals and, in
# pair, B's. QUESTBOT.md "The full matrix" has the table and the timings.
#
#   ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 [HARNESS_SCRIPT_CLASSES=1] \
#     bash ci/jenkins/run-quest-matrix.sh [--presets "main guilds" | --presets fullgame] [--modes "solo pair"] \
#       [--out <dir inside the checkout>] [--force] [--merge-only] [--dry-run] [--estimate]
#
# --presets takes slice names or a group (_qmrun.mjs PRESET_GROUPS: `fullgame` = every slice, the
# whole game, OT3-1030; the default). --estimate generates the plans from play/mwdata and prints
# each selected slice's plans, steps and solo/pair hours, then exits (docs/FULLGAME-COVERAGE.md).
#
# --fast (OT3-2188): the same plans through s2073, about ten plans to a character and six browsers
# in one world, in slices of --minutes (default 110) that go on where the last one stopped:
#     run-quest-matrix.sh --fast [--modes "solo pair"] [--tiers "1 2"] [--slices n] [--minutes 110] \
#       [--presets ...] [--model] [--endings | --hand] [--out <dir inside the checkout>] [--dry-run | --estimate | --merge-only]
#   --slices n    stop after n slices (default: until nothing is left); the same command goes on
#   pair          two strangers side by side, not a party. The order is its own: what only two can break
#                 first (_qmfast.mjs PAIR_BLOCKS), plain talk last, so it can be cut at any minute;
#                 --tiers still says which plans, not in which order
#   party         the same two in one party, together at every step: what the server credits to the friend is
#                 theirs, the rest they play themselves. Not in the default modes
#   HARNESS_SCRIPT_CLASSES is 1 unless set; a folder holds one setting
#   --tiers       1 never played and changed since 2026-12-04, 2 never played, 3 changed, 4 the rest,
#                 5 what --endings adds
#   --endings     also the other endings of the quests, a plan each ("hh_bankfraud+100"), after all the rest
#   --hand        only the ways read by hand (server/tools/quest-handplans.mjs, OT3-3418), in a folder of their own;
#                 those that need a woman or a bribe are played by --model alone
#   --model       first play them without an engine (server/bots/questmodel.ts: CPU only, about 15 min),
#                 so the report can tell a fault of the plan from a defect
#   --estimate    the hours of what is left, from the pace measured in <out> once there is one
#   --merge-only  write the reports of what is there and play nothing
#   The verdicts of a slice's first ten plans are printed as they come, with one line for all ten. Three browsers
#   in a row that leave the renderer stop the whole run: no plan is called blocked for that.
#   HARNESS_RENDERER is webgpu unless set (also without --fast). A software renderer, or a browser on
#   another renderer than asked before any came up right, stops the whole run, not one slice.
#   Output, by default quest-matrix/fast-<head>-<renderer>/: plans.json, foot.json, <mode>/<plan>.json (one file
#   per plan), report-<mode>.md, slice logs, summary.txt. Exit 1 when a slice failed or leaked.
#   QUESTBOT.md "The fast matrix".
#
# Run it from the pinned sweep worktree of the baked head (CLAUDE.md "Sweeps"), on a quiet machine:
# SRC/HOST_SRC default to the checkout this script lives in, as run-harness.sh's do. Every QUEST_*
# variable passes through (QUEST_FILTER narrows every slice; QUEST_KEEPALIVE=0, QUEST_FRESH=0,
# QUEST_KINDS, QUEST_BUDGET_MIN per slice, default 720).
#
# Output, by default quest-matrix/full-<head>[-classes]/ in the checkout (gitignored; inside the
# checkout so the harness container writes it as /repo/...):
#   qm-<mode>-<preset>.json|.log|.out   one slice
#   qm-<mode>-merged.json               the merged matrix of a mode (_qmmerge.mjs)
#   summary.txt                         the MATRIX lines of both modes, for GATE-EVIDENCE-V2
# A slice whose JSON is already there is not run again (a stopped run resumes); --force reruns it.
# Exit status: 0 when every slice ran, wrote its JSON and found no leak, and with --fast no shader
# gap ("wgsl miss", or a shader drawn with the nearest baked one); 1 otherwise. Test only:
# never touches production.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export SRC="${SRC:-$REPO_ROOT}"
export HOST_SRC="${HOST_SRC:-$SRC}"
cd "$SRC"
# What players have. HARNESS_RENDERER=webgl2 plays the fallback instead.
export HARNESS_RENDERER="${HARNESS_RENDERER:-webgpu}"

MERGE="wasm-build/mp-scenarios/_qmmerge.mjs"
ALL_PRESETS="$(node --input-type=module -e "import('./wasm-build/mp-scenarios/_qmrun.mjs').then((m) => console.log(m.PRESET_NAMES.join(' ')))")"
PRESETS="$ALL_PRESETS"
MODES="solo pair"
OUT=""
FORCE=""
MERGE_ONLY=""
DRY=""
ESTIMATE=""
FAST=""
MINUTES=110
SLICES=0
TIERS=""
MODEL=""
ENDINGS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --presets) PRESETS="$2"; shift 2 ;;
    --modes) MODES="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    --merge-only) MERGE_ONLY=1; shift ;;
    --dry-run) DRY=1; shift ;;
    --estimate) ESTIMATE=1; shift ;;
    --fast) FAST=1; shift ;;
    --minutes) MINUTES="$2"; shift 2 ;;
    --slices) SLICES="$2"; shift 2 ;;
    --tiers) TIERS="$2"; shift 2 ;;
    --model) MODEL=1; shift ;;
    --endings) ENDINGS=--endings; shift ;;
    --hand) ENDINGS=--hand; shift ;;
    -h|--help) sed -n '2,/^set -euo/{/^set -euo/!p}' "$0"; exit 0 ;;
    *) echo "run-quest-matrix.sh: unknown argument $1" >&2; exit 2 ;;
  esac
done
# OT3-1030: a group name (fullgame) expands to its slices; an unknown name stops here.
PRESETS="$(QM_PRESETS="$PRESETS" node --input-type=module -e "import('./wasm-build/mp-scenarios/_qmrun.mjs').then((m) => console.log(m.expandPresets(process.env.QM_PRESETS).join(' '))).catch((e) => { console.error('run-quest-matrix.sh: ' + e.message); process.exit(2); })")" \
  || exit 2
for p in $PRESETS; do
  case " $ALL_PRESETS " in *" $p "*) ;; *) echo "run-quest-matrix.sh: no preset \"$p\" (presets: $ALL_PRESETS)" >&2; exit 2 ;; esac
done
[ -n "$PRESETS" ] || { echo "run-quest-matrix.sh: no preset selected" >&2; exit 2; }
if [ -z "$FAST" ] && [ -n "$TIERS$MODEL$ENDINGS" ]; then echo "run-quest-matrix.sh: --tiers, --model, --endings and --hand need --fast" >&2; exit 2; fi
if [ -n "$ESTIMATE" ] && [ -z "$FAST" ]; then
  PLANS_DIR="$(mktemp -d)"
  node server/tools/quest-plans.mjs --out-dir "$PLANS_DIR" --data-dir "${MWDATA_DIR:-play/mwdata}" >/dev/null
  echo "==> quest matrix estimate: presets [$PRESETS] (the f8a771dc fit; _qmrun.mjs soloSeconds, PAIR_FACTOR)"
  node wasm-build/mp-scenarios/_qmestimate.mjs --plans "$PLANS_DIR" --presets "$PRESETS"
  rm -rf "$PLANS_DIR"
  exit 0
fi
for m in $MODES; do
  case "$m${FAST:+-fast}" in solo|pair|solo-fast|pair-fast|party-fast) ;; *) echo "run-quest-matrix.sh: mode \"$m\" is not solo or pair (or, with --fast, party)" >&2; exit 2 ;; esac
done
# ---- --fast ---------------------------------------------------------------------------------------
if [ -n "$FAST" ]; then
  case "$MINUTES$SLICES" in *[!0-9]*) echo "run-quest-matrix.sh: --minutes and --slices take numbers" >&2; exit 2 ;; esac
  HEAD_SHA="$(git -C "$SRC" rev-parse --short=8 HEAD 2>/dev/null || echo local)"
  case "$HARNESS_RENDERER" in webgpu|webgl2) ;; *) echo "run-quest-matrix.sh: --fast plays one renderer: HARNESS_RENDERER=webgpu or webgl2" >&2; exit 2 ;; esac
  # Script classes as players have them (the maintainer, 2026-12-23): on, unless HARNESS_SCRIPT_CLASSES=0.
  export HARNESS_SCRIPT_CLASSES="${HARNESS_SCRIPT_CLASSES:-1}"
  case "$HARNESS_SCRIPT_CLASSES" in 1|true|on|yes) CLASSES=on ;; *) CLASSES=off ;; esac
  # A folder holds one renderer and one setting of the classes: a plan played the other way is not played here.
  if [ -z "$OUT" ]; then OUT="quest-matrix/fast-$HEAD_SHA-$HARNESS_RENDERER"; if [ "$CLASSES" = off ]; then OUT="$OUT-classoff"; fi; if [ "$ENDINGS" = --hand ]; then OUT="$OUT-hand"; fi; fi
  case "$OUT" in "$SRC"/*) OUT="${OUT#"$SRC"/}" ;; /*) echo "run-quest-matrix.sh: --out must be inside $SRC (the harness mounts only the checkout)" >&2; exit 2 ;; esac
  mkdir -p "$OUT"
  if [ -z "$DRY$ESTIMATE$MERGE_ONLY" ]; then
    if [ -s "$OUT/classes" ] && [ "$(cat "$OUT/classes")" != "$CLASSES" ]; then echo "run-quest-matrix.sh: $OUT was played with script classes $(cat "$OUT/classes"), this run has them $CLASSES: another --out, or HARNESS_SCRIPT_CLASSES as before" >&2; exit 2; fi
    echo "$CLASSES" > "$OUT/classes"
  fi
  DATA="${MWDATA_DIR:-play/mwdata}"
  # The plans and who clashes with whom, once per folder: every slice and the model play the same.
  has=""; if head -c 300 "$OUT/plans.json" 2>/dev/null | grep -q '"endings":true'; then has=--endings; fi
  if head -c 300 "$OUT/plans.json" 2>/dev/null | grep -q '"hand":true'; then has=--hand; fi
  if [ ! -s "$OUT/plans.json" ] || [ ! -s "$OUT/foot.json" ] || [ "$has" != "$ENDINGS" ]; then
    node server/tools/quest-plans.mjs $ENDINGS --out-dir "$OUT" --data-dir "$DATA" >/dev/null
    node server/tools/quest-foot.mjs --plans "$OUT/plans.json" --out "$OUT/foot.json" --data-dir "$DATA" >/dev/null
  fi
  export S2073_DIR="$OUT" S2073_MINUTES="$MINUTES" S2073_HEAD="$HEAD_SHA" S2073_TIERS="$TIERS"
  # Every plan (the default) needs no preset; a selection of slices goes as one filter of their names.
  if [ "$PRESETS" != "$ALL_PRESETS" ]; then export S2073_PRESETS="$PRESETS"; fi
  plansLeft() { local n; n="$(helper left "$1")" || exit 2; case "$n" in ''|*[!0-9]*) echo "run-quest-matrix.sh: cannot tell what is left to play in $OUT ($1): \"$n\"" >&2; exit 2 ;; esac; echo "$n"; }
  # The verdicts of a slice's first ten plans as they come: a run that is void for all is seen in minutes.
  early() {
    local n=0 k last="" pat='MATRIX (played|seams|blocked|webgpu)|FIRST [0-9]+ PLANS|the run stops'
    while [ -z "$last" ]; do
      if [ -e "$1.end" ]; then last=1; else sleep 1; fi
      k="$(grep -cE "$pat" "$1" || true)"
      if [ "${k:-0}" -gt "$n" ]; then { grep -E "$pat" "$1" || true; } | sed -n "$((n + 1)),${k}p" | sed 's/^\[[^]]*\] */    /' | cut -c1-300 | sed '/FIRST [0-9]* PLANS/q'; n="$k"; fi
      if grep -qE 'FIRST [0-9]+ PLANS' "$1"; then last=1; fi
    done
  }
  helper() { node wasm-build/mp-scenarios/_qmfastrun.mjs "$1" --dir "$OUT" --mode "$2" --minutes "$MINUTES" --model "$OUT/model"; }
  if [ -n "$ESTIMATE" ]; then
    for mode in $MODES; do helper estimate "$mode"; done
    exit 0
  fi
  if [ -n "$MODEL" ] && [ -z "$MERGE_ONLY" ]; then
    [ -x server/node_modules/.bin/tsx ] || { echo "run-quest-matrix.sh: --model needs npm ci --include=dev in server/" >&2; exit 2; }
    todo=""
    for mode in $MODES; do [ -s "$OUT/model/model-$mode.txt" ] || todo="${todo:+$todo }$mode"; done
    cmd="ci/capped.sh 4 -- server/node_modules/.bin/tsx server/bots/questmodel.ts --data-dir $DATA --tables $SRC/$OUT/tables --plans $OUT/plans.json --foot $OUT/foot.json --modes '$todo' --out $OUT/model"
    if [ -z "$todo" ]; then echo "==> the model has played [$MODES] here"; elif [ -n "$DRY" ]; then echo "MODEL $cmd"; else
      [ -s "$OUT/tables/tables-stamp.json" ] || sh server/tools/build-tables.sh "$DATA" "$SRC/$OUT/tables" >/dev/null
      eval "$cmd" > "$OUT/model.log" 2>&1 || { echo "run-quest-matrix.sh: the model failed: $OUT/model.log" >&2; exit 1; }
      grep '^MODEL ' "$OUT/model.log"
    fi
  fi
  [ -d "$OUT/model" ] && export S2073_MODEL="$OUT/model"
  fails=0 played=0
  [ -n "$DRY$MERGE_ONLY" ] || rm -f "$OUT/STOPPED"
  for mode in $MODES; do
    while [ -z "$MERGE_ONLY" ] && [ ! -e "$OUT/STOPPED" ]; do
      left="$(plansLeft "$mode")" || exit 2
      if [ "$left" -eq 0 ]; then echo "==> $mode: nothing left to play"; break; fi
      if [ "$SLICES" -gt 0 ] && [ "$played" -ge "$SLICES" ]; then echo "==> $mode: $left plans left; the same command goes on"; break; fi
      n=$((played + 1)) log="$OUT/slice-$mode-$(date -u +%m%dT%H%M%S)"
      cmd="HARNESS_RENDERER=$HARNESS_RENDERER QUEST_MATRIX=1 QUEST_MODE=$mode S2073_DIR=$OUT S2073_MINUTES=$MINUTES S2073_TIERS='$TIERS' SCENARIOS=s2073 HARNESS_LANES=1 HARNESS_RETRY=0 LOG=$log.log bash ci/jenkins/run-harness.sh > $log.out 2>&1"
      if [ -n "$DRY" ]; then echo "RUN $cmd"; played=$n; break; fi
      echo "==> $mode slice $n: $left plans left, script classes $CLASSES, $(date -Is), $(free -g | awk '/^Mem:/ {print $7}') GB available"
      rc=0
      : > "$log.out"; early "$log.out" & early=$!
      QUEST_MATRIX=1 QUEST_MODE="$mode" SCENARIOS=s2073 HARNESS_LANES=1 HARNESS_RETRY=0 LOG="$log.log" bash ci/jenkins/run-harness.sh > "$log.out" 2>&1 || rc=$?
      played=$n
      : > "$log.out.end"; wait "$early" || true; rm -f "$log.out.end"
      now="$(plansLeft "$mode")" || exit 2
      echo "==> $mode slice $n: exit $rc $(date -Is), $now plans left"
      [ "$rc" -eq 0 ] || fails=$((fails + 1))
      if [ -e "$OUT/STOPPED" ]; then echo "==> $mode: the whole run stopped: $(cat "$OUT/STOPPED")" >&2; break; fi
      if [ "$now" -ge "$left" ]; then echo "==> $mode: the slice played nothing new, stopped: $log.out" >&2; fails=$((fails + 1)); break; fi
    done
  done
  [ -n "$DRY" ] && exit 0
  : > "$OUT/summary.txt"
  for mode in $MODES; do helper report "$mode" | tee -a "$OUT/summary.txt"; done
  # A browser that left WebGPU is listed there ("LEFT WEBGPU") and is no fault of a quest.
  if grep '^MATRIX' "$OUT/summary.txt" | grep -qv 'leaks 0;'; then fails=$((fails + 1)); fi
  # A shader the bake lacks (missing, or drawn with the nearest one) is a verdict of its own; the goal is none.
  if grep '^MATRIX' "$OUT/summary.txt" | grep -qv 'shader gap: 0 plans;'; then echo "==> shader gaps: see SHADER GAP in $OUT/summary.txt" >&2; fails=$((fails + 1)); fi
  [ "$fails" -eq 0 ]
  exit
fi

CLASSES=""
case "${HARNESS_SCRIPT_CLASSES:-}" in 1|true|on|yes) CLASSES="-classes" ;; esac
if [ -z "$OUT" ]; then
  OUT="$SRC/quest-matrix/full-$(git -C "$SRC" rev-parse --short=8 HEAD 2>/dev/null || echo local)$CLASSES"
fi
case "$OUT" in /*) ;; *) OUT="$SRC/$OUT" ;; esac
mkdir -p "$OUT"
echo "==> quest matrix: presets [$PRESETS], modes [$MODES], script classes ${HARNESS_SCRIPT_CLASSES:-off}, out $OUT"

fails=0
for mode in $MODES; do
  for p in $PRESETS; do
    json="$OUT/qm-$mode-$p.json"
    if [ -n "$MERGE_ONLY" ]; then continue; fi
    if [ -s "$json" ] && [ -z "$FORCE" ]; then
      echo "==> $mode $p: $json is there, not run again (--force reruns it)"
      continue
    fi
    cmd="HARNESS_RENDERER=$HARNESS_RENDERER QUEST_MATRIX=1 QUEST_MODE=$mode QUEST_PRESET=$p QUEST_OUT=$json SCENARIOS=s710 HARNESS_LANES=1 HARNESS_RETRY=0 LOG=$OUT/qm-$mode-$p.log bash ci/jenkins/run-harness.sh > $OUT/qm-$mode-$p.out 2>&1"
    if [ -n "$DRY" ]; then echo "RUN $cmd"; continue; fi
    echo "==> $mode $p: $(date -Is), $(free -g | awk '/^Mem:/ {print $7}') GB available"
    rm -f "$json"
    rc=0
    QUEST_MATRIX=1 QUEST_MODE="$mode" QUEST_PRESET="$p" QUEST_OUT="$json" SCENARIOS=s710 HARNESS_LANES=1 HARNESS_RETRY=0 \
      LOG="$OUT/qm-$mode-$p.log" bash ci/jenkins/run-harness.sh > "$OUT/qm-$mode-$p.out" 2>&1 || rc=$?
    totals="$(grep -h 'MATRIX TOTALS' "$OUT/qm-$mode-$p.log" "$OUT/qm-$mode-$p.out" 2>/dev/null | tail -1 || true)"
    echo "==> $mode $p: exit $rc $(date -Is) ${totals:-(no MATRIX TOTALS line)}"
    if [ "$rc" -ne 0 ] || [ ! -s "$json" ]; then fails=$((fails + 1)); fi
  done
done
[ -n "$DRY" ] && exit 0

: > "$OUT/summary.txt"
for mode in $MODES; do
  node "$MERGE" --mode "$mode" --dir "$OUT" --presets "$PRESETS" --out "$OUT/qm-$mode-merged.json" | tee -a "$OUT/summary.txt"
  line="$(grep "^MATRIX $mode " "$OUT/summary.txt" | tail -1 || true)"
  case "$line" in *MISSING*|*DUPLICATE*) fails=$((fails + 1)) ;; esac
  [[ "$line" =~ leaks\ 0($|\;) ]] || fails=$((fails + 1))
done
echo "==> summary: $OUT/summary.txt"
grep '^MATRIX ' "$OUT/summary.txt" || true
[ "$fails" -eq 0 ]
