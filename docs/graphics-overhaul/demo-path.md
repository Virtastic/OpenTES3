# The ?nomw free demo's graphics path (OT3-1065, pass 223)

Notes only. Read from code on OpenTES3 `97685ff3b`; no run.

## What we have now

- `?nomw` boots the example-suite package (OT3-1072: `openmw-demo.js` / `openmw-demo.data`, `window.__omwDemoBoot`,
  `play/index.html` ~2902 and ~6051) with `OPENMW_EXAMPLE_SUITE=1` and the baked `openmw.cfg` plus
  `content=mp.omwscripts` (~3473). Content: `openmw-template.omwgame`, `ExampleSuite.omwaddon`, `Land.esp`.
- **Tier defaults: the same.** The settings block after the content chain (F31 tier pick, viewing distance, water,
  culling, the Group C switches) has no `nomw` branch; the demo gets exactly the tier settings a retail boot gets.
  The only `nomw` conditions in the page are the title, the loading label, the package and the cfg append.
- **Assets.** 237 textures, nearly all menu/sky/water; world textures are the `WhiteFort*` set (which ship
  **their own** `_n` maps), `tx_sand_01`, `_land_default`, `Deadwoodbark`, `SkinHumanMale`; 41 meshes. No
  Bloodmoon snow/blizzard, no ash, no retail statics.

## Feature by feature on demo assets

| feature | keyed on | on the demo |
|---|---|---|
| generated normal/gloss maps (OT3-1157) | texture name heuristic + `materials.yaml` | `ImageManager::namesakeMapExists` checks the VFS **before** asking the generator, so the artist `WhiteFort*_n` maps win and nothing is generated for them. At level 2 a `_spec` gloss is still generated from the diffuse (the demo has none) and paired with the artist normal: harmless, a slightly different highlight. `classify` puts `whitefortstone/brick` in Stone, `tx_sand_01`/`_land_default` in Terrain, menu/sky/water/skin in Off. No error path: a missing diffuse returns `None`. |
| PBR-lite classes (`materials.yaml`, OT3-1181) | retail texture names | rules do not match; everything falls back to the name heuristic / `default:`. Looks plain, never wrong. |
| meshfixes (OT3-214/964/1075/1131) | mesh path + optional content hash | no demo mesh shares a retail path, so no fix applies; the hash guard would refuse a same-path mesh anyway. `attach:` (OT3-1350, off by default) keys on `ex_dwrv_steamstack00`, absent. |
| flora sway, collision fixes | retail mesh names | no-op. |
| weather / snow / ash / blight particles, Group C weather light (`?wxlight`) | weather records of the loaded game | the template's weather list drives it; no Bloodmoon records means no snow path is ever entered, so nothing references a missing texture. |
| sun glare, sky, moons | `tx_sun_05`, `tx_sky_*`, `tx_masser_*`, `tx_secunda_*` | all present under the same names. |
| water (`water00..31`, `ripple00..03`) | names | present. |
| HDR steps (OT3-1110, off by default), fades, shadows, SSAO | none (asset-agnostic) | same as retail. |

## Verdict

No feature errors or looks wrong on the demo's assets: the retail-keyed data (materials, meshfixes, flora,
attach) simply does not match and falls back to defaults, and the generator yields to the demo's own normal
maps. **No ticket filed** (nothing real). One thing worth keeping in mind, not a bug: the demo is what the
`?nomw` harness scenarios render, so a look/perf number taken on `?nomw` says little about retail (few textures,
artist normals, no generated maps for walls). Never use a `?nomw` run as look or GPU-cost evidence for a retail
feature.

- Cost/risk: none; no rebake, no assets, no licence concern (demo assets are their own, see
  `docs/DEMO-DATA-PROVENANCE.md`). Priority: P4 (informational).
