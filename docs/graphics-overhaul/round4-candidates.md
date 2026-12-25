# Round 4 candidates: the big gaps left after rounds 1-3 (pass 296, OT3-1065, notes only)

> **Rebuild (pass 328): changed, step 3.** Grass from the player's own plants is part plants of the rebuild. The other rows have landed or were withdrawn.

Rounds 1-3 (hotfix 15 fx, round-2 look rows, hotfix 16 = rows 39-43) close distance, motion, sky and AA.
The maintainer's remaining asks are **groundcover, better water, indoor light shafts, character contact
shadows and night lighting**. Read from head `12b17dbc6`. Every item obeys pass 278's rule
([`webgpu-permutation-budget.md`](webgpu-permutation-budget.md) sec. 1): a per-tier feature is a uniform branch or one
post-chain entry, never a new `[Shaders]` define, and the corpus key list (195 keys) stays unchanged. Costs are
estimates at 1080p (high = Arc A750 class, mid = iGPU class); nothing here was run.

## What exists today (facts from the tree)

| area | today | where |
|---|---|---|
| groundcover | engine path complete: `mwrender/groundcover.cpp` instanced chunks + `InstancedComputeNearFarCullCallback`, `groundcover.vert` wind + stomp, density/rendering distance settings (default 1.0 / 6144). Content comes only from `groundcover=` plugins (`mwworld/groundcoverstore.cpp`); the page never enables it. **Already in the WGSL corpus** (`permutations.mjs:57,259`), so turning it on adds no keys | blocked on content (row 44) |
| water | refraction on, `reflection detail = 0`; round 2 sky-only RTT (row 22/37); hotfix 15 foam/caustics/uwcolor; hotfix 16 shore tint (row 41) | `water.frag` |
| indoor shafts | **built**: `godrays.omwfx` (OT3-1115) already has an interior branch (`omw.isInterior`: brightest pixels = window panes, streaked along a fixed direction, by day). High tier only, iGPU-capped off | `shaders/godrays.omwfx:135`, page `TIER.godrays` |
| contact shade | `ssao.omwfx` (mid/high) gives ambient contact; sun shadows from the cascade only; no screen-space sun contact shadow | `ssao.omwfx` |
| night lights | `LightController` flicker/pulse at 15 Hz, phase 0.25-1.0 (vanilla); no halo sprites; flame meshes are emissive; bloom (row 35) pending | `components/sceneutil/lightcontroller.cpp:49-70` |

## Candidates, scored

| # | candidate | built vs new | effort | cost low / mid / high | WebGPU (pass 278) | licence | risk |
|---|---|---|---|---|---|---|---|
| K | **Groundcover from the player's own vanilla flora** (procedural): at cell load, scatter instances of vanilla grass/fern/flora statics (Ascadian Isles, West Gash, Bitter Coast, Grazelands sets; exact NIF list to verify with esmtool on `play/mwdata`) on land quads whose terrain texture ID is in a per-region grass list, deterministic hash seed per cell so every client sees the same field; feed `GroundcoverEntry` from that generator instead of `groundcoverstore` | engine render path built; generator new (C++ in `groundcover.cpp`/store, ~300 lines + region table) | M-L | 0 / +0.5-1.0 ms (density 0.3, dist 2048) / +1-2 ms (0.6, 4096); memory +20-60 MB (instance buffers, chunk cache) | **0 new keys** (groundcover already in corpus); instancing works on WebGL2 (`glDrawArraysInstanced`) and WebGPU | **clean**: no asset shipped; meshes come from the retail data the player proved ownership of (same as everything else on `/mwdata`); demo `?nomw` gets none | vanilla flora meshes are heavy for grass (100s of tris): use only the small ones, LOD-fade early; grass through floors in cities (exclude town cells / road textures); purely client-side visual, no peer/MP effect |
| K2 | Groundcover via a CC0 grass pack (e.g. CC0 grass cards from ambientCG/Kenney-style packs converted to NIF) | content new | M | as K, lighter meshes (~10-30 tris) | 0 | CC0 ok, but new download (+2-5 MB) and a non-Morrowind look | look call; asset pipeline work |
| K3 | Licensed mod (Aesthesia/Remiros groundcover) via OT3-1129 | content | S if licence | as K | 0 | most packs forbid redistribution: **blocked** | licence |
| L | **Water SSR** on high with sky-only RTT as the miss fallback: ray-march the depth buffer from the water surface in `water.frag` (or a post entry masked to water), fade by screen edge and roughness, fall back to the row-22 sky texture | new | L | — / — / +1.0-1.5 ms; +0 MB (reuses scene colour/depth) | in `water.frag`: uniform `ssrSteps > 0` branch, but the scene colour copy must be bound on every water draw = 1 extra binding slot in the water layout (not a key); as a post entry: 0 keys | own code (published technique) | screen-edge streaks, actors missing from reflection when off-screen, WebGPU parity on the loop; first thing cut |
| L2 | Cheaper water step: **planar reflection of statics only** at reflection detail 1 on high (engine built, `reflection detail` setting) | built, setting only | S | — / — / +1.5-3 ms (re-renders the scene) | 0 | — | costs more than SSR in draw calls; keep as measured alternative only |
| M | **Indoor light shafts**: turn on the existing godrays interior branch for **mid** interiors only (half res, fewer taps), tune `uWindowThreshold`, and scale with time of day; optional depth-aware dust (volfog interior scale) | built | S (page TIER + tuning) | 0 / +0.4-0.6 ms indoors / already on | 0 (existing post entry) | own | blown windows in bright interiors (Mournhold glass), streak direction is fixed not the real window; look call |
| N | **Sun contact shadows** (screen-space): short ray-march (8-16 taps, ~0.5 m) toward the sun in the depth buffer, multiplied into the lit result where the cascade is too coarse (feet, faces under hoods, rocks on ground); a post entry after SSAO or inside the deferred-less path via a full-screen pass that darkens sun-lit pixels | new | M | 0 / +0.3 ms (8 taps half res) / +0.5 ms (16 taps) | 0 keys as one post entry (`contactsh.omwfx`, same pattern as ssao) | own (published idea, Bend/Days Gone style, no copied source) | post pass cannot separate sun from ambient light: darkens by a fixed fraction (like ssao's sky term); haloing at depth discontinuities; off when the sun is hidden or indoors |
| O | **Night lamp glow**: (a) halos via bloom on HDR (row 35) — flames already emissive, so most of the halo comes free once bloom ships; (b) optional soft sprite on each fire light within 2048 units, drawn as one instanced billboard batch with depth fade; (c) flicker strength: a page/setting multiplier on `LightController` amplitude for fire lights (phase floor 0.25 -> 0.5 to be calmer, or keep vanilla) | (a) built pending row 35; (b) new; (c) one constant | (a) 0, (b) M, (c) S | (a) row 35; (b) 0 / +0.1 / +0.15 ms; (c) 0 | (a) 0; (b) +1 tiny shader = **+1 key unless done in the bloom pass**: prefer (a); (c) 0 | own | (b) halos through walls if depth fade fails; (c) vanilla flicker is part of the look: only a look call, and the current 0.25 floor is what reads as "strong" flicker |

## Top 4 for round 4 (ranked)

1. **K: procedural groundcover from vanilla flora** — biggest visible gap left (nature), engine path and WGSL corpus already built, licence-clean because nothing is shipped. Spike first (row 44 already says spike): hand-written region/texture table for Ascadian Isles + West Gash, density 0.3/0.6, measure s989.
2. **N: sun contact shadows** — fixes the "floating feet / flat faces" read on every outdoor actor; one post entry, 0 keys, +0.3-0.5 ms.
3. **M: indoor light shafts on mid** — already written (godrays interior branch); just a tier and tuning call. Cheapest win.
4. **O(a)+(c): night glow via bloom + flicker look call** — ride row 35 (bloom) instead of new sprites; no new shader. Sprites (O b) only if bloom on emissive flames is not enough after a screenshot set.

Not in the top 4: **L water SSR** (L effort, +1-1.5 ms, first cut; wait until row 22's sky-only RTT is live and s994 frame numbers say there is room), K2/K3 (fallbacks if K's flora looks wrong), L2.

## Proof each one would need (when decided)

- K: s989 high/mid with and without, `[mem]` delta, draw calls; screenshot set Ascadian Isles / Balmora outskirts (no grass in streets); `?nomw` unaffected.
- N: OFF/ON same bake, Seyda Neen dock actors at noon; WebGPU parity screenshot.
- M: Vivec canton interior + Ald-ruhn manor by day, mid iGPU frame.
- O: night Balmora with row 35 on; flicker multiplier only if the maintainer wants it changed.
