# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-322: the production image checks, shared by build-prod.sh (after its own build) and
# deploy-compose.sh (on the tags it is about to ship, before anything running is stopped).
# Sourced, not run. The caller defines run() (prints the command; runs it unless a dry run).
#
#   verify_engine_image TAG   the versioned openmw.js exports no omw_debug_* (C++ hooks compiled
#                             out, configure-openmw.sh -DOMW_TEST_HOOKS), and openmw.data carries
#                             no scripts/mp/buildflags.lua "testHooks = true" (link-openmw.sh) while
#                             still carrying player.lua's require of it (proves the grep looked at
#                             the baked Lua at all), and none of the @testhook-region handlers
#                             (mpSetItemState, OT3-439: strip-testhooks.awk ran). OT3-1072: no
#                             /gamedata in openmw.data's manifest, and /srv/demo/<hash>/ holds the
#                             demo package. OT3-2124: the baked WebGPU shaders are in it, unless
#                             the caller sets OMW_WEBGPU=0 (a WebGL2-only engine on purpose).
#   verify_peer_image TAG MODE  MODE image: /app/phase-tables holds every table
#                             tools/build-tables.sh writes, non-empty: the phase tables,
#                             content-table.json with every section the server reads,
#                             door-links.json (load-door links, OT3-388) and cell-water.json
#                             (interior water levels, OT3-534) and weather-regions.json
#                             (regions and each exterior's region, OT3-582) each with entries, and
#                             tables-stamp.json whose schema this image's server accepts
#                             (tools/tables-schema.json) and whose content list names the masters.
#                             MODE host: skipped (the tables are mounted on the host).

OMW_PHASE_TABLE_FILES="phase-cells.json phase-quests.json phase-stages.json phase-refs.json phase-ref-effects.json phase-locks.json script-classes.json story-kills.json phase-load-order.json content-table.json door-links.json cell-water.json evidence-chests.json stash-chests.json weather-regions.json actor-homes.json victim-refs.json organic-loot.json menu-locals.json client-local-refs.json stat-raise-refs.json dialogue-sales.json kept-clicks.json dear-refs.json story-talk.json story-parts.json story-mouths.json tables-stamp.json"

verify_engine_image() {
  local tag="$1"
  echo "==> verify $tag: test hooks compiled out"
  # shellcheck disable=SC2016
  run docker run --rm -e "OMW_WEBGPU=${OMW_WEBGPU:-1}" --entrypoint sh "$tag" -c '
    set -e
    d=/srv/e/$(cat /srv/engine-version.txt)
    [ -s "$d/openmw.js" ] && [ -s "$d/openmw.data" ] || { echo "FAIL no engine in $d"; exit 1; }
    # OT3-3656: the players load the engine the page names, not the one this file names.
    grep -q "var __ENGINE_VER = \"${d##*/}\"" /srv/index.html || { echo "FAIL index.html does not name the engine ${d##*/}: the page and the engine are of two builds"; exit 1; }
    if grep -q omw_debug_ "$d/openmw.js"; then echo "FAIL openmw.js exports omw_debug_* (TEST_HOOKS=1 build)"; exit 1; fi
    # OT3-1105: the draw-up counters (lightmanager.cpp, mwshadowtechnique.cpp EM_ASM) are TEST builds only.
    if grep -q "__omwLightStats\|__omwShadowStats\|__omwLocalMap" "$d/openmw.js"; then echo "FAIL openmw.js publishes __omwLightStats/__omwShadowStats/__omwLocalMap (TEST_HOOKS=1 build)"; exit 1; fi
    grep -q "scripts.mp.buildflags" "$d/openmw.data" || { echo "FAIL player.lua not found in openmw.data; the check cannot see the baked Lua"; exit 1; }
    if grep -q "testHooks = true" "$d/openmw.data"; then echo "FAIL openmw.data has buildflags.lua testHooks = true"; exit 1; fi
    # OT3-439: the @testhook regions were blanked too (strip-testhooks.awk): mpSetItemState lives only inside them.
    if grep -q "mpSetItemState" "$d/openmw.data"; then echo "FAIL openmw.data carries the mpSetItemState test hook (@testhook regions not stripped)"; exit 1; fi
    # OT3-1072: the free demo is its own package; openmw.data (every online player downloads it)
    # must not carry it again, and the demo package must be there for ?nomw.
    if grep -q "/gamedata" "$d/openmw.js"; then echo "FAIL openmw.data carries the ?nomw demo (/gamedata in the preload manifest)"; exit 1; fi
    ls /srv/demo/*/openmw-demo.data /srv/demo/*/openmw-demo.js >/dev/null 2>&1 || { echo "FAIL no demo package (/srv/demo/<hash>/openmw-demo.{js,data})"; exit 1; }
    # OT3-1094: one ICU data file, at /icu (main.cpp u_setDataDirectory); the staging copy stays out.
    grep -q "\"/icu/icudt68l.dat\"" "$d/openmw.js" || { echo "FAIL openmw.data has no /icu/icudt68l.dat (the engine dies in SettingsWindow)"; exit 1; }
    if grep -q "\"/icudt68l.dat\"" "$d/openmw.js"; then echo "FAIL openmw.data carries the ICU data twice (/icudt68l.dat)"; exit 1; fi
    # OT3-1500: FXC (Windows D3D12) rejects these modules (implicit sample in a loop, OT3-1498).
    # Their presence means the WGSL was not rebaked after a349d66a8; the fixed shaders would miss.
    # OT3-1865: the shaders are one file, wgsl/modules.pack; its list of names stands in openmw.data as plain lines.
    shaders=""
    if grep -q "/resources/shaders/wgsl/modules\.pack\"" "$d/openmw.js"; then
      shaders=$(tr -c "0-9a-z.\n" "\n" < "$d/openmw.data" | grep -x "[0-9a-f]\{16\}\.[a-z]*\.wgsl" | sort -u || true)
    fi
    for h in a9de44123e3cb1ff 6054c91f3902cb9e 2100c3a104479851; do
      if echo "$shaders" | grep -q "^$h\."; then echo "FAIL openmw.data carries FXC-rejected WGSL $h (stale wgsl/out: rerun wgsl-bake.mjs)"; exit 1; fi
    done
    # OT3-2124: WebGPU is every browser'"'"'s default. Without its shaders (built with OMW_WEBGPU=0, or an
    # empty wgsl/pack, which link-openmw.sh only prints a line about) every player gets WebGL2 or a black scene.
    n=$(echo "$shaders" | grep -c wgsl || true)
    if [ "$OMW_WEBGPU" = 0 ]; then echo "ok   WebGL2-only engine, as asked (OMW_WEBGPU=0)"
    elif [ "$n" -lt 400 ]; then echo "FAIL openmw.data carries $n WebGPU shader files, expected 400 or more (built without OMW_WEBGPU=1, or the shader bake did not run)"; exit 1
    else echo "ok   WebGPU: $n baked shader files"; fi
    # Finding 830: the recorded pipelines for first visits. Without them the game works, new things appear late.
    l=$(grep -c "\.wgsl" /srv/gpu-pipelines.txt 2>/dev/null || true)
    if [ "${l:-0}" -gt 0 ]; then echo "ok   $l recorded WebGPU pipelines for first visits (/srv/gpu-pipelines.txt)"
    else echo "WARN no recorded WebGPU pipelines (/srv/gpu-pipelines.txt): a first visit prepares nothing"; fi
    # OT3-2589: the shader copies of the new WebGPU path (?wgen=1, off by default). The engine takes only those of its own
    # shader bake (gen_glue.cpp compares the stamps); with others, or none, ?wgen=1 draws nothing in the new way.
    if [ "$OMW_WEBGPU" != 0 ]; then
      at=$(tr "{" "\n" < "$d/openmw.js" | sed -n "s|^filename:\"/resources/shaders/wgsl/content.hash\",start:\([0-9]*\),end:\([0-9]*\)}.*|\1 \2|p" | head -n 1)
      own=""
      if [ -n "$at" ]; then own=$(tail -c +$((${at% *} + 1)) "$d/openmw.data" | head -c $((${at#* } - ${at% *})) | tr -d "\n"); fi
      copies=$(head -n 1 /srv/gen-wgsl.txt 2>/dev/null | cut -d " " -f 3 || true)
      if [ -n "$own" ] && [ "$own" = "$copies" ]; then echo "ok   shader copies for ?wgen=1 of the same bake (/srv/gen-wgsl.txt)"
      else echo "WARN no shader copies of this bake for ?wgen=1 (image: ${own:-no stamp}, /srv/gen-wgsl.txt: ${copies:-missing}): the switch draws nothing new"; fi
    fi
    echo "ok   no omw_debug_* exports, no testHooks flag in the baked Lua, the demo in its own package ($d)"'
}

verify_peer_image() {
  local tag="$1" mode="${2:-image}"
  if [ "$mode" = host ]; then
    echo "==> verify $tag: phase tables skipped (PHASE_TABLES=host)"
    return 0
  fi
  echo "==> verify $tag: phase tables present and non-empty"
  run docker run --rm --entrypoint sh "$tag" -c "
    set -e
    for f in $OMW_PHASE_TABLE_FILES; do
      [ -s /app/phase-tables/\$f ] || { echo \"FAIL /app/phase-tables/\$f missing or empty\"; exit 1; }
    done
    # Not just present: the two core tables must hold more than an empty {} or [].
    for f in phase-quests.json phase-cells.json; do
      [ \$(wc -c < /app/phase-tables/\$f) -gt 64 ] || { echo \"FAIL /app/phase-tables/\$f is effectively empty\"; exit 1; }
    done
    # OT3-278 (tables): content-table.json sections and the stamp, judged by the image's own node.
    node -e '
      const fs = require(\"fs\"), d = \"/app/phase-tables/\";
      const ct = JSON.parse(fs.readFileSync(d + \"content-table.json\", \"utf8\"));
      for (const k of [\"items\", \"spells\", \"races\", \"classes\"]) {
        const v = ct[k], n = Array.isArray(v) ? v.length : v ? Object.keys(v).length : 0;
        if (!n) { console.log(\"FAIL content-table.json has no \" + k); process.exit(1); }
      }
      // OT3-1063 (release 7): absent, the capacity of an enchanted item is not judged at all.
      if (!ct.magic || !ct.magic.enchantCaps || !Object.keys(ct.magic.enchantCaps).length) { console.log(\"FAIL content-table.json has no magic.enchantCaps\"); process.exit(1); }
      // OT3-388 / OT3-534: absent or empty, doorLinkCheck judges nothing and every interior is dry.
      const dl = JSON.parse(fs.readFileSync(d + \"door-links.json\", \"utf8\"));
      if (!dl.links || !Object.keys(dl.links).length) { console.log(\"FAIL door-links.json has no links\"); process.exit(1); }
      const cw = JSON.parse(fs.readFileSync(d + \"cell-water.json\", \"utf8\"));
      if (!cw.water || !Object.keys(cw.water).length) { console.log(\"FAIL cell-water.json has no water levels\"); process.exit(1); }
      console.log(\"ok   door-links.json \" + Object.keys(dl.links).length + \" cells, cell-water.json \" + Object.keys(cw.water).length + \" cells\");
      // OT3-582: absent or empty, region names and region weather are judged by the bounds only.
      const wr = JSON.parse(fs.readFileSync(d + \"weather-regions.json\", \"utf8\"));
      if (!wr.regions || !Object.keys(wr.regions).length || !wr.cells || !Object.keys(wr.cells).length) { console.log(\"FAIL weather-regions.json has no regions or cells\"); process.exit(1); }
      console.log(\"ok   weather-regions.json \" + Object.keys(wr.regions).length + \" regions, \" + Object.keys(wr.cells).length + \" cells\");
      const st = JSON.parse(fs.readFileSync(d + \"tables-stamp.json\", \"utf8\"));
      const sc = JSON.parse(fs.readFileSync(\"/app/tools/tables-schema.json\", \"utf8\"));
      if (!(st.schema >= sc.serverMin && st.schema <= sc.serverMax)) { console.log(\"FAIL tables-stamp.json schema \" + st.schema + \" outside \" + sc.serverMin + \"..\" + sc.serverMax); process.exit(1); }
      const names = (st.content || []).map((c) => c.name);
      if (!names.some((n) => /^morrowind\\.esm$/i.test(n))) { console.log(\"FAIL tables-stamp.json content list has no Morrowind.esm\"); process.exit(1); }
      console.log(\"ok   tables stamp: schema \" + st.schema + \", \" + names.join(\", \") + \" (\" + st.encoding + \"), tool \" + st.tool + \", built \" + st.builtAt);
    '
    echo 'ok   phase tables: $OMW_PHASE_TABLE_FILES'"
}
