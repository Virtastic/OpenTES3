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
- **What a client without S3TC gets:** nothing designed. OSG would CPU-decompress only if its
  extension probe failed, and the patch forces it on.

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
