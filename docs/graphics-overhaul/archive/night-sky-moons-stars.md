# Night skies: moonlight from the moons, crisp stars, moon halos and a moon path on the water

Area: realism track R8 (sky) and the night half of R1 (HDR). Priority: **P2**. Refines OT3-1142 (moonlit nights:
scale the night light by the moons' phase) with what the moon model actually does over a month, and adds the stars and
the moons' own look. Goes with OT3-1136 (night light off the horizon), OT3-1146 (night shadow floor), OT3-1113
(night readability), OT3-1104 / OT3-1110 (dither, HDR) and `sky-scattering-from-weather-colours.md`. Researched
2026-12-01 (sixth standing agent): engine code, the fallback table in `fsroot/openmw.cfg`, the night sky meshes and
textures read from the BSAs, the moon model ported to a scratch script and run over 96 in-game nights, and s992's
23:00 frames (`~/opentes3-work/logs/s992early-73ca34a1-evidence/webgpu-walk/`).

## Today (code read)

- **The night light is a second sun, not the moons** (as the archived `shadows-night-light-and-band.md` found):
  `WeatherManager::update` (`weather.cpp:862-893`) runs the same directional light east to west across the night
  (`sunDir = (-400 * orbit, 75, -100)`), with the weather's "Sun Night Color" (Clear: 59, 97, 176, a strong blue)
  whatever the moons do. Shadows, the water's specular glint and the post-processing sun position all follow it.
- **The moons are drawn but light nothing.** `MoonModel::calculateState` (`weather.cpp:410-419`) gives each moon an arc
  angle (0-180 degrees from its rising horizon), the axis offset (Masser 35, Secunda 50), a phase (8 phases of 3 days)
  and an alpha; `Moon::setState` (`skyutil.cpp:1162-1181`) turns that into a direction:
  `rotX(angle) * rotZ(axisOffset) * (0, 1, 0)`. Masser is 512 px (DXT3), Secunda 256 px.
- **Stars:** `sky_night_01.nif` (or `_02` when present) holds seven layers on a dome of radius 2000: the star field
  `Tx_Stars` (512 px DXT3, mips), three constellation layers (`Tx_Stars_Mage`, `_Warrior`, `_Thief`, 256 px) and three
  nebulae (128 px; `sky_night_02`'s nebulae uncompressed without mips). Their opacity is `nightFade * glareView`
  (`sky.cpp:851`): they fade in from an hour after sunset over 2 hours and show only in weathers with a glare view
  (Clear, Cloudy, part of Foggy); overcast, rain, ash, blight and snow hide them.
- **Night sky colour:** Clear 9, 10, 11 (under 4% grey), the same as the fog colour, so the night sky is one flat,
  nearly black 8-bit value down to the horizon (the band-prone range OT3-1104 dithers).

## What the data gives (measured)

**The moons over 96 nights** (20:00 to 06:00, 0.1 h steps; "up" = alpha above 0.5 and not the new phase):

| | share of night time |
|---|---|
| Masser up | 50% |
| Secunda up | 44% |
| both up | 42% |
| **no moon at all** | **48%** |

When Masser is up it is mostly bright: waxing gibbous 25%, full 22%, first quarter 22%, waxing crescent 14%, waning
gibbous 9%, third quarter 7%, waning crescent 1%. It is high when it is up: 50 to 127 degrees along its arc (10th to
90th percentile, median 88), never near the horizon. A moonlight index (Masser's lit fraction times its alpha, plus
Secunda weighted by its smaller disc, (20/55)^2) has median 0.25, 90th percentile 1.0, and is under 0.1 on half the
night time.

So half the night is moonless while the scene is lit as if by a full moon from a point that is not in the sky; and on
the other half, the light comes from the wrong place (the second sun's track, not where Masser hangs).

**Stars are magnified.** The star field gets about 9.9 texels per degree (the constellations 9, the nebulae 1.5-3.9).
At 1080p with OpenMW's 60-degree vertical field of view the screen has 18 pixels per degree, so every star texel is
stretched over about 1.8 pixels (2.4 at 1440p): the 831 stars of `Tx_Stars` (1-2 texels each, a few up to 5) turn into
soft 2-4 px blobs, dimmer at their peak than the texel. In the harness frames (1280x633, about 10.5 px per degree)
they are near 1:1, which is why s992's 23:00 frames show neat small dots; players at 1080p and above see them softer.

**s992 at 23:00 (Clear):** the stars and the nebula streaks show; the sky is flat black down to the skyline; no moon
in view at those poses.

## Proposal

**N1 (P2). Moonlight comes from the moons.** At night the directional light's direction is the brightest visible
moon's direction (the `Moon::setState` vector of Masser when it is up, else Secunda's), and its strength is
`night = base * (0.55 + 0.45 * moonIndex)`, `base` the weather's Sun Night Color, `moonIndex` the measured index
above (clamped to 1). Half the strength stays on moonless nights (starlight and airglow, and the game must stay
playable: OT3-1113), so the darkest night is 0.55 of today's and a full Masser is today's. Shadows then point away
from the moon a player can see, and fade with it: shadow strength times `moonIndex` (with OT3-1146's floor) so a
moonless night has soft, faint shadows instead of hard ones from nowhere. Because Masser is never under 50 degrees
of its arc while up, the light also stays off the horizon (OT3-1136's problem) whenever a moon drives it; while both
moons are down, the direction stays at the last moon's position (or straight overhead tilted 30 degrees) and only the
base strength applies. Transitions over 10 minutes of game time so a moonrise never pops. This is OT3-1142 made
concrete, plus the direction.

**N2 (P2). A moon path on the water.** (Pass 322: not so. The glint is multiplied by `glareFade`, 0 at night, so there is none today and N1 alone
adds none; [`../night-light-from-masser.md`](../night-light-from-masser.md).) Nothing to add once N1 is in: the water's specular (`water.frag:188-199`) and
scattering already follow the directional light, so the glint moves under Masser and the bright path on the sea
points at the moon. Under today's code it sits under the invisible second sun. (Scale the night specular by
`moonIndex` too, so a moonless sea has no glint.)

**N3 (P2). Crisp stars.** In the sky shader's night layer, when the star texture is magnified (screen pixels per
texel `m = 1 / max(fwidth(uv * texSize))` above 1), sample the nearest texel and shape it as a point: brightness =
`texel * exp(-d^2 / (2 * 0.6^2)) * min(m * m, 4) * 0.5`, `d` the screen-space distance in pixels to the texel centre.
Each star becomes a sharp 1-2 px point that keeps about its total brightness; at `m <= 1` (low resolution, the
harness) nothing changes. In the HDR scene (OT3-1110) the star layer is written at 1.5-2x so the filmic curve keeps
stars bright while the sky stays dark.

**N4 (P3). Scintillation near the horizon.** Each star (hash of its texel coordinate) flickers by up to 25% at 2-6
Hz, scaled by `1 - elevation / 60 degrees`, so overhead stars are steady and low ones twinkle, as in a real sky. A
few ALU; the 1-2 px points of N3 make it read as twinkling rather than noise.

**N5 (P3). Moon halos.** Around each visible moon, an additive radial glow in the sky shader: radius about 6 moon
radii, `strength = 0.08 * moonIndex * (1 - cloudCover)` (cloud cover from the weather's cloud texture alpha at that
point), tinted with the moon's own colour; in Cloudy weather a ring at 4 radii brightens the clouds near the moon
(the moon's version of the sky note's S3 silver linings). Masser's large disc with a faint aureole is the "Morrowind
night" image, made physical. Ash and blight weathers hide it (no glare view).

**N6 (P3). Night sky gradient.** The sky note's S1 horizon curve applies at night too: the horizon lifts by about 2%
(airglow and the towns' light), so the land's silhouette separates from the sky; dithered (OT3-1104) so the gradient
does not band. The sky textures (`tx_sky_*`, the cloud layers: 512 px, uncompressed, no mips) are minified hard
toward the horizon; check they are on OT3-1070's mip list.

**Not proposed:** a Purkinje blue shift (Morrowind's night light is already strongly blue, 59, 97, 176; adding more
would push the art past recognition), real star catalogues or a Milky Way texture (new art; Tamriel has its own sky
with the three constellation layers), moon phases with an earthshine term (the phase textures already carry it).

## How-to

Files: `openmw/apps/openmw/mwworld/weather.cpp` and `.hpp` (`update` `:800-930`, `MoonModel`), `openmw/apps/openmw/mwrender/renderingmanager.cpp`
(`setSunDirection` `:603-620`, `setSunColour`), `openmw/apps/openmw/mwrender/sky.cpp` and `skyutil.cpp` (moon state,
the night layer updater), `fsroot/resources/shaders/compatibility/sky.frag` (or the sky's shader when shaders are on)
and its `openmw/files/shaders/compatibility/` mirror, `fsroot/resources/shaders/compatibility/water.frag` (N2 scale),
`wasm-build/webgpu/permutations.mjs`, `play/index.html`.

1. **Moon direction and index (N1).** In `MoonModel`, add `osg::Vec3f direction(const TimeStamp&)` with the exact
   `Moon::setState` maths (move it to a shared helper so the sky and the light can never disagree) and
   `float lightIndex(const TimeStamp&)` = lit fraction of the phase (Full 1, gibbous 0.75, quarter 0.5, crescent 0.25,
   New 0) times `earlyMoonShadowAlpha * hourlyAlpha`. Host gtest: the 96-night shares above (Masser up 50% +- 2,
   neither 48% +- 2) from the fallback values.
2. **Use it at night.** In `WeatherManager::update`'s night branch (`:884-892`): `idx = max(masserIdx, secundaIdx *
   0.13)`, the direction of whichever wins, smoothed over 10 game minutes; `setSunDirection(-moonDir)` (the light
   travels from the moon), and the sun colour scaled by `0.55 + 0.45 * idx` before `setSunColour` (`:915`). Shadow
   strength: pass `idx` to the shadow manager's night fade (with OT3-1146's floor). Behind `[Shaders] web moonlight`
   (page `?moonlight=0`).
3. **N2.** In `water.frag`, multiply `sunSpec.a` at night by the same `idx` (one uniform, `moonIndex`, 1 by day).
4. **N3, N4, N5 in the sky shader.** Under a new define `@webNightSky`: the star point shaping on the star and
   constellation layers (they are separate drawables; pass the texture size as a uniform), the twinkle hash, and the
   halo term computed from the two moon directions and `moonIndex` uniforms. WGSL mirror through `permutations.mjs`;
   `server/test/webgpu-wgsl.test.ts`.
5. **Settings per tier.** Low: N1, N2 (no shader cost). Mid: + N3. High: + N4, N5, N6. Page switches `?stars=0`,
   `?moonhalo=0`.
6. **Frames.** s992 already poses at 23:00 (S992_HOUR); add hours 1:00 on a full-Masser day and on a new-moon day (set
   the day with the existing `restHoursTo` path or a day override in the scenario), looking toward Masser and across
   the Seyda Neen bay (s1001's `dock` view) for the moon path. A/B with `?moonlight=0&stars=0&moonhalo=0`. Pass:
   the scenario's own pose and parity checks (ssim >= 0.80 between renderers); the shadows' direction in the
   full-moon frame points away from the moon; the new-moon frame is darker than the full-moon frame by 30-50% in
   scene luminance (the 0.55 floor), never black. s1280's night detectors (OT3-1106) must not flag the new-moon frame.
   The look is the maintainer's call on the s990 sheet.

**Cost per tier:** N1/N2: a few CPU operations per frame, no GPU cost (every tier). N3: about 10 ALU per star-layer
pixel (the sky only; under 0.02 ms at 1080p). N4/N5/N6: under 20 ALU per sky pixel together (under 0.05 ms on an
integrated GPU). Memory: a handful of uniforms. Download: 0. **Needs:** engine rebake and the WG5 regeneration; no peer
rebuild (the peer has no sky; its weather and time are unchanged).
