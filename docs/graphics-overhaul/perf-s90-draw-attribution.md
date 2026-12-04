# s90's +64 draws: attribute by category before a bisect bake (OT3-1065, pass 42)

**Priority: P2** (DA1, DA2). Measurement, follows OT3-1450 (s90 Balmora: `glDraw` 253 at `88b3e8a1`, 317-318 since
`0b1ef2a7`..`2cdbf4ea`, deterministic on one idle lane). Notes only, from the ticket and its comment of 2026-12-02;
no run.

## What is known

- No `[Models]` switch explains it (atlas, merge, repair, fix alpha, cleanup: 317-318 each). `?postaa=0` 317,
  `?pp=0` 315: the post chain is about 3 of the 318, so the +64 is scene geometry.
- s992's interior black holes did not reproduce on an idle lane: likely streaming under load, not a draw bug.
- Suspects without a switch: `1b7203220` (Bitter Coast cards), `3b4c07aea` (fixes list), OT3-1063 releases 6-8 that
  add actors or objects (findings 048/049), `432c23bb8` (edge-AA parses).

## Proposals

- **DA1 (P2): a per-category draw counter** in the GL stats hook (OT3-1074's `draws=`), split by the drawable's
  node mask or the nearest named parent: terrain, statics (paged/active), actors, effects/particles, water, sky,
  shadow pass, post. One s90 run on the old and new image then says which category grew by 64, without a bisect
  bake. It is OT3-1105/OT3-1108's hook generalised; test hooks only (`TEST_HOOKS=1`), engine rebake.
- **DA2 (P2): until DA1 exists, the cheapest split is the shadow pass.** `?shadowmaps=1` against the default 2 on both
  images (check first that the switch reaches settings.cfg, as the ticket's comment did for `[Models]`): shadow casters are drawn once per cascade, so +32 visible objects show up as +64
  draws with 2 cascades. If the difference shrinks by about half with one cascade, the cause is new casters (cards, refiled
  actors), not new visible meshes. Harness only, no rebake.

Cost of +64 draws on low-end machines: about 0.3-0.6 ms of CPU per frame on WebGL2 at today's measured cost per
draw (archived `perf-cpu-draw-calls.md`); small, but it is 25% and it compounds with OT3-1114/OT3-1125.
