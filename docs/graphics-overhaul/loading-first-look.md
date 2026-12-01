# The first load, as a player sees it: from the click to the first steps in the world

Area: loading / presentation. Priority: **P2** (F1 the hidden splash reads, F2 the reveal), **P3** (F3 the
splash art as the backdrop, a look call; F4 a first-frames capture). Researched 2026-12-01 (third standing agent) from
`play/index.html` and the live boot lines (read-only `docker logs` on the VPS, session ids only; no addresses kept).
Complements the archived `loading-boot-and-streaming.md` (OT3-1072, OT3-1118, OT3-1124), which is about bytes and
seconds; this note is about **what is on the screen** at each step.

## The sequence on screen today (multiplayer, retail data)

| step | what the player sees | source |
|---|---|---|
| 1. page start | the themed backdrop (`#loading`, `#0a0805`, the ember gradient breathing at the foot, the "OpenTES3 / Elder Scrolls III: Morrowind" masthead), the bevelled box with status, bar and detail, and a tip line changing every 9 s | `play/index.html:232-250`, CSS `:78-135`, tips `:251-300` |
| 2. downloads | "Downloading", the bar fills its first fifth | `fromLog` `[dl]` lines, `set()` `:1092-1109` |
| 3. engine start | "Loading Morrowind / Reading the game data and building the first area. The first visit takes a minute or two.", the bar creeps from 45% (a CSS animation, because the main thread is blocked) | `creep()` `:1120-1130` |
| 4. new character only | the overlay steps aside for Morrowind's opening movie, then comes back | the `Module.__omwVideo` poll `:1160-1175` |
| 5. connect | "Connecting to the server", "Signing in", "Joining the world", "Placing you where you left off", "Almost there / Settling the world..." | `NET`, `BOOT_AT`, the settle hold `:6080-6140`, the restore hold `:8634-8665` (game paused until the saved position lands) |
| 6. release | the overlay fades out over 0.6 s (`transition: opacity .6s`) onto a world that has been rendering behind it | `finish()` `:1180-1236` |
| 7. first minute | the chunk warm-up starts 2 s after release; first sounds and unvisited cells can still hitch | `:1210-1232` |

Live boot lines (`[boot]` from `client.log`, 8 boots in the last 72 h of logs):

| session | engineStart | firstFrame | released | notes |
|---|---|---|---|---|
| e07qolx6 | 1.8 s | 6.7 s | 11.0 s | MP, RTX 4080 laptop, cached data |
| demhb3a9 | 1.5 s | 4.0 s | 7.7 s | MP, same machine |
| bk1y4q4s | 2.8 s | 5.0 s | 8.4 s | MP, Brave (renderer string hidden) |
| 97xwkjdz | 24.5 s | 27.4 s | 33.7 s | MP, **cold** (277 MB fetched), GTX 980, new character: movie 27.4-30.5 s |
| qy3zk2hk | 18.4 s | 22.6 s | 42.8 s | single player, cold, movie |
| jln5y4g5, k0fn79oy, tb8xamj2 | 1.8-5.5 s | 2.5-6.5 s | 2.7-6.5 s | the free `?nomw` demo |

So a returning player waits about 8-11 s on the themed screen and a first-time player about 35-45 s (most of it the
download, then the movie). Nothing is wrong with that order; the findings are about what is spent on things nobody
sees, and about the moment the world appears.

## Findings

1. **The engine's own loading screen is drawn, and loaded, under an opaque page.** OpenMW's `LoadingScreen` picks a
   random `Splash/*.tga` on every load (`apps/openmw/mwgui/loadingscreen.cpp:208-218` `changeWallpaper`, found by
   `findSplashScreens` `:59-75`), but the page overlay (`z-index: 9000`, opaque) covers the canvas during the boot and
   during every door (`watchCellLoad`, `:8667`: the "pending" fade reaches full opacity in 0.5 s). The splash is never
   seen, yet it is **read synchronously**: the cold session above logged `[sfs] slow read Splash_Daedroth.tga 328 ms`,
   `Splash_KwamaWarrior.tga 370 ms` and `388 ms` (a second chunk: the files are about 3 MB, 1024x1024 uncompressed)
   during its boot, the game blocked on each. Every later door can pick a new cold splash and wait on it again.
2. **The reveal is a cross-fade from dark brown to a lit world in 0.6 s**, with no exposure change. Leaving a dark
   screen for a sunlit Seyda Neen is the harshest brightness jump of the session. Real eyes (and HDR games) adapt: the
   eye-adaptation ticket (OT3-1109) covers interiors and exteriors, not the first frame.
3. **What is still settling at the reveal is not measured.** The holds wait for the network (joined, the cell held,
   the restore landed), not for the picture: distant land and object-paging chunks, the shadow map's first fit and
   the first texture reads of the arrival cell can still be in progress at release. No scenario captures frames
   across the release to show whether anything pops in.
4. **The data's own art is unused.** The loading screen shows our masthead on brown; Morrowind's splash paintings
   (the player's own retail files, already streamed from `/mwdata`) appear nowhere on the web.

## Improvements

### F1 (P2): do not load a splash nobody sees

A web-only switch that makes `LoadingScreen::changeWallpaper` a no-op (and `findSplashScreens` skip the directory
walk) while the page owns the loading screen. Saves about 1 s of blocking reads on a cold boot (three slow reads
above) and up to a few hundred ms on a door whose random splash is cold. No visual change, because nothing visible
changes. If F3 is chosen, the page reads one splash itself, asynchronously, instead.

### F2 (P2, with OT3-1110/OT3-1109): an "eyes opening" reveal

At release, start the scene's exposure at about 0.35 and ease it to 1.0 over 1.2 s while the overlay fades (0.6 s).
With the HDR scene and eye adaptation this is the adaptation's own state set to "coming from the dark"; before them, a
uniform on the `adjustments` pass (exposure multiply) does it. The world appears as if your eyes adjust to the light,
instead of a flash of full daylight.

### F3 (P3, a look call): the splash paintings behind the loading box

Draw one of the player's own `Splash/*.tga` files (decoded by the page with a small TGA reader into a canvas, read
from StreamFS asynchronously after the engine starts, never on the boot's critical path) as the overlay's backdrop,
dimmed to about 35% under the masthead, a new one each load. The first load then looks like Morrowind's own loading
screens. Single player with local files gets the same. No copy of the art leaves the player's data. A look decision for
the maintainer (the current screen is the site's theme, OT3-702); the clean-HUD rule concerns the in-game HUD, not this
screen, but ask.

### F4 (P2): capture the first seconds after release

A measurement scenario that films the reveal: frames at release -0.2 s (through `opacity` 0 test override), +0.1,
+0.5, +1, +2, +5 and +10 s, standing still at the spawn. Detectors: a frame-to-frame diff above the still-camera noise
floor marks something popping in (s1280's `popMin` machinery, made relative as OT3-1106 asks); report what changed
(distant land, objects, shadows) by masks: `&noshadow=1` and `?distant=0` re-runs. This gives F2 its numbers and tells
whether the settle hold should also wait for the paging chunks.

## How-to

### H1: F1

Files: `apps/openmw/mwgui/loadingscreen.cpp`, `components/settings/categories/gui.hpp` (or `video.hpp`, beside the
other `web` keys), `files/settings-default.cfg`, `play/index.html`.

1. Setting `SettingValue<bool> mWebSplash{ mIndex, "GUI", "web splash" }`, default `true` (desktop behaviour).
2. `findSplashScreens()`: return at once when false (the vector stays empty; the existing "no splash screens found"
   warning is skipped for this case). `changeWallpaper()` already does nothing on an empty list
   (`if (!mSplashScreens.empty())`), so the splash widget stays hidden.
3. Page `[GUI]` block: `'web splash = ' + (/[?&]splash=1\b/.test(location.search) ? 'true' : 'false') + '\n'`.
4. Test: a cold boot scenario (s850 style, cache cleared) with and without `?splash=1`: the `[sfs] slow read Splash_`
   lines disappear and `firstFrame - engineStart` drops; s189 (doors) stays green.

**Cost:** saves reads on every tier; 0 frame time. Needs: engine rebake.

### H2: F2

1. Before OT3-1110: in `files/shaders/adjustments.omwfx` add `uniform_float uExposure { default = 1.0; ... }` and
   multiply the colour before the gamma. The page drives it through the command slot it already uses for
   `pause:on` (`cmd()`, `:8630`): a new `exposure:<f>` command whose engine side calls the post-processor's
   technique uniform setter for `adjustments` (the same call `openmw.postprocessing` `setFloat` reaches; check the
   command handler's file before adding it). From `finish()`: 0.35 at release, eased to 1.0 over 1.2 s
   (`requestAnimationFrame`, ease-out cubic). After OT3-1110: the same through the eye-adaptation state.
2. Skip it for `prefers-reduced-motion` (the tip code already reads it) and for door loads (only the boot reveal).
3. Frames: F4's capture; pass when the mean luminance of the +0.1 s frame is under 50% of the +2 s frame and the +2 s
   frame equals today's (ssim >= 0.98).

**Cost:** 0 ms (one multiply in an existing pass). Needs: engine rebake (the omwfx file is baked into openmw.data);
WebGPU picks up the omwfx through its post-pass mirror.

### H3: F3

1. `play/index.html`: after `creep()` (engine started), `StreamFS.readFile('Splash/' + pick)` asynchronously (pick from
   the manifest's `Splash/` entries), decode with a 40-line uncompressed/RLE TGA reader into a `<canvas>` inside
   `#loading`, `opacity .35`, `object-fit: cover`, behind `.ld-inner`. Never awaited; if it fails, the brown stays.
2. `?splash=0` keeps today's screen; s68/s99 screenshots updated.

**Cost:** one ~3 MB read per load, off the critical path; 0 frame time. Needs: page layer only.

### H4: F4

A new `s` scenario (next free id) on `_measure` helpers: boot a returning character at Seyda Neen by day and at
night, record `window.__omwBoot.released`, then `page.screenshot` at the offsets above (the overlay is hidden at
release; for -0.2 s set `#loading` opacity to 0 through `page.evaluate` just before). Output
`wasm-build/harness-out/firstlook/index.json` {offset, meanLuma, diffToPrev, mask}. No verdict; F2's numbers.

**Cost per tier:** F1 and F2 cost nothing at run time on any tier; F3 adds one background read per load on every
tier.
