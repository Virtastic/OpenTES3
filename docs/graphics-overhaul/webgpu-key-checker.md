# WebGPU key-coverage checker (pass 313)

> **Rebuild (pass 328): smaller, step 2.** Solid things need about 3 shaders a tier (`material.md`). The checker stays needed until the old path has no draw left.

**Status 2026-12-22 (OT3-1833): built.** `wasm-build/webgpu/keycheck.mjs`, `keycheck.json` (the allow list and the
switch table), `nif-materials.json` from `tools/nif-scan.mjs`, `server/test/webgpu-keycheck.test.ts`. It
differs from the draft below in four ways: the materials and which meshes are worn, carried or enchantable come
from the scan, with the engine's own texture classes and mesh fixes; two keys count as one when the template
reads no define that differs; a gap may be allowed only when the nearest-key chain (OT3-1801) draws it; and
an entry with two maps on one texture unit is refused. `node wasm-build/webgpu/keycheck.mjs --all` prints everything.

**2026-12-23 (finding 1354, OT3-2659):** the checker is only as good as the scan it starts from. The scan had taken
`SRC_ALPHA / DST_ALPHA` for a plain blend (the loader makes it additive), and a campfire's shader was missing. A test now
holds the scan's reading of blend, alpha test and UV controllers against the loader's lines. At run time a missing key
draws with the nearest baked one (`scene_logic.cpp nearestCost`) and logs `[gpu] wgsl fallback: ... (nearest; asked: ...;
drawn: ...)`, so a gap now shows as that line, not as a page on WebGL2. Look for it in every sweep.

**2026-12-24 (OT3-1844): the allow list read against the retail files.** 42 entries, 8 of them something a player sees; those
are in the corpus now (`permutations.mjs SEEN_MATERIALS`, unproven until a bake and a run). The glow goes on worn and held
items, scrolls, doors, chests and objects that cast, never on a creature's body.

| who | what the nearest shader took away |
|---|---|
| Hopesfire (Almalexia fights with it) and Trueflame | the glow on the flame, all the time; the blade kept it. The inventory's picture had it, the world's had not |
| Mace of Aevar Stone-Singer | the glow on the steam and the steam's own bright map |
| the three gates of the Mortrag Glacier | under Open, Lock or Telekinesis (1 to 1.5 s): the glow, and on mid and high their generated relief for that time |
| the ice wall in the Halls of Penumbra | its generated relief and gloss, on mid and high |

Cost: 34 modules (24 fragment, 10 vertex) and 10 clip variants, by the sizes of the Christmas bake (1,428 modules and 225
variants, 828 kB to download): about 1.4 MB of text, 20 kB more to download, 0.2 MB in the page's memory (packed, OT3-1865). An
estimate, not a bake. The other 34 entries stay, each with its reason in `keycheck.json`: glows on creature bodies, on bolts and
smoke and on the ice wall, which nothing causes; a relief on particle sheets, which the original has not; and the glow on a
holly bush or a wolfsbane, for 1.5 s, when somebody casts Open or Lock at the plant.

OT3-1065, notes only. Head `433b19694`, 2026-12-13. Goal: a missing WebGPU permutation key is caught by
`npm test`, not by a player who sees a blank mesh (or, since OT3-1787, a silent fall back to WebGL2).
Today the only checks are the hand list itself (`wasm-build/webgpu/permutations.mjs`), browser captures
(`wgsl/captured-keys.txt`) and the one-off NIF scan of pass 306. Nothing fails when a page default or a
`?switch` makes the engine ask for a define set the list lacks: pass 312's generated-normal gap (G1-G9)
went live that way.

## Design

A static node tool, `wasm-build/webgpu/keycheck.mjs` (pure functions, no g++/glslang), plus a test
`server/test/webgpu-keycheck.test.ts`. It does **not** expand shaders: it compares define maps, which is
exactly what the runtime lookup keys on (template + defines + OSG `import_defines` text).

### Inputs

1. **`permutations()`** from `permutations.mjs` (already imported by `webgpu-wgsl.test.ts`): the set of
   `objects.frag` / `groundcover.frag` / `terrain*.frag` / `water.frag` keys, with the `FORCE_OPAQUE` /
   `DISTORTION` extra text as part of the key. Includes `captured-keys.txt`.
2. **The page's tier table and switches**, read from `play/index.html` with the existing `pagecut` /
   `withPageFns` helpers (as `normalgen.test.ts` and `gpu-class` tests do): `TIER.{low,mid,high}` plus the
   iGPU cap (`omwTierGpuCap`), and a **switch table** `KEYCHECK_SWITCHES` in `keycheck.mjs` mapping each
   `?switch` that changes a define to its effect (`genNormals` 0/1/2, `pbr`, `shadowMaps` 1/2, `msaa` ->
   a2c, `dither`, `hdr` -> sceneDither 0, `maxlights`, grass on/off). A switch-name lint (grep `params.get('x')`
   in index.html, compare to the table + an explicit `DEFINE_NEUTRAL` list) fails when a new switch is added
   without being classified. That lint is the part that stops the next pass-312.
3. **A committed NIF tuple manifest** `wasm-build/webgpu/nif-tuples.json`: the 23 distinct tuples (slots,
   env, alpha mode, particle, UV-animated units) the pass 306 scanner found in the three retail BSAs, with
   drawable counts. Generated offline by a scanner script (`tools/nif-tuples.mjs`, port of the throwaway
   Python reader, run by hand against `play/mwdata`; never in CI since retail data is not in the repo).
   Mod/replacer tuples can be appended by hand.
4. **Global define sets** (`GLOBAL_DEFINE_SETS` once it exists; today `GLOBAL_DEFINES` + pbrLite 0/1,
   shadow maps 1/2, sceneDither 0/1). Globals are not part of the material key in the bake's lookup, so
   the checker only asserts the bake covers every **global set** reachable from the tier x switch matrix
   (low/mid/high x iGPU cap x each define-changing switch).

### Enumeration rules (each mirrors an engine site)

- **R1 unit rule (pass 306).** Enabled NIF slots bind in slot order base, dark, detail, gloss, glow, bump,
  decal to units 0, 1, 2 ... (`nifloader.cpp handleTextureProperty`); `<name>UV` is the **unit**, not the
  uvSet (`shadervisitor.cpp:691`). `NiTextureEffect` env is always unit 3 (`handleEffect`'s dummy
  `boundTextures` of size 3). A checker test asserts the hand list contains no `emissiveMapUV=0` or
  `envMapUV=0` NIF entry (the pass 306 unit bug), since those can never be requested.
- **R2 alpha.** Per tuple: none / blend / additive (src 6, dst 0) / blend+test GREATER 516 / blend+test
  GEQUAL 518, and unblended test 518 with and without `alphaToCoverage` (MSAA switch). `materialDefines()`
  already derives `adjustCoverage` and `useGPUShader4`; the checker reuses it, so the rule cannot drift.
- **R3 generated maps** (`TIER.genNormals` >= 1 on any reachable tier, page default since `d683b2b17`).
  For a tuple of a generatable class (`NormalGen::classify`: not additive, not a particle, not skins/heads
  -- the classify list is read from the C++ by regex as `webSupportsNormalsRT` does): `normalMap` on the
  next free unit with `reconstructNormalZ=1`; level 2 adds `specularMap` on the unit after; under a UV
  controller the follow flags and `textureMatrixUniforms` = the diffuse's unit (OT3-1242 rule).
- **R4 auto maps** (`auto use object normal/specular maps`): only when a replacer manifest lists `_n`/`_spec`
  files; same next-unit rule, no `reconstructNormalZ`. Off in the retail-only run.
- **R5 enchant glow** (`addEnchantedGlow`): `glowMap` on the lowest unused unit, for every non-particle
  tuple an item or actor mesh can carry (filter: tuples whose meshes are under `w/`, `a/`, `c/`, `m/`,
  `b/` in the manifest, i.e. equippable; the manifest records the folder set per tuple).
- **R6 FORCE_OPAQUE** (`characterpreview.cpp:141, :252`): every tuple seen on equippable/body meshes, with
  `#define FORCE_OPAQUE 1` when unblended and `0` when blended; times R3 (the doll gets generated maps
  on equipment, not skins).
- **R7 UV animation.** `textureMatrixUniforms` = the manifest's animated units (pass 306: `0`, `0,1`).
- **R8 DISTORTION 1** only for `DISTORTION_MATERIALS` (no retail NIF has the property; a manifest entry
  with `distortion` widens it).
- Non-object families (terrain layers x genNormals RG, water tier/realism/blur/ripple, sky, groundcover x
  grass switch x genNormals) are small closed products: enumerate them fully from the tier matrix.

### Output and failure

The test prints `[keycheck] N sets, M missing, T ms` and the first 60 missing labels (rule + tuple + the
tiers/switches that reach it), then asserts `M == 0`. To roll out without breaking `npm test` on day one:
a committed `keycheck-allow.json` lists today's known gaps with a ticket each; the test fails on any
missing set **not** in the allow list, and also on an allow entry that is now covered (stale), so the
list can only shrink.

### Run time

Measured with the draft: 71 sets checked against `permutations()` in **10 ms** (whole `tsx --test` run
0.7 s wall, under `ci/capped.sh 2`). The full rule set is about 23 tuples x 6 alpha x (1 + 2 gen + 1 ench +
1 doll) x 2 a2c, plus the closed non-object products and ~12 global sets: a few thousand map compares,
well under 1 s. `permutations()` itself only reads `captured-keys.txt` and `postprocessor.cpp`. No
g++, no glslang, so it runs in the peer image's `npm test` too; it must `skip` when `wasm-build/webgpu/`
or `play/index.html` are absent (copy-of-`server/` rule).

### Plugging in

- Lives next to `webgpu-wgsl.test.ts` and uses the same `loadPerms` import; the tier/switch read reuses
  `test/pagecut`. One test file, `--test-concurrency=2` unaffected.
- `wgsl-out-fresh.test.ts` already proves the baked WGSL matches `permutations()`; the checker proves
  `permutations()` matches what the engine can ask for. Together they close the chain
  page defaults -> engine keys -> hand list -> baked WGSL.
- Telemetry (`missModules`, OT3-1793) stays the field backstop: any key it reports becomes a manifest or
  rule fix plus an allow-list removal.

## Draft result (scratch, not committed)

Draft: `~/opentes3-work/gfx-diffs-combined/keychecker313/webgpu-keycheck.test.ts` (R0-R5 subset over the
pass 306 tuple list inline; `KC_ROOT=<tree>`, `KC_STRICT=1` to assert). On head `433b19694`:
**71 sets, 52 missing.** The misses confirm passes 306 and 312: the flora GEQUAL blend+test tuple, env on
unit 3, NIF glow on unit 1, blended dark+additive, all G1-G9 generated-normal sets, enchant on alpha /
dark / UV-animated tuples, and FORCE_OPAQUE for dark/env/glow/untextured-blended. Caveat: the draft
over-generates R3/R5/R6 (no class or folder filter yet), so some of the 52 are not reachable in retail;
the real tool's manifest folder sets and the `classify` read remove those. None of these keys are in
the WebGPU bake on this head (the pass 305-307 permutation batch has not landed in `permutations.mjs` here).

## Cost, risk, priority

- Effort: 1-1.5 days (keycheck.mjs + switch lint + nif-tuples.mjs port + allow list + test). No rebake,
  no new assets, no licensing issue (the manifest holds counts and slot tuples, no retail bytes).
- Risk: none at run time (test only). A too-wide rule set fills the allow list; keep each rule cited to
  its engine line so review can trim it.
- Priority: **P1**, ahead of adding more keys by hand: it turns top-5 item 3 (miss-fallback hardening)
  from a per-pass hunt into a test. Candidate Backlog ticket linking OT3-1065.
