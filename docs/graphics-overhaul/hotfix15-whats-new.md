# Hotfix 15: what's new on screen (release note draft, pass 285, player half updated pass 298)

> **Out of date (pass 347): do not publish.** The players' text is [`../RELEASE-NOTES-2026-12-25.md`](../RELEASE-NOTES-2026-12-25.md); what really changes, by tier, is in [`release-look.md`](release-look.md). Wrong below: the view on high grows by half, not to twice; built-in graphics see **less** far than today; there are no sun rays indoors (OT3-2146); "contact shadows" here means the soft shade in corners; low does change a little.

Two halves. **Part 1** is for players: plain words, ready to post in Discord or on the landing page. **Part 2** is for the
maintainer: tickets, commits, proof and rollback. Nothing here appears in the game itself: the HUD stays vanilla, with no
in-game notice, banner or setting hint. Players hear about the switches from this note, from Discord, or from support.

Status when written (2026-12-10, head `920933a34`): every item below is committed on `OpenTES3`. It is **not baked, not proven
and not live**. Publish Part 1 only after the hotfix-15 proof window passes and the deploy is confirmed. If the proof cuts an
item (cut order in Part 2), delete its paragraph from Part 1 first.

---

## Part 1: for players

### What changes

Morrowind in your browser gets a lighting and water update. It still looks like Morrowind, with sharper light and better water.
What you see depends on how strong your computer is. The game picks a quality level (low, mid or high) on its own when it starts.

- **Sun rays (high).** When you look toward the sun through trees, cliffs or a gap in an ash storm, soft rays of light
  stream across the screen. Indoors, bright windows cast light shafts. They appear by day only.
- **Distance haze (mid and high).** Far hills and valleys fade into the sky's colour the way they did in the original game,
  so the land has depth again. Foggy nights are thicker. Nothing close to you changes.
- **Real water (mid and high).** Shallow water shows moving sunlight patterns on the bottom. The water's colour changes
  with depth and with the place: the Bitter Coast swamps look different from the open sea. Waves leave a band of foam at
  the shore, and the view from underwater is tinted by the time of day and the region.
- **Brighter light, and eyes that adjust (mid and high, dedicated graphics cards only).** Bright skies and torches keep
  their detail instead of turning flat white. Step out of a dark tomb into daylight and the view is bright for a moment,
  then settles, as your eyes would.
- **Contact shadows (mid and high).** Corners, the spaces under tables and the places where objects touch the ground get
  a soft shade, so things look like they sit in the world instead of floating on it. This shows most on overcast days and
  indoors.
- **Richer surfaces (mid and high).** Stone, wood and metal catch the light by their material, with fine surface detail
  generated from the original textures. Lamps, the sun and bright skies get a soft glow (bloom).
- **See further (high).** The view reaches twice as far on powerful machines (built-in graphics stay at the old distance).
- **Softer shadows up close (mid and high).** Shadow edges near you are smooth instead of stair-stepped.
- **Faces and skin (mid and high).** Faces, arms and creatures in dim rooms get a soft warm fill and a faint rim of light,
  so they no longer look like grey clay. Armour and clothes are unchanged.
- **Interiors like the original.** Fog, lamps and underwater range indoors are back to how vanilla Morrowind looked, and
  indoor pools reflect nearby lamps instead of a sun that is not there.
- **Cheaper coasts.** Sea reflections show only the sky, as they effectively did before, at a fraction of the cost.
- **Grass (trial, off by default).** Procedural grass on the green regions; try it with `?grass=1` and tell us how it runs.
- **A faster renderer for everyone.** The game now uses your browser's newer graphics system (WebGPU) wherever it
  works. If your browser or graphics card can't use it, the game switches back to the older system (WebGL2) by
  itself. You don't need to do anything.
- **Laptops are protected.** On a laptop or PC with built-in graphics (Intel, or AMD's built-in graphics), the game turns
  off the sun rays, contact shadows and the bright-light mode, and keeps shadows and view distance a step lower. This
  keeps the game smooth and stops it freezing at start-up on those machines. The distance haze and the new water stay on.

### What you get on your machine

| your computer | quality the game picks | what's on |
|---|---|---|
| Gaming PC or laptop with a dedicated graphics card (NVIDIA, AMD Radeon, Intel Arc) | usually **high** | everything: sun rays, haze, water, bright light + eye adjustment, contact shadows |
| Mid-range PC with a dedicated card | usually **mid** | haze, water, bright light + eye adjustment, contact shadows (no sun rays) |
| Laptop or PC with built-in graphics (Intel UHD/Iris, AMD built-in) | **high** or **mid**, kept lighter | haze and water only; lower shadows and view distance |
| Older or weaker machine, low memory, phone-class hardware | **low** | same as before this update: nothing new turned on |

### Turning things off

Every new effect has its own off switch. Add it to the end of the game's address and reload:
`https://play.opentes3.com/play?godrays=0`. To use more than one, join them with `&`:
`https://play.opentes3.com/play?godrays=0&ssao=0`. The setting applies to that page load, so keep the link as a bookmark.

| to turn off | add |
|---|---|
| sun rays | `?godrays=0` |
| distance haze | `?volfog=0` |
| contact shadows | `?ssao=0` |
| bright light and eye adjustment, all of it | `?hdr=0` |
| only the eye adjustment (keep the bright light) | `?adapt=0` |
| new water: sun patterns / underwater colour / shore foam | `?caustics=0` / `?uwcolor=0` / `?foam=0` |
| surface detail and material lighting / generated detail maps | `?pbr=0` / `?genmaps=0` |
| glow around lights (bloom) | `?bloom=0` |
| the longer view distance (pick your own) | `?vd=12288` |
| softer near shadows | `?shadowpcf=0` |
| skin warmth and rim | `?skin=0` |
| indoor pool lamp reflections | `?iwglint=0` |
| grass (turn ON, trial) | `?grass=1` |
| the new renderer (go back to the older one) | `?renderer=webgl2` |
| the laptop protection (if you know your machine can take it) | `?igpucap=0` |
| choose your quality level yourself | `?tier=low`, `?tier=mid` or `?tier=high` |

The same switches with `=1` turn an effect on where the game left it off, for example `?godrays=1` on a mid machine.

### If the game runs badly: try these in order

1. **Contact shadows off:** `?ssao=0`. They cost the most of anything new.
2. **Bright light off:** add `&hdr=0`.
3. **Shorter view and no glow:** add `&vd=12288&bloom=0` (high machines).
4. **Sun rays off:** add `&godrays=0`.
5. **Still slow? Drop a quality level:** `?tier=mid`, or `?tier=low` for the game as it was before this update.
6. **Black screen, flickering or a crash at start-up:** `?renderer=webgl2`. If that fixes it, please tell us your browser
   and graphics card in Discord so we can fix it for everyone.

If you play on a laptop with built-in graphics, the game already did most of steps 1 to 4 for you. Start at step 5.

---

## Part 2: for the maintainer

### What ships and where it lives

| item | tickets | commit(s) | switch in `play/index.html` | default |
|---|---|---|---|---|
| god rays (high) + aerial haze (mid/high) | OT3-1115, OT3-1186 | `6d5f00c1b`, `7a2de98b6` (features), `355639e45` (`VOLFOG_TIER_DEFAULTS = true`) | `?godrays=0|1`, `?volfog=0|1` | TIER rows: godrays high, volfog mid/high |
| real water | OT3-1306/1315/1335/1356/1147 | `0684fca3d`, flip in `8be17efb2` (`REALWATER_TIER_DEFAULTS`) | `?caustics=`, `?uwcolor=`, `?foam=` | mid/high; low keeps colour 1 |
| HDR float scene + filmic + eye adaptation | OT3-1110 | `1bd7910d8`, flip in `8be17efb2` (`OMW_HDR_TIER_DEFAULTS`) | `?hdr=0|1|tier`, `?floatscene=`, `?filmic=`, `?adapt=` | mid/high, dGPU only (`omwHdrTierDefault`) |
| SSAO | OT3-1192, OT3-1133 | `ad7bbb919`, flip in `8be17efb2` | `?ssao=0|1|force` | mid/high |
| iGPU cap | OT3-1499, OT3-1500 | `3cf6baf4a` (rank2-all-r2), s1614 `cdb44dd97` | `?igpucap=0`, any `?tier=` skips it | iGPU: shadow 2048, vd 12288, no godrays/SSAO/HDR by default |
| WebGPU default | (row 29) | config, live since 2026-12-09 23:3x UTC | `?renderer=webgl2|webgpu|auto`; live `webgpu-off` kill file | all six families via GET /worlds |
| FXC loop-sample fix | OT3-1498 | test `920933a34`; textureLod fix in eyeadapt/godrays/ssao **must land before the bake** (pass 283/284) | n/a | n/a |

Wording checks for Part 1, against the code on `920933a34`: TIER rows at `play/index.html:3667-3669`, the `?volfog`/`?godrays`
parse at :3722-3724, water :3824-3826, SSAO `?ssao=0` honoured at :4102, HDR :4125/:4137, the cap in `omwTierGpuCap`
(:2204, skipped by `?tier=` or `?igpucap=0`). "Built-in graphics" in Part 1 means the `igpu` class of `omwGpuClass`.

### Before the note goes out

- The FXC textureLod fix (eyeadapt, godrays, SSAO) is on `OpenTES3`, and `omwfx-fxc.test.ts` passes. Without it, Windows
  WebGPU (D3D/FXC) players can fail to compile those three effects.
- One engine bake (TEST_HOOKS) with the WGSL bake, then the proof window in `~/opentes3-work/hotfix15-graphics-proof.txt`
  on 1 lane: s989 combined off/on, high + mid, WebGL2 + WebGPU; s990 stills for 1306, 1335, 1110, 1192, 1115, 1186 on both
  renderers; s1613 both legs (fallback); s1614 both legs (iGPU cap). Verdicts go in `~/opentes3-work/gfx-proof-verdicts.md`.
- If a tier is over its budget (`perf-budget.md`: high +2.0/+3.0 ms p50/p95, mid +1.0/+1.5), cut in order: high SSAO > HDR > god rays >
  water; mid SSAO > HDR > water > haze. Remove each cut item's paragraph, table cell and switch row from Part 1.
- Production build with `deploy/build-prod.sh`, and set the engine pin before the deploy (`enforce = "refuse"`).

### Rollback

- **One player:** the URL switches in Part 1. Support's first answer is `?ssao=0`, then `?tier=mid`, then `?renderer=webgl2`.
- **All players, renderer:** restore `webgpuFor` from `config.toml.bak-webgpu-all` (or set `opt-in`) and restart opentes3-mp,
  or drop the `webgpu-off` file. No rebake.
- **All players, an effect:** set its flag back to false (`VOLFOG_TIER_DEFAULTS`, `REALWATER_TIER_DEFAULTS`,
  `OMW_HDR_TIER_DEFAULTS`, the SSAO chain default), then rebake and deploy. A whole release: `deploy-compose.sh` keeps `:prev`
  (images only).

### Watch after shipping

`[telemetry]` `fps`, `worstFrameMs`, `frameMs`, split by `tier=`, `renderer=` and `gpu=`. Look for igpu sessions that still
report godrays/SSAO (a cap miss), fallback counts to WebGL2 by browser family (Firefox is the risk named in pass 271), and boot
hangs on iGPU (the reason the cap exists). Player reports of "too dark at night" or "washed-out sky" go against HDR (row 31).
