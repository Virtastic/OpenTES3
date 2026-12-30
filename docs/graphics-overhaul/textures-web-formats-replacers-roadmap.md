# Textures: what we ship, web formats, replacer packs and licences, ranked plan (pass 265)

> **Rebuild (pass 328): a new condition, step 2.** An array holds one size and one format, and Balmora alone needs 26 to 35 kinds (`material.md`). Whatever changes sizes or formats goes through part material first.
>
> **Pass 323:** how coarse the retail textures are, and a licence-free way to sharper surfaces (the texture's own grain):
> [`textures-sharper-up-close.md`](textures-sharper-up-close.md). Texture memory is now computed: 15.5 MB for Balmora with its view, not 80-200 MB.

Area: textures. Notes only (OT3-1065). Multiplayer impact: **none** (textures are local to each client;
nothing is synced, no server change). Builds on the archived `textures-compression-ktx2-basis.md` and
`textures-missing-mipmaps.md` and on `memory-budget.md` K2/K8; this pass re-checks them and adds tiers,
replacer licences and a ranking.

## 1. What we ship now

| item | value | source |
|---|---|---|
| retail DDS (Morrowind+Tribunal+Bloodmoon BSAs) | 6307 files, 155.6 MB; DXT1 4215, DXT3 1999, RGB32 93, no DXT5 | header scan, `archive/textures-missing-mipmaps.md` (2026-12-01) |
| sizes | <=256 px: 6045; 512 px: 255; 1024 px: 7 | same |
| no stored mips | 291 compressed (154 GUI, ~137 world: armour, clothing, weapons) -> LINEAR min filter, shimmer at range | same; `imagemanager.cpp` F17 |
| WebGL2 upload | S3TC forced on, `glCompressedTexImage2D`, no decode | `play/index.html` ~490-506 |
| WebGPU | `texture-compression-bc` feature (seen in harness logs), RGBX for alpha, DXT1 native | `docs/WEBGPU.md` OT3-248 |
| no-S3TC client | black textures + "hiding a graphics feature" notice; no software decode | archived KTX2 note |
| anisotropy | **16x on every tier** (one line, not tier-varied); cloud dome never gets it (OT3-1292) | `play/index.html:3966-3970` |
| mip filter | trilinear (`texture mipmap = linear`), `?mipnearest=1` QA revert | `play/index.html:3972` |
| texture memory | *est.* 80-200 MB in the wasm heap for an exterior town view (decoded `osg::Image` kept after upload: `setUnRefImageDataAfterApply(false)`, `engine.cpp:1037`), plus the GPU copy; no per-cell texture counter in telemetry (`~/opentes3-work/logs` has no texture-MB field) | `memory-budget.md` |
| download | textures arrive inside the BSAs over `/mwdata` Range reads with `.br` siblings; DXT brotli-compresses only ~10-25% | serving contract |

Finding (new): the memory numbers above are estimates; **there is no texture-bytes counter**. Any texture
decision (K2 top-mip drop, a replacer pack) needs one first: sum `osg::Image::getTotalSizeInBytes` per
ImageManager cache entry and print it on the existing page memory-watch line (OT3-1655). Engine change, P2.

## 2. Web formats (WebGL2 and WebGPU)

| format | desktop Win/Linux (NVIDIA/AMD/Intel) | macOS Apple silicon | Android / iOS | notes |
|---|---|---|---|---|
| BC1-3 (S3TC/DXT) | yes, WebGL2 + WebGPU `texture-compression-bc` | WebGL2 yes; WebGPU yes on M-series | mostly **no** | what retail data is; zero transcode |
| BC7 (BPTC) | yes (`EXT_texture_compression_bptc`, WebGPU bc) | yes | no | needed only for high-quality replacers |
| ETC2/EAC | WebGL2 core in spec but emulated/absent on most desktop ANGLE-D3D; WebGPU `texture-compression-etc2` rare on desktop | yes | yes | mobile format |
| ASTC | no on desktop | yes (M-series) | yes on most | mobile/Apple |
| KTX2 + Basis ETC1S/UASTC | transcoded in a wasm module (~200-500 KB) to whatever the GPU has | same | same | one file for all GPUs |

- **ETC1S** files are ~1/2-1/4 of DXT size (lossy, visibly worse than DXT1 on retail's 256 px art);
  **UASTC** is DXT-to-BC7 quality but ~DXT3 size before RDO/zstd, ~DXT1 size after.
- For retail data the browser support today (Chrome/Edge 133+, Firefox 134+ desktop, MEMORY64) is 100% BCn.
  Transcoding retail DXT to Basis loses quality (lossy over lossy) for a modest download win and adds a
  CPU transcode per texture on every cell load. **Verdict unchanged: no KTX2 for retail.**
- KTX2 matters in two cases only: (a) mobile/Safari becomes a target (out of scope per
  `WASM_ADAPTATIONS.md` section 7); (b) we host our own high-res pack, where UASTC+zstd is the right
  container (one asset, BC7 on desktop, ASTC on Apple, smaller download than BC7 DDS).

## 3. Replacer packs and licences

The hard rule: **we may only serve what we are allowed to redistribute.** Players already prove they own
retail; that does not license us to host anyone's mod.

- **Upscales/retouches of retail textures** (AI-upscaled sets such as Intelligent Textures, Morrowind
  Enhanced Textures, and most "HD vanilla" packs) are derivatives of Bethesda art and carry Nexus
  permissions that, as far as checked from memory this pass, do not grant hosting by a third party.
  **Not redistributable** without written permission from both the author and (for derivatives) a
  view on Bethesda's terms. Not verified per page this pass: treat as NO until a ticket records the
  author's written yes.
- **Original-art packs under open licences** (CC-BY/CC0/MIT, for example OpenMW's own example-suite
  assets, some Tamriel Data pieces whose terms allow reuse with credit) are the only realistic hostable
  source; none of them replaces the vanilla texture set wholesale.
- **Player-local packs** sidestep licensing: a future "load your own Data Files folder / mod folder"
  (the local Data Files path already exists for single player) lets players bring any replacer they own.
  Online, this is purely cosmetic and local (no MP effect), but it multiplies texture memory 4-16x
  (1024-2048 px BC7) and is the case K2 (top-mip drop) and the counter above exist for.

Download impact of a hosted HD pack: typical full HD sets are 1-4 GB of DDS; even with UASTC+zstd and
streaming per cell, the first-cell download would grow from tens of MB to hundreds. Not compatible with
`first-boot.md`'s low-end target; at most an opt-in high tier.

## 4. Ranked recommendation

| rank | item | gain | cost | needs | priority |
|---|---|---|---|---|---|
| **1** | **(Pass 266 correction: already live as OT3-1070, `ddefbcb03`, release 2c; 31 world textures, not ~137; `[General] build missing mipmaps = true`, `?mipgen=0`; only s1281 proof is missing) Generate mips at load for the ~137 world textures without them** (decode the single DXT level to RGBA, build mips on CPU, keep RGBA or re-encode; or ship a tiny pre-mipped override BSA built at image build from the player's own retail data, never committed) | removes shimmer on armour/clothing/weapons at range, every NPC | S-M; ~137 textures, < 10 MB extra | engine rebake; no new assets hosted | P1 (already the archived note's verdict, still unapplied) |
| 2 | Texture-bytes counter on the memory-watch line (OT3-1724). **Done otherwise:** `census=` has `picMb:` and `pics:` since OT3-2819, `picReadMb:` (all read so far) since the January session; WebGPU's own copies are `gpuMb=` less `gpuBufMb=`. The draft is not needed | makes K2 and any pack decision measurable | S | engine rebake | P2 |
| 3 | Cloud/sky textures get the anisotropy setting (OT3-1292) | crisper horizon clouds | S | rebake | P2 |
| 4 | K2 top-mip drop on the low tier only, once the counter shows texture bytes matter | 40-120 MB on low | S-M | rebake + look call | P2 |
| 5 | Local "bring your own replacer" for single player (and, cosmetic only, online) | HD look with no licensing exposure | M | page + engine VFS ordering | P3 (maintainer product call) |
| 6 | KTX2/Basis pipeline | only for mobile or a hosted pack | L | new asset pipeline | P3 |
| - | Hosting any third-party HD pack | - | - | written permission | **do not**, until a licence is recorded |

Anisotropy per tier: keep 16x everywhere; on integrated GPUs it costs well under 0.1 ms at our texture
sizes and shadow/draw cost dominates (`perf-integrated-gpu-shadow-cap.md`).

## Pass 266 correction

Rank 1 is not open work: OT3-1070 (`ddefbcb03`) already decodes the 31 single-level world DDS files
(`Resource::buildsMissingMips`; GUI excluded) to RGB(A)8 so WebGL2 runs `glGenerateMipmap` and WebGPU its CPU chain;
setting `[General] build missing mipmaps` (default true), page `?mipgen=0`. The ~137 count included icons. No
`mip1-generate-missing.diff` was drafted (it would duplicate live code); what is left is the s1281 run
(`?mipgen=0` vs `1`, armoured Skaal at range, 1 lane). Rank 2 (texture bytes) is drafted as TX1 (OT3-1724).
