# Upstream OpenMW and the modding community: what exists, what we could adopt, licences

Area: upstream/community. Priority: **P1** (MOP as a served mod, after a permission check and a
peer/collision plan), **P2** (port permissively licensed post shaders), **P3** (texture packs: none
hostable). Researched 2026-12-01 from upstream docs, GitHub/GitLab and Nexus; **most Nexus pages
refused automated fetches, so the permission lines below come from search-engine snippets of those
pages: re-read each live page before acting on it.**

## Where our engine stands against upstream

- The fork's base is OpenMW **0.52-dev** as of 2026-07-02 (`openmw/CMakeLists.txt:86-87`; upstream 0.52.0 has been at
  RC since 2026-11-02, master already has a 0.53 heading). So we already have, from upstream:
  - 0.49: shader water ripples, depth-based refraction, point-light specular, two-channel normal maps;
  - 0.50: post-processing render-target mipmaps, terrain NormalDX;
  - 0.51: OMWFX sunlight direction, sunrays able to disable the built-in glare, fixed-function
    removal, BC6H/BC7 DDS (needs the OSG fork: check our deps/wasm64 OSG);
  - 0.52: clustered lighting (#6900, compute + SSBO: not on WebGL2, see
    `lighting-light-limits.md`).
  - **Corrected by pass 61 (2026-12-04): NOT in our tree.** This note first listed #6359, #7176, #8853,
    #9252, #9301, #9357, #9398 and #9422 here as "0.52, we already have". They sit in upstream's
    **0.53.0** CHANGELOG section, were fixed after our 2026-07-02 import (our CHANGELOG stops at #9157),
    and none is in `openmw/`. What each is and where it goes now (closing dates from the GitLab API):

    | issue | what (fixing MR) | for the web? | where |
    |---|---|---|---|
    | #6359 | refraction and non-refraction water look very different (!5501, closed 08-25) | yes, but only through the refraction RTT removal | OT3-1529, not the small bundle |
    | #7176 | post-processing normals 8:8:8, banding in reflection shaders (closed 08-21) | no: pass normals are off on the web, no shipped omwfx reads them | skip (revisit with SSR/SSAO in bake F) |
    | #8853 | sun glare cut at the horizon (!5678, strict water depth test, closed 10-11) | no today: the bug needs `GL_DEPTH_CLAMP`, which WebGL2 lacks (`DepthClampCallback` off) | ride OT3-1529 only (same water code) |
    | #9252 | poor LOD range for active-grid object paging (!5470, closed 08-03) | yes: wrong LOD pops near the player | **OT3-1530 bundle** |
    | #9301 | in-game shadow settings (!5442 + !5549, closed 08-25) | partly: our shadows are tier/URL driven; a settings UI touches the vanilla menu | not in the bundle, P3 |
    | #9357 | night sky rotation inconsistent, about 80 deg off Morrowind.exe (!5636, closed 09-25) | yes: also makes friends see the same sky for the same game time | **OT3-1530 bundle** (sky) |
    | #9398 | moon texture softer than Morrowind.exe (!5689 LOD bias, closed 10-16) | yes, look; one sampler setting | **OT3-1530 bundle** (sky) |
    | #9422 | more moon movement/phase inconsistencies (!5608, closed 10-22) | yes, look | **OT3-1530 bundle** (sky) |

    Full ranking: `../upstream-rendering-since-fork.md`. Water refraction/depth and underwater fixes are
    likewise 0.53 (!5501, `../upstream-refraction-rtt-removal.md`).
- **Settings differ deliberately** from upstream defaults (web values in
  `play/index.html`): distant terrain on (upstream off), 16384 view distance (7168), fog 24576
  (40960), one shadow cascade (3), max lights 32 (16), water shader + refraction on (off) with
  reflection detail 0 (2), radial fog on (off), sky blending on (off).
- **Upstream ships no SSAO, no AA pass, no tone mapper**; its built-in omwfx are `adjustments`,
  `bloomlinear`, `debug`, `internal_distortion`, the same four the web bakes.
- **What MGE XE has that OpenMW lacks natively:** SSAO, depth of field, sunshafts, underwater
  effects, caustics (MGE XE is GPL-2.0, HLSL/Direct3D; ideas portable, code needs rewriting).
- **Prior art in the browser:** none besides this project (v1 openmw-web); openmw-android uses
  gl4es, not GLES3. Nothing to adopt.

## Community post-processing shaders (portable: omwfx, mostly `texture2D` -> `texture`)

| pack | what | licence | use |
|---|---|---|---|
| wareya OpenMW-Shaders | FollowerAA, SSR water, war_adjustments, BadCRT | **Apache-2.0** | yes: AA candidate (`post-antialiasing.md`) |
| zesterer Volumetric Clouds | raymarched clouds, mist, scattering | no LICENSE; README welcomes modpacks if notified | ask/notify; too heavy for the web anyway |
| zesterer openmw-shaders | replaces core object/terrain/water shaders | README says GPLv3, no LICENSE file | GPL-compatible, but version-tied; ideas only |
| zesterer openmw-ssao | SSAO with normals | unverified | needs pass normals (off on web) |
| vtastek / glassmancody omwfx-shaders | ssao_hq, SSR, godrays, hdr, wetworld, motion blur | **none stated** (API null), many authors | ask before porting; ssao_hq is GLSL 1.x |
| MOMW Post Processing Pack | bundles the above | none stated | ask each author |

The clean path is to **write our own** SSAO and tone curve (`post-ssao-sharpen.md`,
`post-tonemap-bloom-grading.md`) and adopt only Apache/MIT/GPL code with its notice.

## Mesh fixes

| project | what | permission (snippet) | hostable |
|---|---|---|---|
| Morrowind Optimization Patch (MOP) | flora fixes, tree shading/collision, custom normals, blend -> test, trimmed meshes (author: Solstheim 32 -> 97 fps) | upload allowed with credit; modification/asset use with credit; no paid, no forks/AI without asking | **yes, with credit** (re-check) |
| Patch for Purists | mostly ESP data fixes | no upload, no modification, no asset use | no (ask) |
| Project Atlas | atlased UVs for high-shape meshes | GitHub Unlicense vs Nexus no-upload; atlases are Bethesda pixels | ask; we have our own load-time atlas (OT3-211) |
| Properly Smoothed Meshes | smoothed normals | asset use with credit; upload unknown | ask; our load-time smoothing idea instead (`meshes-fixes-smoothing.md`) |
| Correct UV Rocks | rock UVs | no upload | ask |
| Graphic Herbalism (OpenMW ed.) | harvestable plant switch nodes | asset use with credit | ask (gameplay-visible: affects every player) |
| Tamriel_Data | TR asset library | free with credit (TR_Data); PT_Data unchanged only | only if we ever ship TR |

### MOP as a served mod (P1 to investigate, not to do)

**Superseded 2026-12-01 by `meshes-mop-served-mod.md`** (permissions re-read from fuller quotations, the existing OT3-278 mod route that serves browsers and the peer one mod set, and a correction: MOP has no plugin, so the phase tables do not change). The first pass's text is kept below.

MOP would deliver most of what our fix list does by hand, plus custom normals and tree collision.
Concerns before any decision:
1. **Collision changes** (trees): the sim peer must load the same meshes or players and NPCs collide
   with different trees. Mods must then be in the peer's data set and in every client's, which the
   server's `mwdata-mods.json` mechanism (`window.__mwEngineOpts`, `play/index.html`) is the place to
   decide; the phase tables and the navmesh template would need regenerating.
2. **Download:** every player streams MOP's NIFs (tens of MB) instead of the vanilla ones; the
   vanilla ones are then never fetched, so the net cost is the difference.
3. **Overlap** with our hash-keyed fixes: MOP's NIFs have different hashes, so our entries simply
   stop matching (harmless) and the alpha entries become redundant.
4. **Licence:** credit the authors visibly (credits page), no forking. Bethesda's own pixels are not
   in MOP's meshes (meshes reference vanilla textures), which keeps the IP picture simple.
**Cost:** a decision for the maintainer first; then ~1 week to serve it, regenerate the peer data
and run the gate. **Needs:** no engine rebake (data), a peer data change, a navmesh/phase-table
rebuild.

## Texture replacers: nothing we can host

| pack | style | permission (snippet) | hostable |
|---|---|---|---|
| Morrowind Enhanced Textures (MET) | ESRGAN 4x, vanilla-faithful | no upload "under any circumstances" | no |
| Intelligent Textures | ESRGAN + hand edits, 4x | no upload | no |
| Normal Maps for Morrowind | normal maps | no upload | no |
| Morrowind AIO normalmaps for OpenMW | normal maps | upload/conversion/asset use with credit; **but built from Intelligent Textures** (no-upload), see `meshes-mop-served-mod.md` | **no** without IT's author too (re-checked 2026-12-01) |
| Connary's, Qwerty's, other upscales | various | unknown or disputed | avoid / ask |

**The IP side.** Every AI upscale is a derivative of Bethesda's textures: a mod author can license
only their own contribution, never Bethesda's. Bethesda forbids monetising mods and records a claim
of control over Morrowind mods (UESP "Morrowind Mod:Licensing"). We already stream retail data only
to verified owners; hosting upscales adds a second layer (the pack author's terms) and enlarges the
download 4-16x per texture. **Recommendation:** no upscaled texture pack. A **player-supplied**
replacer path (the player loads their own pack locally, like the hosted retail upload) would avoid
hosting entirely; it is a product decision and would make players see different worlds (harmless:
visual only).

## Normal and specular maps

The engine already auto-uses `_n`, `_nh` (parallax) and `_spec` maps (`play/index.html` `auto use
object/terrain normal/specular maps = true`: "a NO-OP with retail data"). The set the first pass thought hostable,
"Morrowind AIO normalmaps for OpenMW", is built from Intelligent Textures (no-upload), so none is (it would also need IT's
author's word). Normal maps generated from upscaled Bethesda textures are a derivative of those
textures, so the IP picture is the upscales' one, not "newly authored data" as the first pass said. Cost if adopted: download (a
normal map per diffuse texture, ~1x the texture data again), GPU memory x2 for textures, and the
per-pixel normal mapping cost. Look: changes vanilla visibly (bumpy stone); a maintainer call.
Priority P3.

## How-to

Order: U1 (MOP as a served mod: a maintainer decision, then `meshes-mop-served-mod.md`'s how-to) -> U2 (port a
permissive post shader, the recipe every omwfx how-to uses) -> U3 (pick upstream 0.52.0 fixes) -> U4/U5 (P3, nothing to
build). No texture pack is hosted at any step.

### U1 (P1, decision first): MOP through the OT3-278 mod route

The steps, peer/collision plan and tests are in `meshes-mop-served-mod.md`'s how-to (it supersedes the first pass
above). Order: re-read the MOP permission page live (Nexus refuses automated reads), the maintainer's yes, credit on
the credits page and in `THIRD-PARTY-LICENSES.md`, then serve it. Our fix list keeps working: its hash-keyed entries
stop matching MOP's files (harmless).

### U2 (P2): porting a permissively licensed omwfx technique (recipe)

For an Apache-2.0, MIT or GPL-compatible technique only (wareya's, per the table; vtastek/glassmancody/zesterer need
the author's written yes first, recorded on the ticket).

1. **Files.** The technique goes in both trees: `openmw/files/data/shaders/<name>.omwfx` (the source tree) and
   `fsroot/resources/vfs/shaders/<name>.omwfx` (the copy the engine reads; `wasm-build/link-openmw.sh` preloads
   `fsroot@/` into `openmw.data`). Keep them equal but for the header lines (the WG5 tests keep the scene shader trees
   equal that way; `docs/WEBGPU.md` WG5).
2. **Licence.** Keep the author's copyright and licence header in the file, add the "Modified by Virtastic" lines and
   an SPDX line; add an entry under "Bundled / linked dependencies" in `THIRD-PARTY-LICENSES.md`; for Apache-2.0, carry
   the upstream NOTICE text (if any) into `NOTICE` and state the changes (Apache-2.0 section 4).
3. **GLSL ES 3.00.** Rename identifiers that are reserved words (`sample`, `filter`, `input`, `output`, ...):
   `server/test/omwfxreserved.test.ts` scans both trees (OT3-918's `bloomlinear` fix is the example). Use the omwfx
   helpers that exist in the fork (`components/fx/pass.cpp`: `omw_GetDepth`, `omw_GetLinearDepth`,
   `omw_GetWorldPosFromUV`, `omw_GetEyeAdaptation`, `omw_EstimateFogCoverageFromUV`, ...); a technique that sets
   `normals` needs pass normals, which are off on the web (`postprocessor.cpp:208-240`): rewrite it depth-only or drop it.
4. **Chain.** The page's default chain is `adjustments` (`play/index.html:3278-3280`); add the technique there (per
   tier, see `realism-track.md`'s settings table) and keep `?ppchain=` as the A/B.
5. **WebGPU.** `wgsl-bake.mjs` re-assembles every omwfx pass and fails on one it never compiled (coverage): `bash
   wasm-build/webgpu/fetch-shader-tools.sh && node wasm-build/webgpu/permutations.mjs && node
   wasm-build/webgpu/wgsl-bake.mjs`; `server/test/webgpu-wgsl.test.ts`.
6. **Test.** A look-ab ticket like OT3-918 (`wasm-build/look-ab.mjs`): variants `high-base` and
   `high-<name>` (`ppchain`) with `asserts: ['shaders']` (no compile/link/reserved-word/technique error), views
   inland/coast; s989 `HARNESS_RENDERER=both` for parity and frame cost.

Cost: per technique (its passes at its resolution); an engine rebake (`openmw.data`) and a WG5 regeneration.

### U3 (P2): picking upstream 0.52.0 fixes into the fork

The fork is vendored at the upstream commit in `.openmw-base-commit.txt` (`bc1d9c97`, 0.52 RC era). For each fix wanted
(rendering: `components/sceneutil/`, `components/fx/`, `apps/openmw/mwrender/`, `files/shaders/`):

1. Diff the base commit against the upstream tag in a separate clone; take one upstream MR at a time.
2. Apply by hand under `openmw/` (our `#ifdef __EMSCRIPTEN__` blocks win conflicts); copy every shader change to the
   `fsroot/resources/shaders` mirror (the engine reads fsroot, not `openmw/files`).
3. Regenerate WG5 if a shader changed; `server/test/webgpu-wgsl.test.ts`, `server/test/shadingpop.test.ts`.
4. The peer image builds the same components: rebuild it and run its suite (`server/Dockerfile.simpeer --target tier2`).
5. Harness: s989 both renderers, s990 views touched by the fix, s1280 if it touches lighting or shadows.

One ticket and one commit per upstream MR. Cost: as the fix. Needs: engine rebake, peer rebuild.

### U4 (P3): BC6H/BC7 textures

`deps/wasm64/include/osg` has no BPTC enum (grep, 2026-12-01), so the fork's OSG cannot load them, and no retail texture
uses them. Only for mods that ship BC7: patch OSG's DDS reader and `components/resource/imagemanager.cpp`
(`checkSupported`, :67) for `EXT_texture_compression_bptc`, with a decompress fallback. Not proposed now.

### U5 (P3): texture packs and normal-map packs

Nothing hostable. The licence-clean routes are `realism-track.md` R5 (normal and gloss maps generated in the browser
from the player's own textures) and R6 (upscales for verified owners, after a `docs/LEGAL.md` decision). A
player-supplied local pack would use the existing auto-use of `_n`/`_nh`/`_spec` maps (`play/index.html`, `?nomaps=1`
off) with no code change beyond a local data dir; a product decision.
