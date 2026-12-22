# The canvas has two owners: device pixels are multiplied by the DPR twice (pass 321)

OT3-1065, notes only. Read on `d3ce02433`; live data from `docker logs` of 2026-12-13..22 (hotfix 13). SDL is the
emsdk port, 2.32.10, read from its public source. **OT3-1892, P1, before the hotfix 15 proof.** Draft for review, not
committed: `~/opentes3-work/gfx-diffs-combined/hf15-canvas-one-owner.diff` (`973c0eef604b`).

## What happens

The page computes the canvas size in **device** pixels, already capped to 4 MP (`omwRenderSize`), and passes it to
`omw_set_resolution` -> `SDL_SetWindowSize`. The engine creates its window with `SDL_WINDOW_ALLOW_HIGHDPI |
SDL_WINDOW_RESIZABLE` (`engine.cpp:786`). With those flags SDL's emscripten backend

1. takes the size it is given as **CSS** pixels and multiplies it by `devicePixelRatio` again;
2. sizes the canvas from the CSS box itself on every browser `resize` event, with no cap and no debounce;
3. reports a drawable of `window x DPR`, not the canvas's real size.

So the live 36 MP canvas is **not** a 3048x1312 CSS window at DPR 3, as OT3-1799 records. 3048x1312 is the page's own
4.0 MP capped size; SDL multiplied it by 3.

| live sequence (`[gpu] surface configured`) | what it is |
|---|---|
| 2841x1410, 3840x2160, **8001x4500** (two sessions) | 4K screen at 300%, then fullscreen |
| 2658x1506, 2880x1630, **5316x3010** | 200% laptop, resized |
| 1440x2812, **5400x9761** (52.7 MP) | phone at 375% |

5 of 230 live WebGPU sessions hit it. `[gpu] post targets` lines confirm that the targets were allocated at 8001x4500,
5316x3010 and 4357x1972.

## Why OT3-1799 is not enough, and what it breaks

OT3-1799 (`cf88d2e18`, on the branch, not live) clamps the canvas element's `width`/`height` setters. It fixes the canvas,
not what SDL tells the engine. On the branch head the two disagree:

| case | canvas | engine draws |
|---|---|---|
| 4K at 300%, fullscreen | 3128x1760 | 8001x4500 |
| 1440x900 at 200%, resized | 2968x1856 | 5060x3162 |
| **4K at 100%, at boot, no resize needed** | 3128x1760 | 3840x2160 |
| 5120x1440 at 100%, at boot | 4424x1245 | 5120x1440 |

- **WebGPU:** the viewport is clipped to the surface, so the picture is whole, but the post targets keep the engine's size:
  36 MP is about 3.9 GB (estimate, 108 B a pixel). The memory the clamp was meant to save is not saved.
- **WebGL2:** `glViewport` is larger than the canvas, so only the lower-left part of the picture shows. A 4K monitor at
  100% would boot cropped. Live today is not cropped, because it has no clamp: this would be **a regression in hotfix 15**.

Both effects are from reading the code and the size model. Nobody has seen them on a screen yet.

## The fix (draft)

On `__EMSCRIPTEN__` only, drop both flags after line 786. The page then owns the size alone: canvas = engine = page size.

- Not softer: the page already multiplies by the DPR. Dropping only HIGHDPI while keeping RESIZABLE *would* give a soft
  CSS-pixel canvas; that is what plan item W7 was asking the maintainer about. **W7 needs no decision any more.**
- `SDL_SetWindowSize` sends SIZE_CHANGED by itself (`SDL_OnWindowResized`), so the engine still hears every resize, now once
  per resize (the page's 300 ms timer) instead of once per browser event with all targets made again.
- Mouse scale (`InputWrapper::_setWindowScale`) becomes 1. Keep OT3-1799's clamp as a safety net.
- Cost: none. Fewer pixels on every affected screen. Rebake: engine. Multiplayer and peer: none (`#ifdef`).

**Checked:** `server/test/canvasoneowner.test.ts` (in the diff) models SDL's window code around the page's real functions and
the real flags in `engine.cpp`. The model gives three live sequences exactly, and the end size of the
phone one. Seven screens: **6 fail on the head, 7 pass with the fix.** Syntax: g++ and clang ok; with `-D__EMSCRIPTEN__` the only error is the host's missing
`emscripten_cancel_main_loop` at an untouched line, the same without the diff, and ok once that call is stubbed. The diff
applies on `OpenTES3` and on the wg-oom, wg-lowend, wg-keys and hf15scen branches.
**Not checked:** a browser. s1712 leg A is the proof ([`hotfix15-webgpu-proof.md`](hotfix15-webgpu-proof.md) section 3).
