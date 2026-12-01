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
