# Textures: 137 world textures ship without mipmaps and shimmer at range

Area: textures. Priority: **P1** (cheap, visible on every armoured NPC at range, no assets).

## Current state

- **What the retail data holds** (counted 2026-12-01 by reading the DDS headers in the three retail
  BSAs, a read-only scan; no data copied): 6307 DDS files, 155.6 MB. DXT1 4215, DXT3 1999,
  uncompressed RGB32 93. No DXT5. Largest dimension: 256 px or less for 6045 of them, 512 px for 255,
  1024 px for 7 (`menu_morrowind`, `tx_shrine_amalexia`, `amalexia_statue`, `mehrunesdagon`,
  `raven01`, `tx_creature_werewolf`, `tx_udyrfrykte01`).
- **291 compressed textures have one level only** (mipMapCount <= 1): 42 DXT1 and 249 DXT3.
  154 of them are GUI (`textures\menu_*`, harmless). The other **~137 are world textures**: armour
  (53 in `textures\a\`: adamantium, Dark Brotherhood, Almindoril...), clothing (29 in `c\`: common
  shirts, skirts, robes, Helseth's robe), weapons (28 in `w\`: Nordic and ice weapons, ebony
  scimitar...), misc items, ingredients, summoned creatures (bonewolf, wolf, bear), the torch
  `light_com_torch_01`, the werewolf hand. Many are Bloodmoon/Tribunal items worn by NPCs.
- **What the web does with them.** WebGL2 refuses `glGenerateMipmap` on block-compressed data, so
  the OSG patch drops the minification filter to `LINEAR` for any compressed texture that arrives
  without stored mips (`openmw/components/resource/imagemanager.cpp:293-330`, the F17 comment). The
  WebGPU path uploads one level too (`docs/WEBGPU.md` WG6 texture table). The engine counts them in
  `window.__omwTexStats.compressedNoMips` but no stored log reads the count back.
- **The result:** a worn cuirass or a carried weapon seen from 10+ m samples a 256 px texture with no
  mips: sparkle/shimmer while the NPC moves, and texture-cache thrash on the GPU. Desktop OpenMW
  would generate the mips on the driver (desktop GL allows it on S3TC on most drivers), so the web
  looks worse than desktop here.
- Filtering otherwise is already good: `anisotropy = 16`, `texture mipmap = linear` (trilinear)
  in `play/index.html` (`[General]`). WebGPU samplers must be fully linear to use anisotropy > 1
  (MDN, `createSampler`), which the trilinear default satisfies.

## Improvement

Generate the missing levels on the client at load, from the player's own data, in
`ImageManager::getImage` (web only):

1. When `image->isCompressed() && !image->isMipmap()` and the image is not a GUI path
   (`textures/menu_*`, or the GUI's own loader), decode the DXT1/DXT3 blocks to RGBA8 (a ~100-line
   block decoder; the WebGPU path already has one for RGBX alpha, `docs/WEBGPU.md` "CPU decode +
   CPU box-filter chain"), build the box-filtered chain, and either:
   - **(a)** keep it as RGBA8 with mips: 256x256 goes from 64 KB (DXT3) to 341 KB; for ~137
     textures that is at most ~45 MB of GPU memory if every one were resident at once, in practice a
     few MB (only what the visible NPCs wear); or
   - **(b)** re-encode each level back to DXT (a fast range-fit BC1/BC2 encoder, e.g. the public
     domain stb_dxt): same memory as today plus a third for the chain. More code, no memory cost.
2. Do it once per texture (the image cache already holds the result), off the main thread when the
   WorkQueue gets real workers (today it runs inline, so measure the hitch: a 256 px decode and
   chain is well under 1 ms of wasm).

**Cost:** 1-2 days with (a), 3-4 days with (b) and a host test against reference decodes. Frame
time: none in steady state; a sub-millisecond one-off per texture at load. Memory: (a) a few MB,
(b) +33% of those textures. Download: none.
**Risk:** browser: low (an engine path that only touches 137 files). Multiplayer: none (visual; the
sim peer renders nothing). It must not touch GUI textures (pixel-exact menus) or the 93 RGB32
textures (uncompressed: the GL path can already generate their mips).
**Needs:** an engine rebake (C++). No new assets; nothing derived from Bethesda's files is stored
or redistributed, the mips are built in the player's browser from the player's data.
**Licence:** none (stb_dxt is public domain/MIT if (b) is chosen).

## How to check it

`globalThis.__omwTexStats` before/after (compressedNoMips should be the GUI count only), and an
s1280 `mip` finding on a place with armoured guards (Vivec canton, Ghostgate) at noon.

## How-to

Option (a) (RGBA8 with mips) first: one engine change, both renderers, no new dependency.

1. **Shared decoder, OSG-free.** New `openmw/components/resource/dxtdecode.{hpp,cpp}` (add
   `dxtdecode` to the `resource` list in `openmw/components/CMakeLists.txt:133`): lift
   `decodeColourBlock` / `decodeBc2Alpha` / `decodeBc3Alpha` / `decodeBc` (`wasm-build/webgpu/scene_logic.cpp`
   :1077-1180, anonymous namespace) and `downsampleRgba8` (:1320) into it, plain C++17, and have
   `scene_logic.cpp` call the shared copy (one decoder, already tested by
   `wasm-build/webgpu/test/scene_logic_test.cpp`).
2. **The hook.** `openmw/components/resource/imagemanager.cpp` `ImageManager::getImage` (:109),
   inside the `#ifdef __EMSCRIPTEN__` block (:293-330), before the counter: when
   `[General] web build mips` is on, `image->isCompressed() && !image->isMipmap() && isS3TC(image)`
   (:54) and the path is a world texture (starts with `textures/` and not `textures/menu_`,
   `textures/tx_menubook`, nor under `bookart/`, `icons/`, `splash/`, `fonts/`: the GUI loads through
   the same function, `myguiplatform/myguitexture.cpp:100`):
   - decode to RGBA8; build the chain with `downsampleRgba8` down to 1x1;
   - for alpha-tested textures (DXT1 with a transparent block, or DXT3), rescale each level's alpha
     so the share of texels above 0.5 matches level 0 (coverage-preserving; otherwise leaf and fringe
     cut-outs thin out with distance);
   - `image->setImage(w, h, 1, GL_RGBA8, GL_RGBA, GL_UNSIGNED_BYTE, data, osg::Image::USE_NEW_DELETE)`
     then `image->setMipmapLevels(offsets)`. The OSG patch's LINEAR fallback no longer triggers
     (the image now has mips), so trilinear + anisotropy 16 apply.
   - count it: `s.mipsBuilt` beside `compressedNoMips` in the `__omwTexStats` EM_ASM (:321-325).
3. **Setting.** `[General] web build mips = true` (`settings-default.cfg` +
   `categories/general.hpp`); page `?buildmips=0` (QA) in the `[General]` block (~3262).
4. **WebGPU.** The bridge uploads `getNumMipmapLevels()` levels of an RGBA8 image
   (`wasm-build/webgpu/osg/osg_wgpu_bridge.cpp:537`): no WG5 change; check it in the s989 run.
5. **Tests.** A host test of `dxtdecode` (BC1 4-colour, BC1 3-colour + transparent, BC2; chain
   sizes and offsets for 256x256 and a non-square 256x64; the coverage rescale keeps the >0.5 share
   within 2% at every level) compiled the way `server/test/webgpu-logic.test.ts` compiles
   `wasm-build/webgpu/test/*_test.cpp` (or as a new case in `scene_logic_test.cpp` if the shared
   file is included from there); `webgfxsettings.test.ts` for the key.
   `ci/capped.sh 4 -- npx tsx --test test/webgpu-logic.test.ts test/webgfxsettings.test.ts`.
6. **Harness.**
   - s1280 `DRAWUP_PLACES=vivec-canton,ghostgate,balmora-street DRAWUP_HOURS=12` (armoured guards in
     each): the `mip` and `pop` findings on NPCs during walk and turn fall against the previous
     bake's run of the same places. Add `__omwTexStats` to `drawup.mjs` `FRAME_STATE` so every
     sequence records `compressedNoMips` and `mipsBuilt`.
   - s989 both renderers, `MEASURE_AB_QUERY=buildmips=0` against default: parity, WebGPU uploads
     the levels (no `[gpu] error`), GPU memory column.
   - s850 `doors` segment (ten Balmora doors: the decode happens at first sight; frames
     over 100 ms must not rise) and s742 `MEASURE_TIER=low` (tab memory).
- **Pass:** `compressedNoMips - mipsBuilt` equals the GUI/excluded count only; fewer `mip`
  findings on NPCs; no new hitch; memory within s742's bound.
- **Cost:** every tier alike: frame none in steady state; < 1 ms of wasm once per texture at first
  load; GPU memory +277 KB per resident 256 px texture (341 KB RGBA8 + mips vs 64 KB DXT3), a few
  MB in a town, 45 MB if all 137 were resident; download none. Engine rebake (C++); no peer rebuild.

**Option (b) later**, only if s742 shows the memory matters on low: vendor stb_dxt (public domain)
under `openmw/extern/stb_dxt/`, re-encode each built level back to BC1/BC2 in the same hook
(`GL_COMPRESSED_RGB(A)_S3TC_*` with `setMipmapLevels`), and a host test comparing decode(encode(x))
to x within a PSNR floor. Same harness runs; memory back to DXT size + 1/3.

## Implementation spec (pass 56, INDEX rank 8): the code is in and live; what is left is the run

**Status corrected.** OT3-1070 landed as `ddefbcb03` (2026-12-01), a different design from the How-to above:
the decoder is `openmw/components/resource/s3tcdecode.{hpp,cpp}` (DXT1/3/5), the rule is
`Resource::buildsMissingMips` (31 world textures; never `icons/`, `menu_*`, `bookart/`, `splash/`), and
`ImageManager` (web only) decodes each such image once to RGB(A)8 with no chain, so WebGL2 builds the chain
with `glGenerateMipmap` and WebGPU with its CPU box filter. Switch `[General] build missing mipmaps = true`
(`settings-default.cfg:424`), page `?mipgen=0|1` (`play/streamfs.js:1061-1082`); `__omwTexStats` has
`mipsBuilt`, `mipBuildMs`, `mipGen`. Live since release 2c (`d302fd67`), in the TEST engine `morrowind:hbada13b8`.
The ~137 count was wrong (142 inventory icons were counted as gear); the corrected split is pinned by
`server/test/texmipsplan.test.ts`. **s1281 (written for it) has never run**, so the ticket has no proof.

So no code is needed. Left:

1. **The run (coordinator):** s1281 on `morrowind:hbada13b8` / `openmw-mp:hbada13b8` from the pinned
   `sweep-bada13b8` worktree (exact command in SESSION-LOG pass 56 batch, item 6). Passes `?mipgen=0` then
   `?mipgen=1`, an armoured Skaal (full bear set: 6 of the 31) at 1000 u, 12 frames each, plus the OT3-1075
   cave shot.
2. **Expected:** PASS; `mipGen` matches the URL in both passes; pass 1 `mipsBuilt >= 6` (the bear set) and
   `mipBuildMs` < 5 total; pass 0 `mipsBuilt = 0`; the NPC box's frame-to-frame change (`meanAbsDiff`) lower in
   pass 1 (target >= 25% lower while the NPC idles) and fine detail (|Laplacian|) lower; cave shot no magenta.
3. **The read (research pass, no run):** the two PNG strips side by side, the numbers into this note and a
   comment on OT3-1070; move OT3-1070 (and OT3-1075 on the cave shot) to Merged/Shipped on the evidence.
4. **Not covered by s1281:** the waterfalls, Mournhold sewer walls and particles in the 31. If the read wants
   them, s1280 `DRAWUP_PLACES=mournhold-sewers` is not a defined place; leave them to the next drawup set.

**Rollback** is already there (`?mipgen=0`, or the setting false). **Risk:** none new: the code is live.
