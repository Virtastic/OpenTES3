# FXC-clean fixes for the prototype post techniques (OT3-1065, pass 112; OT3-1500)

**Priority: P1 before any of these tracks merges** (each one would otherwise take WebGPU away from every FXC
client the moment its chain is on; OT3-1498 showed the failure mode). Notes only: no shader in the repo is changed.

## What was measured

Pass 110 ran FX1's `fxcLoopSamples` (rank2-all.diff, `wasm-build/webgpu/wgsl-bake.mjs`) over the local WGSL bakes
and counted ssao +3, volfog +1, hdr +2, intgfx +6 hits beyond the three pre-OT3-1498 modules. This pass ran the same
function, read-only, over each prototype worktree's `wasm-build/webgpu/wgsl/out/*.frag.wgsl`, minus the hits of the
reference bake `gfxfix-r7` (the 3 known modules), and mapped each hash through `manifest.json` (`template`).
No rebake, no harness.

**There are 6 distinct modules, not 12.** intgfx (the integration branch, `c53802ebd`) carries exactly the union of
the other three, with the same hashes:

| hash | technique:pass | branch (commit) | FX1 hit path | loop |
|---|---|---|---|---|
| `d1e9378d05720b57` | `ssao.omwfx:ao` | ssao `bd61f474f` (OT3-1192), intgfx | `main > aoViewPos > omw_GetDepth > textureSample` | 8-tap spiral, `AO_TAPS` |
| `5c737654020067a0` | `ssao.omwfx:blurh` | ssao, intgfx | `main > textureSample` (`omw_Texture2D(RT_AO)`), also `omw_GetLinearDepth` | 5 taps, `i = -2..2` |
| `51d1ef652a664c61` | `ssao.omwfx:blurv` | ssao, intgfx | `main > textureSample` (`omw_Texture2D(RT_AOBlur)`), also `omw_GetLinearDepth` | 5 taps |
| `ab297ffb7addce2c` | `godrays.omwfx:rays` | volfog `1a27cd762` (OT3-1115/1186), intgfx | `main > textureSample` (`omw_Texture2D(RT_GRMask)`) | 24-tap march, `GR_TAPS` |
| `af4a4a468c2ddbe4` | `eyeadapt.omwfx:lumgrid` | hdr `16e204ea4` (OT3-1110), intgfx | `main > omw_GetLastShader > textureSample` | 4x4 nested |
| `425d3aada0d6dede` | `eyeadapt.omwfx:lumadapt` | hdr, intgfx | `main > textureSample` (`omw_Texture2D(RT_EyeGrid)`) | 16x16 nested |

All six loops have constant bounds and no `break`, so a real FXC may well unroll them (unlike edge-AA's
data-dependent search). The fix is still the right one: naga emits every GLSL `for` as a WGSL `loop { if !cond
{ break; } }`, FXC's unroller has a budget (lumadapt's 256 iterations is the riskiest), FX1 cannot tell the cases
apart and fails the bake on all of them, and the change costs nothing in the picture.

The same six would also fail the GLSL-side guard `server/test/omwfx-fxc.test.ts` (its `IMPLICIT` list includes
`omw_Texture2D`, `omw_GetLastShader`, `omw_GetDepth`, `omw_GetLinearDepth`) as soon as each branch is rebased onto
`a349d66a8`. So each track has to land the fix below before it can merge anyway.

## Why level 0 is the same picture

Every texture read in these loops is from a target declared `mipmaps = false` (`RT_AO`, `RT_AOBlur`, `RT_GRMask`,
`RT_EyeGrid`), from the depth buffer (no mips), or from the chain's last-shader texture, which edge-AA's fix
(`a349d66a8`) already reads at level 0 for the same reason. With one level, `texture()` and `textureLod(..., 0.0)`
return the same texel, so these are exact replacements: same filtering, same result, no `discard` or flow change.
Each read in a loop becomes explicit-LOD; reads outside loops may stay as they are (FX1 and the GLSL guard only
look in loops), but the helpers below are cheap enough to use everywhere in the pass for consistency.

## The helpers (one per technique, copied into each fragment block that needs them)

The `omw_Get*` built-ins come from `openmw/components/fx/pass.cpp` (:162 `omw_GetDepth`, :185 `omw_GetLastShader`,
:230 `omw_GetLinearDepth`) and use `omw_Texture2D` = `texture()`. The level-0 copies keep their exact maths,
including the multiview branch and the reverse-Z flip, so the output does not change on either depth convention:

```glsl
    // OT3-1500 (FX1): explicit level-0 reads for use inside loops. FXC (WebGPU on Windows, WGSL -> HLSL -> FXC)
    // refuses an implicit-derivative sample in a loop it does not unroll (X3511/X4014, OT3-1498). The depth
    // buffer and this technique's targets have no mipmaps, so level 0 is exactly what texture() read.
    float fxDepth0(vec2 uv)
    {
#if OMW_MULTIVIEW
        float depth = textureLod(omw_SamplerDepth, vec3(uv, gl_ViewID_OVR), 0.0).r;
#else
        float depth = textureLod(omw_SamplerDepth, uv, 0.0).r;
#endif
#if OMW_REVERSE_Z
        return 1.0 - depth;
#else
        return depth;
#endif
    }

    float fxLinearDepth0(vec2 uv)
    {
#if (OMW_REVERSE_Z == 1)
        float depth = fxDepth0(uv);
        return omw.near * omw.far / (omw.far + depth * (omw.near - omw.far));
#else
        float depth = fxDepth0(uv) * 2.0 - 1.0;
        return 2.0 * omw.near * omw.far / (omw.far + omw.near - depth * (omw.far - omw.near));
#endif
    }

    vec4 fxLastShader0(vec2 uv)
    {
#if OMW_MULTIVIEW
        return textureLod(omw_SamplerLastShader, vec3(uv, gl_ViewID_OVR), 0.0);
#else
        return textureLod(omw_SamplerLastShader, uv, 0.0);
#endif
    }
```

(Names are prefixed `fx` to stay clear of the `omw_` namespace that `omwfxreserved` guards. A pass only needs the
helpers it calls; an unused function is dropped by glslang/naga but costs a little bake time.)

## Exact fixes per shader

### 1. `ssao.omwfx:ao` (`d1e9378d05720b57`)

The loop calls `aoViewPos(uv)`, which calls `omw_GetDepth`. One line in `aoViewPos` (put `fxDepth0` above it in the
`fragment ao` block):

```glsl
-        float depth = omw_GetDepth(uv);
+        float depth = fxDepth0(uv);
```

That also covers `aoNormal`'s four neighbour reads and the centre read (outside the loop, now level 0 too: same
texel). `main`'s `omw_GetLinearDepth(omw_TexCoord)` before the loop may stay.

### 2. `ssao.omwfx:blurh` (`5c737654020067a0`) and 3. `ssao.omwfx:blurv` (`51d1ef652a664c61`)

Two reads in each loop: the tap's depth and the AO texel. Add `fxDepth0` and `fxLinearDepth0` to both blocks:

```glsl
-            float w = (3.0 - abs(float(i))) * (abs(omw_GetLinearDepth(uv) - centreDepth) < tol ? 1.0 : 0.0);
-            sum += w * omw_Texture2D(RT_AO, uv).r;
+            float w = (3.0 - abs(float(i))) * (abs(fxLinearDepth0(uv) - centreDepth) < tol ? 1.0 : 0.0);
+            sum += w * textureLod(RT_AO, uv, 0.0).r;
```

blurv is the same with `RT_AOBlur`. The fallback read after the loop
(`omw_Texture2D(RT_AO, omw_TexCoord)`) is outside the loop and may stay.

### 4. `godrays.omwfx:rays` (`ab297ffb7addce2c`)

```glsl
-            acc += omw_Texture2D(RT_GRMask, clamp(p, vec2(0.0), vec2(1.0))).rgb * weight;
+            acc += textureLod(RT_GRMask, clamp(p, vec2(0.0), vec2(1.0)), 0.0).rgb * weight;
```

Beyond FXC this is the correct read anyway: `p` marches by `stepUv`, so its screen derivative is not the texel
footprint and an implicit read of a mipmapped mask would pick a wrong level. `RT_GRMask` is `mipmaps = false`.
The `mask` and `final` passes read outside loops and stay.

### 5. `eyeadapt.omwfx:lumgrid` (`af4a4a468c2ddbe4`)

```glsl
-                vec3 c = omw_GetLastShader(uv).rgb;
+                vec3 c = fxLastShader0(uv).rgb;
```

Here level 0 is also what the pass intends: 16 point taps per grid cell of the full-resolution frame. (`uv` is
`floor(omw_TexCoord * 16.0) / 16.0` plus a constant, so its derivative is 0 inside a cell and a step at cell edges;
an implicit read of a mipmapped frame would pick odd levels at those edges. With no mips it is the same.)

### 6. `eyeadapt.omwfx:lumadapt` (`425d3aada0d6dede`)

```glsl
-                logSum += omw_Texture2D(RT_EyeGrid, (vec2(float(i), float(j)) + 0.5) / 16.0).r;
+                logSum += textureLod(RT_EyeGrid, (vec2(float(i), float(j)) + 0.5) / 16.0, 0.0).r;
```

Better still (optional, same result): `texelFetch(RT_EyeGrid, ivec2(i, j), 0).r`, an exact texel read with no
filtering; WGSL `textureLoad`, allowed in loops by FX1. It reads the 16x16 grid's texel centres, which is what the
`+ 0.5) / 16.0` was computing, and only if `RT_EyeGrid` is exactly 16x16 (`width = 16; height = 16` absolute,
which the technique declares; if it ever becomes relative, keep `textureLod`). `lumprev` and `main` read outside
loops and stay.

## Both shader trees

Each technique exists twice: `fsroot/resources/vfs/shaders/<t>.omwfx` and `openmw/files/data/shaders/<t>.omwfx`
(the branches keep them byte-identical and their tests check that). Apply each fix to both.

## Proof per track (when it lands)

1. `server/test/omwfx-fxc.test.ts` (on the rebased branch): `implicitReadsInLoops` returns nothing for
   `ssao`, `godrays`, `eyeadapt`. It fails on the branch as it is today.
2. The WGSL bake with FX1 (`OMW_WGSL_FXC_CHECK` unset): 0 `fxc loop sample` failures; the six hashes above are gone
   from `manifest.json` (the GLSL changed, so the hashes change) and nothing else in the manifest changes.
3. Picture parity: s990 / s1280 look-ab pairs for the technique against its own pre-fix capture; the diff must be
   zero (or at float noise) since level 0 is the only level.
4. The WGSL bake still has to be regenerated per pass 111 (`wgsl/out` is not rebuilt by any image build).

## Cost, risk, rebake

Effort: about 30 minutes per technique including both trees. No frame-time change (an explicit-LOD read is the
same or cheaper than an implicit one; FXC no longer needs gradient instructions). No download change. Risk: none to
the picture as long as the targets stay `mipmaps = false`; a future technique that turns on mipmaps for one of
these targets must revisit the read (the comment says so). Needs an engine rebake (openmw.data) and the WGSL bake
when each track merges; no peer rebuild. No MP effect, no assets, no licensing concern.
