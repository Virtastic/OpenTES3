#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
# QUESTS IN A CROWD, IN SHORT PIECES (OT3-3050, OT3-3403). questcrowd.ts with 100 and 200 bots and questrooms.ts with 24 and 40 people take an
# hour and more in one go. Here each piece is a run of its own of some minutes, and all of them write into one table.
#   crowd-pieces.sh list                     the pieces, in the order they are worth
#   crowd-pieces.sh run <piece> <out dir>    plays one and writes its row to <out dir>/rows/<piece>; what is there already is not played again
#   crowd-pieces.sh all <out dir>            all of them, one after another
#   crowd-pieces.sh table <out dir>          the rows as a table
# From server/, inside ci/capped.sh 4, with OMW_MWDATA=<Data Files>. PIECE_SECONDS (330): a piece that takes longer is stopped and said to be.
# A name says what it is: crowd-<bots>-<rules>-<part>of<parts>, room-<people>-<rules>-<group>, foes-<people>-<rules>.
#   rules: live = as the server has them today; story = partyTarget "story"; all = the four switches of the party (docs/PLAYTEST-OPS.md)
set -u
cd "$(dirname "$0")/.."
PARTS=${PARTS:-12}
rules_of() { case $1 in live) echo '{}';; story) echo '{"partyTarget":"story"}';; all) echo '{"partyTarget":"story","partyAway":"together","partyFailure":"killer","partyHoldSteps":true}';; *) return 1;; esac; }
# The first evening: the main quest in its order, then the first contracts of the guilds, the Legion and the Temple.
group_of() { case $1 in
  main1) echo '^(a1_1_findspymaster|a1_2_antabolisinformant|a1_4_muzgobinformant)$';;
  main2) echo '^(a1_v_vivecinformants|a1_6_addhiranirrinformant|a1_7huleeyainformant)$';;
  main3) echo '^(a1_10_mehramilo|a1_11_zainsubaniinformant|a2_1_meetsulmatuul)$';;
  main4) echo '^a2_2_6thhouse$';;
  guilds1) echo '^(fg_rathunt|fg_egg_poachers|fg_deseledebt|fg_orcbounty)$';;
  guilds2) echo '^(mg_bcshrooms|mg_flowers|mg_spycatch|mg_stopcompetition)$';;
  guilds3) echo '^(tg_overduepayments|tg_manorkey|il_widowland|il_giantnetch|tt_pilgrimspath|tt_fieldskummu)$';;
  *) return 1;; esac; }
list() {
  local p r n g
  for n in 24 40; do for r in live story all; do echo "foes-$n-$r"; done; done
  for n in 24 40; do for g in main1 main2 main3 main4 guilds1 guilds2 guilds3; do echo "room-$n-live-$g"; done; done
  for r in story all; do for g in main1 main4 guilds1; do echo "room-24-$r-$g"; done; done
  for n in 100 200; do for p in $(seq 1 "$PARTS"); do echo "crowd-$n-live-${p}of$PARTS"; done; done
  for r in story all; do for p in $(seq 1 3 "$PARTS"); do echo "crowd-100-$r-${p}of$PARTS"; done; done
}
prepare() { # the tables, the plans and their footprints, once for all pieces of this state of the code
  local O=$1
  [ -s "$O/ready" ] && return 0
  mkdir -p "$O/rows" "$O/logs" "$O/tables"
  sh tools/build-tables.sh "$OMW_MWDATA" "$O/tables" > "$O/logs/tables.log" 2>&1 || return 1
  node --import tsx -e '
    const fs = await import("node:fs"), { join } = await import("node:path"), { loadLibs } = await import("./bots/questmodel.ts");
    const [dir, out] = process.argv.slice(1), libs = await loadLibs(), files = ["Morrowind.esm", "Tribunal.esm", "Bloodmoon.esm"].map((f) => join(dir, f));
    const built = libs.plans.buildPlans(files, {});
    fs.writeFileSync(join(out, "plans.json"), JSON.stringify(built)); fs.writeFileSync(join(out, "foot.json"), JSON.stringify(libs.foot.footprints(built.plans, files)));
    process.exit(0);' "$OMW_MWDATA" "$O" >> "$O/logs/tables.log" 2>&1 || return 1
  date -u +%FT%TZ > "$O/ready"
}
run() {
  local name=$1 O log t0 r said peak
  mkdir -p "$2"; O=$(cd "$2" && pwd)
  [ -s "$O/rows/$name" ] && { cat "$O/rows/$name"; return 0; }
  prepare "$O" || { echo "FAIL $name: no tables or plans, see $O/logs/tables.log"; return 1; }
  IFS=- read -r kind n rule rest <<< "$name"
  local rules; rules=$(rules_of "$rule") || { echo "FAIL no such piece: $name"; return 2; }
  log=$O/logs/$name.log; t0=$SECONDS
  local data=(--data-dir "$OMW_MWDATA" --tables "$O/tables" --built "$O/plans.json") limit=(timeout "${PIECE_SECONDS:-330}" node --max-old-space-size=2600 --import tsx)
  case $kind in
    foes) ROOM_PEOPLE=$n ROOM_RULES=$rules "${limit[@]}" --test --test-name-pattern="findings 2580 and 2340" test/fullroomfoe2580.test.ts > "$log" 2>&1; r=$?;;
    room) "${limit[@]}" bots/questrooms.ts "${data[@]}" --players "$n" --rules "$rules" --plans "$(group_of "$rest")" > "$log" 2>&1; r=$?;;
    crowd) # the run with nobody around comes first in every piece; what the pieces of 100 have found alone is not kept, each piece stands for itself
      local modes='solo pair party'; [ "$rule" = live ] || modes=party
      "${limit[@]}" bots/questcrowd.ts "${data[@]}" --foot "$O/foot.json" --out "$O/work" --per 6 --part "${rest/of//}" --bots "$n" --rivals 7 --steal --minutes 5 --modes "$modes" --rules "$rules" > "$log" 2>&1; r=$?; rm -rf "$O/work";;
    *) echo "FAIL no such piece: $name"; return 2;;
  esac
  said=$(grep -aE '^(ROOM|FOES|# FOES|QUESTCROWD)' "$log" | sed -E 's/^# //; s/; loop p50.*//; s/; fights \{.*//' | tr '\n' '|' | sed 's/|$//; s/|/ \/ /g')
  peak=$(cat "/sys/fs/cgroup$(sed -n 's/^0:://p' /proc/self/cgroup)/memory.peak" 2>/dev/null || echo 0)
  case $r in 0) r=PASS;; 124) r='STOPPED (too long)';; *) r=FAIL;; esac
  [ -n "$said" ] || r="$r, nothing said"
  mkdir -p "$O/rows"; echo "| $name | $r | ${said:-$(tail -1 "$log" | cut -c1-200)} | $((SECONDS - t0)) | $((peak / 1048576)) |" | tee "$O/rows/$name"
  [ "$r" = PASS ]
}
case ${1:-} in
  list) list;;
  run) run "$2" "$3";;
  all) bad=0; for p in $(list); do run "$p" "$2" || bad=1; done; exit $bad;;
  table) echo '| piece | verdict | what it said | seconds | MB (the whole run so far) |'; echo '|---|---|---|---|---|'; for p in $(list); do [ -s "$2/rows/$p" ] && cat "$2/rows/$p" || echo "| $p | not played | | | |"; done;;
  *) sed -n '4,13p' "$0"; exit 2;;
esac
