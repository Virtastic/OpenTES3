# Upstream OpenMW and the modding community: what exists, what we could adopt, licences

Area: upstream/community. Priority: **P1** (MOP as a served mod, after a permission check and a
peer/collision plan), **P2** (port permissively licensed post shaders), **P3** (texture packs: none
hostable). Researched 2026-12-01 from upstream docs, GitHub/GitLab and Nexus; **most Nexus pages
refused automated fetches, so the permission lines below come from search-engine snippets of those
pages: re-read each live page before acting on it.**

## Where our engine stands against upstream

- The fork's base is OpenMW **0.52** (`openmw/CMakeLists.txt:86-87`; upstream 0.52.0 has been at
  RC since 2026-11-02, master already has a 0.53 heading). So we already have, from upstream:
  - 0.49: shader water ripples, depth-based refraction, point-light specular, two-channel normal maps;
  - 0.50: post-processing render-target mipmaps, terrain NormalDX;
  - 0.51: OMWFX sunlight direction, sunrays able to disable the built-in glare, fixed-function
    removal, BC6H/BC7 DDS (needs the OSG fork: check our deps/wasm64 OSG);
  - 0.52: clustered lighting (#6900, compute + SSBO: not on WebGL2, see
    `lighting-light-limits.md`), in-game shadow settings (#9301), water refraction/depth fixes,
    underwater fog and "wobbly shores" with refraction off (#6359), sun glare not cut at the horizon
    (#8853), night sky/moon fixes (#9357, #9398, #9422), post normals RGB16 (#7176), object paging
    LOD selection (#9252).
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
