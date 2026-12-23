# 1681: losses live players had that no running game was ever asked about

- **Where:** the scenario lists, against the table of live losses in `docs/graphics-overhaul/missing-textures-checklist.md` section 2.
- **What:** each cause has a fix and a host test. For three of them no scenario looked at the thing itself in a running game:
  1. enchanted and mended gear, torches and lanterns, invisible in the world, and the inventory's figure that threw the page over to
     WebGL2 (OT3-1800, 1834, 1787; 15 live sessions). s1711 plays the page's fallback, nothing put the gear on;
  2. the book pages of the free demo (OT3-1983, finding 664; 16 live sessions, the refusal itself is WebGL2's);
  3. the last `[miss]` line of a page (finding 1680), by which the release will be judged.
- **Also:** s1999 (no `EXT_clip_control`, 4 sessions) and s1715 (a change under Options, 3 sessions) were written and never came to
  their turn. They are on the list for the night of 23 December.
- **Who:** nobody by itself: it is a gap in the proof. **Severity:** medium, for the release.
- **Fix (OT3-3246):** scenario s2224. It puts on one enchanted thing for every kind of material that worn and held things of the three
  games have, in the world and on the inventory's figure on WebGPU; reads the page's last line in the server's log; opens the demo's
  journal on both renderers. The materials come from the game's files: a new kind that no outfit has fails the test.
- **Proof:** `server/test/s2224plan.test.ts`. **s2224 itself has not run yet.**
- **Not covered:** the wrong canvas size of Chrome with an NVIDIA card on Linux (OT3-1823, one session): no such card here.
