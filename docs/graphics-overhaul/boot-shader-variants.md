# Boot shader variants: hotfix 12 against hotfix 13 (OT3-1065, notes only)

OT3-1065 note, 2026-12-04. Read from code only (`git diff 16cdd7c51 8093645c3`, hotfix 12 base to the
hotfix 13 images). Nothing was run. Companion of [`hotfix13-boot-hang.md`](hotfix13-boot-hang.md) and
[`webgl2-program-link-stalls.md`](webgl2-program-link-stalls.md). Related tickets: OT3-1649 (pipeline
and program counters).

## Short answer

On default settings, hotfix 13 adds **0 new programs** at boot for a new character, and **at most
1 to 3** when enchanted gear that glows is in view. It does **not** multiply the permutation set.
It makes some of the existing programs bigger (`weatherLight` lighting code, the glow and
viewmodel-depth lines), so each objects and terrain program takes a little longer to compile. The
boot hang that two lanes showed is GPU contention (the verdict in `hotfix13-boot-hang.md`), not a
variant explosion. The suspect "more boot shader variants" in that note should read "slightly
larger programs, about the same number".

## How a permutation is made

`ShaderManager::getProgram()` keys a program on (template, define map). There are two kinds of define:

- **Global defines** (`renderingmanager.cpp`, `globalDefines[...]`): the same value for every program in
  the session. A new global define changes the text of every program but never adds a program.
- **Per-drawable defines** (`shadervisitor.cpp`, `defineMap[...]` from the drawable's textures and
  state): each new combination seen is a new program.

## Each hotfix 13 change, classified

| change | kind | default | new programs at boot | effect |
|---|---|---|---|---|
| `weatherLight` (OT3-1175, `renderingmanager.cpp:289`) | global define | on | **0** | about +80 lines in `lighting_fragment_impl.glsl` under `#if @weatherLight`: larger objects/terrain/groundcover fragments |
| `pbrLite` (OT3-1181) | global define | off | **0** | its code is removed by the preprocessor; no cost when off |
| `glowMap` slot (OT3-1170, `shadervisitor.cpp:292`, `util.cpp` `enchantGlowNames`) | per-drawable texture define | on (`enchant glow emissive = true`) | **0 to 3** | an enchanted item used to carry `envMap=1` and share the program of any shiny (sphere-map) mesh with the same other textures. Now it carries `glowMap=1`, a separate key. One new program per distinct texture set of glowing gear in view (a new character has none) |
| `normalMapFollowsDiffuse` / `specularMapFollowsDiffuse` (OT3-1242) | per-drawable define | 0 on default settings | **0** | only 1 for a map the visitor adds (`auto use object normal maps = false`) or a generated map (off), under a scrolling diffuse |
| `viewmodelDepth` (OT3-1185, `objects.vert`) | **uniform**, not a define | on | **0** | one vec2 uniform and one line in every objects vertex shader. First person and the world share the same programs; only the uniform value differs per root |
| `webWaterRealism`, `rippleMapSize`, `rippleMapWorldScale` (water) | define on the one water program | caustics off | **0** | one water program per session, as before |
| HDR, SSAO, god rays, generated maps | page query / settings | off | **0** | not built at boot |

The baseline (from the shaderlog captures in `webgl2-program-link-stalls.md`): about **30-35 programs
from boot to the first exterior cell**, 25 of them before any cell, with roughly 10-15 of them objects,
terrain and groundcover programs (the ones that include the lighting code). Hotfix 13 takes that to
about 30-38 programs, the same order.

## Extra first-load compile time (estimate)

These are estimates from the diff and from typical link times, not measurements. The WebGL2 link
counter (`programsNew=`/`linkMs=` on the `[telemetry]` line, fc382d15f; committed under OT3-1649, but
OT3-1649's title is the *WebGPU* pipeline telemetry and prewarm: the WebGL2 counter has no ticket of its own) gives the real number from
any s1280 or player log, on hotfix 12 and hotfix 13 images side by side.

- Larger text: the lit fragments grow by about 15-25% of their preprocessed size (the 80 weather-light
  lines, the glow branch and the viewmodel-depth line). Compile time grows roughly with the size, so
  take +15-25% for 10-15 programs.
- A750 (Mesa iris through ANGLE gl-egl, one context): about 5-15 ms per objects link, so
  **+10-40 ms in total**, plus 0-3 glow programs at about 10 ms each.
- Integrated GPU (Intel UHD/Iris Xe through ANGLE D3D11 on Windows, 20-40 ms per link): about
  **+50-150 ms in total**, plus 0-3 glow programs at 20-40 ms each. On boot that is spread over
  the loading screen (the ICO pre-links preloaded cells), so a player sees no difference.
- Contended GPU (the 2-lane harness: up to 6 contexts on one device): each link waits behind the
  others, so a sync `LINK_STATUS` read can stall for seconds. That is a queueing problem, made
  slightly worse by the larger programs, not by their number.

## Cheapest ways to shrink the boot set (ranked)

> **Item 1 is dropped (OT3-1688, 24 December, by reading).** Eight program objects are made at the start, but a program is linked when it is
> first drawn with, and `ShadowsBin` only takes the one a caster's alpha function asks for. The game's models use three of the eight
> (`wasm-build/webgpu/nif-materials.json`: ALWAYS, GREATER, GEQUAL), so at most two links of a ten-line shader would be saved, not seven, and
> the shader text is shared with WebGPU, which would get the branch too. Item 2 is where the time is.

1. **Fold the eight `shadowcasting.frag` alphaFunc variants into one program** (`mwshadowtechnique.cpp:959`,
   `setupCastingShader`). Each alpha function is its own program, made at start-up. An `int` uniform
   (`alphaFuncMode`) and a branch in the fragment do the same job (the shader is ten lines; the branch is
   per fragment on the shadow pass, which is cheap: casters are alpha-tested foliage and armour).
   Saves up to 7 links on the boot path, more than all of hotfix 13 added. Risk: the casting
   state set must set the uniform where it now picks the program (`_castingPrograms[func - GL_NEVER]`).
   Measure first with the WebGL2 link counter (fc382d15f, filed under OT3-1649): if only 2-3 of the 8 are ever linked (OSG links on first
   apply), the saving is smaller. **Filed as OT3-1688 (Backlog).**

   **Measure first (recipe for OT3-1688, one run decides it).** The WebGL2 link counter (fc382d15f, filed under OT3-1649, a WebGPU ticket) in
   `play/index.html` (`window.__omwGlPerf`: `programsNew`, `linkMs`, `linkMaxMs`; the same fields on
   the `[telemetry]` line) counts every program link in its 5 s window, but it does not say which
   shader a program is, so it cannot by itself attribute links to `shadowcasting.frag`.
   - Scenario: **s1602** (`wasm-build/mp-scenarios/s1602-boot-bisect.mjs`), default query
     (empty `BISECT_QUERY`), `HARNESS_LANES=1 HARNESS_RETRY=0`, on an idle machine. It boots one
     retail client at Seyda Neen and logs `programsNew`/`linkMs`/`linkMaxMs` every 5 s up to Joined,
     then stays in an exterior cell with shadow casters (foliage, NPCs in armour).
   - Read: the sum of `programsNew` from boot to Joined plus the first 30 s in game, and the sum
     of `linkMs`. Compare with the estimate above (about 30-38 programs on hotfix 13).
   - Attribution (**done, harness-only**: s1602 installs `SHADOWCAST_PROBE` as the tab's new-document
     script and prints `[bisect] shadowcast links=N of 8 linkMs=X alphaFuncs=...` after the verdict;
     marker `useDiffuseMapForShadowAlpha`, a uniform only `compatibility/shadowcasting.frag` declares;
     the alphaFunc value is read from the preprocessed `#if <n> == FUNC_NEVER`): one bounded eval that wraps
     `WebGL2RenderingContext.prototype.linkProgram` before boot and counts linked programs whose
     attached fragment source (`getAttachedShaders` + `getShaderSource`) contains the
     shadowcasting `alphaFunc` marker, with their link ms. That gives N of 8 directly.
   - Decide: if N >= 4 or their summed `linkMs` is over 10% of the boot `linkMs`, do OT3-1688.
     If N <= 2 (OSG links on first apply, and only `GL_ALWAYS`/`GL_GREATER` casters appear), drop
     it to Backlog-low and spend the effort on `KHR_parallel_shader_compile` (item 2).
2. **Use `KHR_parallel_shader_compile`** (already proposed in `webgl2-program-link-stalls.md`): link all
   programs of a loading-screen frame, then poll `COMPLETION_STATUS_KHR` before asking for `LINK_STATUS`.
   The biggest win, and the real fix for the contended case, but it is an OSG patch, not a define change.
3. **Put the glow back on the envMap slot with a uniform switch** (`envIsGlow`, 0/1, set by
   `addEnchantedGlow`): enchanted gear shares the shiny-mesh programs again (hotfix 12 count), and
   the shader picks the emissive glow path by uniform. Saves 0-3 programs; only worth it if the
   counter shows glow programs linking mid-game (a player swapping enchanted gear).
4. **Do not fold `weatherLight` or `pbrLite` into uniforms**: they are global, so they add no
   programs. Turning them into branches would make every program larger and slower to run, for no
   boot saving.
5. **No change for first person**: `viewmodelDepth` is already a uniform and first person shares the
   world's programs.

## Risks

- Browser: a uniform branch in the shadow pass costs a few ALU ops per shadow fragment; negligible at
  the web shadow sizes (512-2048).
- Multiplayer: none. Rebake: yes for 1 and 3 (engine C++ and shader text in `openmw.data`). No new
  assets, no licence concern.
