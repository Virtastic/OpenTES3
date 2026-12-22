# 457: a friend past 4096 u was drawn up to 1372 u from where they stood

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` (tiers), `global.lua` (`MP_MoveBatch`, `nearCutoff`).
- **What:** past `lodNearRadius` (4096 u) a copy is not walked, only repositioned when it is 1024 u (mid) or 2048 u
  (far) off. That saves frame time in a crowd, but it applied with one friend in view too, and nothing closed the
  gap when the friend stopped. So a friend standing still was drawn that far away for as long as they stood there,
  and a walking friend hopped 1024 u at a time.
- **Live (nine days, anonymised):** ten-second windows with the gap constant to the unit at 550, 587, 624, 776 and
  1372 u, the longest about 40 s, in visible tabs at 24-60 fps.
- **Reproduce:** two players about 5000 u apart outdoors; one walks 900 u and stops.
- **Who:** friends who can see each other across a valley or a town. **Severity:** high.
- **Fix:** (1) with the crowd cap on (`lodNearMaxAvatars`, 12 by default), the nearest 12 are walked out to the mid
  radius (8192 u). The cap still bounds the cost, at what a near crowd already costs. (2) Past that, one
  reposition when the friend has been at rest for 1 s, three tries at most per stop.
- **Proof:** Lua runner, block 457: 900 u off for good before, within 64 u after one reposition; a crowd of 20
  still gets 12; a walking friend in the mid tier costs no more repositions than before. Needs an engine rebake
  (client Lua). The frame time with friends at mid range is not measured. OT3-1863.

**Game proof:** s2150 (not run by the harness yet). Its step ran on 2026-12-22 in two headless Chromiums against a
real server without a sim peer. Engine of fa9f11571: A walked 844 u, 5,846 u from B, and 11 s after
the last step B's copy stood 64 u from A. Both pages drew about one frame a second. The fault was not put back there.
