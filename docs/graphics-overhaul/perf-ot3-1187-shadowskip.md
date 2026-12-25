# OT3-1187: what the sunless-weather shadow skip saves, per renderer and tier (OT3-1065, pass 208)

**23 December: on WebGL2 this skip took the whole world away outdoors (OT3-2909, finding 1678): the shadow samplers got a colour texture and WebGL refused every draw that takes shadows. Mended for the next bake. Frame times measured on WebGL2 in sunless weather between `02728dfef` and the mend are of an empty world.**

Notes only. Landed as `02728dfef` (Group C, off-switch `?wxlight=0`), rides hotfix 13; no harness number exists for it
yet. This note estimates the saving from code and from earlier measurements, says how often it applies, and checks
that WebGPU honours it.

## What the skip does (code read)

- `weather.cpp` passes the interpolated `Glare_View` to `ShadowManager::setSunDirectness`; `sungate.hpp` turns the pass
  off below 0.02 and on again from 0.05. Outdoors it calls `MWShadowTechnique::disableShadows(true)`.
- `MWShadowTechnique::cull` (`mwshadowtechnique.cpp:1076`) then returns before any cascade work: no light frustum
  fit, no cascade cameras culled, no caster draws, no depth clears. It pushes a dummy StateSet that binds
  `_fallbackShadowMapTexture` (1x1, compare ALWAYS) to every `shadowTextureN`, so the receivers' shaders are unchanged
  (no recompile, no new WGSL module).
- **The shadow textures stay allocated** on both renderers (the ViewDependentData keeps them): high 2 x 4096^2 x 4 B =
  128 MiB, mid 32 MiB, low 16 MiB. The skip saves time, not memory.
- **Interiors are not affected.** `enable indoor shadows = true` (settings-default.cfg:1184; the page never writes it),
  so interiors keep their shadow pass under the indoor caster mask, whatever the weather. The brief's "interiors always
  sunless" does not hold for the pass: interior time saves nothing from OT3-1187.
- Nights are not affected either: `Glare_View` is per weather, not `glareFade`, so a Clear night keeps its moon
  shadows (by design, OT3-1175 note).
- During a transition `Glare_View` is interpolated, so the skip engages only near the end of a change towards a
  sunless weather and releases early on the way back. Effective share is a little under the weather share.

## WebGPU honours it

- WebGPU records passes from the cull (`RecorderCallback` per camera, `osg_wgpu_bridge.cpp:4143`): a cascade RTT pass
  exists only if a cascade camera was culled. With `_enableShadows` false none is, so **no cascade pass is recorded, no
  shadow layer is cleared and no caster is drawn**. Confirmed by code read; same mechanism the interiors-off path
  already uses.
- The `omw-shadow-array-N` textures (`wgpu_scene.cpp:2163` `cascadeTarget`) are only retired when the cascade source
  is deleted (`:5293`) or a group empties; a skipped frame leaves them as they are. Not a leak (same as WebGL2), but
  no memory comes back in an Overcast either.
- The fallback map is a plain image (not a render target), so `shadowBinding` plans it as `ShadowSource::Image`; the
  2darray declaration, if a module uses one, falls to the default depth texture. That path is the interiors-off path,
  rarely exercised on the live default (indoor shadows on). **Check in the proof run:** no `[gpu] shadow map ... not
  bindable` log line under `Overcast` on WebGPU.

### One risk found: a new dummy StateSet every cull

`cull()` builds `new osg::StateSet()` plus a new `osg::Uniform` per shadow unit **every frame** while the skip is on.
- WebGL2: a little allocation and two uniform applies per frame; the StateGraph root changes each frame. Small
  (estimate < 0.05 ms).
- WebGPU: the OT3-1029 kept-draw records key their shared blocks by StateSet pointers along the state chain
  (`sharedKey`, `osg_wgpu_bridge.cpp:2761`). A top-of-chain StateSet that is a different object each frame can turn
  kept draws into misses (or rely on the allocator reusing the address). Until now the dummy path ran only in
  interiors with indoor shadows off, which the live defaults never do; OT3-1187 makes it the normal outdoor state in
  35% of weather. If keeping breaks, the WebGPU frame could lose more (the keep path is worth several ms on the
  street view, `perf-webgpu-bindresources-same-graph.md`) than the skip saves.
- Fix (FIXED in 83fc5b52b, pass 211): build the dummy StateSet once (a member, rebuilt only when the shadow map count
  changes) and push the same object every cull. Upstream OpenMW has the same per-cull allocation; nothing visual
  changes. Filed as OT3-1670 (Backlog, P2).
- Proof: in the s989 Overcast pair, compare `keptDraws`/`keepMiss` with and without `?wxlight=0` on WebGPU.

## Frame saving per tier (estimate, Arc A750 and a reference iGPU, 1080p)

Inputs:
- Tier table (`play/index.html:3480`): low 1 x 2048, 512 units, no object shadows; mid 2 x 2048 to 3072, objects on;
  high 2 x 4096 to 4096, objects on.
- s90 draws: one cascade at 1024 (pre-b342a04af) 232 draws, two cascades to 4096 317 draws (`perf-s90-draw-attribution.md`):
  the far cascade alone is at least 85 draws (27% of the frame). With the near cascade the shadow pass is roughly
  30-40% of s90's draws on high.
- WebGPU CPU per draw: bindResources 3.3-4.6 ms for ~1,815 draws on the Dec 1 street view, about 2-2.5 us per draw,
  plus recording; WebGL2's per-call glue is cheaper per draw but pays the GL calls (s90 ~6.5 GL calls per draw).
- Cull: the main scene cull is 2.1-2.7 ms on the street view; each cascade culls the casters again in a smaller frustum.
- The far-shore s994 study bounds "far shadow cascade + water + distant land" at ~1 ms of GPU on the A750: the shadow
  GPU fill there is small. On iGPUs at 4096 it is large (OT3-1499's device hang, `perf-integrated-gpu-shadow-cap.md`).

| tier | renderer | CPU saved (cull + draw/record) | GPU saved | total, while the skip is on |
|---|---|---|---|---|
| low | WebGL2 | 0.2-0.4 ms (terrain + actors only, one map) | ~0.1 ms | **0.3-0.5 ms** |
| low | WebGPU | 0.3-0.5 ms | ~0.1 ms | **0.4-0.6 ms** |
| mid | WebGL2 | 1.0-1.6 ms | 0.2-0.5 ms (A750); 0.5-1.5 iGPU | **1.2-2.1 ms** (A750) |
| mid | WebGPU | 1.3-2.2 ms | as WebGL2 | **1.5-2.7 ms** (A750) |
| high | WebGL2 | 1.4-2.2 ms | 0.3-0.8 ms (A750); 2-4 iGPU | **1.7-3.0 ms** (A750), 3.5-6 iGPU |
| high | WebGPU | 1.8-2.8 ms | as WebGL2 | **2.1-3.6 ms** (A750), 4-7 iGPU |

These are estimates, not measurements; the WebGPU rows assume the keep path is not broken by the dummy StateSet
(above). The upper bound per tier is the existing `&noshadow=1` A/B; the real number is the s989 pair below.

## How often the skip is on

`REGN WEAT` chances (`~/opentes3-work/inflscan-20261202/tables/weather-regions.json`, the scanner's own table),
weighted by exterior cells (1,549 cells in the three masters):

| weather | Clear | Cloudy | Foggy | Overcast | Rain | Thunder | Ash | Blight | Snow | Blizzard |
|---|---|---|---|---|---|---|---|---|---|---|
| share | 18.3% | 36.2% | 10.8% | 14.1% | 5.4% | 5.4% | 4.7% | 2.4% | 1.4% | 1.4% |

**Sunless (Glare_View 0): 34.8% of exterior weather time, cell-weighted.** Foggy (Glare_View 0.25) keeps its pass.

Per region (sunless share): Red Mountain 100%; Isinfier Plains, Moesring Mountains 80%; Ashlands 55%; Molag Mar,
Felsaad Coast 45%; West Gash, Hirstaang Forest 40%; Sheogorad 35% (Mournhold 35%, no exterior cells); Grazelands 25%;
Azura's Coast, Bitter Coast, Brodir Grove, Thirsk 20%; **Ascadian Isles 10%**.

Players are not spread by cell: the opening hours are Seyda Neen (Bitter Coast 20%), Balmora (West Gash 40%), Vivec
and Pelagiad (Ascadian Isles 10%), Ald'ruhn (Ashlands 55%). A starter-weighted guess is **25-30%** of exterior time.
Scripted weather (the main quest's Red Mountain blight, Ghostgate, the post-ending clear) shifts it at both ends; the
scanner table holds only the region chances.

## Expected average saving

Average = exterior share of play time x sunless share x saving while on. No telemetry splits interior from exterior
time yet; take 50% exterior (Morrowind's towns are largely interiors). With 30% sunless:

| tier | WebGL2 avg | WebGPU avg |
|---|---|---|
| low | ~0.06 ms | ~0.08 ms |
| mid | ~0.25 ms | ~0.3 ms |
| high | ~0.35 ms (A750), 0.7 iGPU | ~0.45 ms (A750), 0.8 iGPU |

The average is small. The value is where it lands: storms and ashstorms are also where rain/ash particles and fog
cost the most, so the skip pays for the weather's own effects in the frames that need it; on iGPUs at high it takes
a third of the shadow fill out of exactly the weathers the playtest saw as stutter-prone. It is not a reason to raise
any tier's shadow settings (the clear-sky frame still pays the full pass).

## Measurement (when the batch runs; no rebake beyond hotfix 13)

- s989 `MEASURE_AB_QUERY=&wxlight=0` at `isles-fields` forced Overcast, high and mid, both renderers: frame p50/p95,
  `gpuMs` (WebGL2), draws, and on WebGPU `keptDraws`/`keepMiss`. Expect draws -30% and p50 down by the table above.
- Clear at the same spot with and without `?wxlight=0`: identical (the skip off).
- Add a counter to `__omwShadowStats` (TEST builds) for `skipped` frames so the run proves the gate fired.

## Cost, risk, rebake, licence

- No new work for the skip itself (landed). The dummy-StateSet fix: effort S, engine C++, rebake; zero visual change.
- MP: none, shadows are local. Browser: none beyond the WebGPU keep risk above.
- No assets, no licence concern.
- Priority: the dummy-StateSet ticket **P2** (P1 if the s989 pair shows `keepMiss` rising under Overcast on WebGPU).
