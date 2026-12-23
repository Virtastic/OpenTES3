# 2162: every sun and moon shadow edge shook while the player stood still

- **Where:** engine, `components/sceneutil/webshadowfit.hpp` and its caller `MWShadowTechnique::computeShadowCameraSettings` (web build only).
  **Ticket:** OT3-3264 (OT3-1065). **Status:** fixed, unbaked (engine rebuild). Counted in a host test, not seen in a running game.
- **What:** the shadow map lies on a grid of whole texels, so that it does not swim when the player turns (OT3-1415). That grid was counted from the
  world's zero point along the light's side and up axes. The axes turn with the sun, in every frame, and Seyda Neen lies some 72,000 units from zero:
  the grid ran through the ground under the player, and each shadow edge landed on another part of a texel in every frame.
- **How much:** at Seyda Neen, 60 frames a second, time scale 30, near cascade (texel 1 unit), from 6:30 to 19:30: 2.0 texels a frame in the mean and 7.6 at
  noon, when the sun's bearing turns fastest. Whole texels do not show, the rest does: an edge jumped by up to a texel, in all of the 16,173 frames counted.
- **Who:** everybody out of doors on the web build with shadows on, on both renderers (they draw with the same matrices), alone or with friends; worse the
  farther from the world's middle. The live build has it. **Severity:** medium: looks only, but in every picture with a shadow in it.
- **Why no test saw it:** the picture scenarios (s993, s1002, s2005, s2009) freeze the clock, and the host test had a sun that stood still.
- **The mend:** one grid per view camera, carried with the eye (`WebShadowFit::Grid`): each frame the eye's coordinate on it grows by the eye's own
  step along the axes of that frame. So the grid turns about the player. With the sun at rest the steps add up to the world coordinate, so turning and
  walking still move the map by whole texels only, as before.
- **Not taken:** a point near the player, rounded to 2,048 units (the frustum's centre or the eye). Counted standing at the Seyda Neen start with the eye rounded:
  0.01 to 0.09 texel a frame, which steps an edge 1.4 to 6.6 times a second (today 7 to 60, carried 0 to 0.25), and one jump of up to half a texel at each border
  when walking. The carried grid has no border.
- **Proof:** `wasm-build/shadowfit-hosttest` (run by `server/test/shadowfit.test.ts`): sun moving, player standing, turning and walking, all hours: at most 0.021 texel
  a frame within 200 units of the player, no jump anywhere. The old way in the same test: red. The old cases (sun at rest) hold: 1e-10 texel. The cascades'
  crops follow the base's grid.
- **What stays:** round noon an edge a few metres off still steps once or twice a second (finding 2167). The grid still turns, so 1,000 units away it moves by up to 0.085 texel a frame at noon. That comes with a map whose axes follow the sun.
- **For who compares pictures:** a door, a teleport or a step over 2,048 units lays the grid out from zero again, so the same place under the same sun gives the
  same map. After walking about under a moving sun the edges of two page loads may differ by a part of a texel.
