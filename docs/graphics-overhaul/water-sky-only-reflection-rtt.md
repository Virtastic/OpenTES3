# Water: the sky-only reflection is drawn and blurred like a full one (pass 251)

> **Rebuild (pass 328): cheaper, step 2.** Houses and banks in the water (`?mirror=1`) then cost graphics time and hardly any main-thread time. Judge the picture now, turn it on then.

OT3-1065 note, notes only. Read at head `6bdda0ca6` (2026-12-09).

## What we have now

| Piece | Where | Web value |
|---|---|---|
| Reflection detail | `play/index.html` [Water] block (~3663) | **0 on every tier** (sky only; `?refldetail=N` opts geometry back in). Interiors are clamped up to 2 (statics + terrain) by `Reflection::calcNodeMask` (`water.cpp:482-494`) |
| RTT size | `play/index.html` ~3668, `TIER.rtt` (~3527) | low 512, mid 1024, high 1024; `?rtt=N`. **One setting feeds both** the reflection and the refraction RTT (`water.cpp:625-636`) |
| Reflection RTT | `Reflection(rttSize, isInterior)`, `water.cpp:399-404` | square, single-sampled (no MSAA on WebGL2), colour + depth |
| Refraction RTT | `Refraction(rttSize)`, `water.cpp:304-308` | on for every tier (`?norefr=1` off); square, colour + depth (the depth feeds shore fade, fog depth and foam) |
| Reflection AA blur | `water.cpp:796-811` defines, `water.frag:190-199` | web always on: 5 taps at a fixed 0.006 uv radius (about 11 px at 1080p), whatever the reflection holds |
| Ripples | wake map 512 (low) / 1024 (mid, high), sleeps after 4 s (OT3-1174); rain ripple detail 2 | |
| Shore | wobbly shores on; foam from refraction depth (OT3-1147) and caustics/colour (OT3-1306/1315) are built but off by default (`REALWATER_TIER_DEFAULTS = false`, ~3574) | |
| WebGPU | same water program family, `permutations.mjs:220-300` (`reflectionBlurEnabled: '1'` baked in) | |

**The finding.** Outdoors, the reflection camera renders `Mask_Scene | Mask_Sky | Mask_Lighting` and nothing else,
so the RTT holds only the sky dome, clouds, sun and stars. It is still drawn at the full RTT size (1024 x 1024 on
mid/high: about 1 M pixels of sky shading and cloud blending, plus 8 MB of colour+depth), and every water pixel then
reads it five times for an anti-aliasing blur whose own comment says it exists to soften *reflected geometry edges*,
which detail 0 does not have. The sky is low frequency: a quarter-size target and one tap look the same.

## Options

| Id | Change | Cost / saving (estimates, unmeasured) | Look | Effort |
|---|---|---|---|---|
| **WS1** | Turn the 5-tap blur off when the reflection has no geometry: `reflectionBlurEnabled = 1` only when `reflectionDetail > 0` or the cell is interior (needs the define per water state set, since interior/exterior share the program; simplest: a uniform `reflectionTaps` 1 or 5, or two permutations; WebGPU: one more `permutations.mjs` pair) | 4 texture reads fewer per water pixel; water fills ~30-60% of the screen on coasts, so roughly 0.1-0.4 ms on an integrated GPU at 1080p | none outdoors (the blur of a smooth sky is the sky); interiors keep it | S |
| **WS2** | Separate `reflection rtt size`: exterior with detail 0 uses 256 (low 128-256), refraction keeps `rtt size` | sky fill 1 M -> 65 k pixels; memory 8 MB -> 0.5 MB (mid/high), 2 MB -> 0.25 MB (low); est. 0.2-0.8 ms GPU on mid/high depending on cloud layers | none visible: bilinear upscale of a blurred-by-distortion sky; check the sun glint disc (it is the specular term in `water.frag`, not the RTT, so unaffected) | S-M (water.cpp reads a new setting, index.html line, settings-default) |
| WS3 | Half-size refraction RTT on mid/high (512) until OT3-1529 removes it | refraction fill 4x less, memory 8 -> 2 MB; est. 0.3-1 ms on coasts | LOOK CALL: softer floor through shallow water and the foam/shore depth reads coarser at the waterline | S (`?rtt` already exists for the A/B, but it moves both RTTs: needs WS2's split first) |
| WS4 | Refresh the sky reflection every other frame | halves WS2's remainder | the RTT is screen-projected, so turning the camera smears it for a frame: not worth it after WS2 | - (rejected) |
| WS5 | Planar reflection of geometry (detail 2-3) at half res with a separable blur, instead of full res + 5 taps | makes geometry reflections affordable on mid/high | LOOK CALL, and the dark near-shore band that set detail 0 (index.html comment) must be fixed first | M; after OT3-1156's re-judge |

Shore foam from the depth buffer and screen-space refraction reuse already have notes and tickets (OT3-1147 foam,
built and off; OT3-1529 refraction from the opaque copy); interior water is `water-interior-fake-sun-glint-lamps.md`
(IW1-IW3). Nothing new to add there except: WS2 must keep interiors at `rtt size`, since their reflection has statics.

## Per tier

| Tier | WS1 | WS2 | WS3 |
|---|---|---|---|
| low (rtt 512) | yes | reflection 256 (or 128) | no (already 512) |
| mid / high (rtt 1024) | yes | reflection 256 | candidate, look call |

## Risks

- Browser: none new; smaller targets only lower memory. WebGPU needs the same define/uniform in its baked permutation
  set (`permutations.mjs`, regenerate WGSL) or the two renderers diverge (visual-parity gate).
- Multiplayer: none (render-only, per client).
- The `reflectionBlur` radius is screen-space and constant (water.cpp comment), so WS2 does not need it retuned.
- If the maintainer later turns detail back on outdoors, WS1/WS2 switch themselves off by condition, not by tier.

## Rebake, assets, licences

Engine C++ (`water.cpp`) and shader edits: engine rebake; WGSL regeneration for WebGPU. No new assets, no licence
question. No peer rebuild.

## Proof

s989 same-bake A/B on a coast view (Seyda Neen dock, Vivec canal) with `?rtt=256` as a stand-in for WS2's sky half
(it also shrinks refraction, so it is an upper bound) and a stills diff of the sea at noon, dusk and under cloud.

## Priority

**P2, top recommendation WS1 + WS2 together** (one small engine commit, no look change, every tier). WS3 waits for
item 25's `?norefr=1` price and is superseded by OT3-1529 if that lands. Candidate ticket: "Water: sky-only
reflection at 256 and one tap" (links OT3-1065).

## Pass 252: ticket and draft

Filed **OT3-1692** (Backlog, relates to OT3-1065). Draft `~/opentes3-work/gfx-diffs-combined/ws12-water.diff`
(sha `6d77af053f52`, 96 lines, all `__EMSCRIPTEN__`-only): `Water::reflectionIsSkyOnly()` (exterior and
reflection detail <= 0); the Reflection RTT uses `min(rtt size, 256)` when it is true (refraction unchanged);
`reflectionBlurEnabled` is `0` then; `changeCell` rebuilds the material on an interior/exterior switch so both
follow the cell. WebGPU: `WATER()` takes a `blur` flag and `permutations.mjs` adds the six sky-only water
programs (WGSL regen at bake). Checks on `9e16769cc`: `git apply --check` clean; scratch apply, `syn.sh`
rc 0 with and without `-D__EMSCRIPTEN__`, `node --check permutations.mjs` ok; reverted. Not baked. Proof: s989
coast A/B, 1 lane (DECISIONS-PENDING row 22).
