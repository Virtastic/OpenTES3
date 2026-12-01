# Sky, weather, sun glare and particles

Area: sky/weather/particles. Tickets: OT3-925 (sun flash and glare on WebGL2, default on), OT3-1009
(Ashstorm/Blight fallbacks), OT3-249 (WG7), OT3-963 (distortion bin), OT3-1013/s1013 (soft
particles). Priority: **P2** (weather particle occlusion), **P3** (the rest).

## Current state

- **Sky:** vanilla sky meshes, sky blending into the far plane (`sky blending = true`, start 0.9),
  `match sunlight to sun = true`. The s989 noon stills show the vanilla cloud layer and a clean
  horizon blend (`~/opentes3-work/logs/wg-1d7e11cf-evidence/s989/seyda-neen/webgl2-coast.png`).
- **Sun flash and glare** on WebGL2 since 2a66582d (OT3-925, `[Video] web sun glare = true`):
  WebGL2 has no `SAMPLES_PASSED`, so `skyutil.cpp`'s `GridQueryGeometry` draws the sun quad as 16
  cells, one `ANY_SAMPLES_PASSED` boolean query each, read a frame or more later (no stall).
  `?sunglare=0` is the A/B base. s990 (`look925`) measures it facing the sun. WebGPU has the same
  substitute (WG7, unbaked).
- **Weather:** all ten weathers with their Morrowind.ini fallbacks (OT3-1009 added Ashstorm and
  Blight); rain and snow are particle systems; `[Shaders] weather particle occlusion` is at the
  engine default **false**, so rain falls through roofs and bridges (the occlusion's depth map was
  broken on the web until OT3-1014 made `orthoDepthMap` NEAREST).
- **Particles:** `soft particles = true` (fade at intersections, the opaque depth exists since
  OT3-962), `particle point lighting = true` (smoke and fire lit by nearby lamps, not black quads).
  The "black square smoke" bug of the indexed-blend MRT is fixed by keeping pass normals off
  (`postprocessor.cpp`). Particles are CPU-simulated by osgParticle (per-frame vertex upload).

## Improvement 1 (P2): weather particle occlusion on

With OT3-1014's NEAREST depth fix, `weather particle occlusion = true` should now keep rain out of
covered spaces (under Balmora's arches, the Vivec cantons' overhangs, inside open-roofed ruins). It
renders an orthographic depth map from above (one extra small pass when it rains).
**Cost:** a page setting + an s1000 rain A/B (`?occl=1`), 1 day. Frame time: one small depth pass in
rain only (~0.3-1 ms CPU for the cull/draw). **Risk:** a missed occluder lets rain through as
today; multiplayer none. **Needs:** no rebake for the setting if the page writes it; WebGPU needs the
ortho depth bound as on GL (OT3-1012 handles the depth binding).

## Improvement 2 (P3): sky

- A higher-resolution or animated cloud layer, volumetric clouds (zesterer's OpenMW shader is the
  community reference): not vanilla, GPU heavy, and the omwfx sky hooks need normals/depth the web
  lacks. Not proposed.
- Stars and moons already draw; a subtle bloom on the moons is covered by
  `post-tonemap-bloom-grading.md`.

## Improvement 3 (P3): particle cost

Torches are the third-costliest placed model by world cost (`light_tikitorch00.nif`: 9 draws, 3
particle systems, 1457 placements, `docs/MESH-HANDFIX.md` row 3), sconces rows 17 and 21. Each
particle system is a separate draw and a per-frame CPU update. Options: cull particle systems beyond
~2-3k units (the flame's glow sprite stays), or merge a torch's three emitters into one system in the
mesh fix list. Measure with the draw counter first (`perf-cpu-draw-calls.md`).
