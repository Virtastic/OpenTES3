# Interior shadows: worth their cost in the browser? (OT3-1065, pass 212)

> **Rebuild (pass 328): easier, step 2.** A room's shadow view is drawn only when something in it moved (`SHADOW.md`).

Notes only. Pass 210 found that interiors keep their shadow pass (OT3-1187's sunless skip is outdoors only). This note
asks whether that pass earns its cost indoors, per tier, and gives a recommendation. Every number is from code or from
earlier measurements; no interior shadow pass has been measured on its own.

## What runs indoors today (code read)

- `enable indoor shadows = true` is the engine default (`openmw/files/settings-default.cfg:1184`). The page writes the
  `[Shadows]` block (`play/index.html` around line 3677) but never this key, so every tier keeps the pass indoors.
- On entering a cell, `RenderingManager::setSkyEnabled(false)` calls `ShadowManager::enableIndoorMode`
  (`components/sceneutil/shadow.cpp:231`). With the setting on, it only swaps the caster mask to
  `indoorShadowCastingTraversalMask` (`renderingmanager.cpp:262`): `Mask_Scene | Mask_Actor | Mask_Player`, without
  objects, statics or terrain. **Indoors only actors and the player cast shadows.** The settings comment says so:
  "due to limitations with Morrowind's data, only actors can cast shadows indoors".
- The light the shadow is cast from is the interior "sun": the cell's AMBI directional colour from a **fixed
  direction** (`renderingmanager.cpp` around 585, "This is total nonsense but it's what Morrowind uses";
  `archive/lighting-interior-quality.md` I3). The shadow is not aimed from the lamps. Next to a fire or under a
  lantern, an NPC's shadow falls the same way in every room, often towards the light.
- The cascades and their distances are the outdoor ones (one pass per cascade): low 1 x 2048 over 512 units (about
  7 m), mid 2 x 2048 to 3072 units, high 2 x 4096 to 4096 units (`play/index.html:3480`).
- With the setting off, `disableShadows(true)` takes the same early return OT3-1187 uses outdoors: no cascade cull, no
  caster draws, no clears. The receivers bind the 1x1 fallback map (the reused StateSet since OT3-1670, `83fc5b52b`),
  so shaders do not change and no WGSL module is added. The shadow textures stay allocated (no memory saved).

## What vanilla Morrowind and default OpenMW do

- **Vanilla Morrowind:** no shadows from lamps or the world. The Options menu has a "Real-time Shadows" slider for
  actors only (simple shadows under the characters, outdoors and indoors). Interiors in the original look the way they
  do without any world shadow; their mood comes from the cell ambient and the lamps' vertex lighting.
- **Default OpenMW:** `enable shadows = false` (`settings-default.cfg:1127`), so default OpenMW draws **no shadows
  anywhere**; `enable indoor shadows = true` only matters for a player who turns shadows on. Upstream's own comment
  warns that indoor actor-only shadows "some might feel is distracting".
- **Us:** shadows are on for every tier (the page writes `enable shadows = true`), so every player gets the indoor
  actor shadows from the fixed direction.

## Cost per tier (estimate)

Inputs: about 22-25 draws per NPC (body parts, equipment, head and hair;
`archive/actors-npc-draws-skinning.md`, `actorDraws` at balmora-street), plus the player. Per cascade the engine also
culls the whole scene graph again under the caster mask (the mask prunes actors only after the traversal reaches
them), switches the render target and clears depth. Per-draw CPU from `perf-ot3-1187-shadowskip.md`: WebGPU about
2-2.5 us bind + recording; WebGL2 about 6.5 GL calls per draw. Depth-only casters are cheap on the GPU: a handful of
skinned bodies into a 2048 or 4096 map.

Typical interiors: a Balmora guild hall or shop 2-6 NPCs, a tavern 6-12, a Vivec canton level or the Mournhold
plaza 10-20; caves and tombs 2-6 creatures. Only actors inside the cascade frustum are drawn.

| tier | casters drawn (typical / busy) | draws | CPU (cull + draw) | GPU | total |
|---|---|---|---|---|---|
| low (1 x 2048, 7 m) | 2-4 actors + player / 5-7 | 70-115 / 140-180 | 0.15-0.35 ms | < 0.1 ms | **0.2-0.4 ms** (busy ~0.5) |
| mid (2 x 2048, 44 m) | near 2-4 + far all: 6-10 / 15-20 bodies in both | 150-250 / 350-500 | 0.4-0.9 ms | 0.1-0.2 ms (A750); 0.3-0.8 iGPU | **0.5-1.1 ms** (busy ~1.5-2) |
| high (2 x 4096, 58 m) | as mid | as mid | 0.4-0.9 ms | 0.1-0.3 ms (A750); 1-2 iGPU | **0.5-1.2 ms** A750, 1.5-3 iGPU |

WebGPU sits at the upper end of each CPU range (recording per pass). Players are in interiors about half their time
(the OT3-1187 note's working figure), so the average is about half the "total" column.

These are estimates. The upper bound per place is the existing page switch `?noshadow=1` (which also turns outdoor
shadows off, so in an interior it is exactly the indoor pass); batch item 33 (s1280 `balmora-mages`,
`vivec-waistworks`, with and without `&noshadow=1`) gives both the stills and the `[telemetry]` frame times.

## Look difference

No interior frames with and without the pass exist yet: the s1280 interior anchors are batch item 33 and were never
run (no `*mages*` PNG under `~/opentes3-work/logs`; earlier draw-ups are exteriors). From the code:

- **On:** each NPC within range throws a dark shape on the floor from the fixed AMBI direction, often pointing towards
  the brazier beside them. Walls, tables, pillars, shelves cast nothing, so the only shadows in the room belong to
  people, which reads as odd rather than grounding.
- **Off:** the original's look: lamp pools and ambient, no shadows. Actors lose their only contact cue (feet "float"
  slightly on bright floors) until GTAO (OT3-1133) gives soft contact shadows.
- **On low specifically,** the single map covers only 7 m and fades from 0.6 of that, so shadows appear only around
  the player and pop in as an NPC walks closer: the least convincing version of the effect, for 0.2-0.4 ms on the
  devices that have the least to spare.

## Recommendation

| option | look | saving |
|---|---|---|
| keep everywhere (today) | fixed-direction actor shadows | 0 |
| **off on low** (recommended now) | low gets the original's shadowless interiors; mid/high unchanged | 0.2-0.4 ms per interior frame on low, ~0.1-0.2 ms averaged over play |
| off on low and mid | as above on mid too | 0.5-1.1 ms on mid interiors (up to 2 ms in a crowd) |
| off on all tiers | vanilla interiors everywhere | as mid; up to 3 ms on high iGPUs |

- **Off on low: yes.** Low is the tier for weak devices; the effect there is a 7 m pop-in halo from the wrong
  direction, and turning it off is the original game's look (and default OpenMW's). One page line, no bake of C++:
  `'enable indoor shadows = ' + (TIER === low ? 'false' : 'true')`, with `?indoorshadow=0|1` to override for the
  stills. Settings are read at startup, so a tier change applies on the next load, like every other shadow setting.
- **Mid/high: decide with OT3-1178** (interior actor shadows off, or aimed from the dominant lamp). If the
  maintainer says "off" there, extend this to all tiers; if "aim from the lamp", keep the pass on mid/high and spend
  the cost on a shadow that is right. Until then keep mid/high as they are.
- It is a look change (small, towards vanilla), so it is listed as the **eighth look call** in `look-calls.md`.

Ticket: OT3-1672 (Backlog, P3, LOOK CALL, child of OT3-1065).

Proof after a yes: batch item 33 on low (`DRAWUP_QUERY='&tier=low'` and `'&tier=low&indoorshadow=1'`), frame times
from `[telemetry]` and the two stills per place; no other scenario changes (the exterior pass is untouched).
