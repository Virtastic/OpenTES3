# Best looks per millisecond on the low tier, WebGPU (pass 321)

> **Rebuild (pass 328): not paid by the rebuild.** Steps 1 to 3 save main-thread time, and every look in this list costs graphics time. Their savings (`rainlite`, `aniso=8`) are still needed.

OT3-1065, notes only. Budget rule (`perf-budget.md`): low is **+0**, so a look that costs anything needs a saving beside it.

**Measured** on low: post AA -0.05 ms p50 (Arc), and one live low session at 60 fps with 7.5 ms engine frames. Nothing
else. **Every other figure here is an estimate**, and no look has ever been timed on an integrated GPU. More machines will
be low from OT3-1837 on (an integrated GPU with four or fewer logical cores); the one that prompted it is a UHD 605 with 85 ms
of **engine CPU** a frame. For that machine draw calls matter, not pixels.

## Step 8 of the roadmap: live numbers, a budget, savings, looks (2026-12-22)

**This section replaces the GPU costs in the tables further down**: haze and stars cost more than those guesses, the shoreline less.
Nothing here has run on a small laptop. *Counted* = instructions from Mesa's Intel shader compiler (compiled, not drawn, on the
Arc A750; an older chip's code differs somewhat). *Computed* = counted, times pixels, for a UHD 620: 24 units, 8 lanes, 1.0 GHz, a
square root or power counted as 4. A thin laptop often runs at 0.6 to 0.8 GHz: then add a third to two thirds. Lamps, memory
bandwidth and blending are left out, so these are the least it can be.

### Who plays on low (measured: live log, 10 to 22 December, hotfix 13)

| machine | sessions that played 30 s or more | fps (median) | what |
|---|---|---|---|
| integrated GPU on **low** | **1** | 49 | 25 minutes, 4% of its windows under 30 fps, 325 draws |
| GPU name hidden, on **low** | 3 | 30, 60, and one of 18 windows | the first: 65 minutes on WebGL2, half its windows slow, 2 of 403 because of the main thread |
| integrated GPU on high | 15 | 60 | 3% of windows under 30 fps |

Four low sessions say nothing certain. None was in Vivec, and the log has no picture size: nobody can say who drew 1080p. OT3-2488 adds
`mpix=` (2.1 = 1080p). From OT3-1837 on, integrated GPUs with four or fewer logical cores become low too, so there will be more.

### The same log against the goal (pass 329, 10 to 22 December, hotfix 13)

Goal: 1080p on low, median 33 ms, p95 under 50 ms, in Seyda Neen, Balmora, Vivec and one interior (s2097). Each value here is the mean of a 5 s window, so **p95 is of windows, not of frames: the true p95 is worse**. The log has no picture
size and no graphics time. Hidden tabs and worlds still settling are left out. **It is at most six machines with integrated graphics (one of them on low) and two on low whose GPU has no name: a hint, not a statistic.**

| tier, renderer | place | windows | median, ms | p95, ms | main thread, median | goal |
|---|---|---|---|---|---|---|
| **low, WebGPU**, UHD 620 (one machine, mostly during character creation) | Seyda Neen | 67 | 24 (4 windows after creation: 33) | 61 | 25 | **misses p95** |
| | indoors, nearly all the census office | 237 | 20 | 27 | 19 | meets it |
| low, WebGL2, GPU name hidden (one machine) | Seyda Neen | 200 | 44 | 56 | 17 | **misses both** |
| | Balmora | 29 | 40 | 49 | 17 | **misses the median** |
| | indoors | 238 | 31 | 40 | 8 | meets it |
| low, WebGPU, GPU name hidden (one machine) | Seyda Neen, Balmora, indoors | 370 | 17 | 19 to 23 | 6 to 10 | meets it |
| high, WebGPU, integrated (4 machines) | Seyda Neen | 248 | 21 | 43 | 21 | - |
| | Balmora | 38 | 17 | 20 | 12 | - |
| | Vivec | 35 | 37 | 54 | 36 | - |
| | indoors | 560 | 17 | 32 | 10 | - |
| high, WebGL2, integrated (one machine, 12 sessions) | everywhere | 674 | 17 | 18 | 8 | - |

Nobody on low was in Vivec, and **nobody at all played on mid**. By chip, on high with WebGPU: Iris Xe 16.6 ms, Xe-LPG 16.7, **a Radeon of the RDNA 2 kind 27.6 (all of it main thread, view distance already at its floor)**, a UHD 605 149 (11 windows).

**What limits them.** With integrated graphics it is **the main thread**: 159 of 176 windows under 30 fps on high with WebGPU, 6 of 12 on low (the others: file reads and causes the log cannot name). The exceptions are the UHD 605, slow on
both sides, and the low machine on WebGL2: 363 of its 371 slow windows are neither main thread nor file reads. That leaves its graphics card or its screen. The table above this one missed the Radeon, whose name is written with a space.

**The three changes that would help these players most**

1. **Draws that are really kept.** The live build keeps few of them: OT3-1874, 1875, 2246 and 2250 and findings 1320 to 1322 came later (OT3-2234 is Linux only). **In the Christmas release.** How much it gives on such a laptop, nobody has measured.
2. **Weak machines start on low, and integrated graphics get smaller shadows and a shorter view** (OT3-1837, OT3-1499). Live, integrated chips still start with 16,384 units on high. **In the release.** The Radeon will probably stay on high, with the smaller
   limits: the rule asks for four logical cores or fewer, and its count is not known.
3. **A lower picture resolution while the graphics card is the limit** (OT3-1127). **Not in the release**, and for few: it does nothing for a machine held back by its main thread. `?rainlite=1` is in the release, but off, and helps only by the sea in rain.

Not graphics, but the same main thread: the cheaper Lua handles (OT3-2211) were taken out until after the release.

**What the release adds to this log:** `gpuMs=`, `mpix=`, `gpu=` and `cores=`. A week of them answers what this table cannot.

### What a low frame spends on the GPU (UHD 620, 1920x1080)

| part | counted, instructions a pixel (of them roots and powers) | computed |
|---|---|---|
| ground, objects | 383 to 416 (48 to 50) | 6 ms each time the screen is covered; about 9 with overdraw |
| water, dry | 935 (67) | 6 ms when it fills half the screen |
| **water in rain** | **2,963 (172)** | **19 ms when it fills half the screen** |
| sky, by day | 25 to 40 a layer | under 0.5 ms |
| the scene again under the water (512 x 512) | as ground | 1 ms |

Dry, 33 ms is within reach at full clock. **By the sea in rain it is not safe**: water alone takes over half of the frame.

### Savings (all off until their pictures are judged)

| switch | saves (computed) | what one sees | ticket |
|---|---|---|---|
| **`?rainlite=1`** | **7 ms in rain with half a screen of sea**, 0 when dry | two grids of drop rings instead of five, which is OpenMW's own default | OT3-2503 |
| `?aniso=8` | 0.3 to 0.6 ms | flat ground from about 20 m on is a little softer | OT3-2487 |
| `?watercut=1` | 0.1 ms, and 3 or 4 draws by day, 10 to 12 at night (under 0.2 ms of main thread) | nothing: at most 4% of a covered pixel | OT3-2486 |

Tried and dropped: the same five grids written with less repetition saved 12% and spilled registers; not worth a shader change.

### Looks, in the order to add them

| | switch on low | costs (computed) | paid by |
|---|---|---|---|
| 1 | `?moonlight=1` | 0; saves the shadow pass on moonless nights | - |
| 2 | **`?shore=1`** (with the water colour) | 66 instructions: 0.4 ms with half a screen of water | aniso 8 |
| 3 | `?foam=1` | 30 instructions: 0.2 ms, the same | aniso 8 |
| 4 | `?volfog=1` haze | 35 instructions on everything lit: 0.7 to 1.1 ms | rainlite in rain; dry, nothing pays for all of it |
| 5 | `?stars=1` | clear nights, on sky pixels: up to 1.5 ms with 40% sky | night only; last |

**Free, and on already:** lamps that warm the corners (a term the shader adds anyway) and soft skin (actor pixels only). Nothing else is free.
Grain stays off on low by the maintainer's order; bloom needs the HDR scene.

Before OT3-2489 `?shore=1` did nothing on low, and on WebGPU any realistic water there had no baked shader: the page fell back to
WebGL2. Both need the next shader bake (8 fragment shaders more).

### How to judge

On a laptop with an integrated GPU, plugged in and idle: s2097, once as it is, then once a switch
(`MEASURE_AB_QUERY='shore=1'`), and in rain (`MEASURE_LOW_WEATHER=rain`, with and without `rainlite=1`). Pictures on any machine:
`OUTDOOR_TIERS=low OUTDOOR_LOOKS=watercut,rainlite,shore,stars` with s2009, haze with s990 (`MEASURE_LOOK_TICKETS=2489`), moonlight with s2005 (high only).
A look goes on when the median stays under 33 ms and p95 under 50 with it. The server can switch each off again (`[fx] off`).

## What low has, and what is off

| look | low today | cost on low (est.) | new WebGPU shaders | why off / verdict |
|---|---|---|---|---|
| edge AA, dither, sky blending, stable light cut, underwater colour | on | AA measured ~0 | 0 | keep |
| sea follows the wind (round 6 draft) | on in the draft | 6 multiply-adds + 1 fetch a water pixel | 0 | not free: time it on low before the default |
| **lamp ambient** (`r5-50`) | off | **0 ms** (a term the shader already adds) | 0 | only the page value is 0. **Turn on** |
| **skin wrap + rim** (OT3-1736) | off | < 0.02 ms, actor pixels only | 0 | uniform branch. **Turn on** |
| **indoor shadow pass** (OT3-1672) | on | costs 0.2-0.4 ms CPU | 0 | wrong direction, 7 m pop-in. **Turn off: pays for the rest** |
| **aerial haze** (OT3-1186) | off | 0.3-0.8 ms on a UHD 620, < 0.1 on Arc | 0 | 2 exp a pixel; needs a saving |
| **shadow reach** 512 -> 768 | 512 | +25-50 draws in a town, 0.05-0.15 ms CPU, 2-3x that on a weak CPU | 0 | needs a saving |
| star field | off | 0.2-0.5 ms on an iGPU, clear nights only | 0 | next after the three below |
| tree and banner sway | off | vertex cost ~0, **but swaying models leave the merged batches: more draws** | 0 | keep off |
| shore tint, foam, caustics | off | shore tint needs water colour 2 | 0 | keep off; the tint is not separable |
| building and tree shadows | off | hundreds of draws | 0 | keep off |
| SSAO, HDR, bloom, god rays, SMAA, PBR, generated maps, contact shadows, shafts | off | 0.3-3 ms each | - | keep off |

## The three next improvements

1. **Interiors: warmer light, better faces, no false shadow. Net saving 0.2-0.4 ms CPU indoors (est.).**
   `web lamp ambient = 0.08` on low (mid and high use 0.12; low has no filmic curve, so lit faces clip sooner), `skin: true`, and
   `look-OT3-1672.diff` (applies today). Every room changes. Needs OT3-1874 (`c924f9c80`): before it WebGPU kept no draw
   while shadows were off, which would have eaten the saving. Page only once `r5-50` is baked.
2. **Outdoors: aerial haze, paid by anisotropy 16 -> 8.** Low runs 16x anisotropy today, like high (`play/index.html`, one
   line for all tiers). Haze gives the short 8192 view depth instead of a flat fog wall. Ship only if the pair is <= 0 on
   an integrated GPU: the Arc cannot show either side. Needs a page switch `?aniso=`, which does not exist yet.
3. **Towns: people keep their shadow to 11 m instead of 7 m** (`shadowDist` 768 on the same map, texel 0.5 -> 0.75 unit).
   Corrects SH4, which called 1024 "~free": 1024 is four times the area and 22-25 draws an NPC, so 768. Paid by the hotfix
   15 CPU bundle (row 1) and the sky-only water reflection (row 22), if their proof shows the saving on low.

## Pass 322: the interior look is drafted

`~/opentes3-work/gfx-diffs-combined/low-interiors.diff`, after `r5-50-lampamb-r2.diff` and `look-OT3-1672-r2.diff`. **Only the low tier
changes.** All three parts are page settings on an engine that has r5-50.

| part | low before | low after | cost on low | known how |
|---|---|---|---|---|
| lamp ambient | 0 | 0.08 (mid and high 0.12) | 0 ms: a term the shader already adds | read |
| skin wrap and rim | off | on | under 0.02 ms, actor pixels only | estimate |
| indoor shadow pass | on | off | **saves** 0.2-0.4 ms CPU | estimate |

A face turned away from a lamp gets 8% of its light instead of none; a face turned to it gets at most 8% more, which bounds the
clipping. `?lampamb=0`, `?skin=0`, `?indoorshadow=1` undo each part for one boot; `[fx] off lampamb` for everyone, all tiers. OT3-1874
is on the branch (`e31e19780`).

**s989 could not have measured this: all its views are outdoors.** The draft adds two rooms, asked for by name, entered through their own
doors: `Balmora Mages Guild` (Galbedir stands 170 units ahead, between candles) and `Vivec Waistworks` (paper lanterns). Default runs are unchanged.

### Proof: one bake, two runs of s989

```
MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_RENDERER=webgpu MEASURE_RENDERERS=webgpu MEASURE_TIER=low \
  MEASURE_SCENES="Balmora Mages Guild;Vivec Waistworks" SCENARIOS=s989 \
  MEASURE_AB_QUERY="&lampamb=0&skin=0&indoorshadow=1"   # before; then again without MEASURE_AB_QUERY: after
```

Copy `wasm-build/harness-out/s989` away between the runs: the second overwrites the first. Pass: frame p50 after is not above before; with
`g1-gpu-time.diff` on the bake, `gpuMs` after is at most 0.1 above before; the wall behind Galbedir is warmer; no more pixels at 255 than
before by half a percent. The Arc can prove the CPU side only: the pixel side needs `gpuMs` from a live integrated GPU.

## Pass 323: what low could look like at 30 fps on an integrated GPU

**Two clocks.** 30 fps is 33 ms on the main thread and, beside it, 33 ms on the GPU. They do not add up. Live (**measured**, 216 hours):

- The one low session: 60 fps, engine 7.6 ms, 11.2 ms in the slowest tenth of windows, 399 draws. At 30 fps it has **over 20 ms of main thread to spare**.
- In 94% of the slow windows of integrated GPUs the main thread is the limit, not the GPU (lowend2's count, 48 sessions). The UHD 605 that started this needs 85 ms of
  engine time: no look helps or hurts it, only finding 710 to 713 and the upstream Lua and Bullet work do.
- **Two sessions "at 24 fps" are not slow:** 778 windows held at 24.0 fps with 300 and with 1,000 draws alike and the engine at 8-13 ms. That is a screen set to 24 Hz (a 4K
  television on an old cable does that). Judge slow machines by `frameMs`, not by `fps`; the count under OT3-1887 may contain them.

**So the rule "low +0" protects machines that are short of main-thread time. A pixel cost does not hurt them.** Proposed rule (row 68): low may spend up to **3 ms of GPU
time and 0 ms of main thread** in all, as soon as `gpuMs` is on the bake; a machine whose `gpuMs` stays above 25 ms loses the looks again, last one first.

| order | look | GPU, UHD 620 at 1080p | main thread | memory | state |
|---|---|---|---|---|---|
| 1 | lamps warm the corners (0.08) | 0 | 0 | 0 | landed, OT3-2059 |
| 2 | soft skin and rim | 0.02 ms | 0 | 0 | landed, OT3-1736 |
| 3 | no indoor shadow pass | saves 0.1 | **saves 0.2-0.4 ms** | 0 | switch landed, OT3-1672; waits for the pair s2005 |
| 4 | moonlight; no shadow pass on moonless nights | 0 | saves the pass half the night | 0 | landed, off, OT3-1142 |
| 5 | anisotropy 16 to 8 | saves 0.2-0.5 | 0 | 0 | needs `?aniso=` |
| 6 | haze in the distance | 0.3-0.8 | 0 | 0 | exists, off on low |
| 7 | the texture's own grain, up close | 0.3-0.5 | 0 | 0 | [`textures-sharper-up-close.md`](textures-sharper-up-close.md) |
| 8 | small stars, clear nights only | 0.2-0.5 | 0 | 0 | landed, OT3-2068 |
| 9 | shore tint and depth colour of the water | 0.2-0.4, only where water is seen | 0 | 0 | landed, OT3-2067, needs water colour 2 |
| 10 | bloom at a quarter of the size | 0.4-0.7 | 0.05 | 3 MB | exists, off on low |
| | **all of them** | **about 0.8-2.6 ms net** | **saves 0.2-0.4 ms** | **3 MB** | |

GPU figures are **estimates** from the work a pixel does against the chip's data-sheet speed (24 units, about 0.4 TFLOPS); none is measured. Main-thread figures
are the earlier estimates of this note. With 1 to 9 a low machine has warm rooms, faces with form, depth in the landscape, walls that hold up at arm's length and a night sky.

**Still not for low:** building and tree shadows (hundreds of draws: main thread), swaying plants (they leave the merged batches), people drawn further out (25 draws each),
SSAO, HDR, god rays, generated maps (memory and passes).

**Next step:** GPU time is in code since today (OT3-1893, `5dd422188`): on the next bake run s989 low with 1, 2, 3, 6, 7, 10 on and off. The Arc gives the main-thread half; the GPU half needs `gpuMs` from live integrated GPUs for a week.

## How to measure

s989 with `MEASURE_TIER=low`, 1 lane, off/on per item: `?lampamb=0.08`, `?skin=1`, `?indoorshadow=0`, `?volfog=1`,
`?shadowdist=768`. Views: Balmora street, a tavern, Seyda Neen. The Arc decides items 1 and 3 (CPU).

**Out of date from here on (pass 330):** the next build fills `gpuMs=` on WebGPU (OT3-1893, `5dd422188`), and `?aniso=` exists (OT3-2487). What is still missing is a small laptop to read it on.

**Item 2 cannot be judged yet** (pass 322: `g1-gpu-time.diff` is the way, [`webgpu-gpu-time.md`](webgpu-gpu-time.md)). It needs GPU time on an integrated GPU, and WebGPU reports none: `gpuMs=-` by code
(`play/index.html:612`), on all 11318 live WebGPU lines that carry the field (OT3-1893). The device already asks for `timestamp-query`
(`omw_webgpu.cpp:79`); nothing uses it. Two timestamps a pass, read back every 60th frame, would fill the field (est.
0.5-1 day, engine; Chrome rounds to 0.1 ms, enough here). Until then the "+0 on low" rule cannot be checked on the
default renderer for any pixel cost.

Risk: small look changes, no HUD, nothing on the peer. No licence question. `[fx] off` already covers haze and lamp ambient.
