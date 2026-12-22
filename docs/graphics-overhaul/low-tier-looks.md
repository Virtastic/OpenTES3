# Best looks per millisecond on the low tier, WebGPU (pass 321)

OT3-1065, notes only. Budget rule (`perf-budget.md`): low is **+0**, so a look that costs anything needs a saving beside it.

**Measured** on low: post AA -0.05 ms p50 (Arc), and one live low session at 60 fps with 7.5 ms engine frames. Nothing
else. **Every other figure here is an estimate**, and no look has ever been timed on an integrated GPU. More machines will
be low from OT3-1837 on (an integrated GPU with four or fewer logical cores); the one that prompted it is a UHD 605 with 85 ms
of **engine CPU** a frame. For that machine draw calls matter, not pixels.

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

## How to measure

s989 with `MEASURE_TIER=low`, 1 lane, off/on per item: `?lampamb=0.08`, `?skin=1`, `?indoorshadow=0`, `?volfog=1`,
`?shadowdist=768`. Views: Balmora street, a tavern, Seyda Neen. The Arc decides items 1 and 3 (CPU).

**Item 2 cannot be judged yet** (pass 322: `g1-gpu-time.diff` is the way, [`webgpu-gpu-time.md`](webgpu-gpu-time.md)). It needs GPU time on an integrated GPU, and WebGPU reports none: `gpuMs=-` by code
(`play/index.html:612`), on all 11318 live WebGPU lines that carry the field (OT3-1893). The device already asks for `timestamp-query`
(`omw_webgpu.cpp:79`); nothing uses it. Two timestamps a pass, read back every 60th frame, would fill the field (est.
0.5-1 day, engine; Chrome rounds to 0.1 ms, enough here). Until then the "+0 on low" rule cannot be checked on the
default renderer for any pixel cost.

Risk: small look changes, no HUD, nothing on the peer. No licence question. `[fx] off` already covers haze and lamp ambient.
