# LOOK CALL decision sheet (OT3-1065)

## LOOK-CALLS brief for the maintainer (pass 160, 2026-12-04): read this first

Five look diffs are ready (`~/opentes3-work/gfx-diffs-combined/`). Each is off by default, so with no query the game looks exactly as it does now.
- **OT3-1237 splash paintings** (`look-OT3-1237.diff`): the painted Splash screens from the player's retail data appear behind the loading box at 35%. Flag `?splash=1`. Cost: one TGA fetch per load, about 0 ms per frame. Page only: needs an engine image rebuild, but no openmw.data or WGSL rebake. Proof after a yes: s1011 loading frames with and without the flag.
- **OT3-1273 Real-time Shadows choice** (`look-OT3-1273.diff`): Options > Detail gets off / actors / all, saved in settings.cfg. Flag `?shadowslider=1` shows it. Cost: 0 while hidden; shadows cost what the chosen preset costs. C++ change: needs an engine bake (host syntax check rc 0). Proof after a yes: s1280 with each of the three choices.
- **OT3-1288 lamp reach** (`look-OT3-1288.diff`): `?lampreach=1.0..3.0` sets the engine-wide light radius multiplier. Today's 1.75x stays the default, and `1.0` gives the original game's reach. Cost: 0 at 1.0 or less; above that, more lit pixels per lamp. Page only, no rebake. Proof after a yes: s1280 Balmora at night, with no query and with `?lampreach=1.0`.
- **OT3-1359 underwater wobble** (`look-OT3-1359.diff`, pass 151): one hidden `disable_abovewater` omwfx pass before edgeaa, off on every tier (`[Post Processing] underwater wobble = false`). Flag `?uwwobble=1` turns it on for one boot and shows an Options checkbox ("Underwater ripple", live). Cost: 0 ms above water; under water about 0.05 ms on the Arc, 0.3-0.5 ms on an old iGPU (estimates). C++ and omwfx: needs an engine bake (host syntax check rc 0). Stacked on look-OT3-1273 (does not apply on HEAD alone). Proof after a yes: the U-series dive pair on both renderers.
- **OT3-1350 Dwemer steam** (`look-OT3-1350.diff`, pass 158, 11 files): the meshfix `attach:` kind puts the retail volcano steam on top of the 41 exterior Dwemer stacks (z 1935, scale 0.6, 20/s; the 6 interior stacks stay still), with a WindAffector shared with OT3-1337. Flag `[Models] dwemer steam` / `?dwsteam=1`, off on every tier. Cost: 0 when off; when on, one small particle system per visible stack (est. well under 0.1 ms on the Arc, not measured). C++: needs an engine bake. Proof after a yes: s1280 stills at an exterior Dwemer ruin with and without `?dwsteam=1`.

Stack check (pass 161, OpenTES3 `ac75fc182`, fresh `git archive` of HEAD; pass 160 on `1adc666bd` too): all 13 diffs apply in order, each `git apply` rc 0: rank1, rank2, rank3, rank5, rank6, rank6b, rank7, rank10, then look 1237, 1273, 1288, 1359, 1350.

Step-2 calls still without a patch. The effort figures are estimates, not measured:
- **OT3-1207 water splashes**: needs new particle emitters, plus hooks for bodies, arrows and wading. About 2-3 days.
- **OT3-1233 blood on the ground** (setting, default off): needs a decal or projected-quad system with fade-out. About 2-3 days. Plan: `look-OT3-1233-plan.md` (pass 162, about 1.5-2 days). **Diff ready (pass 170):** `~/opentes3-work/gfx-diffs-combined/look-OT3-1233.diff` (stacked on the eight + 1237/1273/1288/1359/1350; off on every tier, `?blooddecals=1` for one boot; static test 6/6, Lua runner case, syn rc 0). A yes applies it; one engine rebake.
- **OT3-1412 eyeshine**: needs shader work, plus a UV mask measured by hand for each of the 5 creatures. About 3 days.
- **OT3-1184 (G3)**: depends on G1's glowMap split landing first. About 1 day after G1.
- **OT3-1351 night horizon lift**: already has `?nightlift=1`, so it needs no new patch. Answer it from the batch stills.


Every open OpenTES3 ticket whose title starts with `LOOK CALL`, checked in Plane on 2026-12-04 (project OT3, state
group Backlog/Unstarted/Started, filter `title ~ "LOOK CALL"`). **Exact count: 68.** The figure of "about 40" in the
December summary was low. The filter returns 69 items, but one of them, OT3-1515 (dawn/dusk curves, whose TD2 part is
a look call), only mentions the phrase and its title does not start with it, so it is not counted here.

How to use this sheet: each row is one question the maintainer answers with yes, no or a pick. "Stills" says whether
the frames to judge already exist:
- **exist**: the frames are already on disk, so the call can be made now;
- **batch**: the code is not written yet (none of the tickets' A/B keys, such as `?pbrlite=`, `?caustics=` or
  `?stars=`, exists in the tree on 2026-12-04, and none is in `gfx-batch.sh` or `look-ab.mjs`). The stills come from
  the s990/s1280 run in the ticket's own "Frames"/"Test" line, after it is implemented behind its key. These can
  still be answered **in principle** now (is the idea wanted at all?), and judged on frames later.

Counts by area: sky 13, water 11, lighting 18, actors 2, UI and post-process 4, terrain and vegetation 5, effects 15
(total 68). Stills exist for 3 of them (OT3-1283, OT3-1288, OT3-1304); the other 65 wait on the batch.

## Decide now (stills exist)

| ticket | question | stills |
|---|---|---|
| OT3-1283 | Does s1068's "texture softened" check count only still pixels, so motion stops failing it, and which flat-change line (3%) is acceptable? | exist (release-5 s1068 table, `archive/aa-release-5-measured.md`) |
| OT3-1304 | Is the edge AA too soft? If yes, tune it to FXAA's defaults (EA_SUBPIX 0.375, EA_REL 0.166) | exist (same s1068 frames) |
| OT3-1288 | Keep the 1.75x reach for exterior lamps (lit Balmora streets, 2.9x the original's lit land)? Add a `?lampreach=` key or not? | exist (this is today's live look); key diff ready, off by default (`look-OT3-1288.diff`, `?lampreach=1.0` = the original's reach, pass 148) |

## Sky, fog and night (13)

| ticket | question | stills |
|---|---|---|
| OT3-1172 | A/B the upstream exponential fog (`?expfog=1`): more aerial haze in clear weather? | batch |
| OT3-1205 | Cloud shadows drifting over the land in Cloudy weather? | batch |
| OT3-1209 | A per-pixel horizon-to-zenith sky curve from the weather's colours, instead of the two-colour cylinder? | batch |
| OT3-1218 | Silver linings on thin cloud edges toward a low sun? | batch |
| OT3-1225 | Fog and haze take the sky's horizon colour per view direction? | batch |
| OT3-1267 | Moonlit nights: the night horizon takes a share of the moonlight so far ridges fade into it? | batch |
| OT3-1302 | Rolling ash veils at mid distance in storms? | batch |
| OT3-1307 | A dim red sun disc through thin ash in storms (default off)? | batch |
| OT3-1321 | Sharper overhead clouds: bicubic alpha and noise-eroded edges on high? | batch |
| OT3-1338 | Stars as sharp 1-2 px points instead of 2-4 px blobs? | batch |
| OT3-1343 | Stars near the horizon twinkle on high? | batch |
| OT3-1347 | Moon halos, plus a brighter cloud ring near the moon when Cloudy? | batch |
| OT3-1351 | Lift the night horizon about 2% so the land's silhouette separates from the sky? | batch |

## Water (11)

| ticket | question | stills |
|---|---|---|
| OT3-1200 | A softer sea-glow pulse on high once the caustics land? | batch |
| OT3-1207 | Splashes from bodies, arrows, wading and swimming (small and white; vanilla had none)? | batch |
| OT3-1250 | Puddles with rain rings on flat roads in rain? | batch |
| OT3-1306 | A water colour per place (swamp only in enclosed Bitter Coast water) and sun scatter in that colour? | batch |
| OT3-1315 | Sun caustics on the shallow sea floor, seen from above? | batch |
| OT3-1348 | Underwater absorption by colour (reds go first, deep floors turn blue-green)? | batch |
| OT3-1353 | Caustics on everything under water on high? | batch |
| OT3-1359 | A gentle underwater screen wobble on high, with an Options checkbox to turn it off? | batch |
| OT3-1396 | The 78 ashmire mud pools heave in place instead of flowing like a river? | batch |
| OT3-1397 | Ashmire mud looks wet with a soft highlight instead of matte black? | batch |
| OT3-1529 | Port upstream !5501 (refraction from an opaque copy, no RTT): is the waterline look acceptable? | batch (`?norefr=1` frames, batch item 25) |

## Lighting and materials (18)

| ticket | question | stills |
|---|---|---|
| OT3-1169 | Lamps fall off inverse-square (option A, or the darker B) instead of linearly, so pools lose their disc edge? | batch (today's look only: s992 interior frame) |
| OT3-1178 | Interior actor shadows: turn them off, or aim them from the dominant lamp? | batch |
| OT3-1179 | One bounce of lamp light indoors on high (BadSSIL port)? | batch |
| OT3-1199 | PBR-lite specular (Dwemer metal catches lamps, cloth stays matte)? | batch |
| OT3-1201 | A glow halo around lamps in foggy interiors on high? | batch |
| OT3-1204 | A small occluded glare halo around fire lights? | batch |
| OT3-1208 | Ambient specular from a sky/ground hemisphere, with a sky rim on glass outdoors? | batch |
| OT3-1216 | Wet surfaces in rain (darker, glossier stone, wood and cloth)? | batch |
| OT3-1217 | Interior window panes glow with the hour's daylight? | batch |
| OT3-1223 | A daylight point light at each interior window cluster, dark at night? | batch |
| OT3-1236 | Light shafts with dust through interior windows on high? | batch |
| OT3-1243 | Light through glass: bottles and lantern glass glow in their own colour? | batch |
| OT3-1245 | Town windows lit at night, about 70% at dusk, going out one by one? | batch |
| OT3-1252 | See-through pale glass vessels on high only (dark bottles stay opaque)? | batch |
| OT3-1282 | Egg mine and cave glow lights scale with the raised interior floor, to keep the original's contrast? | batch |
| OT3-1313 | Make Bethesda's sphere-map shine visible (envMapColor x2.5 on the 34 'enviro 01' NIFs)? | batch |
| OT3-1407 | Distant town lamps as 1-3 px warm glints at night on high? | batch |
| OT3-1236 / OT3-1217 / OT3-1223 / OT3-1245 | (the window family: one call can settle all four together) | batch |

The last row is a reading aid, not a ticket; the lighting count (18) also includes OT3-1288 above.

## Actors (2)

| ticket | question | stills |
|---|---|---|
| OT3-1182 | Rounder heads and hair up close by PN-triangle refinement at load? | batch |
| OT3-1412 | Eyeshine at night: wolves, bears, nix-hounds, kagouti and durzogs reflect the player's torch? | batch |

## UI and post-process (4)

| ticket | question | stills |
|---|---|---|
| OT3-1237 | Morrowind's own splash paintings (the player's data) behind the loading screen, in place of the site-themed screen? | batch; diff ready off by default (`look-OT3-1237.diff`, `?splash=1`, pass 145) |
| OT3-1273 | A vanilla-style "Real-time Shadows" slider beside the Quality preset? | batch; diff ready off by default (`look-OT3-1273.diff`, `?shadowslider=1`, pass 146) |
| OT3-1283, OT3-1304 | (above, under "Decide now") | exist |

## Terrain and vegetation (5)

| ticket | question | stills |
|---|---|---|
| OT3-1224 | Tree leaf normals bent away from the canopy centre so trees shade as volumes? | batch |
| OT3-1253 | Wind sway for trees, grass, reeds and kelp, driven by the weather's wind? | batch |
| OT3-1336 | The red cracks of the MA_lava04 land texture glow faintly at night on Red Mountain? | batch |
| OT3-1391 | Terrain textures meet by height instead of a 3.6 m crossfade? | batch |
| OT3-1392 | Texture borders stop following the 7.3 m grid staircase (noise warp)? | batch |

## Effects (15)

| ticket | question | stills |
|---|---|---|
| OT3-1184 | Enchant glow gain 1.25 on high, so it reaches the bloom? | batch |
| OT3-1226 | Dwemer centurions' "metal sparks" blood glows instead of dim brown flecks? | batch |
| OT3-1233 | Short-lived blood drops on the ground, behind a setting, off by default? | batch |
| OT3-1246 | A short flash of light where a spell lands? | batch |
| OT3-1262 | HDR emissive gain on magic effects (2.0 mid, 2.5 high), never on blood? | batch |
| OT3-1276 | A Ghostfence glow halo at night and in Ashstorm/Blight on high? | batch |
| OT3-1301 | Heat haze behind fire spell hits on high? | batch |
| OT3-1314 | Molten lava glows past white (a "molten" material class)? | batch |
| OT3-1322 | A point light for each of the 294 lava pools with no light nearby? | batch |
| OT3-1334 | Heat shimmer over molten lava on high? | batch |
| OT3-1350 | Steam on the 41 outdoor Dwemer steam stacks (content the original lacked)? | batch |
| OT3-1401 | The Ghostfence and other force fields glow as thin membranes, the same from both sides? | batch |
| OT3-1404 | Akulakhan's chamber smoke darkens what is behind it, keeping its red glow? | batch |
| OT3-1409 | The Old Mournhold rockslide raises a lit dust cloud instead of 18 white puffs? | batch |
| OT3-1410 | The Sotha Sil steam jets spread in a cone and dissolve instead of a 14 m spear? | batch |

## Step 2 in plain words: the seven "the original never had this" calls (pass 78)

Each paragraph says what a player would see if the answer is yes, and what stays if it is no. The reference images
are existing frames (local paths, from the WebGPU evidence runs of b7c67860; they show today's look, the "no"
side) or a search the maintainer can run to see the "yes" side in upstream OpenMW or mods. Nothing was copied in.
None of these needs code to answer in principle; a "no" cancels the ticket.

- **OT3-1207 water splashes.** Today a body that falls into water, an arrow that misses into the sea, or a player
  wading and swimming makes no splash at all (vanilla had none; only rain rings and the player's own ripples exist).
  With yes: a small white burst of droplets and a short ring where anything breaks the surface, a faint wake
  behind a wading or swimming character, a little spray on arrows. Seen by everyone nearby, so in multiplayer a
  friend swimming beside you leaves a visible trail. No: the water stays silent to the eye, as in 2002.
  Reference: today's water at `~/opentes3-work/logs/wg-b7c67860-evidence/webgpu-water/webgl2-dock.png` and `webgl2-shore.png`; the "yes" side is
  what OpenMW mods titled "Splash" / "water splash particles" on Nexus Morrowind show in their screenshots.
- **OT3-1233 blood on the ground.** Today blood is only the brief spray at the hit (the creature's blood texture).
  With yes, and only for players who switch the setting on (default off): a few dark drops or a small stain land
  under a wounded actor and fade within some seconds. Nothing stays on the floor for long, it is never on by
  default, and Dwemer constructs and ghosts keep their own effects. No: today's look, unchanged.
  Reference: any combat frame from s990 or a sweep shows the "no" side; the "yes" side is what the classic
  Morrowind mods named "blood splatter"/"blood decals" show (search Nexus Morrowind). The diff is written
  (pass 170, `look-OT3-1233.diff`): red blood only, a soft stain at the texture's own alpha, gone in 20 s.
- **OT3-1237 the loading-screen paintings.** Today, between cells, the player sees the site's own themed loading
  screen. With yes: the game's own painted splash screens (the Splash folder of the player's retail data, the ones
  Morrowind shows on the PC) fill the background behind the progress bar, picked at random, as on the desktop.
  Only players with their retail data see them (the free demo keeps the site screen). No: the site screen stays.
  Reference: the site's menu frames at `~/opentes3-work/logs/wg-b7c67860-evidence/s1011/webgl2-gui-main-menu.png` show the current style; any upstream
  OpenMW loading screenshot (openmw.org gallery, or OpenMW's own loading screen on a desktop install) shows the "yes".
- **OT3-1350 steam on the Dwemer stacks.** Today the 41 outdoor Dwemer steam stacks (Arkngthand, Mzuleft and the
  other ruins) stand still and cold: the meshes have no emitter. With yes: a slow, pale column of steam drifts up
  from each stack, bends with the weather's wind and thins into the air; the ruins read as alive from a distance.
  It is new content, not a fix, and it costs a small particle system per visible stack. No: the stacks stay still.
  Reference: the Dwemer ruin exteriors in any sweep frame near Arkngthand; the "yes" side is what Morrowind
  mods described as "Dwemer steam" / "animated Dwemer pipes" show (search Nexus Morrowind).
- **OT3-1359 underwater wobble.** Today going under water tints and fogs the view, and the picture stays steady.
  With yes, on the high preset only: a slow, gentle ripple distorts the whole screen while the camera is under
  water, as if seen through moving water, plus an Options checkbox to turn it off (for players prone to motion
  sickness). No: steady view, as now. Reference: `~/opentes3-work/logs/wg-b7c67860-evidence/webgpu-water/webgl2-cabin-down.png` is today's look near
  the surface; the "yes" side is the "underwater effect" shader in OpenMW post-processing packs (upstream OpenMW
  0.47+ supports such shaders; search "OpenMW underwater shader").
- **OT3-1412 eyeshine.** Today a wolf, bear, nix-hound, kagouti or durzog at night is a dark shape. With yes: when
  the player's torch or a nearby light is behind the viewer, the animal's eyes catch it as two small green-gold
  points, visible before the body is, and gone in daylight or when the animal looks away. Only those creatures,
  never NPCs. It adds a hunting cue the original never had. No: dark shapes, as now. Reference: today's night at
  `~/opentes3-work/logs/wg-b7c67860-evidence/webgpu-sky/webgl2-night-street.png`; the "yes" side is plain wildlife eyeshine (any trail-camera photo).
- **OT3-1273 a Real-time Shadows slider.** Today the shadow look comes from the Quality preset only. With yes: the
  Options menu gets a slider in the original's style (vanilla had a "Real-time Shadows" slider for actors) with
  off / actors / actors and objects, beside the preset, so a player on a weak GPU can drop shadows and keep the
  rest of high. No: the preset decides. Reference: today's shadows at `~/opentes3-work/logs/wg-b7c67860-evidence/webgpu-shadows/webgl2-street.png`
  and `webgl2-hill-slope.png`; what each slider stop looks like can be made now without code (SESSION-LOG pass 78,
  batch item 32: `?noshadow=1`, `?objshadow=0`, `?objshadow=1`).
  Diff ready (pass 146, `look-OT3-1273.diff`): two checkboxes in Options > Video > Detail ("Real-time shadows",
  "Shadows on buildings and objects", i.e. off / actors / actors and objects), hidden unless `?shadowslider=1`;
  applies on the next load (shadows are built at startup). Needs an engine rebake (layout + C++).

## Stills without engine code (pass 78)

Of the 65 "batch" rows, these can get frames without a C++ change or a bake. The rest need their feature written.

| ticket | how | kind | batch item |
|---|---|---|---|
| OT3-1273 | the three slider stops are existing page switches: `?noshadow=1`, `?objshadow=0`, `?objshadow=1` | runnable now on hbada13b8 | 32 |
| OT3-1178 | first half only ("turn interior actor shadows off"): `?noshadow=1` in an s1280 interior place (balmora-mages, vivec-waistworks; s990 has no interior view, pass 79) shows the off look; aiming from the lamp needs code | runnable now | 33 |
| OT3-1529 | `?norefr=1` (already batch item 25; the look stills ride the same run with `DRAWUP_KEEP=all`) | runnable now | 25 + 34 |
| OT3-1172 | `[Fog] exponential fog` is an upstream setting already in the engine (`components/settings/categories/fog.hpp:29`); only the page's settings.cfg writer lacks a `?expfog=1` line | one page line, no C++ (rides the next image build) | 35 |
| OT3-1169 | inverse-square falloff is the `LightAttenuation_UseQuadratic`/`QuadraticValue` fallbacks (read by `components/sceneutil/lightutil.cpp`); the page's openmw.cfg writer (around `cfg.push`, index.html 5054) can push them behind `?lightquad=A|B`; a later `fallback=` line does override the bundled one (pass 79: validate.cpp assigns in file order) | page lines, no C++ | 36 |
| OT3-1351, OT3-1267 | approximation only: raise `Weather_<w>_Sky_Night_Color` / `Fog_Night_Color` fallbacks about 2% (1351) or toward the moon colour (1267) behind a page key; the per-pixel versions need code, but the stills answer "wanted at all?" | page lines, no C++ | 37 |
| OT3-1225 | the "no" side and today's haze: `?modernfog=0` vs base; the per-direction colour itself needs code | runnable now (context only) | 38 |

The other 58 (stars, clouds, caustics, lava, glass, windows, eyeshine, splashes, wobble, steam and the rest) have no
switch, setting or define to approximate them; their stills wait on code.

## Suggested order for one sitting

1. The three "exist" rows (minutes).
2. The yes/no-in-principle calls on the "content the original did not have" tickets: OT3-1207, OT3-1233, OT3-1237,
   OT3-1350, OT3-1359, OT3-1412, OT3-1273. A "no" here cancels the ticket and saves its implementation.
3. The rest, as families (windows, stars and night, water under/over, lava, glass), on the batch's stills once they
   land.
