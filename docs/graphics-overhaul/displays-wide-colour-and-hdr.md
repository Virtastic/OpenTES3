# Displays with more colours or more brightness: wide gamut and HDR (OT3-1065, pass 343)

**Priority: P4, an idea. Nothing to mend.** Read on `46ba4f8fb` and in the browsers' documentation (MDN, `GPUCanvasContext.configure`; Chrome's notes on WebGPU 129). Nothing was tried on such a display.

## What we have

- **Neither renderer asks for anything special.** WebGPU configures its canvas with the browser's preferred 8-bit format and no colour space and no tone mapping (`wasm-build/webgpu/omw_webgpu.cpp`, `configure`). The defaults are sRGB and "standard". WebGL2 sets no colour space either.
- **So the colours should be right on every display:** the browser converts sRGB for a wide-gamut screen, and our white is the white of the page. The game does not look oversaturated there, as programs without colour management do (by the documentation, not seen).
- On mid and high the world is computed with values above white; the filmic curve then folds them back below white. Low and integrated cards compute in 8 bits and have nothing above white.

## What could be done

| | what it brings | what it takes | verdict |
|---|---|---|---|
| **Wide gamut** (`display-p3`) | nothing by itself: the original's textures are sRGB pictures and have no stronger colours to show. Stretching them would change the look | one field, and the last pass would have to convert | **no** |
| **HDR** (`rgba16float`, tone mapping "extended") | lamplight, sun on snow and spells brighter than the white of the page | below | **not now** |

**HDR in detail**
- **Browsers:** Chrome has it since version 129. MDN lists the options without support per browser. It needs a check at the start and today's path as the fallback.
- **Work:** a 16-bit canvas and a 16-bit last pass; a second curve that leaves room above white; 16-bit screenshots and save thumbnails (`wg_readback.hpp` knows 8-bit formats); a slider for how bright white is. An engine bake and a shader bake, after the rebuild of the WebGPU engine.
- **Cost:** 8 instead of 4 bytes a pixel for each image of the canvas: 8 MB more for each at 1920x1080, 15 MB at 2560x1440. Frame time not measured. No download.
- **Who:** mid and high on a card with its own memory, on an HDR display with HDR switched on. How many players that is, we do not know; the page does not report it.
- **The real obstacle is the look.** The sun, flames and sky are painted pictures that end at white. What our light pushes above white is mostly the wall beside the lamp. With HDR the wall would outshine the flame. Every kind of light source would need a strength of its own first.
- **Risk:** two looks to judge for every later change, and nobody here has judged a picture on such a screen.

## Recommendation

Leave it. If it is ever wanted, first let the page report `matchMedia('(dynamic-range: high)')` with its other telemetry for a week: one word, no bake. That tells how many players could see a difference.

**Licence:** none involved. **Multiplayer:** nothing; it is each player's own screen.
