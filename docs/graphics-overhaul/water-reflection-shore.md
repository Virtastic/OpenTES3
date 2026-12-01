# Water: sky-only reflections, refraction, the shore and rain

Area: water. Tickets: OT3-957 (reflection detail A/B, decided: keep sky only), OT3-1014 (refraction
clip and shore depth), OT3-1016 (reflection clip plane), OT3-1012 (WebGPU depth binding), OT3-250
(WG8). Priority: **P2** (a cheap near-shore reflection), **P3** (screen-space reflections).

## Current state

- `[Water] shader = true`, `refraction = true`, `reflection detail = 0` (sky only),
  `rtt size` 512/1024/1024 by tier, `rain ripple detail = 2`, `small feature culling pixel size =
  30` (`play/index.html` `[Water]`).
- **Why sky only:** the page comment says reflecting the dark near-shore bank gave "an ugly dark
  band at the waterline"; OT3-957 (s990, 2026-11-28) measured refldetail 2/3 at +2.5-5 ms p50 on the
  bay and shore views for "a few posts in a small strip of water" and kept 0. Since then OT3-1016
  found the reflection's clip plane was in the wrong frame (it kept the geometry *under* the water and
  dropped what is above), fixed unbaked: so the 2026-11-28 A/B judged a broken reflection.
- **Shore:** before OT3-1014 the refraction depth sampled `LINEAR` and read "far" everywhere, so the
  water never found a shore (no shore fade, full depth tint in the shallows). Now `NEAREST`, fixed.
- **Look** (`~/opentes3-work/logs/wg-1d7e11cf-evidence/s989/seyda-neen/webgl2-coast.png`, noon):
  the bay is a uniform blue-grey sheet with normal-map ripples; trees and the far shore are not
  reflected; the shallows meet the bank with a hard edge (this still predates OT3-1014).
- **Reflection aliasing:** the reflection target is single-sample (`WASM_ADAPTATIONS.md` section 7);
  `water.frag` blurs the reflection sample ~3 texels on the web.

## Improvement 1 (P1 to re-measure, P2 to change): re-run OT3-957 on a bake with OT3-1016

The reflection that was judged was clipped wrong. Re-run s990's water views
(`MEASURE_LOOK_TICKETS=957`) on a bake carrying OT3-1016 and OT3-1014, at noon and dusk. If the
dark band is gone, propose `reflection detail = 2` (terrain + statics) on high with a **reduced
reflection view distance** (the reflection camera can cull at 2-4k units; distant land is in the
sky blend anyway), which is most of the cost. Expected: +1.5-3 ms CPU (a second scene cull/draw of
statics), less than the measured +2.5-5 because of the shorter distance.
**Cost:** the A/B is one harness run; the reflection distance is a small engine setting (1-2 days).
**Risk:** CPU-bound clients pay; keep low/mid at 0. Multiplayer: none (puppets are actors, refl 3+).
**Needs:** engine rebake for the distance cap; the A/B needs none beyond the current bake.

## Improvement 2 (P2): shore and depth look

With depth fixed, tune what the shallows do: a short foam/fade band from the refraction depth, the
depth tint curve. Upstream 0.52's `water.frag` already has the shore fade; check it is active on the
web after OT3-1014 (s1001 dock/interior views), then adjust only if it is still hard-edged. 1-2 days.

## Improvement 3 (P3): screen-space reflections

SSR in the post chain (depth + colour, no normals needed for flat water) would reflect the near
shore and buildings at the cost of one ray-march pass (~1-2 ms GPU at half res), with the sky
reflection as the fallback where rays miss. It avoids the second scene draw (CPU) entirely, which
suits a CPU-bound engine. Only for water (the water mask from the water's depth). 1-2 weeks; both
renderers via the omwfx path. Not Morrowind-vanilla, but MGE XE players know reflective water.

## Rain and weather on water

`rain ripple detail = 2` (the fragment ping-pong ripples; WebGPU has compute-free equivalents in
WG8). Nothing to change.
