# Anti-aliasing: the live game has none; add a post-process AA pass, then fix MSAA under post

Area: post-processing. Tickets: OT3-260 (MSAA under post-processing on WebGL2, Cancelled), OT3-252
(WG10). Priority: **P0** (every frame of every player has jaggies: fence posts, rooftops, tree
trunks, water edges; the fix is a shader file).

## Current state

- **Post-processing is on by default** (`play/index.html`: `[Post Processing] enabled = true`,
  `chain = adjustments`).
- **Under post-processing the web scene is single-sample, always.**
  `PostProcessor::createObjectsForFrame` (`openmw/apps/openmw/mwrender/postprocessor.cpp`, the
  `__EMSCRIPTEN__` block) sets `effectiveSamples = 1`: WebGL2 cannot resolve a multisampled *depth*
  buffer into a texture, and post needs a sampleable depth. The comment says AA under post "is
  provided by SSAA (?ss=N)".
- **SSAA is the web's only AA, and it is off by default.** The in-game Options "Antialiasing"
  dropdown (stored 0/2/4) drives supersampling instead of MSAA on the web:
  `RenderingManager::processChangedSettings` (`renderingmanager.cpp:1478-1488`) maps Off/2/4 to a
  factor 1.0/1.5/2.0 and calls the page's `window.__omwSetSSAA` (`play/index.html` ~2140-2170), which
  resizes the drawing buffer (capped at 2x and a 5.5 Mpx ceiling; persisted in `localStorage
  opentes3_ss`; `?ss=N` for QA). The comment says "measured free at 60fps (CPU-bound, GPU absorbs
  the 4x fragments)" on the dev machine; on an integrated GPU at 1080p, 2x is 4x the fragment work.
- `antialias alpha test = true` is a no-op on the web (it needs MSAA; OT3-964 notes the engine keeps
  the plain alpha test).
- So **no anti-aliasing at all in the default game**, on either renderer, unless a player finds the
  Options dropdown (and pays for SSAA). The s989 stills
  (`~/opentes3-work/logs/wg-1d7e11cf-evidence/s989/seyda-neen/webgl2-street.png`, Balmora
  `webgl2-rooftops.png`) show stair-stepped fence posts, roof edges and trunk silhouettes at
  1280x720. Alpha-tested foliage (now more of it since OT3-964 turned blended leaves into alpha
  test) crawls while the camera moves.
- WebGPU: MSAA under post exists on the WebGPU path (WG10, `planPostScene`, 4x), unbaked/opt-in.

## Improvement 1 (P0): an FXAA or SMAA 1x pass in the post chain

The `.omwfx` framework already runs on WebGL2 (the `adjustments` pass is live, `bloomlinear` compiles
since OT3-918) and on WebGPU (WG10 records omwfx passes from the WG5 WGSL modules). Add one
technique, `fxaa.omwfx` (or `smaa.omwfx`), as the LAST pass of the default chain
(`chain = adjustments,fxaa`), working on the tone-mapped LDR colour:

- **FXAA 3.11 "quality 12/29"**: one full-screen pass, luma from the colour, ~0.3-0.6 ms at
  1080p on an integrated GPU, no extra targets. Softens text-like texture detail slightly.
- **SMAA 1x**: three passes (edge detection, blend weights with two lookup textures ~180 KB,
  neighbourhood blend), sharper than FXAA and better on long near-horizontal edges (rooftops,
  the horizon), ~1-1.5 ms at 1080p on an iGPU. The two LUTs ship as small data files.
- Either works on the post's single-sample scene and needs no depth. Both ignore the GUI (the post
  chain runs before MyGUI), so the HUD stays pixel-exact.
- Rules for the web shader: GLSL ES 3.00 (no `sample` identifier, OT3-918's guard
  `server/test` reserved-word test covers it), and it must pass the WG5 bake (`wgsl-bake.mjs`) so
  WebGPU gets it too.

**Cost:** FXAA ~1-2 days (port, the bake, s990 look A/B with `?ppchain=adjustments,fxaa`, a toggle
`?aa=fxaa|0`), SMAA ~3-4 days. Frame time: +0.3-1.5 ms GPU; the game is CPU-bound on most clients
(see `perf-cpu-draw-calls.md`), so the GPU cost mostly hides. Memory: none (FXAA) or two LUTs and two
RGBA8 targets at render size (SMAA, ~8 MB at 1080p). Download: a few KB (+180 KB for SMAA LUTs,
compressible).
**Risk:** browser: low; one more pass. Look: FXAA blurs fine texture detail a little; Morrowind's
256 px textures are already soft, so SMAA is the better match if the frame budget allows.
Multiplayer: none. **Needs:** an engine rebake (the omwfx file is baked into `openmw.data`) and the
WG5 WGSL bake. **Licence:** SMAA (Jimenez et al., github.com/iryoku/smaa) is MIT: fine with GPL-3.0,
keep the notice. The original FXAA 3.11 header (NVIDIA, Timothy Lottes) carries a copyright and a
warranty disclaimer but no clear grant of rights; many engines ship it anyway, but the clean choice
is SMAA, or an FXAA-style pass written from the published algorithm rather than copied. Ask the
maintainer before copying the NVIDIA file. A third ready option: wareya's
`OpenMW-Shaders` (github.com/wareya/OpenMW-Shaders, **Apache-2.0**, GPL-3.0-compatible) has
`FollowerAA`, an omwfx AA pass already written for OpenMW's post framework (the MOMW post-processing
pack's default chain uses it); it needs the GLSL ES 3.00 port (`texture2D` -> `texture`, a
`glsl_version`) and a look check against SMAA.

## Improvement 2 (P1): MSAA under post on WebGL2 (reopen OT3-260)

The blocker is the depth resolve only. Render the scene into a multisampled colour + depth
renderbuffer FBO, `blitFramebuffer` the **colour** to the single-sample `Tex_Scene` (legal on
WebGL2), and get a single-sample depth texture for post another way:
- a depth-only pre-pass is too expensive (CPU-bound);
- **write linear depth from the scene shaders into a second colour attachment** (MRT,
  `R32F`, `EXT_color_buffer_float` is on 99.99% of Windows) and resolve it with
  `blitFramebuffer` NEAREST (colour attachments can be resolved; nearest sample, not an average).
  This is the same MRT the pass-normals feature uses, which the web turns off because of the
  indexed-blend bug (`postprocessor.cpp` `glDisablei = nullptr`, the "black square smoke" comment);
  the transparent bin's `ColorMaski(1, ...)` decorations would have to be emitted only when the
  attachment really exists.

**Cost:** 1-2 weeks (FBO plumbing in `postprocessor.cpp`, the shader output, the smoke regression
s1013/s1012 on both renderers). Frame time: MSAA 4x on an iGPU at 1080p costs 2-4 ms GPU and memory
(4x colour+depth at render size: ~64 MB at 1080p). **Risk:** high regression risk on the transparent
bin (the black-square smoke bug), the water RTTs (`shouldAddMSAAIntermediateTarget`), and memory on 8
GB laptops. **Needs:** engine rebake.

## Improvement 3 (P2): SSAA 1.5x by default where the GPU has room

The Options dropdown already offers SSAA (1.5x/2x). Since the frame is CPU-bound on most clients,
SSAA 1.5x (2.25x fragments) may cost nothing on a discrete GPU. With the GPU timer
(`perf-cpu-draw-calls.md` Improvement 2), the page could default to 1.5x on the high tier when the
measured GPU time leaves room, and stay at the post AA pass otherwise. Effort: S after the timer
(page only). Do it after Improvement 1, not instead of it.

## Order

FXAA/SMAA first (P0), measured with s990 on the Arc for its GPU cost and judged by eye on the
s989 views. Then decide whether MSAA is still needed.
