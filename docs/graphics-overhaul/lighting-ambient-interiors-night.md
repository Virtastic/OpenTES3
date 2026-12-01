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

## How-to

Correction (2026-12-01, how-to pass): `minimum interior brightness` is a luminance floor, not a
uniform lift. `RenderingManager::configureAmbient` (`renderingmanager.cpp:551-580`) scales a cell's
ambient up to the floor only when its relative luminance is below it (and only with classic falloff
off), so brighter cells are untouched. The flattening hits the dark cells: dungeons, caves, ruins.

### H1 (Improvement 1, P2): night ambient multiplier, page only, no C++

The night ambient is game data: the ten `fallback=Weather_<W>_Ambient_Night_Color,r,g,b` lines of
`fsroot/openmw.cfg` (lines 261-521). `weather.cpp:159-162` reads them into `mAmbientColor`, `:1305`
interpolates by hour, and `:914` hands the result to `RenderingManager::setAmbientColour`. Every boot
path rewrites `/openmw.cfg` before `main()`: MP demo `:2934`, SP demo `:3370`, local files `:4681`,
hosted `:4803`. `Fallback` keeps the last value per key (`components/fallback/validate.cpp:268`).
So the page can scale those lines without a rebake.

1. In `play/index.html`, add `__omwScaleNightAmbient(text, pct)`. It multiplies each channel of the
   ten `_Ambient_Night_Color` lines by pct/100, rounds, clamps to 0-255, and leaves every other line
   byte-identical. Call it once in `Module.onRuntimeInitialized` (`:4989`), which runs after every
   run dependency (`mp-cfg`, `sp-cfg`, `mw-local`, `mw-data`) and before `main()`. Log
   `[cfg] nightamb <pct> (<n> weathers)`.
2. Key: `?nightamb=N` as an integer percent (100 = vanilla, writes nothing), because s990 switches
   are integers. The default stays 100 until the maintainer picks a value; the cost is zero, so
   every tier gets the same value. Leave `gamma = 1.2` (`:3012`) alone.
3. Test: add `server/test/nightambient.test.ts`. Lift the helper out of the page with `vm` (as
   `webgfxsettings.test.ts` does) and run it on `fsroot/openmw.cfg`. Check: exactly 10 lines change
   at 130, nothing changes at 100, values clamp at 255, and the `Sky_`/`Fog_`/`Sun_Night_Color`
   lines are untouched. Skip when `play/` is absent.
4. s990 setup: in `wasm-build/look-ab.mjs`, add `PAGE_ONLY.nightamb = [130, 160]` and a TICKETS
   entry `{ weather: 'clear', hour: 23, views: ['street', 'ground', 'shore'] }`. Its variants are
   high-base, high-nightamb130, high-nightamb160, mid-base (baseline) and mid-nightamb130.
   - Bump the ticket count in `server/test/lookab.test.ts:58` ("seven tickets").
   - PAGE_ONLY switches are not checked through `/settings.cfg`, so s990 must read the
     `[cfg] nightamb` line back instead.
5. s1280 run: `MEASURE_ON=1 SCENARIOS=s1280 DRAWUP_HOURS=night,dusk DRAWUP_PLACES=seyda-street,balmora-street,vivec-canton,isles-fields`.
   Adding `&nightamb=` to its client needs the `DRAWUP_QUERY` knob from
   `lighting-dark-to-light-s1280.md` Gap 3. s1280 launches with `&tier=` only
   (`s1280-visual-drawup.mjs:312`).
6. Before pictures: the s992 night stills (`webgl2-balmora-street`, `webgl2-region-south`).

**Pass:** at 23:00 in Clear weather, the s990 `street` and `ground` shots show walls separable from
the street by eye (about +8-15 levels in the lower third). The sky above the skyline moves less than
3 levels and the stars stay visible. The s1280 still control gains no finding. **Fail:** the sky
lifts, or the night reads as the 19:00 dusk anchor.

**Cost:** zero frame time, memory and download on every tier. **Needs:** an engine image rebuild of
the page layer only. `play/index.html` is copied in the runtime stage (`Dockerfile:103`), so the
wasm builder stage stays cached. No rebake, no peer rebuild (the peer does not render), no server
data. Both renderers pick it up, because it is data and not a shader.

### H2 (Improvement 2, P2): interior floor 0.15, after the tone curve

The tone curve from `post-tonemap-bloom-grading.md` comes first.

1. Change `play/index.html:3225` to `'minimum interior brightness = ' + (?intfloor/100 || 0.25)`,
   with `?intfloor=N` as an integer percent. Ship the 0.15 default together with the tone-curve
   chain.
2. In `look-ab.mjs`, add `SETTING_OF.intfloor = ['Shaders', 'minimum interior brightness', (v) => String(v / 100)]`.
3. In `webgfxsettings.test.ts`, check that the default is written and that `?intfloor=15` writes 0.15.
4. s990 views are exteriors only, so use s1280's interiors:
   `DRAWUP_PLACES=vivec-waistworks,balmora-mages,arkngthand DRAWUP_INTERIORS=all`, with
   `DRAWUP_QUERY=&intfloor=15` against the base. Add s992's `interior` view (Caius' house) as a
   second look.

**Pass:** candle pools stand out more against the far corners, the corners stay readable, and the
Arkngthand route stays navigable. **Cost:** zero on every tier. **Needs:** the page layer only.

### H3 (Improvement 3, P3): flicker, leave it

The only knob is `components/sceneutil/lightcontroller.cpp:48` (`updateRate = 15.f`, the vanilla
15 fps). Interpolating between ticks changes the vanilla feel. If the maintainer asks for it: engine
rebake, then judge on the s1280 `still` sequences of the interiors.
