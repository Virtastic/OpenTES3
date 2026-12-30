# What most laptops get: high with the limits for built-in graphics (pass 359)

OT3-1065, notes only, 2026-12-23, read on `89d202649` and `470b760da`. The order was "the medium tier as one picture"; medium turned out to be rare, so this is about the settings most laptops really run. The first pictures of them are from this evening (s2005, step `midnote`, `65b8c54f`): section 6 of `claims-sheet.md`.

*Run* = the page's own code run on this desk. *Counted* = from the retail files. *Computed* = from the engine's formulas. *Estimate* = a guess from similar work. *Read* = in the code.

**In short**
1. Chrome never chooses medium. A laptop with built-in graphics, 8 GB and more than 4 threads runs **high with the heavy parts taken out**.
2. The tier choice had a hole: some built-in graphics counted as graphics cards (OT3-3352, merged), and Brave's players land on low by lot and without limits otherwise (OT3-3356, diff ready, a decision).
3. The shadows reach as far as on high with maps of half the size, so they are **twice as coarse as on medium and high**. A shorter reach (OT3-3353) was judged on 23 December and not taken: a house's shadow on Balmora's main street is gone seen from the strider's landing, and the finer edges show only enlarged. **January:** finer by 1.6 with the reach kept, but coarser between about 20 and 34 m, off, `?snugshadow=1` (see [`shadows-tier-state-and-cheap-wins.md`](shadows-tier-state-and-cheap-wins.md)).
4. When frames get slow, the game shortens the view and nothing else. On these laptops the first two steps save next to nothing (counted), so it gives the land back and tries again later.

## 1. Who ends where

Run with real graphics names on the page's functions; Chrome's and Brave's memory rule read in their source.

| browser and machine | tier |
|---|---|
| Chrome, Edge: 8 GB or more, built-in graphics, more than 4 threads | **high, limited** |
| the same with 4 threads or fewer | low |
| Chrome, Edge: 6 GB or less, any graphics (Chrome rounds to 2, 4, 8, 16, 32) | low |
| Chrome, Edge: 8 GB or more, separate card or Apple chip, any number of threads | high, everything |
| Firefox (tells no memory), 8 threads or more | high; limited if the name shows built-in graphics |
| Firefox, 5 to 7 threads | **medium**; built-in graphics get it limited |
| Firefox, 4 threads or fewer | built-in: low. Card: medium |
| Safari on a Mac, 8 threads | high, everything |
| **Brave** | high or low **by lot**: it reports any step from 4 GB up to the true memory. And no limits, because it hides the name of the graphics |

**Wrong for a common machine:**
- **Intel's built-in "Arc"** (140V, 130T, B390, "Arc Graphics") on WebGL 2 without a WebGPU answer, which is where a browser stays after its GPU has hung; and **Ryzen graphics in Firefox** ("Radeon HD 3200 Graphics, or similar"). Both counted as cards. Both names are in the live log. OT3-3352.
- **Brave.** Live log, 13 to 22 December: 47 of 600 sessions; where the tier is in the log, 7 of 16 on low against 3 of 160 for everybody else. OT3-3356.
- **Not known:** older desktop processors with 4 threads and built-in graphics start on low. Some might carry the limited high; nobody has measured one.
- **Cannot be told apart:** numbered Radeon chips and every Arc in Firefox.

**To see these settings on a machine with a card** (`?tier=mid` shows something else):

```
&tier=high&vd=12288&shadowres=2048&godrays=0&pbr=0&gennormals=0&genmaps=0&bloom=0&ssao=0&hdr=0&contact=0&grain=0&smaa=0&distland=0
```

Run: the settings file it writes differs from a real Iris Xe start only in the number of friends drawn far away (256 instead of 24) and in three lines that say "off" instead of being left out.

**Can the page tell a card from a chip in Brave without a name? No** (read in Brave's, Chromium's and Dawn's source, 23 December; the live log for the features). `maxBufferSize` is one fixed number on Windows, all limits are rounded to a few steps, and the optional features our page asks about are the same four on nearly every chip and card. The subgroup sizes stay readable, but they hint at the maker, not at card or chip, and newer NVIDIA cards report different values on different drivers (a report in NVIDIA's forum). 17 of the 47 Brave sessions did not run WebGPU at all. What is left: time the card during play and let the next start use the result (January, to be built), or the player turns Shields off for the site, and then Brave tells the truth. `?tier=high` alone is lost at sign-in and not remembered.

## 2. What is on, what is cut

| | low | medium (a card) | **limited high** | high |
|---|---|---|---|---|
| view, units | 8,192 | 12,288 | **12,288** | 24,576 |
| smallest far thing drawn (`min size`) | 0.02 | 0.01 | **0.005** | 0.003 |
| shadow maps | 1 of 2,048 | 2 of 2,048 | **2 of 2,048** | 2 of 4,096 |
| shadows reach | 512 (7 m) | 3,072 (44 m) | **4,096 (58 m)** | 4,096 (58 m) |
| one dot of shadow near / far, units (computed) | 1 / - | 1 / 4 | **2 / 8** | 1 / 4 |
| houses and trees cast shadows; soft edge near by | no; no | yes; yes | **yes; yes** | yes; yes |
| people drawn to; friends far away | 3,072; 8 | 7,168; 24 | **7,168; 24** | 7,168; 256 |
| haze, colour of water, light on the bottom, foam | no | yes | **yes** | yes |
| moonlight, stars | no | yes | **yes** | yes |
| soft shade in corners, contact shadows | no | yes | **no** | yes |
| wide range of light, eyes that adapt, glow | no | yes | **no** | yes |
| materials, relief, fine grain, wet ground in rain | no | yes | **no** | yes |
| sun rays, better edges, sharper far ground | no | no | **no** | yes |
| lamps (`lampamb`, `lampcolour`), waves with the wind, ghosts, smoke, gestures | yes | yes | **yes** | yes |
| grass | no | no | **no** | no |
| ships and houses mirrored in the water | no | no | **no** | no |

## 3. What the player sees

Read from the settings and from the pictures of high and low; none of it seen on these settings yet.

| place | against high | against low |
|---|---|---|
| **docks, by day** | the far shore (13,000 to 16,000 units) is gone in fog; planks flat, no soft shade under them; shadows of ropes with coarser stairs | green water with a bottom instead of a blue sheet; land fades instead of ending in white; ropes and houses cast shadows |
| **Balmora, noon** | the hills behind the town stop sooner; walls close by lighter in the corners | houses stand on their shadows; people seen at 100 m, not 43 |
| **Balmora, night** | no glow round lanterns, no lift of the dark by the eye | shadows from the moon, small stars |
| **a tomb** | almost low: no glow, no adapting eye, no soft shade. The dark is as dark as on low | the same walls. Only people's shadows are softer |
| **rain** | the ground does not get wet; the sea has the same rings | the sea has its colour and foam. **The dearest picture of all** (section 5) |
| **a fight** | fire and spells without glow | people and shadows farther out |

## 4. What goes first when the frame rate falls

**Only the view**, by `viewdistctl.lua` (read): a mean frame over 22 ms for one second takes 1,024 units, down to 6,144 at most; a step has to win 3% of the frame, and after two that did not, the land comes back and the game rests 30 seconds, then 60, up to 5 minutes. Shadows, people, water and picture size are never touched. It also never goes above the tier's own view: a fast machine on low stays at 8,192.

**What a shorter view saves here.** Counted with the rebuild's `scene-count.mjs`: pieces in a view of 60 degrees, mean of twelve directions, people and shadows left out.

| view, units | docks | Balmora | Vivec | hill over Seyda Neen |
|---|---|---|---|---|
| 12,288 | 875 | 737 | 989 | 692 |
| 11,264 | 869 | 737 | 984 | 692 |
| 10,240 | 865 (-1%) | 737 (0) | 934 (-6%) | 691 (0) |
| 8,192 | 771 (-12%) | 729 (-1%) | 755 (-24%) | 648 (-6%) |
| 6,144 | 683 (-22%) | 650 (-12%) | 625 (-37%) | 534 (-23%) |

So outside Vivec the first two steps win nothing and the control should give up: the fog comes 2,048 units nearer for a few seconds and goes back. **It hardly hurts, and it hardly helps.** In Vivec it can work.

**Is that what one misses least?** For looks yes: the last land lies in the haze. For speed no. These laptops wait for the main thread in most slow moments ([`low-tier-looks.md`](low-tier-looks.md)), and the farther half of the shadows would give back more there than the last land. **Not a change for now:** a coarser picture (OT3-1127) and a gentler rule at 28 ms (OT3-2295) are the January items.

**The other ladder** is for graphics memory only: when a target cannot be made, or after a hang, the page halves the shadow maps and draws at three quarters of the size.

## 5. What it costs against the limit of 1 ms

The limit in [`perf-budget.md`](perf-budget.md) is defined on the test card (Arc A750), new looks on against off. **Nothing here is measured.** The estimates are those of [`archive/budget-realism-per-tier-combined.md`](archive/budget-realism-per-tier-combined.md) and [`release-look.md`](release-look.md), for a chip like Iris Xe at 1920x1080.

| new since the live build | Iris Xe class, ms |
|---|---|
| haze | 0.05 to 0.1 |
| soft edges of near shadows | 0.3 to 0.8 (for the whole picture; only the first 15 m have it, so rather less) |
| stars, at night | 0.05 |
| colour of water, light on the bottom, foam | up to 0.5, only with water in view; the note does not say for which card |
| moonlight, lamps, waves, smoke, gestures | about 0 |
| **together** | **inland 0.4 to 0.9; by the sea up to 1.4** |

- **On the test card,** taken as ten times as fast: about 0.1 ms. **Well inside the limit.**
- **On the chip itself:** an Iris Xe is about at 1 ms, by the sea over it. An old UHD 620, taken as three times as slow: 1 to 3 ms, by the sea about 4.
- **Given back by the release:** a quarter of the shadow dots and a quarter less view than live. Not measured, probably more than the looks cost.
- **Not in the sum, and the largest single thing: sea in rain.** A water dot costs 2,963 instructions in rain and 935 when dry (counted), 19 ms on a UHD 620 with half a picture of sea (computed). `rainlite` cuts it, but today only on low.
- **Nor this:** the picture may have 4 million dots on any machine. A laptop screen of 2560x1600 has just that, so every figure above doubles there.

`gpuMs`, `mpix` and `gpu` in the live log will answer this one week after the release.

## 6. Change this one number

| # | number, on the limited high | why | the picture that shows it | when |
|---|---|---|---|---|
| 1 | shadows reach **4,096 to 3,072** (OT3-3353) | half the size of a dot near and far; medium's shadows exactly. Between 3,072 and 4,096 units lie 55 to 103 pieces in view (counted), which are then not drawn a second time: up to 0.4 to 0.9 ms of main thread (computed at 7 to 9 µs a draw). Lost: faded shadows from 44 to 58 m, paler ones from 20 m | Balmora 16:00 and a look down a street, `&shadowdist=4096` against `3072` | **not taken**, reach stays 4,096 |
| 2 | rings in rain **2 to 1** (`rainlite` here too) | the dearest view there is; on low the pair looks right (seen: half the rings, still a rained-on sea) | s2009 `rain-shore` with the line of section 1. **Needs water baked for this case on WebGPU**, which only low has today | January |
| 3 | largest picture **4.0 to about 2.3 million dots** | every cost per dot falls by up to 40%; softer on fine screens | Balmora noon in a window of 2560x1600, both sizes side by side | January, after a week of `mpix` and `gpuMs` |
| 4 | `min size` **0.005 to 0.003** | things that pop up at a cell border: 5% to 0.4% of the ways (counted), for 9 to 16 far pieces more all round | just after a border on foot | January, with medium |
| - | medium itself: `min size` **0.01 to 0.003** | today coarser than the limited high, a plain leftover; 21.7% to 0.4% | the same | January ([`build-land-ahead-stays.md`](build-land-ahead-stays.md)) |

**Leave as they are:** the view of 12,288 (asked of the maintainer, OT3-3170), people to 7,168, reflections of the sky only, no grass, the plainer edge smoothing.

## 7. Not done

- No time of these settings on a real built-in chip. The pictures of `midnote` were made with them on the Arc card, under load; there is no pair without the haze for this set.
- `medium` was not gone through place by place; hardly anybody has it.
- The step of the view control was worked out from its rules and the counts, not played.
