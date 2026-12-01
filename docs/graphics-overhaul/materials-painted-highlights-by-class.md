# Painted highlights: a per-class default with a short exception list, not a per-texture test

Area: realism track R5 (materials), the M2 flag of `materials-glass-metal-classes.md` and the K2 hair highlight of
`skin-hair-eyes-heads.md`. Priority: **P2** (it decides how M1/M2 ship; no cost of its own). Researched 2026-12-01
(tenth standing agent, pass 13) on all 4,839 textures in Morrowind.bsa, Tribunal.bsa and Bloodmoon.bsa (4,672 decoded:
DXT1/3/5 and RGB, each at its mip of at most 256 px), with contact sheets of the hits looked at by eye. Related:
OT3-1157 (generated normal and gloss), OT3-1150 (skin and hair), OT3-1158 (upscaling).

## Why it matters

M2 lowers the added specular (x0.35, roughness +0.15) on textures whose shine is already painted into the albedo, so a
silver cuirass does not show two highlights, one painted and one moving. `materials-glass-metal-classes.md` step 1
proposed the list as "more than 1% of pixels over luma 200", and pass 12 tried a speck test. Both catch the wrong
things: snow, white fur, stitching, lichen, parchment and the gritty Dwemer ruin walls.

## Measured

**Detector (final form):** a pixel is a highlight candidate when its luma is at least `max(170, median + 80)` and its
saturation is under 110/255 (bright and whitish against the texture's own median). Connected groups (8-neighbour,
wrapping) of 6 px up to 3% of the texture count when their peak stands 60 levels or more above an 8-px box blur (a
highlight is brighter than what surrounds it, a pale area is not). The score `q` is the counted pixels' share.
`q >= 0.5%` is "painted", `0.1-0.5%` "weak".

Two earlier forms failed, on the sheets: a local-contrast test at luma 110 / +28 flags 1,600 specks on every Dwemer
wall (grit, not shine); a speck-to-streak ratio rejects real chrome, because painted armour highlights are broad soft
bands, not specks.

| group | textures | painted (`q >= 0.5%`) | weak | none |
|---|---|---|---|---|
| worn and carried metal (`tx_a_*`, `tx_w_*`, not cloth, leather, wood, bone, glass) | 515 | 362 (70%) | 66 | 87 (17%) |
| worn and carried glass | 31 | 26 | 3 | 2 |
| chitin, bone and netch gear | 93 | 66 | 17 | 10 |
| hair | 112 | 68 (60%) | 14 | 30 |
| heads and bodies (`tx_b_n_*`, not hair) | 386 | 132 (34%) | 56 | 198 |
| clothing and jewellery (`tx_c_*`) | 469 | 134 (28%) | 54 | 281 |
| Dwemer architecture (`tx_dwrv_*`) | 68 | 25 (36%) | 11 | 32 |
| other metal objects (fittings, lamps, plates, silverware) | 121 | 12 (9%) | 6 | 103 |
| rock, cave, floor, wood, plaster, plants | 499 | 46 (9%) | 35 | 418 |

By gear material (painted / weak / none): silver 21/0/4, ebony 24/5/3, daedric 31/17/10, glass 26/3/2, steel 27/3/4,
iron 23/4/12, Dwemer 13/2/6, chitin 27/0/4, bone 27/11/1, orcish 20/2/0, Imperial 23/3/7, Nordic 19/4/8, Indoril
18/4/7, bonemold 17/8/1, templar 11/2/0.

**What the sheets show:**

1. **Gear is painted chrome almost everywhere.** Silver, steel, glass, orcish, chitin: bright soft bands across the
   plates, painted from one imagined light above. The detector undercounts the dark materials: ebony and daedric
   sheen is mid-grey (luma 120-160), under the 170 floor, so most of their 13 "none" are painted too (the ebony shield
   and pauldron sheets show soft sheen the detector only half marks).
2. **Architecture metal is matte.** `tx_metal_*`, `tx_brassmech_*`, `tx_daed_metal_*`, `tx_rustedmetal00`, Mournhold's
   `tx_mh_metal_*`: patina, rust, flat bronze, no painted shine (9% flagged, and those are trims with a pale edge).
   These are where M1's computed highlight adds the most.
3. **The Dwemer ruins are not painted.** The 25 flagged `tx_dwrv_*` textures (walls, `obsrv*`, trims) are grit:
   single bright specks across weathered bronze, or pale trim bars. No shine bands. So the earlier class table's
   "Dwemer: painted list applies" was wrong for architecture: they take M1's full highlight. But their grit is a
   specular-aliasing risk (sparkle under a moving light), so their roughness must stay at or above 0.5 and the
   generated normal map must use the cleaned height of `normals-generated-quality.md` (the 4-px DXT grid blur).
4. **Hair is painted in 60%**, as real sheen bands (Nord, Breton, Imperial, Orc, Argonian sets): K2's Kajiya-Kay
   highlight on those should be scaled down the same way (x0.5), or the hair shows two highlight bands.
5. **Outside the specular classes the hits are noise:** white fur on Khajiit faces, eye whites and teeth, stitching on
   trousers, snow on Bloodmoon rocks, lichen. The exception is satin and silk (`tx_c_pants_exquisite_*`,
   `tx_c_shirt_extrav_*`): real painted sheen, but cloth has no added specular in any note, so nothing to scale.

**Consequence:** a per-texture list is the wrong shape for M2. False positives outside the specular classes are
harmless (M2 only scales a class's own specular, and matte classes have none), and inside the gear classes the
painted share is 70-95% with the misses mostly dark sheen. A class default plus a short exception list is right.

## Proposal

**P1. M2 by class.** In the class table of `materials-glass-metal-classes.md`, `painted` becomes a class property:

| class | painted | why |
|---|---|---|
| gear metal: silver, steel, iron, orcish, Imperial, Nordic, Indoril, templar, daedric, ebony, Dwemer (`tx_a_*`, `tx_w_*`) | yes | 70-95% painted |
| gear glass and crystal | yes | 26 of 31 |
| chitin, bonemold, bone gear | yes, at x0.6 | painted, but a lacquer, not chrome |
| hair (K2) | yes, at x0.5 | 60% painted bands |
| Dwemer architecture (`tx_dwrv_*`), architecture metal, lamps, silverware | **no** | matte patina; roughness at or above 0.5 |
| potion bottles | 5 of 10 (as the glass note found) | per texture |

**P2. A short exception list, by name, generated once.** Gear textures with `q < 0.1%` and a bright median (not dark
sheen: median luma over 90): 29 names (`tx_w_arrow`, `tx_w_katana_blade`, `tx_w_dagger_iron_blade`, `tx_a_indoril_helmetmask`, two Chrysamere parts...), `painted: false`. Dark gear (median luma under 90) keeps the class
default, since its sheen is under the detector's floor (64 such gear textures). Everything is names only (no texture content ships).

**P3. Grit guard for M1.** For any metal class with a high speck density at the detector's local test (more than 10
specks per 1,000 px at the loose test, luma 110 and +28 over a 4-px box blur, groups of at most 9 px: 38 of the 68
`tx_dwrv_*` textures, 495 textures in all, of which 77 gear and 4 architecture metal), roughness `max(class, 0.55)` and the specular AA term of the glass note on.

## How-to

Files: `files/data/materials/materials.yaml` (the class table of `materials-pbr-lite.md` and
`materials-glass-metal-classes.md`), its loader beside `components/nif/meshfixes.cpp`, a host tool
`wasm-build/tools/painted-scan.py` (new, offline), `files/shaders/lib/light/util.glsl` and
`files/shaders/compatibility/objects.frag` (the `painted` scale is a uniform the class already carries), the K2 hair
shader block of `skin-hair-eyes-heads.md`.

1. **Tool** (`wasm-build/tools/painted-scan.py`, Python with Pillow, run by hand on a retail install; nothing at build
   time): decode each texture at its mip of 256 px or less; compute `q` exactly as above (`max(170, median + 80)`,
   saturation under 110, 8-neighbour groups of 6 px to 3% with a peak 60 over an 8-px box blur), the median luma and
   the speck density (luma 110, +28 over a 4-px box blur, groups of at most 9 px, per 1,000 px). Print, per class glob of
   `materials.yaml`: the painted share, the names with `q < 0.1%` and median over 90, and the names with speck density
   over 10 per 1,000. A run takes about 10 s on 16 cores (4,672 textures).
2. **Data:** in `materials.yaml`, add `painted: <scale>` per class (1 = none, 0.35 gear metal and glass, 0.6 chitin and
   bone, 0.5 hair), `painted-except:` the 29 names from step 1, and `grit:` the speck-dense names (roughness floor
   0.55). Commit the names only.
3. **Loader:** parse the three fields; a texture in `painted-except` takes scale 1; one in `grit` takes
   `roughness = max(r, 0.55)`. Host test (`components/nif/` gtest beside the mesh-fix one, or a server test that parses
   the YAML): the class lookup returns 0.35 for `tx_a_silver_cuirass`, 1 for `tx_dwrv_wall60` and the grit floor for it,
   0.5 for `tx_b_n_nord_f_hair01`.
4. **Shader:** none new: M2's `specular *= paintedScale; roughness += 0.15 * (1 - paintedScale) / 0.65` reads the
   uniform. K2 multiplies its two lobes by the hair class's scale.
5. **Test:** s1280's `balmora-mages` (silver and steel on display) and an Arkngthand or Mzahnch still (Dwemer
   architecture), plus a character frame in steel armour, at hours 12 and 22, `?painted=0` against default. **Pass:**
   on the gear, at most one bright band per plate in the default frame (two in `painted=0` is the expected failure);
   on Dwemer walls, a broad highlight that moves between two light positions and no single-pixel sparkle between
   consecutive frames (diff of two frames 1/30 s apart, less than 0.1% of wall pixels change by more than 40 levels).

**Cost per tier:** nothing at run time beyond M1/M2 (a uniform per class; same on every tier). Offline: one 10-second
scan. Download: about 1 KB more YAML. Licences: names only, no texture content. **Needs:** ships with M1/M2 (engine
rebake: loader and shaders, both renderers); no peer rebuild.
