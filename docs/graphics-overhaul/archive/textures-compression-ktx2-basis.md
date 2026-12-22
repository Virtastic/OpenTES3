# Texture compression on the web: keep BC, add a fallback for clients without S3TC; KTX2/Basis is not worth it for retail data

Area: textures. Priority: **P3** for desktop (nothing to gain), **P2** if mobile/Safari players
become a target (today out of scope: `WASM_ADAPTATIONS.md` section 7, "Mobile/touch is out of
scope").

## Current state

- Retail textures are DXT1/DXT3 (BC1/BC2) DDS, 155.6 MB in the BSAs, mostly 256 px or less (see
  `textures-missing-mipmaps.md` for the counted breakdown). They stream from `/mwdata` with Range
  reads and brotli siblings.
- **WebGL2:** the OSG patch force-enables S3TC and uploads with `glCompressedTexImage2D`
  (`WASM_ADAPTATIONS.md` "Capability detection"), and `play/index.html` calls
  `getExtension('WEBGL_compressed_texture_s3tc')` at context creation. ~4x less memory and bandwidth
  than RGBA and no decode.
- **WebGPU:** "RGB DXT1 native when scanned opaque, BC without mips native, RGBX alpha, 16-bit DDS"
  (`docs/WEBGPU.md` OT3-248); it relies on the `texture-compression-bc` feature.
- **What a client without S3TC gets:** black or missing textures plus a notice (corrected 2026-12-01:
  the page logs `[gl] compressed texture formats: NONE` and sets `__omwMissingS3TC`, `play/index.html:490-506`,
  then shows "Your browser is hiding a graphics feature", `:5933`). OpenMW's software decode
  (`imagemanager.cpp:190-215`) runs only with `OPENMW_DECOMPRESS_TEXTURES`, which the page no longer
  sets (`:2567`), and only if `checkSupported()` fails, which the OSG patch's force-on prevents.

## Facts from the web (web3dsurvey.com, fetched 2026-12-01)

| capability | Windows | macOS | Linux | Android | iOS |
|---|---|---|---|---|---|
| WebGL2 `WEBGL_compressed_texture_s3tc` | 99.96% | 88.9% | 93.2% | 30.1% | 54.2% |
| WebGL2 `EXT_texture_compression_bptc` (BC7) | 99.7% | 86.7% | 91.8% | 22.8% | 54.2% |
| WebGL2 ASTC / ETC | ~3% | ~87-90% | ~83-91% | ~99.6% | ~99.9% |
| WebGPU `texture-compression-bc` | 99.98% | 89.9% | 82.3% | 34.7% | 57.8% |

By browser, S3TC on WebGL2: Edge 99%, Firefox 96.7%, Chrome 88.7%, Safari 60%. So on desktop
Windows BC always works; ~10% of Macs and ~7% of Linux browsers lack it.

Basis Universal (Apache 2.0, v2.5) offers ETC1S (0.3-3 bpp, JPEG-like quality, bad for normal maps),
UASTC LDR (8 bpp, BC7-class), UASTC HDR and the new XUASTC; its transcoder is ~527 KB of wasm
(three.js build) and runs in a worker. Sources: Basis README, Don McCurdy's "web texture formats"
(2024), the Khronos KTX artist guide.

## Assessment

- **For retail data on desktop, KTX2/Basis gains nothing.** Our source is already BC; going
  BC -> ETC1S/UASTC -> BC is a second lossy generation at 256 px, ETC1S would show its blocking on
  Morrowind's already low-res art, and brotli already shrinks the BC data on the wire. It would also
  mean storing re-encoded Bethesda textures on our server, which is a derivative work of retail
  assets (see `textures-replacers-normal-maps.md` for the licence side): avoid.
- **BC7 for new assets only.** If we ever host a replacer or atlas pages of our own making, BC7
  (`EXT_texture_compression_bptc`, 99.7% of Windows) or KTX2/UASTC is the right container: it can
  target BC7 on desktop and ASTC on Apple/mobile from one file.
- **The real gap is the ~10% of desktop browsers without S3TC** (older Macs, some Linux Mesa setups,
  Safari): today they would either fail the upload or get the warning texture. Two options:
  1. **Client-side transcode DXT -> RGBA8** (a block decoder, the same code as the mipmap note):
     4-8x the GPU memory of BC for those clients, but correct. ~1-2 days with the mipmap work.
  2. **DXT -> ETC2/ASTC transcode in the client** (the Basis transcoder can read DDS input; whether
     its DDS path can output ASTC/ETC2 is unverified): smaller memory, ~527 KB more wasm. Only if
     Apple Silicon Safari/iOS becomes a target.

**Cost:** option 1: 1-2 days (shared with the mipmap decoder), +memory only on those clients.
**Risk:** browser: only affects clients that lack S3TC (they are broken today); multiplayer none.
**Needs:** engine rebake. No assets. **Licence:** Basis is Apache 2.0, compatible with GPL-3.0 if
ever linked.

## What to measure first

How many live clients lack S3TC: add `s3tc=0|1` to the telemetry line beside `[gl] renderer` (the
page already calls `getExtension`), read a week of logs. If it is ~0, this stays P3.

## How-to

### H1 (P3 gate) Count the clients without S3TC (page and ops only)

The page already logs `[gl] compressed texture formats: ...` (`play/index.html:495`), but the
default `/clientlog` filter does not ship it: `want()` at `:621-642` passes `[gl] renderer:` only.
1. Add `|^\[gl\] compressed texture formats: ` to the OT3-811 regex (`:636`). It is one line per
   boot.
2. In `server/test/terrainlog.test.ts`, which already runs `want()` from the page (`shipFilter`,
   `:25-30`), assert that both `...: NONE -- DXT textures ...` and `...: WEBGL_compressed_texture_s3tc, ...`
   ship in the default mode. Run `ci/capped.sh 4 -- npx tsx --test test/terrainlog.test.ts`.
3. In `deploy/mp-health.py` (`:178`), count sessions with `formats: NONE` by adapter (from the same
   session's `[gl] renderer`) and print the share.
   - WebGPU needs nothing: an adapter without `texture-compression-bc` stays on WebGL2
     (`index.html:1584-1588`).
4. Decision: after a week, a share under 1% leaves this note at P3. Over that, do H2.
5. Cost: no frame, memory or download cost. A page change ships in the engine image (no wasm
   relink); no peer rebuild.

### H2 (P2 if H1 says so) Software decode for clients without S3TC

1. **Stop lying about S3TC.**
   - In `wasm-build/patches/osg-emscripten.patch`, the GLExtensions hunk (`:194-201`) sets
     `isTextureCompressionS3TCSupported = true` unconditionally. Make it
     `emscripten_webgl_enable_extension(emscripten_webgl_get_current_context(), "WEBGL_compressed_texture_s3tc")`.
   - That enables the extension, which is what the page's `getExtension` does, and returns the
     truth, so S3TC clients still get compressed uploads.
   - This rebuilds OSG in `deps/wasm64`: `wasm-build/build-deps.sh osg` in the emsdk container
     (CLAUDE.md, the gitignored build inputs), then the engine.
2. **Decode.**
   - In `openmw/components/resource/imagemanager.cpp:190-215`, under `__EMSCRIPTEN__`, take the
     decode branch without the `OPENMW_DECOMPRESS_TEXTURES` env (it is reached only when
     `checkSupported()` fails).
   - Replace the per-texel `getColor` loop with a BC1/BC2/BC3 block decoder to RGBA8. The loop
     costs a virtual call per texel and drops every mip.
   - Decode every stored mip level; for DDS files without mips, let WebGL2 generate them (legal on
     RGBA8).
   - It is the same decoder `textures-missing-mipmaps.md` needs: write it once, in
     `components/resource/`.
3. **The notice.** Reword it (`index.html:5933-5950`): textures are decoded in software, which uses
   more memory and is slower to load; enabling the browser feature fixes that.
4. **Unit test.** Make a host test for the decoder, following `wasm-build/nif-hosttest/run.sh`
   (g++ against `deps/wasm64` headers): known BC1 (with the 3-colour + transparent mode), BC2 and
   BC3 blocks against hand-decoded RGBA, and a 4x4-padded non-multiple size.
5. **Harness.**
   - Check whether `HARNESS_GPU=0` (SwiftShader) clients log `formats: NONE`. The page's comment at
     `:5935` says SwiftShader has none. If they do, that lane is the no-S3TC client.
   - Run s989 `HARNESS_GPU=0 MEASURE_RENDERERS=webgl2` before and after. Before is black or warning
     textures (`blackLand` flags). After, ssim against the same views on the Arc (`HARNESS_GPU=intel`)
     must be >= 0.9 at `street` and `coast`.
   - s742 `MEASURE_TIER=mid` (tab memory) on that lane gives the real memory cost.
6. **Cost.**
   - S3TC clients: nothing.
   - No-S3TC clients:
     - texture memory 8x for DXT1 and 4x for DXT3/5. All 155.6 MB of retail BC would be about
       0.8-1 GB as RGBA8; a town's resident subset is a fraction of that. Low-tier no-S3TC machines
       may need a lower view distance: check s742 against the tier budget (`index.html` `omwMemory`);
     - a few ms of CPU per texture at load.
   - Download: nothing.
   - It needs the OSG deps rebuild, an engine rebake and no WG5 bake; no peer rebuild.

### H3 (P3) BC7 or KTX2 for textures we make ourselves

Only when we host our own textures (atlas pages built offline, our replacers):
- Ship KTX2/UASTC and transcode in a worker with the Basis transcoder (Apache-2.0, about 527 KB of
  wasm), to BC7 where `EXT_texture_compression_bptc` exists and to BC3 otherwise.
- `imagemanager.cpp:279-286` refuses to flip non-S3TC compressed textures, so store them
  pre-flipped (top-left origin).
- Test with s990 at the views that show the new asset.
- Cost: about 0.5 MB more download, paid only by a page that uses it.
- Never re-encode retail textures this way (see Assessment).
