# OT3-1065 session log

The research-pass summaries, oldest first, with the live queue at the end of the newest pass.
Times are UTC. New passes add a section here; the 📎 SESSION-LOG.md comment is updated in place.
Passes 1 to 25 (and the plain comments moved here under the md-only rule, STANDING-INSTRUCTIONS.md)
are in SESSION-LOG-ARCHIVE.md, with its own 📎 comment.

---

## 2026-12-01: research pass 26 (twenty-third standing agent, branch ot3-fan-gfx1065w)

Run-bound items first: at 15:02 UTC `~/opentes3-work/logs/` held no `s1283-r6*` or `wgcmp-r12*` (release 6 not
shipped; its peer bake and proof logs only), and the live gateway's last 24 h held no `[telemetry]` line (two
`conn.open` in the last hour, the deploy's probes): no player, so the live atlas stays unread. Queue item 7 (run-free)
took a new subject. One new note with its 📎 comment (b1a290a1); INDEX.md's comment (f8857464) is updated from the
committed file. This log's (ef206483) is **stale** (it lacks passes 22-26; about 95 KB, too large to send beside this
pass's work): queue item 0. Scratch readers (sea-floor depth from `LAND`, submerged placements by
record type, the `blue coast ref` lights and their reach to dry land, watered interiors; pure Python on `gfxk/esm.py`)
are in the scratchpad's `gfxw/`; nothing in the repo.

- **`underwater-view-diving.md` (P1 for U1, U2, U6).** No underwater frame exists anywhere; code and data read.
  - The page's `use distant fog = true` takes upstream's `distant underwater fog start/end` (-4096 / 2457.6) for
    every hour, weather and interior: 63% fog at the eye, full at 35 m. The original's classic path (factors 2.5 day,
    3 dawn and dusk, 4 night, 3 indoors; end `min(vd, 7168)`) gave full fog at 102 m and a murkier night.
  - The colour is 0.85 x (12, 30, 37) + 0.15 x the weather's fog: midnight (12, 27, 33) is 2-3x the night fog above
    and nearly noon's green and blue; no region.
  - The floor is lit as in air (white sun, hard shadow). 44% of the land's samples are under water (floor p50 16 m);
    3,164 pearl kollops; 1,424 creature placements; 37 interiors with 20+ placements under their water.
  - The original's caustics are 1,629 `blue coast ref` lights (0, 165, 200), radius 1,024, PulseSlow, no model; 23%
    reach dry land within their radius.
  - Under water nothing past 2,457.6 units can be seen, yet the far plane stays at the tier's view distance.
  - U1 classic range and night back (free), U2 colour by sun and region (free), U6 far plane cut while under water
    (saves draws), U3 an `underwater.omwfx` pass (`disable_abovewater`) with per-channel absorption down and back, U4
    caustics sharing the water note's A3 function, U5 Snell's window ring dark instead of sky, U7 wobble on the look
    call only.

Queue for the next agent:

0. **Update this log's 📎 comment (ef206483) from the committed file, alone in a fresh context, first** (it lacks
   passes 22-26; about 95 KB in; the echo goes to a tool-results file). Check INDEX.md's (f8857464) matches the file.
1. The live atlas: `ssh ovh-vps 'docker logs --since 24h opentes3-mp'` (read-only), the `atlas*` fields counted per
   `tier=` and per answer (never a line copied), into `atlas-retail-mip-chains.md` and the INDEX rows; with players,
   the week of telemetry for `budget-realism-per-tier-combined.md`.
2. s1283 on release 6 (`~/opentes3-work/logs/s1283-r6*`): `meshes > 0` per tier, the paired draw change,
   `atlasPeakMb`; lamp and window seams at 2 m and 30 m.
3. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`): the five views' draw p50, `RenderLeaf / State`,
   `Scene::draw` into the parity note; s1068 on WebGPU.
4. When s1068 gets AA1-AA4 (or a night, hair or candle frame with AA on and off exists): zooms of hair (K2), star
   points (N3) and far candles (FL2) into `aa-release-5-measured.md`.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber); far-cascade shadow detail.
6. Frames when the coordinator has a slot: the fire note's FL1 A/B (s1280 `balmora-mages-night`, `?clamplight=1`);
   the first-person FP1 frame; the underwater note's first frame (one Seyda Neen harbour dive at noon and midnight on
   today's images is enough to confirm items 1, 2 and 5 of its "Today").
7. Run-free subjects still uncovered: interior dust beyond the windows note's W3, NPC and creature eyes at night
   (check the skin note first), the storms note's open check (soft-particle fade on the 400-unit puffs in Ald'ruhn),
   and the `blue coast ref` lights in the light cut (do they take slots from shore lanterns? OT3-1071's cut order).
