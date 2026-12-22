# Round 5: interior lighting at night (OT3-1065, pass 302)

> **Rebuild (pass 328): easier, steps 2 and 5.** P1 (light that bounces) is part light, S (lamp shadows) is part shadow with maps that hold still. No probes and no lamp shadows on the old path.

Notes only. Head `c5b296208`, 2026-12-10. The gap players notice most against a modern renderer: a Morrowind room at
night is a flat ambient plus a few lamp discs, faces turned away from a lamp get nothing from it, and NPC shadows
fall along one fixed diagonal. Builds on `archive/lighting-interior-quality.md` (I1-I4, pass of 2026-12-01) and
`perf-indoor-shadows.md`; this pass re-checks the code and costs each option per tier and for WebGPU permutations.

## What we have (code, not frames)

- Cell ambient `AMBI`, floor `minimum interior brightness = 0.25` (page, `play/index.html:4154`); interior "sun" from a
  fixed direction; actor-only indoor shadows along it.
- Lamps: per-pixel point lights, `max lights = 32` (page `:4115`), radius x 1.75, linear falloff `a = 3/(r d)` x a
  fade window from 0.75 to 1.0 of the radius (`files/shaders/lib/light/util.glsl:47-54`, fallback lines
  `fsroot/openmw.cfg:10-20`). `clamp lighting = false`, so `a > 1` inside r/3: sconce walls burn out.
- **Lamps have no ambient term:** `addLight` calls `createLightSource(..., osg::Vec4f(0,0,0,1))`
  (`components/sceneutil/lightutil.cpp:106`). The shader already adds `light.ambient * attenuation` per point light
  (`util.glsl` `calcPointLighting`) and the light buffer already packs `mAmbient` (`lightmanager.cpp:396`). The hook
  for a cheap fill is in place and unused.
- **Finding (QA switch):** `?lightquad=A|B` (OT3-1169, `play/index.html:2069-2071`) turns linear off and quadratic on
  but leaves `UseConstant,0`, so `a = r^2 / (16 d^2)` (A) with no bulb term: 4.0 at r/8, 1.0 at r/4, 0.25 at r/2. It
  burns out **more** near the lamp than today and is darker mid-room; frames taken with it do not show the I1 look.
  The intended form is `UseConstant,1 / ConstantValue,1.0 / QuadraticValue,3` (A) or `8` (B):
  `a = 1/(1 + k (d/r)^2)`.
- SSAO/GTAO and HDR + filmic are hotfix 15 look defaults (mid/high); bloom is row 35; contact shadows row 46.

## Options

All costs at 1080p, Arc A750 class (high), mid desktop (mid), iGPU/low; WebGPU key counts against the 195-key scene
corpus. "0 keys" = only per-light data or frame-block uniforms change.

### F: falloff modernisation (inverse-square with a bulb, same radius)

- How: fix `omwLookCfgLines` to push the three constant/quadratic lines above (page only, no rebake); later, if the
  maintainer wants interiors only, one C++ line in `configureLight` (`isExterior` is already passed) behind
  `[Shaders] web interior quadratic falloff`.
- Cost: **0 ms every tier, 0 WebGPU keys** (attenuation constants are per-light buffer data; the shader is unchanged).
- Look: brighter near the flame without burn-out, dim corners, no disc edge. Darker overall unless HDR + filmic is on
  (it is, mid/high, hotfix 15); low (no HDR) should stay linear. Exterior town lamps change too if not interiors-only.
- Risk to "keep Morrowind": medium; it is a tone change across every room. Needs the A/B frames.
- **Recommend:** fix the switch (small page commit, test in `server/test/` beside the existing look-cfg test), take
  s1280 interior frames `&lightquad=A` vs base, then a look call. Mid/high interiors only by default if adopted.

### P0: lamp ambient wrap (colour bleed, the cheap one)

- How: `addLight` passes `ambient = diffuse x k` (k 0.08-0.15) for interior, non-negative, model-carrying lights
  instead of 0. A face turned away from a brazier gets a little of its warm colour; corners take the hue of the
  nearest lamp instead of the flat grey `AMBI`. Setting `[Shaders] web lamp ambient = 0.0` (engine default; page
  value by tier), `?lampamb=0|0.1`. Negative lights stay 0 (OT3-1191 classes), modelless clamp (OT3-1171) unchanged.
- Cost: **0 GPU ms** (the add already runs for every point light), 0 CPU, **0 WebGPU keys**, 0 MB. Engine rebake (C++).
- Look: the cheapest "indirect light" there is; reads as bounce from the lamps. Risk: through-wall leak gets a
  little stronger (the leak already exists for diffuse; I2 occlusion fixes both), and the floor 0.25 may want to
  drop to 0.15 with it (archive H2) so rooms are not lifted overall.
- **Recommend: yes to a switch + frames** (first in this round): mid/high k = 0.12 interiors, low 0.

### P1: per-cell irradiance probes baked at load from the vanilla light list

- How: on interior load, a grid over the cell bound (one probe per ~192 units, capped 24x24x6), each probe = L1
  spherical harmonics (RGB x 4) summed from the cell's static lamps, x a bounce albedo 0.3, no occlusion (or reuse I2's
  rays). Upload as 3 small RGBA16F 3D textures (or one texture of L0 + dominant direction); the object/terrain shader
  adds `irradiance(worldPos, normal) x strength` to ambient. Exteriors bind a 1x1 dummy.
- Cost: CPU at load ~40 lamps x ~3000 probes = 120k evals, <2 ms; memory <100 KB a cell; GPU one 3D fetch (3 with L1)
  per pixel, ~0.1-0.2 ms mid, 0.3 ms iGPU. **WebGPU: 0 new keys only if done as an always-bound sampler + a
  frame-block `float probeStrength` (0 = off)**; as a `#define` it would double the object permutations. It does change
  the bind-group layout once, which re-captures the WGSL fixtures (like hf16-98) and needs a parity check.
- Look: smoother than P0 (light from lamps on the far side of an object, multi-lamp mixing), but without occlusion it
  is mostly a blurred P0. The data has nothing better to bake from (no lightmaps), every client rebuilds it.
- **Recommend: later, only if P0 frames show it is not enough.** Not for low.

### S: point-light shadows for the 1-2 nearest interior lamps

- How: cube (6 passes) or dual-paraboloid (2 passes) per lamp, casters actors only (indoor caster mask today; statics
  casting would be 300-800 draws x 6 per lamp, out of budget). Atlas: 6 x 512^2 depth16 = 3 MB per lamp.
- Cost: GPU 0.3-0.6 ms high per lamp (PCF 4 taps); CPU is the problem on WebGL2: ~10 actors x 6 faces x 2 lamps =
  120 extra draws + 12 RTT switches, ~2-4 ms with today's glue (rank1 halves it). Shader: 2 extra samplers +
  per-light index/matrix; WebGPU 0 keys only as always-bound samplers + uniform count, otherwise +1 key per program.
- Look: actors-only casters means walls still let light through (no leak fix); the payoff is NPC shadows that point
  away from the fire. Not vanilla; judged before as not Morrowind's look.
- **Recommend: no.** Do I3(a) instead (archive note): aim the existing interior actor shadow along the
  brightness-weighted direction of the 4 strongest lamps at the player, smoothed 0.5 s. 0 extra passes, 0 keys,
  CPU trivial; with contact shadows (row 46, hotfix 16) under feet. Revisit point shadows only as a high-tier
  experiment after rank1 is live, as one downward hemisphere (1 pass) for the nearest lamp.

### Also still open for interiors

I2 light-leak ray test (load-time CPU only, 0 keys) makes P0/P1/F all safer; I4 SSIL (high, ~1 ms) remains the "real"
bounce option and needs normals (OT3-1140).

## Order

1. Fix `?lightquad` (page) and take F + P0 frames together (s1280 `vivec-waistworks,balmora-mages,arkngthand` night,
   s992 interior).
2. P0 default on mid/high if the frames pass (no 255 walls, corners within 3 levels, warm tint visible); F as a look call.
3. I3(a) shadow direction (rebake, look call).
4. I2 leak test; P1 only if 1-3 leave rooms flat.

DECISIONS-PENDING rows 50-54.
