# 1511: a hurt friend too far away to be drawn froze the page for good (the source of 1398)

- **Where:** `scripts/mp/puppet.lua` `othersBloodPos`, `mwlua/objectbindings.cpp` `getBoundingBox`, `mwrender/effectmanager.cpp`.
- **What the player sees:** a friend loses health somewhere out of sight, and half a second later the picture stops. The page
  never answers again; only a reload helps.
- **Who:** anybody with a friend in a loaded area but past the distance at which bodies are drawn: 3,584 units (about 51 m) on
  the low setting (the page asks for 3,072, the engine allows no less than 3,584), 7,168 on the others. Falling, drowning or a fight is enough: a friend's health comes without the place of
  the blow. An NPC does it too when its report names no place. Since 5ad255233 (2026-12-04).
- **Severity:** high.
- **Seen:** `s131` on fa9f1157, 2026-12-23. The log, 0.46 s before the first bad line:
  `[mp] OT3-1220 spray 0,0,-136112938655411543924681673393806770176`. The friend drowned about 7,500 units from the host. The
  call stack of the first bad line is the shadow camera's (`cullShadowCastingScene`); the main camera was healthy, and its
  slow turn (idle camera) had no part in it.
- **Root cause:**
  1. Blood for a blow somebody else landed is put above the middle of the body, by its bounding box.
  2. A body out of range is hidden (`Actors::updateVisibility`, read), so the walk that measures it finds nothing and its box is
     empty: from FLT_MAX to -FLT_MAX. The middle is 0, the half height -3.4e38, and 0.4 of that is the number in the log.
  3. One effect there makes the scene's bounding sphere infinite, and the shadow view, which starts at the scene's edge, not a
     number. What follows is 1398: every object of every frame is reported on the console.
- **Fix (OT3-2601, engine rebake):**
  - a body that is not drawn does not bleed; its health falls as before;
  - `getBoundingBox` gives a script the object's own place, without a size, never the empty box;
  - no effect is put at a place that cannot be in the world, whoever asks; the log says `Refused, not a number: the effect ...`.
- **Proof:** in a browser: s2188, passed on `65b8c54f`, 24 December, 11:27 UTC (6 sprays, all in the world). The Lua runner (`finding 1511`) gave -1.361e38 on the old code. `farthing1511.test.ts` runs OSG's own boxes, spheres
  and matrices: the empty box gives the log's number digit for digit, and the shadow view is not a number. `s131` and `s1481` have
  not run on such a build. A shorter way, which s2188 plays: a friend out of drawing range, in a loaded cell, loses health.
- **Not shown:** that `s1481` (hotfix 12) was the same; that build has the blood, but its log has no such line left.
