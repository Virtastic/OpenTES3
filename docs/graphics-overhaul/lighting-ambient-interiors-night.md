# Ambient, interiors, nights and the sun: what the web sets and what could be better

Area: lighting. Priority: **P2** (night readability and interior warmth; both are look calls for
the maintainer), **P3** (per-vertex vs per-pixel: already done).

## Current state (play/index.html `[Shaders]`, `[Video]`)

| setting | web | engine default | why (page comment) |
|---|---|---|---|
| force per pixel lighting | true | false | low-poly MW geometry looks faceted per vertex |
| clamp lighting | false | true | smooth quadratic point-light falloff ("modern look") |
| minimum interior brightness | 0.25 | 0.08 | 0.08 "reads near-black on the web build" |
| match sunlight to sun | true | false | specular and water glare follow the visible disc |
| apply lighting to environment maps | true | false | glass/enchant glow is lit, not fullbright |
| particle point lighting | true | true | smoke/fire not black quads |
| light radius multiplier | 1.75 (default) | 1.75 | |
| classic falloff | false (default) | false | |
| gamma (post `adjustments`) | 1.2 | 1.0 | "lifts shadows/midtones so dim areas are readable" |

- Per-pixel lighting is already the default on both renderers; the per-vertex vs per-pixel question
  is settled. Desktop OpenMW's "classic falloff = false" plus "clamp lighting = false" is what the web
  runs, so lamps have a soft, unclamped pool.
- **Nights are very dark.** The s992 night stills at 23:00 in Clear
  (`~/opentes3-work/logs/s992early-88b3e8a1-evidence/webgpu-walk/webgl2-balmora-street.png`,
  `webgl2-region-south.png`) are near-black below the skyline: the street, the walls and the
  trees separate only by a few levels. The live telemetry does not tell us how many players are out
  at night; the maintainer's "dark to light" report was partly night-time (OT3-1045 was a night
  town). Vanilla Morrowind nights are dark too, but on a CRT-era gamma; a modern sRGB display shows
  the same values darker.
- **Interiors** (s992 `webgl2-interior.png`, Caius' house): warm, readable, candle pools
  visible. The 0.25 floor lifts the cell ambient uniformly, so interiors read flatter (less contrast
  between a candle pool and the far corner) than vanilla's design.
- **Gamma is a post-process pow()** on the final LDR colour (`adjustments.omwfx`: contrast then
  `pow(rgb, 1/uGamma)`), so it lifts the sky, the fog and the HUD-less scene together; it cannot lift
  only the dark end.

## Improvement 1 (P2): lift the night with the weather's own numbers, not gamma

Morrowind's night look comes from each weather's `Sky_Night_Color`, `Ambient_Night_Color`,
`Sun_Night_Color` (Morrowind.ini fallbacks, read by `weather.cpp`). Rather than more gamma:
- A web-only multiplier on the night ambient (e.g. 1.3-1.6x on `Ambient_Night_Color` for every
  weather, applied in `WeatherManager` when building the night colours), so ground and walls read at
  night while the sky stays dark and the stars stay visible. Tunable by a page key (`?nightamb=F`)
  for an s990/s1280 night A/B before any default changes.
- Keep `gamma` at 1.2 (it is the player's Options slider baseline).
**Cost:** 1-2 days with an A/B. Frame time none. **Risk:** the look (a decision for the
maintainer: "the look must stay Morrowind"); multiplayer none. **Needs:** engine rebake (C++) or,
if done as fallback values, only the page/`openmw.cfg` fallback layer (no C++): check whether the
web's `openmw.cfg` fallback keys can be overridden from the page before choosing the C++ route.

## Improvement 2 (P2): interiors -- contrast instead of a flat floor

Replace the flat `minimum interior brightness = 0.25` with a smaller floor (0.15) plus a gentle
tone curve in the post chain (see `post-tonemap-bloom-grading.md`): dark corners stay readable while
candle and lantern pools keep their contrast. Judge on the s1280 interiors (Vivec Waistworks, the
Balmora Mages Guild, Arkngthand) at the same pose. **Cost:** 1 day of A/B once the tone curve exists.

## Improvement 3 (P3): torch and flicker

Flicker runs at 15 fps like vanilla (`lightcontroller.cpp:49`), and the carried torch is a point light
moving with the player. Nothing broken. A smoother flicker (interpolated at frame rate) is an option
but changes the vanilla feel; leave it.

## Not proposed

- Image-based lighting, GI, light probes: not Morrowind's look, expensive, and nothing in the data to
  drive them.
- Point-light shadows: see `shadows-reach-softness.md`.
