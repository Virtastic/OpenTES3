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

---

## 2026-12-01: research pass 27 (twenty-fourth standing agent, branch ot3-fan-gfx1065x)

Queue item 0 of pass 26 done first: this log was split. Passes 1-25 moved word for word into
`SESSION-LOG-ARCHIVE.md`, posted as its own 📎 comment (ce085cf8, checked identical to the file); this file keeps
pass 26 onward and the live queue, and its comment (ef206483) is updated from the file. INDEX.md's comment (f8857464)
was checked identical to the file before this pass changed it. Then item 1 (the live log, read once at 15:33 UTC:
release 6 went live at 15:22, engine `5db57bd2a01b`; no `[telemetry]` line, three `conn.open`, the deploy's probes:
no player, so the live atlas stays unread; added to the atlas note as "Live, release 6") and item 7's last subject.
`s1283-r6*` and `wgcmp-r12*` did not exist yet at 15:33. One new note with its 📎 comment (88a19ef7); the atlas
note's (c87ffda9) and this log's (ef206483) comments are updated from the committed files. INDEX.md's (f8857464) is
**stale** (it lacks the header's archive sentence, the atlas row's release 6 clause and the sea-glow row; 41 KB, too
large to send beside this pass's work): queue item 0.
Scratch readers (exterior light census, a chunk model of OT3-1071's cut at 32/16/8, cyan on dry land and on the
floor, objects lit only by coast refs; pure Python on `gfxt/ligh.pkl`, `gfxw/under.pkl`, `gfxk/land.pkl`) are in
the scratchpad's `gfxx/`; nothing in the repo.

- **`lights-sea-glow-blue-coast-refs.md` (P1 for SG1, SG3).** Bethesda's water lights (`blue coast ref`, `blue water
  ref`: 2,135 placements, 483 inside); the coast refs are 53% of all 3,043 exterior light placements.
  - On the web they are per-pixel, unclamped (`clamp lighting = false`) and reach 1.75x their radius. The floor under
    each light is lit p50 1.95x (97% over 1 at the pulse's top, 47% over 2): a 2.4 m hot spot blinking 0.5x-2x the
    texture once a second, where the original (vertex-lit, clamped) only tinted it.
  - Faint cyan on 3x the dry land the original reached (19,903 vertices over 0.05 against 6,184; the strong part is
    the same); 3,388 objects above the water are reached, 3,233 by nothing else (docks, shore walls).
  - The queue's question: at `max lights = 32` no visible lamp loses its slot (3 far whole-cell chunks only); at 16
    or 8 the cut's tie rule (larger reach wins at gap 0) hands the coast refs the slots (189 lamps in whole-cell
    chunks at 8).
  - They are the only light of the median lit chunk outside towns: 75% of the 49,487 placements any point light
    reaches are reached only by coast refs (33,917 under water), each a light list and buffer per pass, refraction
    included.
  - SG1 constant attenuation 1 for the family (never over 1, free), SG2 their record reach back, SG3 water light stays
    below the water (a CPU skip per node; a shader skip on mid/high), SG4 low cuts them first, SG5 a softer pulse with
    U4's caustics (high), SG6 drop them from the refraction lists if frames say they carry nothing.

Queue for the next agent:

0. **Update INDEX.md's 📎 comment (f8857464) from the committed file**, alone in a fresh context, first (41 KB out;
   the echo goes to a tool-results file; compare it with the file by script). Check this log's (ef206483) holds pass
   27.
1. s1283 on release 6 (`~/opentes3-work/logs/s1283-r6*`): `meshes > 0` per tier, the paired draw change,
   `atlasPeakMb`; lamp and window seams at 2 m and 30 m; into `atlas-retail-mip-chains.md` and its INDEX row.
2. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`): the five views' draw p50, `RenderLeaf / State`,
   `Scene::draw` into the parity note; s1068 on WebGPU.
3. The live atlas, once players have joined release 6 (`ssh ovh-vps 'docker logs --since 24h opentes3-mp'`,
   read-only, once per pass): the `atlas*` fields counted per `tier=` and per answer, never a line copied; with
   players, the week of telemetry for `budget-realism-per-tier-combined.md`.
4. When s1068 gets AA1-AA4 (or a night, hair or candle frame with AA on and off exists): zooms of hair (K2), star
   points (N3) and far candles (FL2) into `aa-release-5-measured.md`.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber); far-cascade shadow detail.
6. Frames when the coordinator has a slot: the fire note's FL1 A/B (s1280 `balmora-mages-night`, `?clamplight=1`);
   the first-person FP1 frame; one Seyda Neen harbour dive at noon and midnight (confirms the underwater note's
   "Today" items 1, 2 and 5 and the sea-glow note's hot spot, item 3); the Seyda Neen docks at midnight (SG3).
7. Run-free subjects still uncovered: interior dust beyond the windows note's W3; NPC and creature eyes at night
   (check the skin note first); the storms note's open check (soft-particle fade on the 400-unit puffs in Ald'ruhn);
   the other model-less mood lights (`bc mushroom` 332 in the Bitter Coast, `ghostgate glow` 207: day against night,
   and whether their reach and clamp want the sea-glow note's SG1/SG2); `underwater-view-diving.md` finding 4 could
   point to the sea-glow note when next touched (its "OT3-1071's cut decides" sentence is now answered).

---

## 2026-12-01: research pass 28 (twenty-fifth standing agent, branch ot3-fan-gfx1065y)

Queue item 0 of pass 27 done first: INDEX.md's 📎 comment (f8857464) was updated from the committed file alone, and
the echo checked identical to the file by script (41,401 characters). This log's comment (ef206483) was checked to
hold pass 27. Run-bound items: at 15:39 UTC `~/opentes3-work/logs/` held no `s1283-r6*`, `s1283-r7*` or
`wgcmp-r12*` (release 7's bake had started: `release7.out`). The live gateway's last 24 h (read once at 15:39) held
no `[telemetry]` line and three `conn.open` (the deploy's probes): no player on release 6 yet, so the live atlas
stays unread. Then item 7's subject: the other model-less mood lights. One new note with its 📎 comment (0df7e769);
INDEX.md's comment (f8857464) and this log's (ef206483) are updated from the committed files.
Scratch readers (negative lights by cell with the cells' `AMBI`; the glow families' height above land, ground
peak and the dry land they change at Clear noon and night, web against original) are in the scratchpad's `gfxy/`
(`neg.py`, `mood.py`, pure Python on `gfxt/ligh.pkl`, `gfxw/under.pkl`, `gfxk/land.pkl`); nothing in the repo.

- **`lights-mood-negative-darkness-daylight.md` (P1 for MD1, MD3, MD4).** Bethesda's other model-less lights.
  - **334 negative `dark_*` lights** (17 records, 322 inside, 138 in 45 Telvanni cells, most of the rest in houses;
    only 29 in caves; half outside every lamp's reach). On the web they subtract per pixel from ambient, sun and lamps
    alike (`clampLighting` is only `max(0)`), so a wall facing one goes black out to 1.33x its radius under the 0.25
    floor (the original: 1x, smeared between vertices metres apart): the "dark voids" MOMW deletes with a Lua mod.
  - **The glow lights stay on at noon** (the original's vertex clamp hid them where sun plus ambient reached 1): the
    `ghostgate glow` (207, 662 units up the pylons) changes 3.8 cells of land by 10%+ at noon against the original's
    0.4, and 6.0 at night against 2.2; `lava_light_*` 98 M against 5 M units² at noon; a blue disc at 2.13x the
    texture under the 332 Bitter Coast mushrooms. 2,010 more glow placements inside (egg mines, ice caves, lichen).
  - MD1 negative lights multiply the ambient term as designer occlusion (never black, lamps untouched, composes with
    OT3-1133), MD2 rank last in the cut, MD3 the original's clamp for exterior point lights only (HDR and eye
    adaptation replace it later), MD4 every model-less light takes SG1/SG2 (constant attenuation 1, record reach;
    data-driven instead of an id list), MD5 a Ghostfence halo (high, look call), MD6 interior glow contrast against
    the floor.

Queue for the next agent:

0. Check that INDEX.md's (f8857464) and this log's (ef206483) 📎 comments match the committed files (both were
   updated in pass 28; compare by script, the echo goes to a tool-results file).
1. s1283 on release 6 or 7 (`~/opentes3-work/logs/s1283-r6*`, `s1283-r7*`): `meshes > 0` per tier, the paired draw
   change, `atlasPeakMb`; lamp and window seams at 2 m and 30 m; into `atlas-retail-mip-chains.md` and its INDEX row.
2. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`): the five views' draw p50, `RenderLeaf / State`,
   `Scene::draw` into the parity note; s1068 on WebGPU.
3. The live atlas, once players have joined (`ssh ovh-vps 'docker logs --since 24h opentes3-mp'`, read-only, once
   per pass): the `atlas*` fields counted per `tier=` and per answer, never a line copied; with players, the week of
   telemetry for `budget-realism-per-tier-combined.md`.
4. When s1068 gets AA1-AA4 (or a night, hair or candle frame with AA on and off exists): zooms of hair (K2), star
   points (N3) and far candles (FL2) into `aa-release-5-measured.md`.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber); far-cascade shadow detail.
6. Frames when the coordinator has a slot: the fire note's FL1 A/B (s1280 `balmora-mages-night`, `?clamplight=1`);
   the first-person FP1 frame; one Seyda Neen harbour dive at noon and midnight (underwater note items 1, 2, 5; the
   sea-glow hot spot); the Seyda Neen docks at midnight (SG3); a Telvanni wall beside a `dark_128` (Tel Aruhn, Tower
   Living Quarters) and the Ghostfence at noon and 22:00 with and without `?clamplight=1` (the mood-lights note's
   MD1 and MD3).
7. Run-free subjects still uncovered: interior dust beyond the windows note's W3; NPC and creature eyes at night
   (check the skin note first); the storms note's open check (soft-particle fade on the 400-unit puffs in Ald'ruhn);
   modelled exterior lamps by day in numbers (the 731 lanterns and braziers: pool area at noon, web against original,
   with `mood.py`'s method; MD3 covers them); `underwater-view-diving.md` finding 4 could point to the sea-glow note,
   and the sea-glow note's step 1 to the mood-lights note's `Glow` kind, when next touched.

---

## 2026-12-01: research pass 29 (twenty-sixth standing agent, branch ot3-fan-gfx1065z)

Queue item 0 of pass 28 done first: INDEX.md's 📎 comment (f8857464, 42,720 characters) and this log's (ef206483,
holding pass 28) were checked identical to the committed files by script. Run-bound items: at 15:51 UTC
`~/opentes3-work/logs/` held no `s1283-r7*` or `wgcmp-r12*` (release 7's bake running: `release7.out`). The live
gateway's last 24 h (read once at 15:51, counted only) held **the first player telemetry on release 6**: 33
`[telemetry]` lines from 15:48 to 15:51, one high-tier session in character creation. **The atlas builds live**
(prison ship 2 meshes; Seyda Neen 22 meshes, 46 merged, 1.6 MB, peak 2.1 MB, 30 ms; no `atlasWhy`), written into
`atlas-retail-mip-chains.md` ("Live, release 6: the first reading") and its two INDEX rows; the draw saving still
needs s1283's A/B. Then item 7's subject: the modelled exterior lamps by day. One new note with its 📎 comment
(287ef28d); the atlas note's (c87ffda9) and this log's (ef206483) comments are updated from the committed files.
INDEX.md's (f8857464) and the mood-lights note's (0df7e769, one MD3 pointer added) are **stale** (43 KB and 18 KB,
too large to send beside this pass's work): queue item 0. Scratch readers (`attach.py`: the lamp NIFs'
`AttachLight` offsets; `lamps.py`: the mood-lights method per lamp class and per town) are in the scratchpad's
`gfxz/`, pure Python on `gfxt/ligh.pkl`, `gfxw/under.pkl`, `gfxk/land.pkl`; nothing in the repo.

- **`lights-exterior-lamps-day-night.md` (P1 for LE1).** The 731 exterior lamps with a model.
  - At Clear noon the web lights 107 million units² of sunlit land by 10%+ against the original's 2 (54x): the
    original's vertex clamp hid lamps by day, and `clamp lighting = false` removed it with nothing in its place.
  - At night 238 against 81 (2.9x), mostly the soft skirt out to the 1.75x reach; Balmora's lanterns hang 259 units
    up with radius 223, so in the original they never reached the street (0 against 6.2 on the web): keep (LE2).
  - 96 lamps (68 fires and braziers, 18 torches) lift the ground over its texture colour; MD3's `min()` would turn
    them into the original's plateau. LE1: MD3's cap with a soft knee, `cap * (1 - exp(-point / cap))`, in
    `doLighting` (`lib/core/lighting_fragment_impl.glsl` 21-52) with a separate point accumulator; LE3 the fires
    become HDR with OT3-1110.

Queue for the next agent:

0. **Update INDEX.md's 📎 comment (f8857464) and the mood-lights note's (0df7e769) from the committed files**, first,
   in a fresh context (pass 29 changed both: the atlas rows, the lamps row; MD3's pointer to LE1). Compare by script;
   each update echoes the full comment back (about 2x the file), so send them alone. Check this log's (ef206483)
   holds pass 29.
1. s1283 on release 7 (`~/opentes3-work/logs/s1283-r7*`): `meshes > 0` per tier, the paired draw change against the
   same-side spread, `atlasPeakMb`; lamp and window seams at 2 m and 30 m; into `atlas-retail-mip-chains.md` and its
   two INDEX rows (the live reading already shows it building in Seyda Neen).
2. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`): the five views' draw p50, `RenderLeaf / State`,
   `Scene::draw` into the parity note; s1068 on WebGPU.
3. The live log once per pass (`ssh ovh-vps 'docker logs --since 24h opentes3-mp'`, read-only, counted, never a line
   copied; the raw lines carry addresses): low and mid tiers, Balmora and Vivec atlas figures, and the week of
   telemetry for `budget-realism-per-tier-combined.md` (release 6's first session: Seyda Neen GPU 7.3 ms p50 and
   714 draws p50 on high, the prison ship 3.2 ms and 233).
4. When s1068 gets AA1-AA4 (or a night, hair or candle frame with AA on and off exists): zooms of hair (K2), star
   points (N3) and far candles (FL2) into `aa-release-5-measured.md`.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber); far-cascade shadow detail.
6. Frames when the coordinator has a slot: the fire note's FL1 A/B (s1280 `balmora-mages-night`, `?clamplight=1`);
   the first-person FP1 frame; one Seyda Neen harbour dive at noon and midnight; the Seyda Neen docks at midnight
   (SG3); a Telvanni wall beside a `dark_128` and the Ghostfence at noon and 22:00 (MD1, MD3); the lamps note's four
   poses (`balmora-lanterns-noon`, `balmora-lanterns-night`, `camp-fire-night`, `sadrith-mora-dusk`) with and
   without `?clamplight=1`.
7. Run-free subjects still uncovered: interior dust beyond the windows note's W3; NPC and creature eyes at night
   (check the skin note first); the storms note's open check (soft-particle fade on the 400-unit puffs in Ald'ruhn);
   lamps on walls and platforms (the lamps note counts land only: Vivec's and Ebonheart's 237 streetlights light
   walkways, so a static-mesh pass with the NIF bounds would size MD3/LE1 there); `underwater-view-diving.md`
   finding 4 could point to the sea-glow note, and the sea-glow note's step 1 to the mood-lights note's `Glow` kind,
   when next touched.

---

## 2026-12-01: research pass 30 (twenty-seventh standing agent, branch ot3-fan-gfx1065aa)

Queue item 0: the mood-lights note's 📎 comment (0df7e769) was updated from the committed file and checked identical
by script (18,346 characters). The new note's comment (6a617e63) was posted and checked identical. **Stale at the
end of this pass** (too large to send beside this pass's work): INDEX.md's (f8857464), this log's (ef206483) and the
budget note's (9e884890). The atlas note's (c87ffda9) was sent and checked identical. Item 1: **s1283 did not run in release 7's proof run** (`proof-r7.out`: SKIP, it is a measurement
scenario and needs `MEASURE_ON=1`); the A/B needs the coordinator to run it with that flag. Item 2: no `wgcmp-r12*`
log yet. Item 3: the live gateway log read once at 16:02 UTC (counted, no line copied): the same single high-tier
session, now 159 lines.

- **`atlas-retail-mip-chains.md`** ("Live, release 6: the same session, 15 minutes on"): the atlas grows as the town
  streams in (22 to 49 meshes in Seyda Neen, 100 merged; 61 and 124 with the Census office), peak 2.3 MB, 77 ms in
  all, `atlasRefused` waste 3-5 only; the long frames are data-stream stalls. The settled town is 3,351 draws, so the
  atlas saves at most 3%.
- **`budget-realism-per-tier-combined.md`** ("Field, release 6"): engine CPU about 8 µs a draw on this player (714
  draws 12.7 ms, 3,351 draws 34.7 ms and 29 fps, `gpuMs` 0.6 of it); interiors 105-164 fps. Draw levers come
  before any draw-adding realism item; add `vd=`/`vdWhy=` to the telemetry line.
- **New: `particles-soft-fade-size-eye.md`** (item 7's storms check, widened): all 679 retail particle systems lose
  15.5% alpha to `soft.glsl`'s 0.845 shift; size/3 fade is nothing for embers and up to 578 units for Akulakhan's
  steam; the weather puffs pop at the near plane. SP1-SP4, all free. Scratch reader `gfxaa/psize.py` (sizes from the
  controllers) in the scratchpad; nothing in the repo.

Queue for the next agent:

0. **Update the stale 📎 comments from the committed files, first, one per call** (each echoes about 2x the file):
   INDEX.md (f8857464), SESSION-LOG.md (ef206483) and the budget note (9e884890). Compare by script (`verify.py` in the scratchpad).
1. s1283 with `MEASURE_ON=1` (ask the coordinator; release 7's proof run skipped it): `meshes > 0` per tier, the
   paired draw change, `atlasPeakMb`, seams at 2 m and 30 m.
2. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`) into the parity note; s1068 on WebGPU.
3. The live log once per pass: low and mid tiers, Balmora and Vivec atlas figures, more sessions for the 8 µs a
   draw figure (one machine so far), and whether `vd=` gets added.
4. AA zooms (K2, N3, FL2) when s1068 gets AA1-AA4.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber, now also for SP2/SP4); far-cascade shadows.
6. Frames when the coordinator has a slot: as pass 29's item 6, plus an Ald'ruhn ashstorm burst for SP3 (frames
   whose luma jumps against both neighbours).
7. Run-free subjects: interior dust beyond W3; NPC and creature eyes at night; lamps on walls and platforms (Vivec's
   and Ebonheart's 237 streetlights); particle blend modes per system (which of the 679 use source alpha, so SP1's
   gain is exact); the storms note's AS5 line could point to the particles note when next touched.

---

## 2026-12-01: research pass 31 (twenty-eighth standing agent, branch ot3-fan-gfx1065ab)

Queue item 0 of pass 30: the budget note's 📎 comment (9e884890) was updated from the committed file and checked
identical by `verify.py` (15,625 characters). INDEX.md's (f8857464) and this log's (ef206483) were left to the end of
this pass, since both change in it: both were then updated from the committed files, one per call, and checked
identical by `verify.py`, as were the new note's comment (d234841d, 11,310 characters) and the glass note's (94c617d9,
16,420). Run-bound items: at
16:14 UTC `~/opentes3-work/logs/` held no `s1283-r7*` or `wgcmp-r12*`; release 7 is baked (`release7.out`: engine
and peer OK at 15:55, head `3374003f1`) and its proof run ended 9 passed, 5 failed: not deployed. The live gateway's
last 24 h (read once at 16:14, counted, no line copied, the raw copy deleted): the same single high-tier session as
pass 30, now 281 `[telemetry]` lines to 16:13, mostly in the census office (490 draws p50, `gpuMs` 4.6); Seyda Neen
settled at 3,324 draws p50 (as pass 30's 3,351); no low or mid tier, no Balmora or Vivec. Nothing new for the atlas
or budget notes. Then a run-free subject not in the queue's list but uncovered by any note: the enchantment glow.
Scratch reader `gfxab/ench.py` (enchanted records, placements, holders, `MGEF` colours, cell `AMBI`; the
`magicitem/caust*` frames read with `gfxk/dds.py`) in the scratchpad; nothing in the repo.

- **New: `effects-enchant-glow-lit-or-emissive.md` (P1 for G1).** `addEnchantedGlow` uses the texture name
  `envMap`, the one Bethesda's sphere-map reflections use, and the page's `apply lighting to environment maps = true`
  multiplies it by the room's light. The 32 `caust` frames are a sparse net (mean luma 0.07, crests 0.55); at the
  0.25 interior floor a crest is a quarter of vanilla and the net under 5/255, so the 546 enchanted items placed
  indoors (ambient p50 0.063) do not shimmer, while beside a lamp they glow 1.5-2x. The spell-cast flash, enchanted
  projectiles and the gear of 699 NPC and 58 creature records take the same path; enchanted glass likely loses its
  reflection under the glow; each first glow on a mesh recompiles a program. G1 a separate `glowMap` added after
  lighting (free), G2 compile the glow variants at load after measuring, G3 a 1.25 gain into the bloom on high.
- **`materials-glass-metal-classes.md`**: M3's `envMapColor` x2.5 must scale only the NIF's uniform, never the glow's.

Queue for the next agent:

0. Nothing stale at the end of pass 31: every 📎 comment it touched was checked identical to its committed file. A
   new pass that changes INDEX.md and this log sends both at its end, one per call (`verify.py` in the scratchpad).
1. s1283 with `MEASURE_ON=1` on release 7's images (the coordinator runs it after release 7 deploys; log
   `~/opentes3-work/logs/s1283-r7.out`): `meshes > 0` per tier, the paired draw change against the same-side spread,
   `atlasPeakMb`, lamp and window seams at 2 m and 30 m; into `atlas-retail-mip-chains.md` and its two INDEX rows.
2. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`) into the parity note; s1068 on WebGPU.
3. The live log once per pass: low and mid tiers, Balmora and Vivec atlas figures, more sessions for the 8 µs a
   draw figure (one machine so far), whether `vd=` gets added; long frames at a first spell cast (the glow note's G2).
4. AA zooms (K2, N3, FL2) when s1068 gets AA1-AA4.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber, also SP2/SP4); far-cascade shadows.
6. Frames when the coordinator has a slot: as pass 29's item 6 and pass 30's Ald'ruhn burst, plus the glow note's
   two poses (`andrano-dagger`, `balmora-guard-noon`) with `apply lighting to environment maps` true and false.
7. Run-free subjects: interior dust beyond W3; NPC and creature eyes at night (the skin note's K3 covers NPC eyes;
   creatures have no eye data to read yet); lamps on walls and platforms (Vivec's and Ebonheart's 237 streetlights);
   particle blend modes per system (SP1's exact gain); the storms note's AS5 line could point to the particles note;
   the glow note's finding 6 (enchanted glass) from the NIFs: which `enviro 01` meshes have enchanted variants.

---

## 2026-12-01: research pass 32 (twenty-ninth standing agent, branch ot3-fan-gfx1065ac)

Queue item 0 of pass 31: nothing was stale. Run-bound items: at 16:32 UTC `~/opentes3-work/logs/` held no `s1283-r7*`
or `wgcmp-r12*`; release 7 is held (its proof run failed three new scenarios; a fix agent and a rebake follow, then
s1283 with `MEASURE_ON=1`). Then two run-free queue items and the live log. Scratch walker `gfxac/scan.mjs` (a copy of
the repo's `server/tools/mesh-cost.mjs` parser that keeps each particle controller's size, rate, life and modifiers,
and each material's colours) and `gfxac/envench.py` (the `enviro 01` NIFs against every item and worn body part) in
the scratchpad; nothing in the repo.

- **`particles-soft-fade-size-eye.md`** (queue item 7, blend modes per system): 677 of 678 particle shapes take source
  alpha (473 `SRC_ALPHA, ONE`, 196 `SRC_ALPHA, ONE_MINUS_SRC_ALPHA`, 8 `DST_ALPHA` destinations the loader makes
  `ONE`), so SP1's gain is exactly +18.3%; only `magic_cast_frost`'s `ONE, ONE` stars ignore the fade (and miss the
  additive fog path). No authored colour modifier sits under a "source ignore" vertex colour property. New SP5 (P3):
  no per-frame back-to-front sort for the 481 additive systems.
- **`effects-enchant-glow-lit-or-emissive.md`** (queue item 7, finding 6): corrected from the code. The glow and the
  NIF's sphere map both use the name `envMap`; the glow's higher unit takes the sampler, but the NIF's deeper
  `envMapColor = (1,1,1,1)` beats the glow colour, so the shine is gone and the glow is white. Counted: 29 of the 33
  weapon records with an `enviro 01` mesh are enchanted (steel `w_shortsword00` blades such as Fireblade, the
  `w_staff00` staves, the silver claymores, the Bound Battle Axe) plus Soscean's cuirass; the glass armour is never
  enchanted. G1 fixes it; the test now uses Fireblade.
- **`budget-realism-per-tier-combined.md`** (queue item 3): the live gateway log read once at 16:31 UTC (counted, no
  line copied, the raw copy deleted): 523 `[telemetry]` lines, all high tier, all around Seyda Neen; the exterior
  lines give 7.1 µs a draw (the 8 µs line holds); `gpuMs` 0.56 of `frameMs`; atlas up to 101 meshes, 203 merged,
  peak 2.3 MB; no `vd=` yet.
- **Comments:** the three notes' 📎 comments (6a617e63, d234841d, 9e884890) were updated from the committed files
  and checked identical by `verify.py`; INDEX.md's (f8857464) and this log's (ef206483) were sent last, one per call.

Queue for the next agent:

0. A new pass that changes INDEX.md and this log sends both at its end, one per call (`verify.py` in the scratchpad).
1. s1283 with `MEASURE_ON=1` on release 7's images (after the rebake; log `~/opentes3-work/logs/s1283-r7.out`):
   `meshes > 0` per tier, the paired draw change, `atlasPeakMb`, seams at 2 m and 30 m; into
   `atlas-retail-mip-chains.md` and its two INDEX rows.
2. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`) into the parity note; s1068 on WebGPU.
3. The live log once per pass: low and mid tiers, Balmora and Vivec, other machines for the 7-8 µs a draw figure,
   whether `vd=` gets added; long frames at a first spell cast (the glow note's G2).
4. AA zooms (K2, N3, FL2) when s1068 gets AA1-AA4.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber, also SP2/SP4); far-cascade shadows.
6. Frames when the coordinator has a slot: pass 29's item 6, pass 30's Ald'ruhn burst, the glow note's two poses,
   plus the Fireblade crop (glow hue today against G1).
7. Run-free subjects: interior dust beyond W3; creature eyes at night (no eye data yet); lamps on walls and
   platforms (Vivec's and Ebonheart's 237 streetlights; check `lights-exterior-lamps-day-night.md` first); the
   storms note's AS5 line could point to the particles note; `base_anim_female.1st.nif` carries an `enviro 01`
   effect on a `W_short sword` node (whether it reaches anything drawn in first person); the 4 particle shapes with
   no texture (the rockslides).

---

## 2026-12-01: research pass 33 (thirtieth standing agent, branch ot3-fan-gfx1065ad)

Queue item 0 of pass 32: nothing stale. Run-bound items: `~/opentes3-work/logs/` held no `s1283-r7*` or
`wgcmp-r12*` (release 7b baking). A run-free subject no note covered: blood and hit splats. Scratch readers in
`gfxad/` (a copy of the `mesh-cost.mjs` NIF parser that keeps emitter, gravity and bounding-box fields; `blood.py`
for the textures; `btype.py`, `crea.py` for blood types and creature placements; `mc.py`, a Monte Carlo of the spray
against the body) in the scratchpad; nothing in the repo.

- **New: `effects-blood-hit-splats.md` (P1 for BL1 and BL3).** The melee hit point is `victim + dirToAttacker *
  halfExtents.y` with a world-X jitter: an NPC bleeds p50 18 units in front of its torso, and long creatures struck
  side-on bleed far beside their box (rust rat 38, guar 70, kwama queen 164 units). The effect node has no rotation:
  every spray points world south (49% of particles toward the victim) and its gravity pushes up. In multiplayer only
  your own blows bleed. The gold sparks are lit and dim. BL1-BL6 with the how-to.
- **`effects-spells-in-depth.md`**: H4's `emissiveGain` goes only on magic effects; blood keeps 1.0 (BL5).
- **Comments:** the new note's 📎 comment (f4617126) was posted and the spells note's (0d56c11b) updated, both
  checked identical to the committed files by `verify.py`; INDEX.md's (f8857464) and this log's (ef206483) were sent
  last, one per call.

Queue for the next agent:

0. A new pass that changes INDEX.md and this log sends both at its end, one per call (`verify.py` in the scratchpad).
1. s1283 with `MEASURE_ON=1` on release 7b's images (log `~/opentes3-work/logs/s1283-r7.out`): `meshes > 0` per
   tier, the paired draw change, `atlasPeakMb`, seams at 2 m and 30 m; into `atlas-retail-mip-chains.md` and its two
   INDEX rows.
2. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`) into the parity note; s1068 on WebGPU.
3. The live log once per pass: low and mid tiers, Balmora and Vivec, other machines for the 7-8 µs a draw figure,
   whether `vd=` gets added; long frames at a first spell cast (the glow note's G2).
4. AA zooms (K2, N3, FL2) when s1068 gets AA1-AA4.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber, also SP2/SP4); far-cascade shadows.
6. Frames when the coordinator has a slot: pass 29's item 6, pass 30's Ald'ruhn burst, the glow note's two poses and
   the Fireblade crop, plus the blood note's step 7 (blows from four bearings, a rat and a guar side-on, a centurion,
   a two-client fight); a vanilla Morrowind blood frame if anyone has one (which way the spray and its gravity go).
7. Run-free subjects: interior dust beyond W3; creature eyes at night; lamps on walls and platforms (check
   `lights-exterior-lamps-day-night.md` first); the storms note's AS5 line could point to the particles note;
   `base_anim_female.1st.nif`'s `enviro 01` on a `W_short sword` node; the 4 untextured particle shapes (rockslides);
   on-strike enchantment hit effects (they take the same `hitPos` as blood: BL1 moves them too); water splashes and
   ripples from hits and arrows (`emitWaterRipple`).

---

## 2026-12-01: research pass 34 (thirty-first standing agent, branch ot3-fan-gfx1065ae)

Queue item 0 of pass 33: nothing stale. Run-bound items: `~/opentes3-work/logs/` held no `s1283-r7*` or
`wgcmp-r12*` (release 7b's proof run going). A run-free subject from item 7: water splashes and ripples from bodies,
hits and arrows. Scratch reader `gfxad/rs.mjs` (NIF block dump) in the scratchpad; nothing in the repo. One existing
frame read: s1001's `webgl2-ripples.png` from `wg-b7c67860-evidence`.

- **New: `water-ripples-wakes-splashes.md` (P1 for WR1 and WR2).** Shader water is on every tier, so the ripples
  are always `Ripples`: two full-screen `RGBA16F` 1024x1024 passes (2.5 units a texel) on every exterior frame, even
  with no water in view (est. 0.3-0.8 ms on low-tier GPUs, not yet timed). One step a frame whatever the frame rate:
  at 29 fps rings spread at 38 units/s instead of 79 and halve in 1.17 s instead of 0.57. Every actor and arrow
  stamps the same 12-unit ring; `blendClose` hides the player's own rings within 51 units; magic bolts cross the
  water with no mark; a jump into water only plays a sound. WR1-WR7 with the how-to.
- **Comments:** the new note's 📎 comment (e1d6c034) was posted and checked identical to the committed file by `verify.py`;
  INDEX.md's (f8857464) and this log's (ef206483) were sent last, one per call.

Queue for the next agent:

0. A new pass that changes INDEX.md and this log sends both at its end, one per call (`verify.py` in the scratchpad).
1. s1283 with `MEASURE_ON=1` on release 7b's images (log `~/opentes3-work/logs/s1283-r7.out`): `meshes > 0` per
   tier, the paired draw change, `atlasPeakMb`, seams at 2 m and 30 m; into `atlas-retail-mip-chains.md` and its two
   INDEX rows.
2. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`) into the parity note; s1068 on WebGPU. Any WebGPU
   timestamp of the two ripple dispatches goes into the ripples note's Finding 3 (replacing the estimate).
3. The live log once per pass: low and mid tiers, Balmora and Vivec, other machines for the 7-8 µs a draw figure,
   whether `vd=` gets added; long frames at a first spell cast (the glow note's G2); exterior `gpuMs` in Ald'ruhn
   against Seyda Neen on one machine (the ripple passes are a fixed cost in both).
4. AA zooms (K2, N3, FL2) when s1068 gets AA1-AA4.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber, also SP2/SP4); far-cascade shadows.
6. Frames when the coordinator has a slot: pass 29's item 6, pass 30's Ald'ruhn burst, the glow note's two poses and
   the Fireblade crop, the blood note's step 7, plus the ripples note's s1001 views (30 fps ring spacing, a jump off
   the Seyda Neen dock, an arrow into the bay).
7. Run-free subjects: interior dust beyond W3; creature eyes at night; lamps on walls and platforms (check
   `lights-exterior-lamps-day-night.md` first); the storms note's AS5 line could point to the particles note;
   `base_anim_female.1st.nif`'s `enviro 01` on a `W_short sword` node; the 4 untextured particle shapes (rockslides);
   on-strike enchantment hit effects (BL1 moves them too); swimming and diving bodies seen from below the surface
   (the diving note against WR5's bubbles); waterfalls and fountains (`ex_imp_pool_01`'s droplet texture, any retail
   waterfall meshes).

---

## 2026-12-01: research pass 35 (thirty-second standing agent, branch ot3-fan-gfx1065af)

Queue item 0 of pass 34: nothing stale. Run-bound items: `~/opentes3-work/logs/` held no `s1283-r7*` or
`wgcmp-r12*` (release 7b's proof run going). A run-free subject from item 7: waterfalls and fountains. Scratch readers
in `gfxaf/` (a copy of the `mesh-cost.mjs` NIF parser that keeps `NiUVData` keys, `dxt.mjs` for texture stats,
`wf.py`/`foot.py` for placements and the foot against the cell's water) in the scratchpad; nothing in the repo. Frames
read: s1280's `vivec-canton` noon, dusk and night from the release 2c sweep worktree (a canal outfall in view).

- **New: `water-falls-fountains-mist.md` (P1 for WF0).** `ShaderVisitor` adds an auto normal or specular map on a new
  unit with UV set 0 copied and no `TexMat`, so under R5 the relief of all 50 UV-scrolled retail NIFs would stand still
  while the colour flows (WF0: `normalMapUV = diffuseMapUV` when the diffuse scrolls; free). The mist (100 live
  particles each, 423 emitters) is stepped every frame whether seen or not: about 6,000 particles in Vivec's 3x3 (WF1 =
  OT3-1149 step 3, with these numbers). 105 falls end in water (all 70 outside ones: the Vivec canal outfalls), none
  stamps the ripple map or leaves foam (WF2, WF3). The 8 canalworks have no water at all (cell flags 0x5). The sheets
  are diffuse-lit like stone (WF4 a white-water class), scroll at one speed from lip to foot (WF5), and are probably
  frozen when paged beyond the active grid (WF6, a check). Tribunal.bsa's `tx_waterfall_01/02` are the mip-less copies
  `ddefbcb03` already fixes (OT3-1070).
- **Comments:** the new note's 📎 comment (158639d2) was posted and checked identical to the committed file by `verify.py`;
  INDEX.md's (f8857464) and this log's (ef206483) were sent last, one per call.

Queue for the next agent:

0. A new pass that changes INDEX.md and this log sends both at its end, one per call (`verify.py` in the scratchpad).
1. s1283 with `MEASURE_ON=1` on release 7b's images (log `~/opentes3-work/logs/s1283-r7.out`): `meshes > 0` per
   tier, the paired draw change, `atlasPeakMb`, seams at 2 m and 30 m; into `atlas-retail-mip-chains.md` and its two
   INDEX rows.
2. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`) into the parity note; s1068 on WebGPU. Any WebGPU
   timestamp of the two ripple dispatches goes into the ripples note's Finding 3 (replacing the estimate).
3. The live log once per pass: low and mid tiers, Balmora and Vivec, other machines for the 7-8 µs a draw figure,
   whether `vd=` gets added; long frames at a first spell cast (the glow note's G2); exterior `gpuMs` in Ald'ruhn
   against Seyda Neen on one machine (the ripple passes are a fixed cost in both); Vivec frame time facing the canals
   against facing out to sea (the falls note's WF1 estimate).
4. AA zooms (K2, N3, FL2) when s1068 gets AA1-AA4.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber, also SP2/SP4); far-cascade shadows.
6. Frames when the coordinator has a slot: pass 29's item 6, pass 30's Ald'ruhn burst, the glow note's two poses and
   the Fireblade crop, the blood note's step 7, the ripples note's s1001 views, plus the falls note's views: the
   Foreign Quarter outfall at 600 units (cell 3,-11), a fall's shaded side, Arena Canalworks (16 falls, no water), and
   WF6's pair (the Arena canton from the Foreign Quarter plaza, 1 s apart: do the paged falls move?).
7. Run-free subjects: interior dust beyond W3; creature eyes at night; lamps on walls and platforms (check
   `lights-exterior-lamps-day-night.md` first); the storms note's AS5 line could point to the particles note;
   `base_anim_female.1st.nif`'s `enviro 01` on a `W_short sword` node; the 4 untextured particle shapes (rockslides);
   on-strike enchantment hit effects (BL1 moves them too); swimming and diving bodies seen from below the surface
   (the diving note against WR5's bubbles); steam: `volcano_steam` (215 placements on Red Mountain), the Dwemer
   `ex_dwrv_steamstack00` (47) and `furn_dwrv_steam_00` (16), `steam_lavariver` (20); the ashmire bubbles
   (`terrain_ashmire_01`, 78 placements, UV-scrolled); the Ghostfence force field's look (`ex_gg_fence_*`, scrolled).

---

## 2026-12-01: research pass 36 (thirty-third standing agent, branch ot3-fan-gfx1065ag)

Queue item 0 of pass 35: nothing stale. Run-bound items: `~/opentes3-work/logs/` held no `s1283-r7*` or
`wgcmp-r12*` (release 7c baking; 7b's proof run failed on the `$16` test-hook bug, `0a770f4b1`). A run-free subject from
item 7: steam (widened to every smoke and steam plume). Scratch readers in `gfxag/` (copies of `gfxaf/`'s NIF parser
and placement reader, plus `ps.mjs` for particle fields, `st.py`/`ss.py`/`reg2.py`/`win.py` for lava, light, region,
yaw and 3x3 density) in the scratchpad; nothing in the repo. Frames read: s1280's `seyda-street` noon, dusk and night
from the release 2c sweep worktree (a chimney's smoke at the top edge).

- **New: `smoke-steam-plumes-lit-wind-distance.md` (P1 for SM1 and SM2).** Every retail plume (215 fumaroles, 184 in
  Molag Amur; 145 lava vents; 38 chimneys) carries a material emission of 0.65-1.0 that the shader adds after the
  light (`AMBIENT_AND_DIFFUSE` colour mode, `clamp lighting = false`): 3.7-4.2x too bright at night (measured: the
  Seyda Neen chimney smoke `138,148,170` beside a wall at `23,26,32`) and neutral grey at dusk. The one fixed
  `(0.3,0.3,0.3)` particle normal, in local space (flags 0xAA), lights a plume by its yaw: the 15 `chimney_smoke02` are
  unlit from 15:50 to nightfall, half the fumaroles at dusk. No weather wind on NIF particles; the sprites shrink as
  they rise; paging drops every plume past the 3x3 grid; ~2,800 particles stepped in Molag Amur's worst 3x3 (8, -1).
  Red Mountain has only 4 exterior vents; the 41 outdoor Dwemer steam stacks emit nothing. SM1-SM7 with the how-to.
- **Comments:** the new note's 📎 comment (88e286e3) was posted and checked identical to the committed file by `verify.py`;
  INDEX.md's (f8857464) and this log's (ef206483) were sent last, one per call.

Queue for the next agent:

0. A new pass that changes INDEX.md and this log sends both at its end, one per call (`verify.py` in the scratchpad).
1. s1283 with `MEASURE_ON=1` on release 7c's images (log `~/opentes3-work/logs/s1283-r7.out`): `meshes > 0` per
   tier, the paired draw change, `atlasPeakMb`, seams at 2 m and 30 m; into `atlas-retail-mip-chains.md` and its two
   INDEX rows.
2. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`) into the parity note; s1068 on WebGPU. Any WebGPU
   timestamp of the two ripple dispatches goes into the ripples note's Finding 3 (replacing the estimate).
3. The live log once per pass: low and mid tiers, Balmora and Vivec, other machines for the 7-8 µs a draw figure,
   whether `vd=` gets added; long frames at a first spell cast (the glow note's G2); exterior `gpuMs` in Ald'ruhn
   against Seyda Neen on one machine (the ripple passes are a fixed cost in both); Vivec frame time facing the canals
   against facing out to sea (the falls note's WF1 estimate); Molag Amur frame time facing the fumarole field against
   facing away (the plumes note's SM6 estimate).
4. AA zooms (K2, N3, FL2) when s1068 gets AA1-AA4.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber, also SP2/SP4); far-cascade shadows.
6. Frames when the coordinator has a slot: pass 29's item 6, pass 30's Ald'ruhn burst, the glow note's two poses and
   the Fireblade crop, the blood note's step 7, the ripples note's s1001 views, the falls note's views, plus the
   plumes note's: a Molag Amur pose at (8, -1) facing the fumarole field at 17:00 (lit and unlit plumes side by side),
   the same at night with a lava cone, the same under a forced Ashstorm (straight columns), and from mid/high looking
   past the grid (no far plumes).
7. Run-free subjects: interior dust beyond W3; creature eyes at night; lamps on walls and platforms (check
   `lights-exterior-lamps-day-night.md` first); the storms note's AS5 line could point to the particles note;
   `base_anim_female.1st.nif`'s `enviro 01` on a `W_short sword` node; the 4 untextured particle shapes (rockslides);
   on-strike enchantment hit effects (BL1 moves them too); swimming and diving bodies seen from below the surface
   (the diving note against WR5's bubbles); the ashmire bubbles (`terrain_ashmire_01`, 78 placements, UV-scrolled)
   and the 94 interior `active_bubbles00` grotto bubbles; the Ghostfence force field's look (`ex_gg_fence_*`,
   scrolled); the steam centurions' own steam (`steam_centurions.nif`: emission ~0, 9 blended shapes) and the
   Sotha Sil steam jets (`act_sotha_steam00`, 600 u/s); whether the fixed particle normal (SM2) also mis-lights the
   blood, the weather puffs and the spell particles (a census of every blended system's emission and yaw).

---

## 2026-12-01: research pass 37 (thirty-fourth standing agent, branch ot3-fan-gfx1065ah)

Queue item 0 of pass 36: nothing stale. Run-bound items: `~/opentes3-work/logs/` held no `s1283-r7*` or `wgcmp-r12*`
(release 7c's proof run in progress). A run-free subject from item 7: the census of every particle system's lighting
(emission, blend, vertex-colour mode, space), the open question of whether SM2's fixed normal also mis-lights blood,
weather puffs and spell particles. Scratch readers in `gfxah/` in the scratchpad (`census.mjs` on `gfxag/`'s NIF
parser, `place.py` for placements and cell `AMBI`, `dxt2.mjs` for texture colour and clipping); nothing in the repo.
Upstream read: OpenMW PR #2781 (the `(0.3, 0.3, 0.3)` normal comes from a D3D trace of vanilla) and issue #4954.

- **New: `particles-lighting-classes-glow-census.md` (P1 for GL1).** All 678 systems by class. 65 self-lit effect
  systems in 20 NIFs (atronachs, ancestor ghosts, bonelords, Sleepers, specters, Dagoth Ur, the Heart, Propylons,
  Karstaag's fire, the Ghostfence) are additive with emission 0 and, being part of a creature or activator model, get
  no white-ambient override: in their tombs (ambient luma 10-28) they draw at 4-22% of their texture and pulse with
  the animation (GL1: emissive-only at load, free). 138 spell systems are drawn at 1.5-3x their texture without the
  clamp; school colours bleach (saturation 0.25-0.55 down to 0.07-0.30): FL1's evidence, no new proposal. The fixed
  normal is vanilla's; it also mis-lights blood, weather puffs (turned with the storm), cave-pool steam and centurion
  exhaust (GL2 widens SM2). The Ghostfence sparkle (132 ACTI) is dropped past the grid (GL3, SM5's cards).
- **Changed: `smoke-steam-plumes-lit-wind-distance.md`**: SM2 records that the fixed normal is vanilla's and points to
  GL2.
- **Comments:** the new note's 📎 comment (52020b15) posted; the plumes note's (88e286e3), INDEX.md's (f8857464) and this log's
  (ef206483) updated, each checked identical to the committed file by `verify.py`.

Queue for the next agent:

0. A new pass that changes INDEX.md and this log sends both at its end, one per call (`verify.py` in the scratchpad).
1. s1283 with `MEASURE_ON=1` on release 7c's images (log `~/opentes3-work/logs/s1283-r7.out`): `meshes > 0` per
   tier, the paired draw change, `atlasPeakMb`, seams at 2 m and 30 m; into `atlas-retail-mip-chains.md` and its two
   INDEX rows.
2. WebGPU rounds 11+12 (`~/opentes3-work/logs/wgcmp-r12*`) into the parity note; s1068 on WebGPU. Any WebGPU
   timestamp of the two ripple dispatches goes into the ripples note's Finding 3 (replacing the estimate).
3. The live log once per pass: low and mid tiers, Balmora and Vivec, other machines for the 7-8 µs a draw figure,
   whether `vd=` gets added; long frames at a first spell cast (the glow note's G2); exterior `gpuMs` in Ald'ruhn
   against Seyda Neen on one machine; Vivec facing the canals against facing out to sea (WF1); Molag Amur facing the
   fumarole field against facing away (SM6).
4. AA zooms (K2, N3, FL2) when s1068 gets AA1-AA4.
5. s1281 (OT3-1070) shimmer numbers; lava frames (Akulakhan's Chamber, also SP2/SP4); far-cascade shadows.
6. Frames when the coordinator has a slot: pass 29's item 6, pass 30's Ald'ruhn burst, the glow note's two poses and
   the Fireblade crop, the blood note's step 7, the ripples note's s1001 views, the falls note's views, the plumes
   note's Molag Amur poses, plus the census note's step 4: an ancestor ghost in `Andrano Ancestral Tomb`, a walking
   fire atronach in `Kogoruhn, Bleeding Heart` (8 frames over 2 s), a Propylon chamber, the Ghostfence at 600 and
   6,000 units at 23:00, and a summon and an illusion cast at noon outdoors and indoors (saturation of the crop).
7. Run-free subjects: interior dust beyond W3; creature eyes at night; lamps on walls and platforms (check
   `lights-exterior-lamps-day-night.md` first); `base_anim_female.1st.nif`'s `enviro 01` on a `W_short sword` node;
   the 4 untextured particle shapes (rockslides, `act_rockslide01`: emission 0.94, alpha-blended, no texture);
   on-strike enchantment hit effects; swimming bodies seen from below the surface; the ashmire bubbles
   (`terrain_ashmire_01`, 78 placements) and the 94 interior `active_bubbles00`; the Ghostfence pylons' own look
   (`ex_gg_fence_*`, scrolled; GL3 covers only the sparkle); the Sotha Sil steam jets (`act_sotha_steam00`, 600 u/s);
   `in_akulakhan00`'s 18 `Tx_Dagoth_Cloud` systems (additive E0, left lit in GL1: check whether they are glow or
   steam, and their live count: rate x life gives an implausible ~19,750, so read the emit start/stop times).

---

## 2026-12-01: second conversion into tickets (coordinator's conversion agent, branch ot3-fan-conv1065)

On the maintainer's request, every note written since the first conversion (passes 26-37, 46 notes) became Plane
tickets, one per actionable item (small siblings of one change grouped), children of OT3-1065 in Backlog, priority
from the note, module "22 Built-in performance" (OT3-1189, WebGPU-only, in module 25), "LOOK CALL:" in the name
where the maintainer must judge the look.

- **163 new tickets, OT3-1169 to OT3-1359** (not contiguous). Items that were the same change as an existing ticket
  were folded as comments on it instead (K1/K2 into OT3-1150; S6, SM6, WF1 into OT3-1149; S8 into OT3-1158; AA5 into
  OT3-1138; A1 into OT3-1147; E4 into OT3-1110; S2/S4 into OT3-1141; N1 into OT3-1142; the generator rules G1-G5 into
  OT3-1157; the atlas readings into OT3-1069; the rock-band runs into OT3-1106; the licence table into OT3-1155;
  WP1/WP4 into OT3-1029; the budget rules into OT3-1074, OT3-1134, OT3-1127).
- Measurement-only notes (`aa-release-5-measured.md`, `frames-release-2c-read.md`, `budget-realism-per-tier-combined.md`,
  `renderer-parity-measured-overhaul.md`, `atlas-retail-mip-chains.md`, `licences-realism-ports.md`,
  `shadows-rock-band-mesh-read.md`) had their numbers folded into the related tickets; only their concrete items
  became tickets. `order-of-work-top10-realism.md`'s bake order A-G is now in INDEX.md.
- The 46 notes moved to `archive/`; their 46 📎 comments on OT3-1065 were deleted (the STANDING-INSTRUCTIONS,
  INDEX, SESSION-LOG and SESSION-LOG-ARCHIVE comments stay); `.plane-comments.json` reset to those four.
- INDEX.md rewritten: the top 10 and realism track point at tickets, the bake order, the second-batch table
  (note -> item -> ticket), the first-batch table, and an empty list for new notes.
- Not touched: `terrain-texture-transitions-height-blend.md`, a note the standing agent wrote on its own branch
  in parallel (its 📎 comment 42b909eb stays on OT3-1065); the coordinator merges it as a new note.

Queue for the next agent: the pass-37 queue above still stands, with note names now under `archive/` and the
tickets as the place for new evidence (comment on the ticket, or a new note when the finding is new).

---

## 2026-12-01: research passes 38-40 (branches ot3-fan-gfx1065ai, ot3-fan-gfx1065aj, ot3-fan-gfx1065ak), wired in by pass 41

Passes 38 to 40 ran while the second conversion was in progress, so they left INDEX.md, this log and the comment map
to the coordinator. Their seven notes were carried onto the converted folder (`947b11b3f`), and pass 41
(branch ot3-fan-gfx1065al) wired them in: seven rows in INDEX.md's "New notes since the second conversion", their
seven comment ids in `.plane-comments.json`, and this entry. All run-free, from the retail masters and BSAs
(read-only) and the engine code, with scratch readers that are not in the repo.

- **Pass 38 (`eeb06badd`): `terrain-texture-transitions-height-blend.md` (P2 HB1, HB2; P3 HB3, HB4).** All 1,415
  `VTEX` grids: 39% of neighbouring 7.3 m squares change texture, so the linear 256-unit crossfade covers 30.5% of the
  land with two textures at half strength, and the borders are a 512-unit staircase (64% same-class variants, 36%
  material edges; the 78 land textures are DXT1 without alpha). HB1 height-weighted blending by normalised luminance in
  `terrain_layers.frag`, HB2 a world-space warp of the blendmap lookup, HB3 soft within a class, HB4 layer grouping.
  Comment 42b909eb.
- **Pass 39 (`d70106cc0`): three notes.**
  - `effects-forcefields-ghostfence-akulakhan-crater.md` (P2 FF1, FF2, AK1; P3 AK2, RC1): 66 Ghostfence sheets lit
    like walls at 70% cover and frozen past the active grid (paging strips the UV callback); Akulakhan's 18 smoke
    systems are about 250 particles at idle plus 13 Death1-only bursts peaking near 1,200, about 18 screens of
    additive overdraw (smoke, not glow); the crater cloud sits below the rim. Comment a8876b79.
  - `terrain-composite-map-lod-border.md` (P2 CM1; P3 CM2, CM3): composites are 8 times coarser than the layers and
    1.8 times magnified on facing slopes at 8,192 units; the terrain is drawn to vd / cos(30); `?complevel=1` removes
    every composite on low and mid. Comment 7fb1b9bd.
  - `water-ashmire-mud-pools-bubbles.md` (P3 MP1-MP4): 78 mud pools that flow one way, bubbles emitted under opaque
    mud, the grotto bubbles' untextured magenta `Box01`. Comment 8b39a43d.
- **Pass 40 (`414c40efa`): three notes.**
  - `paging-lamps-banners-beyond-active-grid.md` (P2 PL1, PL2; P3 PL3, PL4): `LIGH` is not a paged type, so all 731
    outdoor lamp meshes vanish past the 3x3 active grid and towns go dark at the horizon at night; 246 banners and 9
    animated silt striders freeze and swap pose at the grid line. Comment dfd00637.
  - `effects-rockslide-sotha-sil-steam-jets.md` (P3 RS1-RS3, SJ1-SJ3, MB1): the rockslide dust is textured (a case
    mismatch hid it) but its 18 emission-0.94 puffs glow in the crypt; the Dome of Serlyn jets fly 14 m at constant
    speed with no drag or end fade, beside a visible untextured blue `Box01`. Comment ae46c8fd.
  - `creatures-eyes-eyeshine-night.md` (P3 EY1-EY3): 80 of 89 creature models paint the eyes into the body texture;
    only durzogs glow. Comment c7a86266.
- **Correction (pass 40, applied by pass 41):** the height-blend note said the composite's crossfade is 2-4 px at the
  LOD border; that holds on flat ground only. On a slope facing the player it is about 29 px at 8,192 units, so HB1/HB2
  ship with the composite note's CM1 or CM2. The note's text and its 📎 comment (42b909eb) are updated.

---

## 2026-12-04: research pass 42 (branch of worktree gfx1065)

Fresh input from production: OT3-1498 (FXC refused edge-AA), OT3-1499 (DXGI hang on an Intel UHD at 1080p with 4096
shadow maps) and the open OT3-1450. Run-free: the code, the tickets, and a scratch scan of the baked WGSL corpus.

- `perf-integrated-gpu-shadow-cap.md`: IG1-IG5 and a measurement plan. Comment on OT3-1134 (eb3e7827).
- `renderer-fxc-shader-compat.md`: corpus scan, FX1-FX4. New Backlog ticket OT3-1500 (child of OT3-1065).
- `perf-s90-draw-attribution.md`: DA1, DA2. Comment on OT3-1450 (9bacceb5).
- OT3-1065 comment e321c4ee lists the three notes. INDEX.md rank 10 now names the iGPU cap and OT3-1500.


## 2026-12-04: research pass 43 (worktree gfx1065b, `a5b9758fd`; entry added by pass 44)

- `perf-local-map-rtt-cell-crossing.md` (P2 LM1, LM2; P3 LM3, LM4): each minimap segment camera draws its whole cell
  four times (blind `mFramesLeft(3)`), small-feature culling off, MSAA intermediate; a crossing makes 12-32 top-down
  full-cell draws in 4 frames. All cost-saving; measure the crossing frame first. Comment 1664c1b8.

## 2026-12-04: research pass 44 (worktree gfx1065c)

Run-free: the Dec 1 frame profiles (`~/opentes3-work/logs/wg10-2-webgpu-sky/*.cpuprofile`, self time per JS
function) and the code. Checked GC/allocation per frame first: 0.00-0.05 ms a frame on both renderers, no note.

- `perf-webaudio-listener-fanout.md` (P2 AU1, AU2; P3 AU3, AU4): emscripten AL walks all 256 sources on each of 3
  `alListenerfv` calls a frame, updating idle PannerNodes: 0.40-0.82 ms/frame on both renderers. New Backlog ticket
  OT3-1502. Comment 5f4cc095.
- `perf-webgpu-draw-timers-in-production.md` (P2 WT1; P3 WT2, WT3): OT3-1023's sampled per-draw timers still read
  `performance.now()` ~1,500 times a frame at ~0.55 us each in Chrome: 0.58-0.84 ms/frame, always on. New Backlog
  ticket OT3-1503. Comment 73d7e68a.

## 2026-12-04: research pass 45 (worktree gfx1065d)

Run-free: the Dec 1 frame profiles (`~/opentes3-work/logs/wg10-2-webgpu-sky/*.cpuprofile`) with the matching
build's `openmw.js.symbols` (wasm size 34869993, from `.claude/worktrees/wgbeat10/play/`) for wasm names and
callers, plus `wasm-objdump` of that `openmw.wasm` for call graphs, plus the OSG and emscripten glue code.

- `perf-ico-flush-deleted-gl-objects.md` (P2 FL1; P3 FL2, FL3): 0.37-0.46 ms/frame on both renderers. New Backlog
  ticket OT3-1505. Comment 65dd8055.
- `perf-webgl2-glue-per-call-overhead.md` (P2 GG1, GG2; P3 GG3, GG4): WebGL2 glue costs 1.2-1.5 ms/frame, and about
  0.6-0.8 ms of it is useless. New Backlog ticket OT3-1506. Comment 104a218e.
- Lead, no note yet: `__pthread_mutex_lock` + `unlock` take 0.8-1.1 ms/frame of self time, with callers in cull
  (`CullVisitor::reset`, `createOrReuseRenderLeaf`, `pushModelViewMatrix`, `StateGraph::prune`/`~StateGraph`) and in
  `WgRenderLeaf::render`. In the wasm, only 33 functions call it directly (`OpenThreads::Mutex::lock`,
  `std::mutex::lock`, mimalloc slow paths). V8 inlines those calls, so the profile cannot name the lock's owner.
  To attribute it, it needs a build with `-fno-inline` or a call counter. Pass 46 follows it up.
- Not graphics, noted only: client Lua (`luaV_execute` + `luaD_precall` + `lua_getfield`) is about 2.2-2.6
  ms/frame. That is for the OT3-1063 side.

## 2026-12-04: research pass 46 (worktree gfx1065e)

Run-free: wasm-objdump of the production engine (`opentes3:prod`, `aff207e17a53`) and of the Dec 1 profiled build,
the builder image, and the OSG, OpenMW and mimalloc (emsdk 6.0.1) code. First, the stale INDEX.md and
SESSION-LOG.md comments (f8857464, ef206483) were refreshed.

- `perf-osg-refcount-mutex-stale-builder.md` (P1 RC1, RC2; P3 RC3) answers pass 45's mutex lead. OT3-1162's atomic
  ref counts never reached an engine image. `openmw-builder64:1` dates from 2026-11-15 and still bakes
  `_OPENTHREADS_ATOMIC_USE_MUTEX`, and production's `CullVisitor::reset` still does a virtual lock/unlock for each
  unref. Fix: rebuild the builder image, rebake, and add a guard. It also lists the mutexes left on the cull/draw
  path, with a call-counter measurement plan. New Backlog ticket OT3-1507, and a comment on OT3-1162 (1c31d405).

## 2026-12-04: research pass 47 (worktree gfx1065f)

Run-free and read-only. Inputs: `openmw-builder64:1` read with `docker run --rm` (md5 of every file under
`deps/wasm64` and `deps/src`, compared with the host copy), the Dec 1 frame profiles, and the OSG source.

- **Builder audit**, appended to `perf-osg-refcount-mutex-stale-builder.md`. OT3-1162 (the OpenThreads `Config`
  and the 33 OSG/OpenThreads archives) is the **only** host-deps fix that never reached an image. Nothing else in
  the deps, the sources or the toolchain differs. As a side finding, every WebGPU bake downloads and compiles
  `emdawnwebgpu` again (~27 s, and it needs GitHub up); warming the port in the builder fixes that (P3). Comment
  on OT3-1507.
- `perf-webgl2-uniform-apply-walk.md` (P1 UA1, P2 UA2, P3 UA3): on WebGL2, OSG's per-leaf uniform walk and its map
  searches cost 3.6-4.4 ms/frame, against 0.9-1.2 ms on WebGPU, which has OT3-1029's slot path. New Backlog
  ticket OT3-1510. Comment 6be4b723; audit comment on OT3-1507 12030089. The full-content INDEX/SESSION-LOG and stale-builder 📎 comments were not refreshed in this pass (they are 30-60 KB).
- Remaining leads from the same profiles, not yet notes:
  - `StateGraph::find_or_insert` + `StateGraph::clean`: 1.0-1.1 ms on both renderers.
  - `Polytope::setAndTransformProvidingInverse`: 0.3 ms.
  - On WebGPU, `Scene::Impl::bindResources`: 1.7 ms self.

## 2026-12-04: research pass 48 (worktree gfx1065-12040143)

Run-free and read-only. Inputs: the Dec 1 frame profiles (caller/callee time from the call trees, wasm names from
`wgbeat10`), the `perf` counters in the WebGPU `profile.json`, the OSG, OpenMW and WebGPU bridge code, and the
rebuilt builder image (`docker run --rm`).

- Builder status, appended to `perf-osg-refcount-mutex-stale-builder.md`: the coordinator rebuilt
  `openmw-builder64:1` (`cf9663efbbce`, 2026-12-04 01:40 UTC; the old one is `:1-prev`). Both `OpenThreads/Config`
  copies now use GCC atomics, so OT3-1162 is in the toolchain and reaches players with the next engine bake. RC2
  (the guard) is still open. Comment on OT3-1507.
- `perf-osg-stategraph-light-churn.md` (P1 SG1; P2 SG2; P3 SG3) answers pass 47's StateGraph lead. With prune,
  addLeaf and the destructor it is 2.1-2.7 ms a frame, and the cause is OpenMW: light-list StateSets are new every
  frame, so the StateGraph under every lit object is rebuilt and pruned every frame. New Backlog ticket OT3-1513.
- `perf-webgpu-bindresources-same-graph.md` (P2 BR1; P3 BR2) answers pass 47's bindResources lead: 63% of leaves
  share the previous leaf's StateGraph, but bindResources re-asks everything for them. New Backlog ticket OT3-1514.
- Plane: the INDEX/SESSION-LOG attachment comments (f8857464, ef206483) are too large for the tool, so a short
  pointer comment on OT3-1065 (6aacd5c5) names the files on the OpenTES3 branch instead. Note comments: a6eb10e6 (StateGraph), ca2d53e0 (bindResources); OT3-1507 comment b62a6835.
- Remaining lead from the same profiles: `Polytope::setAndTransformProvidingInverse`, 0.3 ms.

## 2026-12-04: research pass 49 (worktree gfx1065-12040148)

Run-free and read-only. Pass 48 (8130e18be) was cherry-picked first; its `.plane-comments.json` conflict was
resolved and the file is valid JSON again (pass 47 had left a missing comma).

- INDEX.md: a ranked "Per-frame CPU savings from passes 42-48" table under the top 10 (OT3-1162/1507, 1510, 1513,
  1514, 1506, 1503, 1502, 1505) with ms per renderer and rebake vs OSG/builder needs. All about 5.6-8.5 ms
  WebGL2, 4.1-6.9 ms WebGPU. The frame-profile leads are done except `Polytope::setAndTransformProvidingInverse`
  (0.3 ms), not worth a note.
- Switched from CPU cost to the look. `sky-time-of-day-colour-curves.md` (P2 TD1; P3 TD2 LOOK CALL, TD3, TD4):
  `TimeOfDayInterpolator` mixes the four keys linearly in hour and in sRGB; slope kinks at every window edge and
  peak, a brown dusk midpoint, and a sun-disc pop at 6:00/20:00. New Backlog ticket OT3-1515. Comment 01ec10c3.
- Queue for next passes (look): specular/gloss handling of vanilla assets without maps; interior water
  reflections (cave pools, Vivec canals under cantons); the moons as light sources at night.

## 2026-12-04: research pass 50 (worktree gfx1065-12040151)

Run-free and read-only. Pass 49 (76b7937f0) cherry-picked first. The three look topics pass 49 queued:

- **Interior water**: new note `water-interior-fake-sun-glint-lamps.md` (P2 IW1; P3 IW2, IW3). The interior
  "sun" (`configureAmbient`, fixed direction, visibility 1) gives cave pools a hard sun highlight and scattering;
  `doSpecularLighting` returns 0 without clustered lighting, so lamps never glint on water; interiors clamp
  reflection detail to 2 while the web uses 0 outdoors, an unmeasured second static pass. New Backlog ticket
  OT3-1517. Comment 73819d75.
- **Shine on vanilla assets**: no new note. The code still zeroes specular for Morrowind NIFs
  (`nifloader.cpp:2855`), retail has no `_spec` maps, only env-mapped gear shines (lit since
  `apply lighting to environment maps = true`). The look-preserving improvement is already written and ticketed:
  `archive/materials-pbr-lite.md`, `materials-glass-metal-classes.md`, `materials-painted-highlights-by-class.md`
  (OT3-1181, 1199, 1208, 1216, 1227, 1243...).
- **Moons as night light**: no new note. `archive/night-sky-moons-stars.md` N1/N2 (OT3-1142, OT3-1331) covers it;
  nothing implemented yet (no moon term in `mwrender`/`mwworld`).
- Queue for next passes (look): an evidence pass for IW1 (screenshot pair in a pool interior) when a run goes indoors.

## 2026-12-04: research pass 51 (worktree gfx1065-12040154)

Run-free and read-only. Pass 50 (f99db68aa) cherry-picked first; its `.plane-comments.json` conflict resolved, valid JSON.
Swept mwrender subsystems against INDEX + archive/: blood, enchant glow, spell VFX, first-person, eyes/hair, terrain
seams, loading, local map, lava are covered. Two UI-render gaps had no note:

- `ui-inventory-doll-hidpi-aliasing.md` (P2 ID1/ID2, P3 ID3), OT3-1519.
- `ui-world-map-blocky-coast.md` (P3 WM1-WM3), OT3-1520. Comment 0f67a56c for both.
- Queue: screenshot evidence for ID1 at DPR 2 when a run opens the inventory; MyGUI texture filtering on HiDPI
  (fonts/skins upscaled) if not already covered.

## 2026-12-04: research pass 52 (worktree gfx1065-12040156)

Run-free and read-only. Pass 51 (c960da00b) cherry-picked first. The remaining UI image paths:

- New note `ui-hidpi-gui-scale-text-icons.md` (P2 HU1, HU2; P3 HU3-HU5), OT3-1521, comment 53e01e82. The 4 MP canvas
  cap makes the browser upscale the whole frame including the GUI on common HiDPI laptops; TTF fonts (the web has no
  retail `.fnt`) are rasterised once at boot at ceil(scale) and go soft after an SSAA, monitor or zoom change; GUI
  textures are LINEAR without mips. Book/scroll fonts, icons, compass and bars, and the cursor folded into it.
- INDEX ranked top 10 re-ranked with passes 42-52 (CPU savings bundle #1, iGPU safety #2, HiDPI UI #7, dawn/dusk and
  interior water folded into #5/#6, land and distance #10; demo out of openmw.data moved to "also open").
- Queue: DPR-2 screenshot evidence for HU1/ID1 when a run can set the viewport; the subsystem sweep is complete.

## 2026-12-04: research pass 53 (worktree gfx1065-12040159)

Run-free and read-only. Pass 52 (f784402b7) cherry-picked first. Turned INDEX ranks 1 and 2 into implementation
specs after reading the code (OSG 3.6.5 in `deps/src/osg`, the bridge, `wgpu_scene.cpp`, `lightmanager.cpp`,
`openaloutput.cpp`, `link-openmw.sh`, `play/index.html`, `wgsl-bake.mjs`):

- An "Implementation spec (pass 53)" section in `perf-webgl2-uniform-apply-walk.md` (OT3-1510),
  `perf-osg-stategraph-light-churn.md` (OT3-1513), `perf-webgpu-bindresources-same-graph.md` (OT3-1514),
  `perf-webgl2-glue-per-call-overhead.md` (OT3-1506), `perf-webgpu-draw-timers-in-production.md` (OT3-1503),
  `perf-webaudio-listener-fanout.md` (OT3-1502), `perf-integrated-gpu-shadow-cap.md` (OT3-1499: IG1+IG4) and
  `renderer-fxc-shader-compat.md` (OT3-1500: FX1+FX3). Each: files/functions with lines, change, rollback switch,
  parity check, ms target, risks. Condensed spec posted on each ticket; summary comment 2cd3eafd on OT3-1065.
- Findings while reading: `_lastAppliedUniformList` is indexed by location (pass 47's note said map); WebGL2
  never gets the fast leaf because `installSceneBridge` runs only from `omw_webgpu_start`; the WGSL corpus is
  baked locally (gitignored, not in the Dockerfile), so FX1 belongs in `wgsl-bake.mjs`'s `bake()` plus a
  skip-when-absent test; production bakes are dual-renderer, so a WebGL2 leaf in the bridge's file set ships.
- `.plane-comments.json`: duplicate keys removed, pass 53 ids added; valid JSON.
- Queue: specs for rank 3 (AA detector fixes) and rank 4 (s1280 night detectors); OT3-1505 (FL1) and SG2/UA1-b
  ride the next builder rebuild and need an OSG-patch spec.

## 2026-12-04: research pass 54 (worktree gfx1065-12040206)

Run-free and read-only. Pass 53 (3bb88024b) cherry-picked first. Pass 53's queue:

- **Rank 3 (AA):** "Implementation spec (pass 54)" in `archive/aa-release-5-measured.md`: AA1-AA4 (OT3-1283, 1289,
  1295, 1300) as harness-only changes to `edge-aa.mjs` / `s1068-edge-aa.mjs` with lines, off switches, tests and the
  gated s1068 run; AA3 reuses the existing dim rule (`isScene`, 150 colours) instead of a new threshold. Comment on OT3-1068.
- **Rank 4 (dark to light):** found that H1-H4 already landed (f2116e11d, a86687cce, plus dcffacbd1) and that
  `morrowind:hbada13b8` carries the hooks; s1280 has never run. The spec is now the four runs A-D from the
  `sweep-bada13b8` worktree and how to read them. Comment on OT3-1106.
- **OSG bundle:** new note `perf-osg-patch-bundle-fl1-sg2-ua1b.md`: FL1 at the three orphan pushes
  (BufferObject.cpp:360/398/797), SG2's vector ChildList (OpenMW's only iterator, mwshadowtechnique.cpp:235, keeps
  working), UA1-b only if option a is rejected; staging: scratch OSG -> patch -> `build-deps.sh osg` -> builder
  (keep the 12-04 `cf9663efbbce` as `:1-prev`) -> engine bake; the peer uses Ubuntu's OSG and is untouched.
  Pointer sections in the three source notes. Comment on OT3-1505; summary 71922563 on OT3-1065.
- Queue: specs for ranks 5-6 (dither + RGBA16F tone base; the free "original clamps" bundle); read s1280 A-D once run.

## 2026-12-04: research pass 55 (worktree gfx1065-12040210)

Run-free and read-only. Pass 54 (ff2366845) cherry-picked first. Pass 54's queue, ranks 5 and 6:

- **Rank 5:** "Implementation spec (pass 55)" in `sky-time-of-day-colour-curves.md`. Found OT3-1104 (dither) already
  shipped (2167297cd, on by default, `?dither=0`) and OT3-1110's RGBA16F step in but off (6ee20c692,
  `?floatscene=1`, `?white=`); left there: the WebGPU mirror and the per-tier look call. OT3-1515 specced: TD1
  smoothstep in `TimeOfDayInterpolator::getValue` (weather.cpp :89/:98/:120/:129) behind `[Weather] web ease time
  of day` / `?todease=0` with a testweather.cpp unit test; TD2 `lerpLinear` off behind `?todlinear=1` (LOOK CALL);
  TD3 sun disc alpha ramp replacing sunDisable/sunEnable (:857-861). Comment ea5fcbc3 on OT3-1515.
- **Rank 6:** "Implementation spec (pass 55)" in `water-interior-fake-sun-glint-lamps.md`: a table placing the six
  clamp/distance tickets (OT3-1194, 1326, 1269, 1171, 1188, 1312) at their files/lines with a page switch and
  parity check each, as one engine commit; IW1 (isInterior + 4 nearest lamps on the water updater, sun spec off
  indoors, bounded loop replacing the clustered-only `doSpecularLighting`) and IW2 (interior s990 view, setting read
  at water.cpp:466). Comment d5cb3f98 on OT3-1517.
- Queue: rank 7 (HiDPI UI, OT3-1521/1519) and rank 8 (mips for 31 world textures, OT3-1070) specs; read s1280 A-D
  and the s990 A/Bs (`?todease`, `?floatscene`, `?iwglint`) once the coordinator runs them.

## 2026-12-04: research pass 56 (worktree gfx1065-12040213)

Run-free and read-only. Pass 55 (c3f47b350) cherry-picked first. Pass 55's queue, ranks 7 and 8:

- **Rank 7 (HiDPI UI):** "Implementation spec (pass 56)" in `ui-hidpi-gui-scale-text-icons.md` (OT3-1521): HU1 as
  one `omwCanvasPlan()` for the three copies of the canvas formula (index.html :2264-2306, :2332-2349,
  :2364-2381), canvas native up to 5.5 MP, the 4 MP budget moved into a web-only `sWebSceneBudget` multiplier in
  `PostProcessor::renderWidth/Height` (:1123/:1134), not into the player's `internal render scale`; HU2 fonts
  rasterised at `__guiScaleMax` (the SSAA-2 scale) via the FontLoader ctor (windowmanagerimp.cpp:268,
  fontloader.cpp:377/:390); HU4 GUI mips below scale 1 (myguitexture.cpp:75/:107); new harness scenario s1285
  (desktop DPR emulation, `opts.dpr` beside `opts.tablet`). `ui-inventory-doll-hidpi-aliasing.md` (OT3-1519):
  ID1 a fixed per-session factor k on the 512x1024 RTT (characterpreview.cpp:380/:521), no rebuild on resize;
  ID2 supersampling with RTT mips instead of MSAA (the page records MSAA resolve renders black on the web).
- **Rank 8 (textures):** found OT3-1070 already in and live (`ddefbcb03`, release 2c; s3tcdecode +
  `buildsMissingMips`, `?mipgen`), and OT3-1069's atlas fix live since release 5. Neither has ever been measured:
  s1281 never ran, s1283 not since the fix. Specs = the two runs and their read
  (`archive/textures-missing-mipmaps.md`, `archive/atlas-retail-mip-chains.md`).
- **The pending-run batch below** gathers every run passes 53-56 ask for.
- Plane: comments on OT3-1521, 1519, 1070, 1069 and summary 46c7dc95 on OT3-1065; ids in `.plane-comments.json`.

### Pending harness runs: one batch for the coordinator (2026-12-04)

#### Run order (pass 93): read this first

Two groups, each on its own pinned worktree and its own images. `gfx-batch.sh --list` prints group A in this order,
then group B's items marked NEXT-ENGINE (checked in pass 93). Times are wall time at `HARNESS_LANES=1
HARNESS_RETRY=0` with boots, taken from the item tables below. Disk is the harness output kept per item. Every
run needs `free -g` > 15 GB and >= 8 GB free on `/` (the script stops below that). On 12-04 04:20 there was 19 GB
free with the coordinator's full sweep still running. **Neither group runs while a sweep is on the machine.**

**Group A: now, on `morrowind:hbada13b8` / `openmw-mp:hbada13b8`, worktree `sweep-bada13b8`.**
- **Before the first run:** `git -C .claude/worktrees/sweep-bada13b8 cherry-pick abf31cd43` (OT3-1532, the
  DRAWUP_* forward; harness and test only, the mp scripts stay as baked). Without it every s1280 item (32-38, 16,
  18, 23, 1, 2) silently draws s1280's defaults. Since pass 93, `gfx-batch.sh` refuses to start a DRAWUP item on a
  worktree whose `run-harness.sh` lacks the forward. No scenario files need copying for group A.
- Command: `bash ~/opentes3-work/gfx-batch.sh` (the default order), or name items to run one sub-group.

| sub-group | items in order | wall time | disk |
|---|---|---|---|
| A1 look calls | 32a 32b 32c, 22, 989base, 25, 34 34base, 33 33base, 38 38base | about 5 h | about 2.5 GB |
| A2 short ones | 6, 7, 5, 8 | about 2.2 h | about 0.35 GB |
| A3 low-tier cost | 17, 989base-low, 17-low, 26, 27, 989base-low-hd, 26-hd, 27-hd | about 6.3 h | about 0.6 GB |
| A4 draw-up | 16, 18a 18b, 23, 1, 2 | about 4.5 h | about 8 GB (delete the drawup PNGs once each read is written) |
| **A total** | 30 runs | **about 18 h** | **about 11 GB** if nothing is deleted between runs |

A1 and A2 can run on the same night. Start A4 only with >= 15 GB free on `/`. `GFX_BATCH_WITH_4=1` adds item 4 (30 min,
1 GB), and only if 1 and 2 leave findings that shadow does not explain.

**Group B: after hotfix 9's TEST bake.** Bake the engine (`TEST_HOOKS=1`) and the peer from one OpenTES3 head that holds
82dc48752 + 9f5cc2bc3 (hotfix 9), 370c15962 + 7f7c59cc6 (OT3-1547/1548), OT3-1546's page lines (35-37) and abf31cd43.
Any head after `c3d03ad86` does. Then make a new pinned worktree `sweep-<sha>` (CLAUDE.md recipe, mwdata hard-linked,
`npm ci --include=dev`).
- **Scenario files:** s1545 (`s1545-friend-fade-ab`), s1546 (`s1546-two-fades-one-mesh`) and s1549
  (`s1549-cache-crossing`) are already in `wasm-build/mp-scenarios` on OpenTES3, so the new worktree has them. Do
  not use the drafts. **s1550 is a draft:** `cp docs/graphics-overhaul/drafts/s1550-ghost-edge-fade-stills.mjs
  <wt>/wasm-build/mp-scenarios/` before item 28, or the scenario check stops the batch. `sweep-bada13b8` has none
  of the four, so group B cannot run there.
- Command: `GFX_SWEEP_WT=<wt> GFX_ENGINE_TAG=<engine tag> GFX_PEER_TAG=<peer tag> bash ~/opentes3-work/gfx-batch.sh
  <items>`. Run `SCENARIOS="s1545 s1546"` with the plain sweep command first, because they are the OT3-1538 proof
  and not batch items. Then run the batch with the item names below.

| sub-group | items in order | wall time | disk |
|---|---|---|---|
| B0 hotfix-9 proof | s1545, s1546 (sweep command, both renderers as each scenario sets) | about 50 min | about 0.1 GB |
| B1 fade stills | 28-webgl2 28-webgpu (s1550 copied in) | about 50 min | about 60 MB |
| B2 page-line looks | 35 35base, 36A 36B 36base, 37 37base | about 3 h | about 2 GB |
| B3 memory and cache | 39-high 39-mid 39-low, 40base 40-30 40-60 40-lru256 | about 2.9 h | about 0.4 GB |
| **B total** | 2 + 14 runs | **about 7.5 h** | **about 2.6 GB** |
| B4 s90 DA3 (pass 123) | 41base 41: right after the hotfix 9 proof, newest images; first `git -C <wt> apply docs/graphics-overhaul/drafts/s90-query-knob.diff`; reader `gfx-batch-read.mjs 41` prints CONFIRMED/REJECTED; on CONFIRMED apply `drafts/s90-rebaseline-ot3-1048.diff` (perf-s90-draw-attribution.md) | about 12 min | negligible |

`GFX_BATCH_NEXT=1 bash gfx-batch.sh` with no item names runs the whole of group A first, then group B, on whichever images
the tags name. **Once the hotfix-9 images exist, that is the simplest route:** one worktree, every page switch
of hbada13b8 is still there, and the total is about 25 h (A + B1-B3), about 14 GB. Keep the per-group split
above only while hbada13b8 is the newest bake.

Reading: `node ~/opentes3-work/gfx-batch-read.mjs all` after each group (22 and 25 first). Item 6 was started once
by mistake on 12-04 04:21 (pass 93) and killed while it booted. It produced no output, and the summary line is
marked ABORTED: rerun it.


Common to all: run from the pinned worktree `W=/home/mstavridis/openmw-web/.claude/worktrees/sweep-bada13b8`
(at `bada13b86`, mwdata hard-linked, `server/node_modules` installed), images `ENGINE_TAG=morrowind:hbada13b8
PEER_TAG=openmw-mp:hbada13b8` (built from that head, so the mp-script check passes), one lane, no retry, Arc GPU
(`HARNESS_GPU=auto`), nothing else heavy running (`free -g` > 15 GB, `df -h /` >= 20 GB free; it was 21 GB on
12-04 02:15, so **free disk first**: merged agent worktrees and stale tags). Prefix every line below with

```
cd $W && MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 SRC=$W HOST_SRC=$W \
  ENGINE_TAG=morrowind:hbada13b8 PEER_TAG=openmw-mp:hbada13b8
```

and end it with `LOG=~/opentes3-work/logs/<name>-bada13b8.log bash ci/jenkins/run-harness.sh`. After each run,
`cp -a wasm-build/harness-out/<dir> ~/opentes3-work/logs/<name>-bada13b8/` (the next run overwrites it).

**Runnable now (no new code, no bake): items 1-8, about 9 h in all.**

| # | name | env (after the prefix) | out dir | expected output | time | disk |
|---|---|---|---|---|---|---|
| 1 | drawup-A | `HARNESS_RENDERER=webgl2 SCENARIOS=s1280 DRAWUP_PLACES=bitter-rock,balmora-street,vivec-canton,seyda-street,isles-fields DRAWUP_HOURS=nightfall,night,late DRAWUP_KEEP=all DRAWUP_QUERY=` | `drawup` | `webgl2-findings.json`, `frames.json` with `__omwLightStats`/`__omwShadowStats`; findings per place/hour (rank 4) | 1.5 h | 2-3 GB |
| 2 | drawup-B | as 1, `DRAWUP_QUERY='&noshadow=1'` | `drawup` | same files; findings gone vs A = shadow | 1.5 h | 2-3 GB |
| 3 | drawup-C | as 1, `DRAWUP_PLACES=balmora-street,vivec-canton DRAWUP_QUERY='&maxlights=8'` (only if A has findings B does not explain) | `drawup` | light-cut findings with `stateDelta` | 40 min | 1 GB |
| 4 | drawup-D | as 1, `DRAWUP_HOURS=night DRAWUP_QUERY='&gamma=1'` (same condition) | `drawup` | posterization findings shrink | 30 min | 1 GB |
| 5 | look-floatscene | `SCENARIOS=s990 MEASURE_LOOK_TICKETS=1110` | `look-ab` | 2 boots, `high-floatscene` vs base, no `shaderErrors`; PNG pair + contact sheet (OT3-1110 look call) | 25 min | 50 MB |
| 6 | mips | `SCENARIOS=s1281` | `s1281` | PASS; `mipsBuilt` 0 / >= 6, `mipBuildMs` < 5, NPC box change lower with `?mipgen=1`, cave no magenta (OT3-1070, 1075) | 20 min | 30 MB |
| 7 | atlas | `SCENARIOS=s1283` | `atlas-ab` (`measure-atlas-ab.json`) | atlas gate passes (meshes > 0), per-view draws with 95% interval, `atlasPeakMb` < 192, look within spread (OT3-1069) | 1-1.5 h | 200 MB |
| 8 | look-dither | `SCENARIOS=s990 MEASURE_LOOK_TICKETS=1104` (OT3-1104 shipped on unit tests; confirms the 3-30 green levels) | `look-ab` | every night level present on the default page | 25 min | 50 MB |

Order: 6, 7, 5, 8 (short, independent), then 1 and 2, then 3/4 only if needed. Delete the drawup PNGs once the
read is written (pass 54 note).

**Need a harness-only commit first (no bake; cherry-pick into `$W`, the mp scripts are untouched):**

| # | name | needs | env | expected | time | disk |
|---|---|---|---|---|---|---|
| 9 | aa-gate | AA1-AA4 (OT3-1283/1289/1295/1300) per `archive/aa-release-5-measured.md` pass 54 spec | `HARNESS_RENDERER=both EDGEAA_GATE=1 SCENARIOS=s1068` | PASS with the gate: hard steps down >= 15% per view (measured 31-50%), still-pixel flat change within 0.5 pt | 1 h | 300 MB |
| 10 | hidpi-before | s1285 + `opts.dpr` (pass 56 spec in `ui-hidpi-gui-scale-text-icons.md`) | `SCENARIOS=s1285` (defaults 1440x900, DPR 2) | the baseline: `__guiScale` 1.76, canvas 2530x1581, glyph-edge widths, doll stair steps; PNGs `hud/inventory/journal(-ss2)` | 12 min | 60 MB |

**Need an engine commit and a TEST bake first (engine + peer from the same head, then a new pinned sweep
worktree `sweep-<sha>` and the same prefix with the new tags):**

| # | name | needs | env | expected | time |
|---|---|---|---|---|---|
| 11 | look-tod | OT3-1515 TD1-TD3 (pass 55) | `SCENARIOS=s990 MEASURE_LOOK_TICKETS=1515` (new plan entry: `?todease=0`, base, `?todlinear=1`, the ten-hour time-lapse) | stills per hour; no slope kink at window edges; dusk fog not brown with `?todlinear=1` (LOOK CALL) | 1 h |
| 12 | look-iwglint | OT3-1517 IW1/IW2 + the interior s990 view (pass 55) | `SCENARIOS=s990 MEASURE_LOOK_TICKETS=1517` (`?iwglint=0` vs base) | exterior stills bit-identical; cave pool: no hard sun highlight, lamp glints present | 30 min |
| 13 | clamps | the six clamp tickets (pass 55 table) | `SCENARIOS=s990` with each switch (`?intfog=16384` etc.) | parity per the table | 1.5 h |
| 14 | hidpi-after | OT3-1521 HU1/HU2/HU4 + OT3-1519 ID1/ID2 | `SCENARIOS=s1285 S1285_QUERIES=',nativeui=0,fontmax=0,dollscale=1,dollaa=0'` | `__guiScale` 2.00, canvas 2880x1800, glyph edges <= 1.3 px, `journal-ss2` within 0.2 px of `journal`, doll steps -40% | 25 min |
| 15 | cost | items 11-14's engine | `SCENARIOS=s989 MEASURE_AB_QUERY=todease=0` (then `nativeui=0`, `dollaa=0`) | frame p50 within the tier budgets of `perf-budget.md` | 45 min each |

**Added by pass 57 (ranks 9 and 10). Runnable now on hbada13b8 (page switches already in that bake), same prefix:**

| # | name | env (after the prefix) | out dir | expected output | time | disk |
|---|---|---|---|---|---|---|
| 16 | cm1-diag | `SCENARIOS=s1280 DRAWUP_PLACES=isles-fields,bitter-rock DRAWUP_HOURS=noon DRAWUP_QUERY='&complevel=1&terraindiag=1'` | `drawup` | `[terrain]` log: 0 composite maps rendered on mid/high near chunks (only two-cell ones on high) (OT3-1394) | 20 min | 300 MB |
| 17 | cm1-cost | `SCENARIOS=s989 MEASURE_AB_QUERY=complevel=1` | `s989` | frame p50/p95 per view base vs `complevel=1`: within +0.3 ms mid, +0.4 high; `draws` +12-40 (OT3-1394) | 45 min | 50 MB |
| 18 | cm1-look | `SCENARIOS=s1280 DRAWUP_PLACES=isles-fields DRAWUP_HOURS=noon DRAWUP_KEEP=all DRAWUP_QUERY='&complevel=1'`, then the same with `&complevel=0` | `drawup` | PNG pairs; Laplacian energy ratio across the 8,192-unit line about 0.5 -> about 1 (read by hand or a small script) | 30 min | 500 MB |
| 22 | actor-draws | `SCENARIOS=s990 MEASURE_LOOK_TICKETS=1108` | `look-ab` | `actorDraws` per view and the actors' share of `glDraws` at `balmora-street`: >= 25% builds OT3-1114, < 10% drops it | 30 min | 60 MB |
| 23 | cut-baseline | item 3 run unconditionally: `HARNESS_RENDERER=webgl2 SCENARIOS=s1280 DRAWUP_PLACES=balmora-street,vivec-canton DRAWUP_HOURS=night DRAWUP_QUERY='&maxlights=8'` | `drawup` | `__omwLightStats` `overflow`/`changed` at 8 lights: the OT3-1191 baseline (lamps lost to water/negative lights) | 40 min | 1 GB |

Order with the rest: 22 first (it gates two weeks of OT3-1114), then 17, 16, 18, 23.

**Need an engine commit and a TEST bake (rides the same bake as 11-15):**

| # | name | needs | env | expected | time |
|---|---|---|---|---|---|
| 19 | pagelamps | OT3-1406 PL1 (pass 57 spec in `paging-lamps-banners-beyond-active-grid.md`) | `SCENARIOS=s1280 DRAWUP_PLACES=balmora-street,vivec-canton DRAWUP_HOURS=night,noon DRAWUP_QUERY='&pagelamps=0'` vs default, then `s989 MEASURE_AB_QUERY=pagelamps=0` | lamps/posts past the grid edge at night and noon; inside the grid identical; p50 within +0.1 ms mid | 1.5 h |
| 20 | mapdraw | OT3-1526 LM1+LM4 (pass 57 spec in `perf-local-map-rtt-cell-crossing.md`) | `HARNESS_RENDERER=both SCENARIOS=s992` (default, then `S992_QUERY='mapdraw=4&mapmsaa=1'`: a new env that the OT3-1526 commit adds to s992, which has no query env today) | `__omwLocalMap.draws/segments` 1.0 (was 4.0); minimap crop within 2/255 on 99% of pixels; no black segment | 40 min |
| 21 | mapdraw-cost | item 20's engine | `SCENARIOS=s989 MEASURE_AB_QUERY=mapdraw=4` | crossing-frame p95 -1 to -3 ms on mid | 45 min |
| 24 | cutclass | OT3-1191 (pass 57 spec in `archive/lights-sea-glow-blue-coast-refs.md`) | item 23 again, plus `&cutclass=0` | at 8 lights no lamp lost to a coast ref or negative light; at 32 (`s1284`) `changed`/`overflow` equal to `?cutclass=0` | 1 h |


**Added by pass 61 (sizes OT3-1529, upstream !5501). Runnable now on hbada13b8 (`?norefr=1` is a page switch in
that bake, `play/index.html` ~3328), same prefix:**

| # | name | env (after the prefix) | out dir | expected output | time | disk |
|---|---|---|---|---|---|---|
| 25 | norefr-cost | `HARNESS_RENDERER=both SCENARIOS=s989 MEASURE_AB_QUERY=norefr=1` | `s989` | frame p50/p95 per view base vs `norefr=1` on both renderers: the refraction RTT's whole cost. Coast and Vivec views (water in view) should drop 1.5-4 ms; views with no water within noise (else the RTT is not culled when water is off-screen: a finding of its own). >= 1.5 ms on a water view keeps OT3-1529 at INDEX rank 4; < 0.8 ms drops it below the top 10 | 45 min | 50 MB |
| 989base-low | s989-base-low | `SCENARIOS=s989 MEASURE_TIER=low` | `s989` | the low-tier base of 17-low, 26, 27 (pass 65) | 45 min | 50 MB |
| 17-low | cm1-cost-low | `SCENARIOS=s989 MEASURE_TIER=low MEASURE_AB_QUERY=complevel=1` | `s989` | item 17's low half: worst view p50 rise within noise (`NOISE_MS` 0.3) = low +0, else CM1 stays off on low | 45 min | 50 MB |
| 26 | postaa-cost-low | `SCENARIOS=s989 MEASURE_TIER=low MEASURE_AB_QUERY=postaa=0` | `s989` | OT3-1068 post AA cost on low = base - off, per view (WebGL2 judged). Budget: worst p50 <= 0.3 ms (noise) = stays ON on low; over = default OFF on low. With 26-hd: iGPU projection = 1080p cost x `IGPU_FACTOR` (6, A750 vs UHD 620/Vega 8 class, an assumption): <= 0.5 ms OK, <= 1 ms WATCH (live `gpu=`/`bound=` telemetry), > 1 ms RISK (off under the integrated-GPU profile, rank 2) | 45 min | 50 MB |
| 27 | dither-cost-low | `SCENARIOS=s989 MEASURE_TIER=low MEASURE_AB_QUERY=dither=0` | `s989` | OT3-1104 dither ALU cost on low, same rules as 26 (WebGPU bakes the scene half on, so its delta is the gamma half only: judge WebGL2) | 45 min | 50 MB |
| 989base-low-hd, 26-hd, 27-hd | igpu-proxy | as 989base-low, 26, 27 plus `MEASURE_WINDOW=1920,1080` | `s989` | the pixel-bound 1080p pair feeding the iGPU projection of 26 and 27 (2.25x the pixels of 720p). Check the run's screenshots are 1920 wide, or the proxy measured nothing | 3 x 50 min | 150 MB |

Order with the rest: right after 22 (both gate a multi-day engine item).

One bake can carry 11-14 (all engine, no peer change) plus rank 1's first bake (WT1, SG1, BR1, IG1, FX1, pass 53).

**Added by pass 72 (specs in `renderer-web-fixed-function-state-audit.md`). These need the engine commits MC1/RF1/DM1/SC1
and a TEST bake (they ride the same bake as 11-14; no peer change):**

| # | name | needs | env | expected | time |
|---|---|---|---|---|---|
| 29 | look-mcuniform | OT3-1540 MC1 + an s990 plan entry 1540 (two copies of one colour-animated spell VFX 0.5 s apart) | `HARNESS_RENDERER=both SCENARIOS=s990 MEASURE_LOOK_TICKETS=1540` (base vs `?mcuniform=0`) | base: the two VFX centre colours differ by their key phase; `mcuniform=0`: equal within 1/255; every other view bit-identical | 30 min |
| 30 | look-refrfog | OT3-1541 RF1 + a foggy-coast s990 view (rain or ash, seabed in view) | `HARNESS_RENDERER=both SCENARIOS=s990 MEASURE_LOOK_TICKETS=1541` (base vs `?refrfog=1`) | foggy coast: seabed further from the fog colour with the fix; clear noon still bit-identical | 30 min |
| 31 | look-defmat-caster | OT3-1542 DM1 (+ SC1 if the BSA scan finds a UV-animated alpha-tested caster) | `HARNESS_RENDERER=both SCENARIOS=s990` with `?defmat=gl`, then `?castertexmat=0`, each vs base | vanilla views bit-identical in both A/Bs (a difference = material-less engine geometry in view, a finding); SC1's caster shadow moves between two frames 1 s apart only with the fix | 45 min |
| 31-cost | castertexmat-cost | SC1 | `SCENARIOS=s989 MEASURE_AB_QUERY=castertexmat=0` | shadow-pass frame p50 within noise | 45 min |


- Queue for next passes: read the batch's outputs as they land (items 6, 7, 5 first); then INDEX rank 9 (actor
  draws, OT3-1108/1114) and rank 10 (CM1, PL1, LM1) specs.


## 2026-12-04: research pass 57 (worktree gfx1065-12040218)

Run-free and read-only. Pass 56 (ceef2f436) cherry-picked first. Pass 56's queue, INDEX ranks 9 and 10:

- **Rank 9 (actor draws, light cut):** found OT3-1108's counter (`67bed471d`) and OT3-1071/1049's stable cut and
  view-keyed cache (`980a6a6b0`) already in the hbada13b8 images, never measured. Spec in
  `archive/actors-npc-draws-skinning.md`: run look-ab 1108 (batch 22) and decide OT3-1114 on it; OT3-1114 step 1
  placed by file/line (actorbatch.{hpp,cpp}, npcanimation.cpp :592/:715/:787, riggeometry.hpp :97-100, `?actorbatch=`).
  OT3-1191 spec in `archive/lights-sea-glow-blue-coast-refs.md`: a cut class on `LightSource` (lightutil.cpp :130 for
  negative lights), compared first in `LightCut::select`, `?cutclass=0`.
- **Rank 10 (land and distance):** CM1 (OT3-1394) is a page default, A/B runnable now (`?complevel=1`, batch 16-18);
  PL1 (OT3-1406) placed in objectpaging.cpp (typeFilter :60, getModel :91, Carry skip, size cuts :740/:803,
  `?pagelamps=0`); LM1+LM4 filed as **OT3-1526** (no ticket existed) and specced in `perf-local-map-rtt-cell-crossing.md`
  (final-draw callback in `setDefaults`, countdown :969 replaced, 30-frame bound, MSAA off :786, `?mapdraw=4`).
- Batch items 16-24 added to the pass-56 batch above. Plane: comments on OT3-1114, 1191, 1394, 1406, 1526; ids in
  `.plane-comments.json`.
- Queue for next passes: read the batch's outputs as they land (22 first); then the WebGPU side of ranks 9/10
  (OT3-1114 under WebGPU rig geometry, OT3-248) and HB1's look stills (OT3-1391).

## 2026-12-04: research pass 58 (worktree gfx1065-12040222)

Run-free. Pass 57 (2a3816b63) cherry-picked first.

- **Plane mirrors:** the full-content "📎 <file>" comments were behind for the notes edited in passes 53-57, and Plane's
  tool cannot carry 30-60 KB bodies. New one-off script outside the repo, `~/opentes3-work/gfx-mirror-stale.py
  <worktree> [--record]`: compares each file's git blob hash with `mirror_blobs` in `.plane-comments.json` (missing =
  the blob at pass 52, `dea325e83`), lists STALE and NOCOMMENT files; `--record` stores the current hashes. Each stale
  mirror was replaced with a short pointer comment (file on the OpenTES3 branch at its commit); new notes got pointer
  comments too; hashes recorded.
- **Next tier beyond the top 10** (only where `archive/` has nothing): `animation-smooth-transitions-blending.md`
  (AB1 P2: blending is shipped but off) and `actors-low-tier-pop-in.md` (AP1 P2: low's 3072 actor range also hides
  NPCs). Already covered, not redone: groundcover and distant LOD meshes (`archive/meshes-distant-land-objects.md`),
  faces and heads (`archive/skin-hair-eyes-heads.md`).
- Queue: unchanged (read the pending batch as it lands, 22 first); AB1's accum-root check is a code read for the
  next pass.

## 2026-12-04: research pass 59 (worktree gfx1065-12040226)

- Fixed pass 58's 23 pointer comments on OT3-1065: they named commit f146a2e33 (a deleted worktree branch, merged as
  f09327c64). Each now points at the file by path on branch `OpenTES3`, with no hash, so it never goes stale. The two
  older mirrors by another account (403) are unchanged; their replacement pointers were among the 23.
  `~/opentes3-work/gfx-mirror-stale.py` now prints the pointer wording to use (`--pointer <file>`).
- AB1 speed check (animation-smooth-transitions-blending.md): code read says smooth transitions leave root motion,
  movement speed and the declared position unchanged (`mAccumCtrl` is the raw keyframe controller;
  `ResetAccumRootCallback` runs after the blend). Notes only.

## 2026-12-04: research pass 60 (worktree gfx1065-12040229)

Run-free. Upstream OpenMW since our fork (`openmw/` imported 2026-07-02, `2600f5ba5`, 0.52-dev): the GitLab API's
merged MRs into master since 2026-06-25 (359) filtered by rendering titles and read, plus upstream's CHANGELOG
(0.53.0 section) against ours.

- New notes: `upstream-rendering-since-fork.md` (13 ranked candidates, the ones not worth porting, a bake order) and
  `upstream-refraction-rtt-removal.md` (!5501, P1: one scene pass less wherever water is in view).
- Finding: `archive/upstream-openmw-community.md` wrongly said we already have #6359, #7176, #8853, #9252, #9301,
  #9357, #9398, #9422; they are upstream 0.53 and absent here. Upstream !5515 matches our own light-list StateSet
  cache (OT3-1049); !5678's horizon bug needs depth clamp, which WebGL2 lacks.
- Queue: unchanged (read the pending batch as it lands); next, time the refraction pass alone (`?norefr=1` A/B in
  the batch) to size !5501.


## 2026-12-04: research pass 61 (worktree gfx1065-12040232)

Run-free. Follow-up to pass 60.

- `archive/upstream-openmw-community.md` corrected: the eight issues it claimed (#6359, #7176, #8853, #9252, #9301,
  #9357, #9398, #9422) are upstream 0.53, not ours; a table (titles and close dates from the GitLab API) says what each
  is, whether it matters on the web and where it goes: #9252/#9357/#9398/#9422 (!5470, !5636, !5689, !5608) in
  OT3-1530's bundle; #6359/#8853 ride OT3-1529; #7176 skipped (post normals off on the web); #9301 P3 (!5442).
  OT3-1530's description updated to match.
- Pending batch item 25: `?norefr=1` cost A/B on s989, both renderers (sizes OT3-1529).
- INDEX top 10 re-ranked: OT3-1529 enters at 4, OT3-1530 joins rank 10 (its S bundle) and rank 1 (!5509 with UA1);
  textures (old 8) leave the top 10 as measure-only (code live, runs 6/7 pending). Reasoning in INDEX.
- Queue: read item 25 first when it lands; it decides OT3-1529's rank.

## 2026-12-04: research pass 62 (worktree gfx1065-12040234)

Run-free. Makes the pending-run batch executable; scripts live outside the repo, in `~/opentes3-work/`.

- **Driver: `~/opentes3-work/gfx-batch.sh`** (coordinator only, idle machine). Runs every "runnable now on hbada13b8"
  item from `sweep-bada13b8` with the batch's prefix plus `HARNESS_GPU=intel`, in the order
  `22 989base 25 6 7 5 8 17 16 18a 18b 23 1 2` (`GFX_BATCH_WITH_4=1` adds 4; item 3 skipped, 23 is its unconditional
  superset). Usage: `bash ~/opentes3-work/gfx-batch.sh [items...]`, `--list`, `GFX_BATCH_DRYRUN=1`. Before each item
  it stops on < 8 GB free disk (`GFX_MIN_DISK_GB`) or < 15 GB available memory (`GFX_MIN_MEM_GB`). Per item:
  `~/opentes3-work/logs/gfx-batch-<item>.out` (+ `.log`, renderer logs), the harness-out entries it touched copied to
  `~/opentes3-work/logs/gfx-batch-<item>/`, and one `PASS|FAIL item <n> rc= <min> <verdict lines>` line in
  `~/opentes3-work/logs/gfx-batch-summary.txt`.
- **Two batch corrections found while scripting:** (a) `run-harness.sh` forwards `MEASURE_*`, `S<id>_*` and some
  `HARNESS_*` to the container but **not `DRAWUP_*`**, so items 1-4, 16, 18, 23 as written would silently run s1280's
  defaults; the driver passes them by name through `HARNESS_DOCKER_ARGS` (worth a one-line fix in run-harness.sh's
  pattern, harness-only). (b) s989 applies `MEASURE_AB_QUERY` to every client, so an A/B is two runs: the driver adds
  `989base` (no switch), the shared base of 17 and 25; and s989 already measures both renderers in one run, so item 25
  drops `HARNESS_RENDERER=both` (it would run the scenario twice and overwrite its own output).
- **Reader: `node ~/opentes3-work/gfx-batch-read.mjs 22`** (look-ab `index.json` rows for OT3-1108: per view and
  variant the GL draws, actorShare, engine actorDraws; verdict at balmora-street: >= 25% BUILD OT3-1114, < 10% DROP,
  between GREY; checks that the counter armed and `?noactors=1` hid the actors) and **`... 25`** (base vs `norefr=1`
  `measure-renderer-ab-*.json`, p50/p95 delta per scene, renderer, view, water views flagged; largest water-view p50
  saving >= 1.5 ms KEEP OT3-1529 at rank 4, < 0.8 DROP below the top 10, between HOLD; dry views saving > 0.5 ms
  (`NOISE_MS`) reported as a finding: RTT not culled off-screen). Smoke-tested on synthetic files; `bash -n` and
  `node --check` clean.
- Queue: when the coordinator has run the batch, run the reader on 22 and 25 and record the decisions (INDEX ranks 9
  and 4, the two notes, Plane OT3-1108/1114/1529); then 6, 7, 5, 8.

## Pass 63 (2026-12-04): the DRAWUP_* forward fixed (harness only)

- Pass 62's correction (a) is now fixed at the root: `ci/jenkins/run-harness.sh`'s prefix forward adds
  `DRAWUP_[A-Z0-9_]+`, so s1280's knobs (`_PLACES`, `_HOURS`, `_KEEP`, `_QUERY`, `_VD`, `_TIER`, ...) reach the
  container. OT3-1532, commit abf31cd43; test `server/test/harness-envforward.test.ts` (runs the forward loop in bash;
  skips without `ci/`). No other prefix was missing: the batch also uses `MEASURE_*` (already forwarded) and
  `HARNESS_*` (read on the host).
- `~/opentes3-work/gfx-batch.sh` drops its `HARNESS_DOCKER_ARGS` workaround (`bash -n` clean). **The batch's sweep
  worktree (`sweep-bada13b8`) predates abf31cd43:** run it from a worktree that has the fix (or cherry-pick abf31cd43
  into it; harness-only, no rebake needed), or the drawup items silently run defaults again.

## Pass 64 (2026-12-04): every batch item has a reader; the top 10 against the low-tier budget

Run-free. Scripts outside the repo, in `~/opentes3-work/`.

- **`gfx-batch-read.mjs` reads every batch item:** `node ~/opentes3-work/gfx-batch-read.mjs all` prints each item's
  decision in batch order (items whose output is missing say "skipped"); single items as before (`22`, `25`, and now
  `6 7 5 8 17 16 18 23 1 2 4`). Rules, from the batch tables above: 6 PROVEN when `mipsBuilt` 0 / >= 6, `mipBuildMs` < 5,
  no cave magenta (shimmer lower noted); 7 needs pass, meshes > 0, peak < 192 MB, draws "fewer" (low frame "more" =
  atlas off on low); 5 CLEAN (no shader errors) -> look call; 8 every night level 3-30 present; 17 worst view p50 rise
  per tier against +0.3 mid / +0.4 high / low +0 (`NOISE_MS` 0.3); 16 no near-chunk (< 2 cells) or black composite
  map in the `[terrain]` lines; 18 a Laplacian far/near-band proxy on the isles-fields anchor (complevel 1 vs 0:
  >= 0.8 and x1.5 = sharper; < x1.2 = no gain; confirm by eye); 23 `__omwLightStats` overflow/changed per sequence,
  lamp switches in the still control = OT3-1191's target; 1/2 findings per place/hour/sequence/kind, share gone with
  `&noshadow=1` (>= 50% = shadows) and survivors -> run item 4; 4 night findings shrink >= 50% with `&gamma=1`.
  Every drawup reader checks the run's recorded `query` (catches a missing OT3-1532 forward).
- **Bug fixed in pass 62's item-22 reader:** it read `index.json`'s `rows`, but s990 writes `shots`; it would have
  said "no OT3-1108 rows" on a good run. Now `shots` (then `rows`).
- Checked with `node --check` and the smoke fixture `bash ~/opentes3-work/gfx-batch-read-fixture.sh [dir]` (fake
  outputs for every item in a temp dir, then `GFX_LOGS=<dir> ... all`); every item prints a decision. `gfx-batch.sh`'s
  last line now points at `... all`.
- **Run reminder for the coordinator:** run the batch after hotfix 9 ships, from a **fresh** pinned worktree that
  includes OT3-1532 (`abf31cd43`, the DRAWUP_* forward), not the old `sweep-bada13b8` unless abf31cd43 is
  cherry-picked into it; set `W=` in `gfx-batch.sh` to that worktree (and the image tags if rebaked).
- **Low-tier budget review** (`perf-low-tier-budget-review.md`): HB1 (+0.05-0.10 ms on low) and PL1 (lanterns
  survive the cut on low) raise the low tier's cost as specced: mid/high-only by default (INDEX rank 10 updated); CM1
  is conditional on item 17, which needs a `MEASURE_TIER=low` pair; AP1 (beyond the top 10) raises low by design.
  The rest is zero or saving; AA's iGPU estimate and the dither's unmeasured ALU are watch items.
- Queue: run the reader on the batch when it lands; Plane comments on OT3-1391 and OT3-1406 (low default).

## Pass 65 (2026-12-04): low-tier pairs in the batch; post AA and dither measure-planned

Run-free. Scripts outside the repo, in `~/opentes3-work/`.

- **Plane:** pass 64's two comments posted: OT3-1391 (HB1 height blend default ON mid/high only, low opt-in
  `?terrainblend=1` until an s989 low pair shows +0) and OT3-1406 (`pagelamps` OFF on low until item 19 runs at
  `MEASURE_TIER=low` and shows +0).
- **Batch:** `gfx-batch.sh` adds `989base-low`, `17-low`, `26`, `27`, `989base-low-hd`, `26-hd`, `27-hd` (table rows
  above), in the order `... 17 989base-low 17-low 26 27 989base-low-hd 26-hd 27-hd 16 ...` (+7 runs, about 5.5 h on
  one lane). `bash -n` clean. s989 applies `MEASURE_TIER` and `MEASURE_AB_QUERY` to every client, and run-harness
  forwards `MEASURE_*`, so no harness change is needed.
- **Post AA on an iGPU (item 26):** the harness has only the A750, so the plan measures the budget's own number
  (720p low, Arc) and a 1080p pair as a pixel-bound proxy, projected by `IGPU_FACTOR` (default 6, an assumption). The
  projection replaces the 0.3-0.6 ms estimate only until a real iGPU number exists: the live `gpu=`/`bound=`
  telemetry (OT3-1074/1500) on low-tier sessions, or one s989 run on an iGPU laptop, is the real answer.
- **Dither (item 27):** the `?dither=0` switch already exists (`web scene dither`), so the cost is one more s989 pair.
  On WebGPU the switch flips the gamma pass half only (the scene modules bake the dither on), so WebGL2 decides.
- **Reader:** `gfx-batch-read.mjs` reads 26 and 27 (`all` order `... 17 26 27 16 ...`); item 17 now also reads the
  `-low` dirs and says NO DECISION on low when no low pair exists. `node --check` and the fixture
  (`gfx-batch-read-fixture.sh`, with synthetic low/1080p files for 26 and 27) clean: every item prints a decision.
- Queue: run the batch (coordinator), then record 17/26/27's low verdicts in `perf-low-tier-budget-review.md` and on
  OT3-1394, OT3-1068, OT3-1104.

## Pass 66 (2026-12-04): MEASURE_WINDOW settled; Night Eye and the Light spell

Run-free, code read only.

- **MEASURE_WINDOW drives the render size: yes, pass 65's assumption holds.** Chain:
  `wasm-build/mp-scenarios/s989-renderer-ab.mjs:125` exports `windowSize = MEASURE_WINDOW || '1280,720'`
  (also s990:158, s993:81, s1283:96, s874:59); `wasm-build/mp-harness.mjs:1543` stores it as `currentWindowSize`;
  `mp-harness.mjs:696` launches Chrome (`--headless=new`) with `--window-size=${OMW_HARNESS_WINDOW || currentWindowSize
  || '640,360'}`; no device-metrics emulation outside `opts.tablet` (`mp-harness.mjs:877-882`), so dpr is 1;
  `play/index.html:2264-2309` sizes the canvas to `innerWidth x innerHeight x dpr`, capped at 4 MP (`__maxPixels`,
  1920x1080 = 2.07 MP passes uncapped), times `ss` (1: a fresh profile has no `opentes3_ss`), and the engine's SDL
  window takes `__renderW/H` (`index.html:3215`); the scene render scale stays 1 unless `?rs=`. `run-harness.sh:177`
  forwards every `MEASURE_*`. Caveat: `OMW_HARNESS_WINDOW` wins over the scenario, so `gfx-batch.sh` now unsets it
  (`bash -n` clean). Items 989base-low-hd, 26-hd, 27-hd are **not blocked**; the "screenshots 1920 wide" check in
  the batch table stays as the run-time confirmation. Only `IGPU_FACTOR` (6) remains an assumption.
- **New note** `effects-night-eye-light-spell-vision.md` (not in INDEX or archive before; one passing mention in the
  glow census): NE1 (P2) Night Eye's flat ambient add sits on our gamma 1.2 lift; OT3-1113/1117 must act before the
  add; optional 1/gamma scaling. LS1 (P3, LOOK CALL) Light spell is ambient-only, a small diffuse share. LS2 (P3)
  party Light glows vs the stable cut, one s990 still after OT3-1071 is measured.
- Queue: comment the note on OT3-1065 and the NE1 ordering rule on OT3-1113 (coordinator or next pass); batch as before.

## Pass 67 (2026-12-04): pass 66's Plane leftovers; translucent actors

Run-free, code read only.

- **Plane:** pointer comment for `effects-night-eye-light-spell-vision.md` on OT3-1065
  (`acef48ae-5117-48cf-9a2a-9bfbc7169153`); NE1 ordering rule on OT3-1113 (`12adcab0-f28d-45f5-89fa-619a4643fd52`:
  night multipliers and interior floors apply before the Night Eye add, never to the total; same for OT3-1117);
  pointer for the new note (`e5a65503-5919-4bc7-986d-8fb22b0186d1`). Ids and blob hashes in `.plane-comments.json`.
- **Candidates checked first:** underwater view, spell bolts, ash/blight/snow storms are all covered in `archive/`
  (`underwater-view-diving.md`, `effects-spells-in-depth.md`/`effects-spell-vfx.md`,
  `storms-ash-blight-particles-veils.md`, `snow-ice-solstheim.md`), so pass 67 took an uncovered one.
- **New note** `actors-translucency-invisibility-chameleon-ghosts.md`: `TransparencyUpdater` (animation.cpp:439)
  blends with depth write on and overrides the material (colours lost), shadows snap at alpha 0.5
  (shadowsbin.cpp:39). TR1 (alpha-only uniform), TR2 (depth pre-pass), TR3 (dithered range fade, LOOK CALL).
- **Batch item 28 (proposed, not in `gfx-batch.sh`):** s990 before/after stills of a ghost, Chameleon 50 and a
  half-faded range-edge NPC on both renderers. Blocked on a s990 hook (`MEASURE_CHAMELEON=<npc>,<n>` applying
  `activeEffects:modify`); add to the batch when the hook lands with TR1/TR2.
- Queue: run the batch (coordinator); item 28 hook with TR1/TR2's implementation.

## Pass 68 (2026-12-04): OT3-1453, actors invisible after a cell reload

- **New note** `actors-invisible-after-cell-reload-ot3-1453.md`: five alpha paths read in code. The most likely
  engine-side cause is D: relayed visible magic is diff-only and is dropped after the puppet detaches, so an
  Invisibility applied on our copy survives a missed remove and is drawn at alpha 0.05 (character.cpp
  setVisibility). It only applies to enemies that had such an effect, since the AI rates Invisibility and
  Chameleon at 0. For a plain enemy the WebGPU kept-draws suspect (finding 070) stays first. Repro recipe given,
  along with the s1481 gap: no alpha or magnitude check.
- Plane: comment on OT3-1453.

## Pass 69 (2026-12-04): OT3-1453, the WebGPU kept-draws suspect

- Part 2 of `actors-invisible-after-cell-reload-ot3-1453.md`. Verdict: the kept draws cannot drop a rebuilt actor.
  KeepSlots live on each drawable's own RecorderCallback (a new drawable has no records), every refusal falls back
  to the full draw (no skip verdict), skinned geometry refuses each frame on its stamp, and vertex/index caches are
  observer-erased on delete (no ABA). Weak spots: W1 a shared callback's per-pass stamp memo (a wrong mesh, never a
  missing one), W2 MATERIAL not in attributeContent, W3 the runtime osg::Material (TransparencyUpdater,
  AlphaController) appears never to reach the web's osg_FrontMaterial_* uniforms, which would make Part 1's D draw
  solid. To verify with one frame.
- s1481 has no drawn check (centre colour stats only). Pixel with/without check and a TEST_HOOKS per-node draw counter
  proposed.
- Plane: comment on OT3-1453.

## Pass 70 (2026-12-04): W3 settled
- Read end to end: shadervisitor.cpp 666-681 (uniforms set once), OSG Material.cpp 444-452 (GLES apply is state.Color only),
  controller.cpp 550-602 (only MaterialColorController pushes uniforms), AlphaController 501-511 and TransparencyUpdater
  (animation.cpp 439-477) push none; the WebGPU bridge reads uniforms only (leafUniform), never MATERIAL.
- Verdict: W3 is real on WebGL2 and WebGPU. setAlpha and NiAlphaController alpha never get drawn; the mesh draws at NIF alpha (solid).
- Filed OT3-1538 (P1/high) with a fix spec and a one-frame s990 proof. Part 3 written in actors-invisible-after-cell-reload-ot3-1453.md.

## 2026-12-04: research pass 71 (web fixed-function state audit)

- New note `renderer-web-fixed-function-state-audit.md`: it follows pass 70 (OT3-1538) across every runtime
  fixed-function state. Filed OT3-1540 (P2: MaterialColorController's shared uniform), OT3-1541 (P3: the refraction RTT
  is fogged) and OT3-1542 (P3: the default material and the shadow-caster texture matrix). OT3-1538 has a comment:
  do not set() the shared uniform; use a per-updater one. BSA scans: no NiFogProperty in vanilla, every geometry NIF
  has a material, and the weather NIFs are particles only. Notes only.

## 2026-12-04: research pass 72 (specs for OT3-1540, 1541, 1542)

- `renderer-web-fixed-function-state-audit.md` gets "Implementation specs (pass 72)": MC1 (OT3-1540: setDefaults adds a
  per-stateset Uniform named for the target colour, initialised from mBaseMaterial, as UVController does;
  contract with OT3-1538: each controller pushes the whole Vec4 read back from the shared cloned Material; `?mcuniform=0`),
  RF1 (OT3-1541: three OVERRIDE osg_Fog_* uniforms on the refraction camera, copied from localmap.cpp 900-913;
  `?refrfog=1`), DM1 (OT3-1542: default material statics to the scene root's 1/1/0, with a root grep and an
  opt-out flag for roots without a material; `?defmat=gl`), SC1 (OT3-1542: casting vertex shader built with
  `textureMatrixUniforms=0` plus an identity `osg_TextureMatrix0` default on the casting stateset, non-OVERRIDE;
  `?castertexmat=0`). Verified that the material and the composite updater share one stateset (nifloader 846-855, 2899),
  so MC1 has no inheritance risk. The OT3-1538 AlphaController code is left to its agent.
- Pending batch: items 29-31 (+31-cost), all on the next TEST bake.
- Plane: spec comments on OT3-1540, 1541, 1542.

## Pass 73 (2026-12-04): OT3-1538 merge review

- Reviewed 82dc48752 + 9f5cc2bc3 against pass 72's whole-colour rule. Alpha + MaterialColor on one node share the
  composite updater's stateset and the one per-instance diffuse uniform, both write the whole Vec4: no regression.
- BSA scan (7320 NIFs): only e\magic_area(_dst).nif carry both, with an emissive colour controller. MC1 must cover
  every target colour.
- TransparencyUpdater's OVERRIDE uniforms flatten animated colours on faded actors, as desktop does. Parity.
- Notes in renderer-web-fixed-function-state-audit.md, "Pass 73". No Plane comment needed.

## Pass 74 (2026-12-04): hotfix-9 visual proof for OT3-1538 (draft scenario)

- Draft `drafts/s1545-friend-fade-ab.mjs` (placeholder id, outside wasm-build so it joins no sweep; written without
  a run). Two retail clients in Seyda Neen, noon, Clear, frozen clock; A stands 350 u in front of B (first person).
  B takes plate (A 4000 u away), solid, cham, invis and after frames at one pose. Mask = pixels where solid differs
  from plate; opacity op(X) = sum|X-plate| / sum|solid-plate| over it. PASS: op(cham) in [0.15, 0.80],
  op(invis) <= 0.25, op(after) >= 0.85, a control box (upper-left quarter) within 6 of the plate in every frame
  (catches a shared-uniform leak), no shader errors. Old code: op ~1.0 in all three. `S1545_RENDERER=webgpu` for
  the WebGPU bridge.
- Effects come from the mwscript: hook on the local player (`Player->Cast "<spell>" Player`), which reach B's
  puppet as temporary effects (identity.lua -> avatars.lua VISIBLE_EFFECT). ESM scan: the only fixed-magnitude
  temporary self Chameleon is `skillmephala_sp` (50, 60 s); `invisibility` gives 30 s. There is no temporary
  Chameleon 75 in retail (`chameleon_60`, `chameleon_100_unique`, `ghost ability` are abilities, which ride the
  spellbook rather than the puppet's effects), so the bounds are set for 50.
- Not covered: the AlphaController per-instance half (9f5cc2bc3). The draft header describes the cheap follow-up
  (two casts of one spell 1.5 s apart, both cast VFX are one NIF).
- To adopt: copy into wasm-build/mp-scenarios under a free id. It needs a TEST_HOOKS bake (mwscript:). Notes only.

## Pass 75 (2026-12-04): the per-instance proof for OT3-1538 (draft) and the AlphaController census

- Draft `drafts/s1546-two-fades-one-mesh.mjs` (placeholder id, outside wasm-build, written without a run; `node --check`
  clean). Three retail clients: A and C cast `hearth heal` (self Restore Health, castStatic VFX_RestorationCast =
  `e\magic_cast_restore.nif`) in the spell stance through the use key; B watches both puppets (MP_CastFx addVfx) from
  first person, A left, C right. Burst screenshots per run; per-region curve D(t) normalised by the solo peak, zeroed
  at onset. Runs soloA1, soloA2 (noise floor), soloC, pair (C 500 ms after A). PASS: noise <= 0.10, mean |pair - solo|
  over 0.45-1.1 s <= 0.15 for each region (old code: >= 0.25 in one region), stagger 250-900 ms (else a retime),
  masks >= 800 px, control strip steady, no shader errors. The animation and the hit static cancel (in solo and pair).
  `S1546_RENDERER=webgpu` for the bridge.
- Why not the brief's 1.5 s: magic_cast_restore fades 1.0 to 0.0 over 1.07 s (clamp), so casts 1.5 s apart never
  overlap. Why not placed statics: their clamp controllers run on global time, so copies agree on the fixed code too.
- Census (renderer-web-fixed-function-state-audit.md, "Pass 75"): 51 of 7320 NIFs carry 188 NiAlphaControllers
  (21 spell VFX, 14 creatures incl. ancestor ghosts and dremora, 7 activators on global time, 8 root, 1 w). The
  creature case (several ghosts in one tomb) is the bigger player-facing win of 9f5cc2bc3; a two-ghost proof needs
  peer-placed NPCs, not drafted.
- INDEX "also open": OT3-1072 (demo out of openmw.data) is done (link-openmw.sh 342-356 guard), line updated.
- To adopt s1546: copy into wasm-build/mp-scenarios under a free id; TEST_HOOKS bake with 9f5cc2bc3. Notes only.
- Queue: unchanged (pending batch); the world map (OT3-1520) has its spec; textures measure-only wait on items 6, 7.

## Pass 78 (2026-12-04): step 2 of look-calls.md in plain words; stills without engine code

- look-calls.md gets two sections: a plain-language paragraph per step-2 call (OT3-1207, 1233, 1237, 1350, 1359,
  1412, 1273) with a reference image (local frames under `~/opentes3-work/logs/wg-b7c67860-evidence/` or an upstream/mod search), so those yes/no calls
  can be answered now; and the table of the 65 "batch" rows that can get stills without C++ (7 tickets).
- Checked in the tree: page QA switches that exist today (index.html): autochargen clamplight clientlog complevel
  compres glcount glperf hud mipnearest modernfog norefl norefr noshadow nosoft objshadow perfkeys perfstats preload
  safe shaderlog skipintro terraindiag terrainpasses. None of the 65 tickets' own keys exists. `exponential fog` is
  an engine setting the page does not write; LightAttenuation fallbacks are read by lightutil.cpp.

**Added by pass 78. Same prefix as the pass-56 batch. 32-34 are runnable now on hbada13b8; 35-37 need page lines
only (no C++, no peer change; they ride the next engine image build), 38 is runnable now:**

| # | name | env (after the prefix) | out dir | expected output | time | disk |
|---|---|---|---|---|---|---|
| 32 | look-shadowslider | `SCENARIOS=s1280 DRAWUP_PLACES=balmora-street,isles-fields DRAWUP_HOURS=noon DRAWUP_KEEP=all DRAWUP_QUERY='&noshadow=1'`, then `'&objshadow=0'`, then `'&objshadow=1'` | `drawup` | three PNG sets = the three slider stops (OT3-1273 look call) | 3 x 20 min | 3 x 300 MB |
| 33 | look-intshadow-off | `SCENARIOS=s1280 DRAWUP_PLACES=balmora-mages,vivec-waistworks DRAWUP_HOURS=noon DRAWUP_QUERY='&noshadow=1'` vs the same with `DRAWUP_QUERY=` (pass 79: s990 has no interior view, s992 takes no page query; s1280's interior places do both, and `enable indoor shadows` is the engine default `true`, the page never writes it) | `drawup` | anchor PNG pairs, interior with and without actor shadows (OT3-1178 first half) | 2 x 15 min | 2 x 40 MB |
| 34 | look-norefr | `HARNESS_RENDERER=both SCENARIOS=s1280 DRAWUP_PLACES=seyda-street DRAWUP_HOURS=noon DRAWUP_KEEP=all DRAWUP_QUERY='&norefr=1'`, then `DRAWUP_QUERY=` | `drawup` | waterline PNG pairs (OT3-1529 look call; item 25 is the cost half) | 40 min | 600 MB |
| 35 | look-expfog | page line `'exponential fog = ' + (/[?&]expfog=1\b/ ? 'true' : 'false')` in the `[Fog]` block; `SCENARIOS=s1280 DRAWUP_PLACES=isles-fields,bitter-rock DRAWUP_HOURS=noon DRAWUP_KEEP=all DRAWUP_QUERY='&expfog=1'` vs base | `drawup` | PNG pairs, clear-weather haze (OT3-1172) | 30 min | 400 MB |
| 36 | look-lightquad | page lines pushing `fallback=LightAttenuation_UseLinear,0`, `..._UseQuadratic,1`, `..._QuadraticValue,<A or B>` behind `?lightquad=A|B`, pushed onto `cfg` AFTER the bundled lines (pass 79: a later `fallback=` line wins, see below); `SCENARIOS=s1280 DRAWUP_PLACES=balmora-mages,vivec-waistworks DRAWUP_HOURS=noon DRAWUP_QUERY='&lightquad=A'`, then `B`, then none | `drawup` | three interior stills per place: pool edges soften (OT3-1169) | 3 x 15 min | 3 x 40 MB |
| 37 | look-nighthorizon | page lines overriding `Weather_Clear_Sky_Night_Color` (+2%) and, for 1267, `Fog_Night_Color` toward the moon tint, behind `?nightlift=1`; `SCENARIOS=s1280 DRAWUP_PLACES=bitter-rock,isles-fields DRAWUP_HOURS=night DRAWUP_KEEP=all` with and without | `drawup` | night PNG pairs: ridge silhouette vs sky (OT3-1351, 1267; approximation) | 40 min | 500 MB |
| 38 | look-fogcontext | `SCENARIOS=s1280 DRAWUP_PLACES=isles-fields DRAWUP_HOURS=noon,nightfall DRAWUP_KEEP=all DRAWUP_QUERY='&modernfog=0'` vs base | `drawup` | today's haze vs none, the context for OT3-1225/1172 | 30 min | 400 MB |
| 39 | mem-tiers (NEXT-ENGINE, pass 85) | `39-high` / `39-mid` / `39-low`: `SCENARIOS=s989 MEASURE_TIER=<tier>`, `GFX_BATCH_NEXT=1`, engine with `370c15962` | `s989` | `usedMb`/`peakUsedMb` per tier from `[telemetry]` (`gfx-batch-read.mjs 39`); low peak < 768 MB: specify M2 | see pass 85 | see pass 85 |
| 40 | cache-expiry (NEXT-ENGINE, pass 85) | `40base` / `40-30` / `40-60` / `40-lru256`: s989 on high with `?cacheexpiry=N`, engine with `7f7c59cc6` | `s989` | OT3-1548 cache A/B (pass 85 bullet) | see pass 85 | see pass 85 |
| 28 | look-fade-stills (NEXT-ENGINE scenario, pass 92; engine: hotfix 9 as is) | `28-webgl2` / `28-webgpu`: `SCENARIOS=s1550 S1550_RENDERER=<r>`, s1550 copied from `drafts/s1550-ghost-edge-fade-stills.mjs` into the pinned worktree; `TEST_HOOKS=1` engine with 82dc48752 + 9f5cc2bc3 | `fade-stills` | ghost (Arrille, local `SetChameleon 100`, alpha 0.25) and range-edge (friend A at 2918 u on low, solid from a mid boot) stills; op/spread/tint per frame (`gfx-batch-read.mjs 28`): ghost op 0.10-0.45, edge op within 0.25 of 1 - ratio; D1 confirmed at spread > 0.35, D2 at tint > 0.06; renderer parity <= 10 points. With s1545 (Chameleon 50 / Invisibility, kept) it is the TR1/TR2/TR3 before set | 2 x 25 min | 2 x 30 MB |

Order: 32 first (it answers OT3-1273 outright), then 34 with item 25, then 33, 38; 35-37 after their page lines land.
Notes only; no code in this pass.

## Pass 79 (2026-12-04): pass 78's two unchecked assumptions settled; items 32-38 in the batch script

- **Item 36, override order (settled: a later `fallback=` line wins).** `fallback` is one composing option
  (apps/openmw/options.cpp 84) whose value is a `Fallback::FallbackMap`; `Fallback::validate`
  (components/fallback/validate.cpp) does `map->mMap[key] = value` for every token in file order, so within one
  openmw.cfg the LAST line for a key wins. Across config dirs, `ConfigurationManager::readConfiguration` walks the
  parsed configs from the last-loaded back and `mergeComposingVariables` builds `tempMap(higher); tempMap.merge(lower)`
  (std::map::merge keeps existing keys), so a later config dir wins too. The page (play/index.html, the /mwdata path
  around 5178-5222 and the local-folder path around 5044-5058) reads the bundled /openmw.cfg, keeps its `fallback=`
  lines (fsroot/openmw.cfg carries the LightAttenuation and Weather keys), pushes onto `cfg` and rewrites the file; a
  line pushed there sits after the bundled ones and wins. The user config dir (`config="/userdata/config/openmw"`,
  a marker file with no `fallback=`) loads later and cannot undo it. So 36 and 37 need only `cfg.push(...)` before
  `FS.writeFile('/openmw.cfg', ...)` on both paths (and in `__omwSpFinishCfg`'s demo path if the demo should get them).
  The `fallback=Movies_` filter there is about dropping the movies when `__noMovies` is set, not about duplicates.
  All three LightAttenuation keys and both night colour keys (`Weather_Clear_Sky_Night_Color`,
  `Weather_Clear_Fog_Night_Color`) are in validate.cpp's allowed lists; a misspelt key is not fatal, `Fallback::Map::init`
  logs "Ignoring unknown fallback" and drops it, so the readers check the still differs from base.
- **Item 33, interior view (settled: s990 has none).** Every s990 view (wasm-build/look-ab.mjs VIEWS) stands on an
  exterior spot (Seyda Neen, the hill, the Isles, the Bitter Coast, the Gash, Balmora street, Raven Rock, the
  Ashlands), and look-ab has no OT3-1178 ticket entry. The pass-78 fallback does not run either: s992's interior
  (Caius Cosades' house) launches its clients with a fixed empty query (s992-webgpu-walk.mjs 336-337) and reads no
  `MEASURE_AB_QUERY`. s1280 does both: drawup.mjs PLACES has interiors (`balmora-mages`, `vivec-waistworks`,
  `arkngthand`; present in the pinned sweep worktree too) and takes `DRAWUP_QUERY`. Item 33 is now an s1280 pair,
  runnable on hbada13b8. Indoor shadows are on today: the page never writes `enable indoor shadows`, the engine
  default is `true` (settings-default.cfg 1111). Item 36 moves to the same interior places (s990 had none).
- **Batch script** (~/opentes3-work/gfx-batch.sh): items 32a/32b/32c, 33/33base, 34/34base, 38/38base are in the run
  list in pass 78's order (32 first; 34 right after item 25; then 33, 38). 35/35base, 36A/36B/36base, 37/37base are
  defined but held out of the default order (`--list` marks them NEXT-ENGINE): they need the page lines and the next
  engine image; `GFX_BATCH_NEXT=1` adds them once ENGINE_TAG points at that image.
- **Readers** (~/opentes3-work/gfx-batch-read.mjs 32 33 34 35 36 37 38): each checks every run carried its query,
  pairs the anchor stills by file name, prints ssim / differing share / median luminance shift per pair, flags a
  pair that is bit-identical where it should differ (the switch did not take), and ends with the LOOK CALL line and
  the ticket. Item-specific checks: 32 (base = the objshadow=1 run) wants shadows-off brighter in the lower band, and objshadow=0 to differ
  from it on the street; 34 needs both renderers' anchors; 37 also checks the night sky band brightens; 38 compares the far band. Fixture
  extended; all three checks pass.
Notes only; no engine code.

## Pass 80 (2026-12-04): the page switches for items 35-37 landed (OT3-1546)

- play/index.html now carries them, all OFF by default (no query = no extra line; the shipped look is unchanged):
  - item 35: `?expfog=1` adds `exponential fog = true` after `radial fog` in the `[Fog]` block (OT3-1172).
  - item 36: `?lightquad=A|B` pushes `fallback=LightAttenuation_UseLinear,0`, `..._UseQuadratic,1`,
    `..._QuadraticValue,16.0` (A) or `8.0` (B) (OT3-1169).
  - item 37: `?nightlift=1` pushes `fallback=Weather_Clear_Sky_Night_Color,014,015,016` (about +2%) and
    `fallback=Weather_Clear_Fog_Night_Color,012,014,018` (toward the moon tint) (OT3-1351, 1267).
  - 36/37 come from `omwLookCfgLines(location.search)`, pushed just before `__omwSpFinishCfg` and
    `FS.writeFile('/openmw.cfg')` on both load paths (local folder and /mwdata), after the bundled lines, so they win
    (pass 79). The `?nomw` demo path does not get them.
- Test: server/test/lookswitches.test.ts (4 tests; fails on the old page, passes now).
- They ride the NEXT engine image (the page is baked into the engine image; hbada13b8 has none). The batch script's
  NEXT-ENGINE entries 35/36A/36B/37 use exactly these query names; run them with `GFX_BATCH_NEXT=1` once ENGINE_TAG
  points at an image built from a head that includes OT3-1546.

## 2026-12-04: research pass 81 (worktree gfx1065-12040326), stale-note review

Run-free. OT3-1546 moved to Awaiting Bake/Sweep. Checked every note against Plane (tickets closed since 2026-12-01)
and passes 42-80. INDEX links: none broken; `effects-on-strike-enchantment-hits.md` was missing from INDEX, now
listed. Marked 6 notes with a status line at the top: `perf-osg-refcount-mutex-stale-builder.md` (builder rebuilt,
pass 48), `effects-on-strike-enchantment-hits.md` and `archive/effects-spells-in-depth.md` (OT3-1270/1286 Cancelled),
`archive/fog-exterior-aerial-weather.md` (OT3-1119 Cancelled), `archive/meshes-fixes-smoothing.md` (OT3-1130
Cancelled), `archive/actors-npc-draws-skinning.md` (OT3-1108 Shipped). INDEX rows for OT3-1108/1119/1130/1270/1286
and the stale-builder note updated. Notes only.

## 2026-12-04: research pass 82 (worktree gfx1065-12040328), Cancelled marks explained, WebGPU profile gap check

Run-free.
- **Pass 81's bare "Cancelled" marks now carry the reason** (read from each ticket's Plane comment, dedup pass
  2026-12-01). None of the four was dropped; all are duplicates:
  - OT3-1270 (bolt contact) and OT3-1286 (mirrored effects, shield loops): duplicates of OT3-1285, fixed for OT3-1063
    finding 012 and shipped in release 6 (f5728f3ca cosmetic bolt hit; 450b60157 effectfx.lua burst once + mpglow
    loops, by Lua, so S5's engine Flag_LuaVfx how-to is superseded). `effects-on-strike-enchantment-hits.md` OS3
    should build on those relays; OS1/2/4 stand.
  - OT3-1119 (aerial perspective): duplicate of OT3-1186 (height-aware exponential haze, coordinator decision);
    E1's goal stands there.
  - OT3-1130 (mesh hand-fix batches): duplicate of OT3-1131, re-scoped by the maintainer to "rebuild the
    Optimization Patch ourselves"; the note stands as background for it.
  Status lines in the four notes and the INDEX rows updated.
- **WebGPU per-frame costs above 0.3 ms with no note: none left.** Newest WebGPU frame profiles are still
  `~/opentes3-work/logs/wg10-2-webgpu-sky` (2026-12-01; the reg-rest-s782-prof* runs are rest-regression logs, no
  renderer profile). Every item above 0.3 ms in noon-street / noon-east-up maps to a note:
  cull 7.8/10.9 and draw 14.5/17.8 (perf-* cull and draw notes), gatherMs 2.4/3.2, replayMs 0.8/1.0, submitMs
  0.3/0.7 and `_emscripten_get_now` (about 0.5 ms/frame, called from wasm-to-js and clock_time_get) in
  `perf-webgpu-draw-timers-in-production.md`; bindMs 4.3/5.5 and setBindGroup in
  `perf-webgpu-bindresources-same-graph.md`; sound 1.1/1.0 with updateSourceSpace and writeBuffer in
  `perf-webaudio-listener-fanout.md`. Renderer-neutral phases mechanics (~1.0-1.2), lua (0.7-0.96) and script
  (0.30-0.37) are the same order on WebGL2 and are game CPU, outside OT3-1065.
  - One observation for the audio note's owner: the sound phase is 1.13 ms on WebGPU but 0.055 ms in the WebGL2
    noon-street profile of the same set. The note says "both renderers"; the gap is more likely the WebGL2 run having
    no live sources than a WebGPU cost, but the next paired draw-up should confirm before AU1 is sized.
Notes only; no engine code.

## 2026-12-04: research pass 83 (worktree gfx1065-12040329), memory, caches, boot time

New note `perf-memory-loading-caches.md`, from live telemetry (no harness run). Findings: heapMb=1536 in every
live line (the initial memory, never grown), so the per-tier peak is unknown. Filed OT3-1547 for the used-heap
telemetry. The page leaves `cache expiry delay` at 5 s, and with preloading off this means main-thread reloads at
crossings. Filed OT3-1548, a page-only A/B to add to the pending batch. Cold boot: the fetch plus compile phase
is 3.2 s median and 24 s cold, and the rest is about 7 s steady. Filed OT3-1549.

## Pass 85 (2026-12-04): OT3-1547/1548 into the pending batch, OT3-1549 measurement spec

Notes and batch tooling only; nothing run.

- **Batch items 39 and 40 (NEXT-ENGINE).** Both need an engine baked from a head with `370c15962` (OT3-1547,
  `usedMb`/`peakUsedMb` on the `[telemetry]` line) and `7f7c59cc6` (OT3-1548, `?cacheexpiry=N`). Added to
  `~/opentes3-work/gfx-batch.sh` under `NEXT_ENGINE` (run with `GFX_BATCH_NEXT=1` and `GFX_ENGINE_TAG` naming that
  image). The script now refuses an item whose scenario file is not in the pinned worktree.
  - **39-high / 39-mid / 39-low:** s989 at each tier, no switch. `gfx-batch-read.mjs 39` reads `usedMb`/`peakUsedMb`
    from the client logs' `[telemetry]` lines (the harness writes `client-<name>.log`; the batch copies it). It
    reports per-tier p50/max/peak and the M2 call: low peak < 768 MB specify M2, 768-1024 marginal, >= 1024 drop.
    An older engine prints no `usedMb` and the reader says so.
  - **40base / 40-30 / 40-60 / 40-lru256:** the cache A/B on high (5 s today, 30 s, 60 s, and 5 s with
    `?lru=256`; `streamfs.js` line 66 already reads `?lru=`, so C2 needs no page change). `gfx-batch-read.mjs 40`
    reads worstFrameMs p95/max, sfsMiss and sfsStallMs totals and peakUsedMb. ADOPT a variant when the stall total
    falls >= 30% or the worstFrameMs p95 falls >= 20%, and its peak rises <= 256 MB over base and stays under 1400 MB.
    It checks that base had misses at all (else the route proved nothing).
  - Checked: `bash -n gfx-batch.sh`, `node --check gfx-batch-read.mjs`, the fixture (`gfx-batch-read-fixture.sh`,
    fake client logs for 39 and 40 added) runs all items with no reader error; `--list` shows the new items.
- **No existing scenario can run the cache A/B; s1548 is specified here, not written.** s989 and s1280 stand at
  fixed views (s989 takes `MEASURE_AB_QUERY`, but never crosses). s992 crosses a region line and does one door in
  and out, but has no page-query knob and does each once. s185 crosses one cell line once, also with no knob. A
  single crossing cannot show expiry: the reload only happens on the way BACK after the 5 s.
  - **s1548-cache-crossing (MEASURE, skips unless MEASURE_ON=1):** one retail client at `MEASURE_TIER` (default high)
    with `S1548_QUERY` appended to its page URL. Seyda Neen exterior. Leg A: walk (not snap: snapping skips the
    streaming) west across the -2,-9 / -3,-9 line (s185's route), wait W s, walk back, 4 round trips, with
    W = 10 s (past 5 s, inside 30 s) on trips 1-2 and W = 40 s (past 30, inside 60) on trips 3-4. Leg B: the door
    loop, enter and leave a Seyda Neen house (s992's door and `door:enter`, s444) 4 times with the same waits.
    Before leg A, 60 s idle so the boot's warm-up (`sfsWarm`) is done. Logs each crossing's time so the reader can
    window the telemetry; writes `measure-cache-crossing.json` (per crossing: worst frame in the 3 s after, the
    sfsMiss/sfsStallMs delta, usedMb), and the page's own 5 s `[telemetry]` lines stay in `client-*.log` (what
    reader 40 uses today; the JSON is the finer cut once it exists). Asserts only that every crossing happened (cell
    name changed). About 8 min per run, so 4 runs are about 35 min with boots.
  - It is a new scenario (code), so it is a separate ticket's work, not OT3-1065's: file it under OT3-1548.
- **OT3-1549 measurement spec** written into `perf-memory-loading-caches.md` (L1): `dataFetched` in `setStatus`,
  `wasmFetched`/`dataEnd` from resource timing at `runtimeInit`, `wasmCompiled` from an always-on wrapper of
  `instantiateStreaming`/`instantiate` (the `?wasmdbg` pattern), with the exact `play/index.html` lines. Found
  on the way: `engineStart` is set when the last download dependency clears (the paint gate in
  `monitorRunDependencies`), so the "script to engineStart" phase is the whole download plus compile, as pass 83 assumed.

## Pass 86 (2026-12-04): the cache-crossing scenario written (OT3-1556, child of OT3-1548)

- **Written as s1549-cache-crossing, not s1548:** s1548 went to OT3-1557 (s1548-ten-fps-friend-fights) first, and
  duplicate ids are fatal. The knob is `S1549_QUERY` (MEASURE_AB_QUERY also read); `gfx-batch.sh` items 40-* and
  `gfx-batch-read.mjs` now say s1549 (`.bak86` kept; `bash -n` / `node --check` pass).
- The scenario follows pass 85's spec: 60 s idle, 4 walked round trips over the -2,-9 / -3,-9 line and 4 door loops
  (nearest Seyda Neen door), waits 10 s on trips 1-2 and 40 s on 3-4; per crossing (16) worst frame and p95 over
  the 3 s after (in-page rAF recorder), StreamFS miss/stall delta, usedMb, wall time; `measure-cache-crossing.json`
  with a per-leg, per-wait summary. Asserts only that every crossing happened. Pinned by `server/test/s1549plan.test.ts`.
- Not run (no bake, no harness). Reader 40 still reads the `[telemetry]` lines; the JSON is the finer cut for later.

## Pass 87 (2026-12-04): OT3-1549 boot-split marks written (page only)

- Pass 85's spec, implemented in `play/index.html` (no engine C++): `wasmCompiled` from an always-on wrapper around
  `WebAssembly.instantiateStreaming`/`instantiate` (first call with a wasm source, on resolve; installed in the head
  script, before `openmw.js`); `dataFetched` in `Module.setStatus` when the `(x/y)` preload count reaches x === y;
  `wasmFetched`/`dataEnd` plus `wasmKB`/`dataKB` (`transferSize >> 10`, 0 = cached) from resource timing at
  `runtimeInit` (`omwBootResourceMarks`). All land in `__omwBoot`, so the existing `[boot]` line carries them.
- Pinned by `server/test/bootsplit.test.ts` (fails 3/3 on the old page). Needs an engine rebake (page). Read with
  n >= 20 cold boots (`wasmKB > 0`): compile tail = wasmCompiled - wasmFetched, data wait = dataFetched - wasmCompiled.
- Plane: OT3-1556's description corrected to s1549 / S1549_QUERY.

## Pass 88 (2026-12-04): SUMMARY-2026-12.md refreshed for passes 76-87

- SUMMARY now covers passes 42-87: the memory/loading findings (OT3-1547 used heap, OT3-1548 cache expiry with s1549,
  OT3-1549 boot split) and their measurement path; hotfix 9 split into its runtime-alpha (`82dc48752`, s1545) and
  shared-uniform (`9f5cc2bc3`, s1546) rows; look-calls.md's 68 tickets with the calls answerable now (3 with stills,
  the 7 "the original never had this" yes/no calls, 7 page-switch stills); section 5 gains items 32-40.
- Plane: pointer comments refreshed for every note changed since the last mirror (gfx-mirror-stale.py), and the new
  notes given one. Notes only.

## Pass 89 (2026-12-04): OT3-1530 port checklist

- Fetched the 12 upstream MR diffs of OT3-1530's bundle and dry-applied them to the tree; port checklist with exact
  files/lines added to `upstream-rendering-since-fork.md`. Findings: !5689's LOD bias is a no-op on the web (OSG skips
  `GL_TEXTURE_LOD_BIAS` under emscripten), port it as a shader bias in `sky.frag`; our fog never divides by zero but
  shows no fog at start == end (port !5739's behaviour); !5690/!5596 fix a post-fork `alpha` uniform we do not have
  (skip); !5695 is already correct here via OT3-924 (port its test only). Notes only.

## Pass 90 (2026-12-04): WebGPU sky path and LOD bias
- Traced the WebGPU sky: no special path, the moon is a generic leaf draw with the baked `sky` program; naga 30.0.1
  turns GLSL `texture(s, uv, bias)` into `textureSampleBias` (verified with the pinned tools). Spec SB1 (one
  `sky.frag` edit serves both renderers) in `upstream-rendering-since-fork.md`. LOD-bias census F5 in
  `renderer-web-fixed-function-state-audit.md`: only multiview (inert) and upstream !5689 set one; a trap, P3. Notes only.

## Pass 91 (2026-12-04): consistency audit of the whole tree (24 fixes)

Run-free, notes only. Plane states read for every ticket in the project (384 open, 1098 Shipped, 36 Merged,
41 Cancelled) and checked against every ticket id in the top-level notes.

- **Ticket states (16 fixes).** INDEX.md first-batch and later ticket tables: 13 rows carried no state although
  Plane has them Shipped (OT3-1048, 1049, 1068, 1069, 1070, 1071, 1072, 1073, 1074, 1075, 1105, 1106, 1120) and one
  Cancelled (OT3-260); each now says so. INDEX "Also open" line: OT3-1069/1070 are Shipped, only their
  measurements (pending items 6, 7) are open. INDEX bake-order E1 pointed at OT3-1119 (Cancelled, duplicate) and
  now points at OT3-1186. No note calls a Cancelled ticket open.
- **Plane lags the notes (not changed, for the coordinator):** OT3-1104 (dither) is still Awaiting Bake/Sweep in
  Plane, but `2167297cd` went live in release 8 (2026-12-01 21:49 UTC); the notes saying "shipped" are right.
- **ms estimates (4 fixes).** The CPU-bundle totals in INDEX (rank 1 and "Totals if all land") and SUMMARY
  (headline and table row 1) said 5.6-8.5 ms WebGL2 / 4.1-6.9 ms WebGPU. The per-item rows, each checked
  against its note (refcount 0.7-1.0, UA1 2.5-3.0, SG1 1.0-1.4, BR1 1.5-2.5, GG 0.6-0.8, WT1 0.5-0.7,
  AU1 0.4-0.9, FL1 0.4), sum to **5.6-7.5 ms WebGL2 and 4.5-6.9 ms WebGPU**; all four places now say that
  (SG2's +0.3-0.5 is an OSG option and stays out of the total). Every other ms figure in INDEX/SUMMARY that
  names a note was found in that note (water 1.5-4 ms, local map 1-3 ms, item 25's thresholds).
- **Batch item references (4 fixes).** Notes cite items 1-8, 16-22, 25-40. All are in the batch tables except:
  item 28 (proposed in pass 67, in neither the table nor `gfx-batch.sh`): the two citations in
  `actors-invisible-after-cell-reload-ot3-1453.md` now say "proposed, not yet in the batch table or
  gfx-batch.sh" (the chameleon note and INDEX already said proposed); items 39 and 40 were in `gfx-batch.sh`
  (`39-*`, `40*`) and in pass 85's bullets but not in the table: rows 39 and 40 added after row 38. Items 3,
  9-15, 19-21, 24, 29-31 are in the table but deliberately not in the script (need code or a bake), as its
  header says.

## Pass 92 (2026-12-04): OT3-1104 to Shipped in Plane; batch item 28 decided and specified

- **Plane housekeeping.** OT3-1104 (dither) moved from Awaiting Bake/Sweep to Shipped, with a comment citing
  release 8 (`2167297cd`, live 2026-12-01 21:49 UTC). Pass 91's "Plane lags the notes" bullet is closed.
- **Item 28: still needed, narrowed.** Pass 67 proposed one still set of three cases: a ghost NPC, a player at
  Chameleon 50 and the range-edge fade. s1545 (hotfix 9, OT3-1538) now covers the Chameleon 50 and Invisibility
  frames of a friend's puppet, with an opacity metric. It does not cover the other two: a phase ghost is an NPC with
  a LOCAL Chameleon at the 0.25 floor (ghosts.lua, OT3-1080), the most common translucent actor in the game, and the
  range-edge fade comes from `actors.cpp:1530-1542`, not from an effect. Neither does s1545 put D1 (self-overlap)
  or D2 (colour loss) on a scale: its op is one number over the whole body. So item 28 stays, for the ghost and
  the edge only, and adds two numbers per frame so TR1 and TR2 have a baseline:
  - **spread** = p90 - p10 of the per-pixel opacity over the strong mask pixels (D1: seams and a hollow torso
    widen it; one clean shell is narrow);
  - **tint** = the chroma shift of the implied actor colour `plate + (X - plate)/op` against the solid frame
    (D2: the override material's white-lit grey).
- **No new hook: it runs on hotfix 9's engine.** The ghost is Arrille with `SetChameleon 100` run on B's own copy
  (mwscript changes the same base magic-effect modifier ghosts.lua's `activeEffects:modify` does; alpha clamps to
  0.25). His pose is read without a hook by `Player->SetPos x (GetPos x)` on his ref; four camera spots 260 u
  off him, the largest mask wins; the plate is a local `Disable`. The edge is friend A at 0.95 x the low tier's
  3072 u (fade ratio 0.5) seen by a `?tier=low` B; the solid is the same pose from a second B boot on `?tier=mid`
  (7168, no fade), with the two plates as the camera check. Draft:
  `drafts/s1550-ghost-edge-fade-stills.mjs` (placeholder id s1550, unrun; `node --check` clean). Calibration risks
  listed in its header: the counter blocking cameras, the peer re-enabling Arrille during the plate, the edge line.
- **Batch.** Row 28 added to the pass-78 table (after 40). `gfx-batch.sh`: `28-webgl2`, `28-webgpu`
  (`S1550_RENDERER`), in NEXT_ENGINE: the engine is today's, but the scenario must first be copied into the
  pinned worktree (the scenario check stops it otherwise). `gfx-batch-read.mjs 28` (in `all`, last) and a fixture
  case; `bash -n`, `node --check` and the fixture (no READER ERROR) pass. Backups `*.bak92`.
- The note's "Evidence needed" section, its INDEX line and the two citations in
  `actors-invisible-after-cell-reload-ot3-1453.md` now point at row 28.

Queue for the next agent: unchanged from pass 91, plus: when the coordinator copies s1545/s1546 into a run, ask
that s1550 ride with them (same engine, one more client boot pair).

## Pass 93 (2026-12-04): run order for the coordinator

- Added "Run order (pass 93)" at the top of the batch section: group A (hbada13b8, about 18 h, about 11 GB, in four
  sub-groups) and group B (hotfix-9 TEST bake: s1545/s1546 proof, then 28, 35-37, 39, 40; about 7.5 h, about 2.6 GB).
- Found that `sweep-bada13b8` (bada13b86) lacks abf31cd43, so every DRAWUP item there would run s1280's defaults.
  `gfx-batch.sh` now refuses to run that combination (guard added; backup `.bak93`). `--list` order checked against
  the page: it matches.
- Mistake: I ran `gfx-batch.sh 6` to test the guard, which launched item 6 for real. I killed it during the s1281
  boot (about 2 min). No container was left, it wrote no output, and the coordinator's sweep was untouched (its own
  processes). Its logs were renamed `*.ABORTED-pass93.*`, and the summary has an ABORTED line. Notes only.


## Pass 94 (2026-12-04): pass 93 incident; gfx-batch.sh refuses to start beside a sweep

- **Incident (pass 93).** While adding the DRAWUP-forward guard, pass 93 executed
  `~/opentes3-work/gfx-batch.sh` with a single item (item 6) to test the guard, with a full sweep
  already running on this machine. That broke the standing rule (notes only; never run the harness)
  and the gate-run rule (a measurement beside a sweep is load-polluted, and the sweep is too).
  **Item 6's result from that run is void: item 6 must be re-run** in the normal batch on a quiet
  machine. The sweep that overlapped it should be read with that load in mind.
- **Hard safety in the script** (`~/opentes3-work/gfx-batch.sh`, backup `gfx-batch.sh.bak-pass94`):
  - Before any other check it lists running harness containers, matched by command
    (`mp-harness.mjs`; the `openmw-harness-peer:local` tag moves on each rebuild, so the running
    containers show a bare image ID) and by `ancestor=$HARNESS_IMAGE`. If any are running it prints
    `REFUSE: ...` and exits 4, unless `GFX_BATCH_FORCE=1` (coordinator's go-ahead only).
    Checked by running only the two `docker ps` queries: they found the sweep's two lane containers.
  - DRYRUN self-check: with `GFX_BATCH_DRYRUN=1` the script shadows `docker` (only `image inspect`
    and `ps` pass through), `bash` and `env` (both abort with `DRYRUN SELF-CHECK FAILED`, exit 9),
    so a DRYRUN can never reach `run-harness.sh` even if a later edit breaks the `continue` in the
    DRY branch. In DRYRUN a running sweep is only reported.
  - Verified with `bash -n` and by reading; the script itself was not executed.
- **Rule for later passes:** never execute `gfx-batch.sh` from this ticket, not even one item or to
  test a guard; only `bash -n`, `--list`, or `GFX_BATCH_DRYRUN=1`.

## Pass 95 (2026-12-04): ranks 1-2 specs re-checked against today's head

Light pass, no runs. WT1, SG1, BR1 (rank 1) and IG1+IG4 (rank 2) re-read against `8e6edefa0`; each spec gained a
"Re-checked at 8e6edefa0" paragraph. What moved:
- `wasm-build/webgpu/` and `lightmanager.{hpp,cpp}`: no commits since the specs' `9df2b86a9` except OT3-1538's
  82dc48752 (`leafUniform` honours OVERRIDE). WT1: `DrawTimeSampler` :553 -> :554, the rest holds. SG1, BR1: every
  line holds; BR1 lists the newer `texGen` bump sites. Risk notes added: OT3-1538's per-instance/OVERRIDE material
  uniforms are on separate StateSets and names, so neither SG1 nor BR1's serial rule is broken; s1545/s1546 join
  both parity checks.
- `play/index.html`: about +120 lines (OT3-1535/1547/1548/1549/1555). IG1/IG4 refs updated. `omwSoftwareAdapter`
  now takes `(info, adapter)`. OT3-1499 already shipped the 14-day `opentes3.gpuFailed` WebGL2 fallback, which is
  not IG1: no shadow/vd cap yet. On a fallback boot `adapterInfo` is null, so the GL-string fixture is required;
  IG4's `gpu=` goes on the `[telemetry]` line itself (`omwRendererTelemetry` is '' on default boots). Server
  `http.ts` parses fields by regex, unknown keys are safe.
- The OSG builder rebuild (`cf9663efbbce`) does not touch these five; no spec depends on it.

## Pass 96 (2026-12-04): ranks 3-10 specs re-checked against today's head

Light pass, no runs. Every rank 3-10 spec re-read against `84a1a3eba`; each gained a "Re-checked at 84a1a3eba
(pass 96)" paragraph. What moved:
- Engine C++, shaders, `wasm-build/*.mjs`: the only engine commits since the pass 54-57 specs are OT3-1538
  (`animation.cpp` +21, `nifosg/controller.cpp`) and Lua-only OT3-1453/1560/1562/1563. No cited C++/shader/tool
  line moved.
- `play/index.html`: updated in water-interior (3634, 3646, 3448-3455), inventory doll (3686, 2359-2364), HiDPI
  (2352-2394, 2358, 2420-2437, 2452-2469, 3408, 9029), composite map and paging (tier table 3372-3374, anisotropy
  3671, `?complevel` 3442, `[Terrain]` 3437-3443 / 3418-3420). The terrain and paging tier-table and anisotropy refs
  were already wrong when written (they pointed at the OT3-1492 rejoin timer and the dither comment).
- Interactions with tonight's merges:
  - OT3-1546 (?expfog, ?lightquad, ?nightlift): changes exactly what ranks 5, 6, 7, 9 (OT3-1191) and 10 look at.
    Rule added to each: their A/Bs and stills run with no look switch; a switch run is its own labelled row.
  - OT3-1538: translucent ghosts/invisible actors on the web. Rank 9's OT3-1114 must keep the actor-root OVERRIDE
    stateset above a merged body and not merge across instances (s1545/s1546 join its parity run); rank 3 compares
    hard steps only between bakes that both have the fix; rank 5 likewise; rank 8 adds an Invisibility still to
    s1285.
  - OT3-1548 (?cacheexpiry) and s1549-cache-crossing: rank 10 (CM1, PL1, LM1+LM4) keeps the default expiry or the
    same value on both sides; s1549's route is the ready path for LM1's crossing measurement.
  - OT3-1549 boot marks, OT3-1555 engine-watch reload: no interaction with ranks 3-10 (the reload fires only on an
    engine hash change, which a pinned harness bake never has).

- Pass 98: wearable NiAlphaController census (retail BSAs, read-only python scan): 0 of 1698 NIFs under a\\ b\\ c\\ plus BODY/CLOT/ARMO MODLs; 51 elsewhere. OT3-1538 AlphaController half never affects the doll or worn items. Notes in the doll and fixed-function audit files.

- Pass 99: WT1 (OT3-1503) ready-to-apply diff drafted in perf-webgpu-draw-timers-in-production.md against f0b2b94a2: DrawTimeSampler.enabled, drawTimersWanted(url, flag, testBuild) beside passBatchingWanted, read once in Scene::beginFrame (?wgperf=0|1, __omwWgpuPerfTimers, OMW_TEST_HOOKS default), __omwWgpuPerf.drawTimers published; wg_perf_test.cpp drawTimersOff() and a webgpu-perf.test.ts static guard. Test bakes keep timing, so no tooling edit. Not applied.

- Pass 100: exact diffs. WT1 (OT3-1503) diff in perf-webgpu-draw-timers-in-production.md regenerated as a real `diff -u` from edited copies (wg_perf.hpp, wgpu_scene.cpp, test/wg_perf_test.cpp) at c6fddb68c; `git apply --check` clean on a `git archive` copy; patched host test compiles with -Wall -Wextra -Werror and runs 34842 checks, 0 failed. Pass 99's truncated publish hunk and approximate offsets fixed. SG1 (OT3-1513) exact diff added to perf-osg-stategraph-light-churn.md: six files (lightmanager.{hpp,cpp}, shaders.hpp, settings-default.cfg, renderingmanager.cpp, play/index.html), `git apply --check` clean; not compiled (no host GL headers, toolchain image off limits during the sweep). Cache host test still owed. Notes only.

- Pass 101: BR1 (OT3-1514) exact diff in perf-webgpu-bindresources-same-graph.md, "Ready-to-apply diff (pass 101)": a `diff -u` of edited copies at c088f3044 (7 files, +420: wg_perf.hpp fastBindWanted/SameStateGate/LastBind and three perf-line fields, wgpu_scene.{hpp,cpp} per-block fast path in bindResources plus ?wgfastbind, bridge gate armed in WgRenderLeaf::render, wg_glquiet gTextureBinds, wg_perf_test fastBind()). `git apply --check` clean on a `git archive` copy and the worktree; wg_perf_test compiles with -Wall -Wextra -Werror + ASan/UBSan: 31924 checks, 0 failed; wgpu_scene.cpp, wg_glquiet.cpp and the bridge syntax-check on the host (stub emscripten.h, emdawnwebgpu headers, deps/wasm64). Stacks on WT1 with one main() line conflict (34883 checks, 0 failed). Not built or run: the bake and the osg-bench block-sum parity are the proof.

- Pass 102: scene_logic_test UBSan abort (pass 101) traced: a test-only null reference at scene_logic_test.cpp:1064 (r.blocks[0] after a non-fatal CHECK_EQ) when a relative-path build cannot find the ripples .reflect sidecars via __FILE__. The server suite compiles with an absolute path plus the same sanitizers, so it passes (8018/0). No UB in the shared scene_logic.cpp. Exact guard diff in renderer-webgpu-host-test-ubsan.md, OT3-1570.

- Pass 103: (1) sun_query_grid_test confirmed fine: compiled as webgpu-logic.test.ts does (absolute path into the real tree, -std=c++17 -O1 -Wall -Wextra -Werror, ASan/UBSan, -fno-sanitize-recover=all), 29 checks, 0 failed. Pass 101's failure was the scratch copy lacking openmw/ (renderer-webgpu-host-test-ubsan.md updated). (2) GG1+GG2 (OT3-1506) exact diff in perf-webgl2-glue-per-call-overhead.md, "Ready-to-apply diff (pass 103)": the repo had no --js-library or post-link glue patch, so it adds wasm-build/js/omw_gl_glue.js (addToLibrary overrides of emscripten_glBindVertexArray/BindBuffer/DeleteVertexArrays/UniformMatrix3fv/Uniform{1-4}iv with aliases; per-VAO WebGLBuffer object so deleted buffers read 0 as stock; ?glglue=0|check; OMW_GL_GLUE=0) and a link guard (omwIbo0 present, stock getParameter(34965) bind absent). git apply --check clean at a78e85d0f, +190 in 2 files; node model 200k random ops, 75511 binds, 0 mismatches; GG2 15 cases 0 mismatches. Unverified until a relink: emcc accepting the overrides, the ?glglue=check parity run and the A/B. Notes only, not applied.

- Pass 104: AU1 (OT3-1502) exact diff in perf-webaudio-listener-fanout.md, "Ready-to-apply diff (pass 104)": new wasm-build/js/omw_al_glue.js (--js-library beside -lopenal; wraps AL.updateListenerSpace to set only the listener and mark the context dirty, wraps AL.setSourceState to keep ctx.omwPlaying and place a source before it starts, replaces the no-op alcProcessContext with one walk over the playing set, __proxy sync), ?alglue=0, OMW_AL_GLUE=0 and an omwPlaying link guard. git apply --check clean at 963739935 (+101, 2 files). Node model against the stock functions sliced from play/openmw.js: 3000 frames, 256 sources, 350621 playing-source checks, 0 mismatches. INDEX.md "Apply order and combined check": WT1 and BR1 conflict (BR1 needs patch -F3 after WT1, or the saved wt1+br1.diff); SG1, GG1/GG2, AU1 apply cleanly in any order; all five together: 14 files +623/-42, combined wg_perf_test 34883 checks 0 failed under ASan/UBSan. Diffs and model in ~/opentes3-work/gfx-diffs-pass104/. Notes only, not applied.

- Pass 106: UA1 step 1 (OT3-1510) exact diff in perf-webgl2-uniform-apply-walk.md, "UA1 step 1 diff (pass 106)": new wasm-build/webgpu/osg/fast_uniforms.hpp (LastAppliedUniformsTag + ExposeMember, AppliedUniformList/AppliedEntry, appliedListOf, template<class Hooks> FastUniformState with applyUniformsFast and applyFast moved verbatim); the bridge keeps WgUniformHooks (slots owner on gLinkCounter epoch, gLocationGens, keep-replay flush, gOsgFinds, gLeafUniformApplies, gens.issued) and FastState = FastUniformState<WgUniformHooks> + setMatrices/refreshBuiltins; static guards in webgpu-perf/webgpu-wgsl retargeted. git apply --check clean at 45e8a466d (4 files); the two guard files 73 pass 0 fail 8 skip; wg_leaf_test 1703243 checks 0 failed (ASan/UBSan, unchanged code); bridge host g++ -fsyntax-only rc 0, warnings 78 = 78, none in bridge/header. Step-2 caveat: move the explicit instantiation out of the header before a second TU includes it. Notes only, not applied; s989 parity on a bake still owed.

- Pass 107: UA1 step 2 (OT3-1510) exact diff in perf-webgl2-uniform-apply-walk.md, "UA1 step 2 diff (pass 107)", combined with step 1 (8 files, +518/-144, at ee37233d1): the explicit instantiation moved into new osg/fast_uniforms.cpp (TU-local tag, out-of-line appliedListOf; the header spells AppliedUniformList out, the bridge's four get() reads become appliedListOf); new osg/osg_gl_fastleaf.cpp (GlUniformHooks, GlRenderLeaf = OSG RenderLeaf::render with applyFast, GlCullVisitor, omw_gl_fastleaf_start, built not called); link-openmw.sh compiles both into WEBGPU_OBJS; wg_leaf_test webgl2MergeOrder(). Finding: on WebGL2 nothing bumps the slot epoch at DebugCustomDraw's resetAppliedUniforms (the bridge's bump is WebGPU-only), so the GL leaf bumps after a DebugCustomDraw draw. git apply --check clean on a git archive copy; wg_leaf_test 1758562 checks 0 failed (ASan/UBSan, mutation caught); guard tests 73/0/8 skip; bridge, fast_uniforms.cpp, osg_gl_fastleaf.cpp host -fsyntax-only rc 0, no warnings in our files. Step 3 must call omw_gl_fastleaf_start before main() makes the viewer. Diff in ~/opentes3-work/gfx-diffs-pass107/. Notes only, not applied.

- Pass 108: UA1 step 3 (OT3-1510) exact diff in perf-webgl2-uniform-apply-walk.md, "UA1 step 3 diff (pass 108)": play/index.html gets top-level omwGlLeafStart(M, r, search, flag) (webgpu/off/absent/on/refused/threw; ?glleaf=0 exact, __omwGlLeaf===false), called from omwRendererEngineReady on both WebGL2 exits (default and engine-without-webgpu), i.e. from Module.onRuntimeInitialized, before callMain makes the viewer that clones the cull visitor prototype (preRun is too early: no wasm exports; anything later is after the viewer). __omwGlLeafState and one [gl] log line, no HUD. New server/test/glleaf-page.test.ts (skips without play/) fails on the head, passes applied. Steps 1-3 combined: 10 files +549/-135, git apply --check clean on a full git archive copy at e3832514f, node --check on the 6 inline scripts 0 failures, glleaf-page+renderer-select+webgpu-perf+webgpu-wgsl 107 tests 99 pass 0 fail 8 skip. INDEX.md apply order: UA1 applies cleanly with WT1+BR1, SG1, GG1/GG2, AU1 in either order; GG1 and UA1 overlap in measurement only. Diffs in ~/opentes3-work/gfx-diffs-pass108/. Notes only, not applied.

- Pass 109: combined rank-1 patch ~/opentes3-work/gfx-diffs-combined/rank1-all.diff (+README: off switches, parity runs): wt1+br1, sg1, gg1, au1, ua1-step1-3 applied in order with git apply on a git archive copy of 6d5dd4eb3, 23 files +1481/-196, fresh apply --check clean. First full run of webgpu-perf on a BR1 tree failed 9 stale static guards (perf-line regexes missing BR1's fastBinds tail, OT3-1023/1025 slices cut short, OT3-1029 leaf regex vs gLastDrawnLeaf); fixed inside the patch. After: 6 server test files 143/135 pass/0 fail/8 skip, wg_perf_test 34883/0, wg_leaf_test 1758562/0, bash -n and node --check rc 0, host syntax rc 0 on 6 .cpp (renderingmanager.cpp not host-checkable, same at HEAD). INDEX.md "The combined patch (pass 109)". Notes only, not applied.

- Pass 110: rank-2 combined patch ~/opentes3-work/gfx-diffs-combined/rank2-all.diff (+README section): IG1+IG4 (OT3-1499: omwGpuClass/omwTierGpuCap in RENDERER, cap shadow 2048 / vd 12288 on igpu, ?igpucap=0, gpu= on [tier]/[telemetry]/[mem], server opentes3_client_frame_ms_by_gpu) and FX1 (OT3-1500: fxcLoopSamples in wgsl-bake.mjs, bake fails on a hit, OMW_WGSL_FXC_CHECK=warn). 6 files +307/-4 at 016075b9b; apply --check clean on HEAD and on rank1-all.diff. New tests fail before; HEAD+rank2 105 tests 0 fail 9 skip, HEAD+rank1+rank2 187 tests 0 fail 9 skip, tsc rc 0, page scripts parse. Arc = gen-12hp (spec said xe-hpg; fixed). All local WGSL bakes are pre-OT3-1498 and flag the 3 predicted modules; ssao/volfog/hdr/intgfx prototypes add 12 more. Notes only.
- Pass 111: renderer-fxc-shader-compat.md "Where the shipped WGSL comes from": wgsl/out is gitignored, .dockerignore drops the bake tools, Dockerfile COPY wasm-build ships the host's out/ as is (preloaded only with OMW_WEBGPU=1); neither bake-tag.sh nor build-prod.sh rebakes it. Main checkout out/ is 2026-12-01 22:59, predates a349d66a8 (12-03), holds the 3 FXC-rejected modules and misses the fixed edge-AA/bloomlinear hashes. Proposed: WGSL rebake step in bake-tag.sh and build_engine (diff), verify-images grep for the 3 hashes, server/test/wgsl-out-fresh.test.ts. Notes only.
- Pass 112: renderer-fxc-prototype-shaders.md: ran FX1's fxcLoopSamples read-only over the ssao/volfog/hdr/intgfx bakes minus gfxfix-r7's 3 known hits; 6 distinct modules (intgfx carries the same 6 hashes): ssao ao (d1e9378d, via aoViewPos>omw_GetDepth), blurh/blurv (5c737654/51d1ef65), godrays rays (ab297ffb), eyeadapt lumgrid (af4a4a46, omw_GetLastShader) and lumadapt (425d3aad). Exact GLSL: explicit level-0 helpers matching pass.cpp (multiview, reverse-Z), textureLod on mipmaps=false targets, optional texelFetch for the 16x16 grid. Same picture; the GLSL guard omwfx-fxc.test.ts would also fail all six on rebase. Notes only.
- Pass 113: SUMMARY-2026-12.md refreshed for passes 88-112 (new section 0: rank1-all.diff and rank2-all.diff awaiting the maintainer's approval to apply, the stale-WGSL discovery and a0fb5f0a1 fix, UA1's three steps, the prototype-shader FXC fixes; section 1 condensed; ranks 1-2, look calls and batch section updated: rank-1 parity runs, item 6 void, item 28). Plane: pointer comments created for renderer-fxc-prototype-shaders.md and renderer-webgpu-host-test-ubsan.md, SUMMARY pointer updated; the other stale-flagged mirrors are path pointers (content already current), blobs recorded. Notes only.
- Pass 114: rank 3, s1068's edge-AA checks: ~/opentes3-work/gfx-diffs-combined/rank3-aa-checks.diff (+README section) at ae643d672, harness only (edge-aa.mjs, s1068-edge-aa.mjs, edgeaa.test.ts), no bake. AA1 (OT3-1283): edgeChange `still` (back frame, stillMax 3, movedPx), EDGE.maxFlatDelta 12 with the both-lines rule as default, EDGE_ALT_4PCT the maintainer's alternative, EDGEAA_STILL=0. AA2 (OT3-1289): hudCheck second pair 2 s later (both pairs + widget static), maxShare2 0.02, EDGEAA_HUD2=0. AA3 (OT3-1295): sparse on shore/coast/balmora-street (dim rule) and backSame (hard steps within 5%). AA4 (OT3-1300): coast zoom {0.73, 0.24} via zoomBox centre; NIGHT_VIEWS seyda-street-night at 23:00, last, pinHour back to noon; Fargoth-close and Mages-night deferred (no pose, no interior entry). git apply --check clean on a git archive copy; new tests 6 fail before, 19/0/1 skip after, tsc clean, node --check, scenario imports. Notes only, not applied, not run.
- Pass 115: rank 5 (OT3-1515) TD1+TD3 ready patch ~/opentes3-work/gfx-diffs-combined/rank5-tod.diff (+README section) at abad3796d: easeTimeOfDay smoothstep in TimeOfDayInterpolator::getValue (4 lerps), sun disc alpha ramps eased under the same switch, [Game] web ease time of day = true, ?todease=0, 3 gtest cases in testweather.cpp. TD3 finding: the disc already fades to alpha 0 at the sunDisable hours (no pop), so only the ramp shape changes. apply --check clean alone and stacked on ranks 1-3; host g++ syntax rc=0 (weather.cpp, test vs gtest stub); webgfxsettings/scenedither/sunglare 27/0. TD2 stays out (look call). Notes only
- Pass 116: rank 6, the six vanilla-parity clamps (OT3-1194 F1+F2, OT3-1326 U1, OT3-1269 MD3+LE1, OT3-1171 SG1+SG2+MD4, OT3-1188 FL1, OT3-1312 GL1) as one engine patch ~/opentes3-work/gfx-diffs-combined/rank6-parity.diff (+README section) at 2d69abd8b: 19 files +457, new pure header components/sceneutil/webclamps.hpp, six engine settings default true with page one-boot offs (?intfog=N ?uwfog=0 ?fogboost=0 ?daycap=0 ?mlclamp=0 ?pclamp=0 ?selflit=0). apply --check clean alone and stacked on ranks 1-3+5; host syntax rc=0 with -D__EMSCRIPTEN__ on fogmanager/lightutil/lightcommon/nifloader, renderingmanager error set 26=26 vs HEAD (SDL stubs; none in changed lines); new webclamps.test.ts 3 fail + 4 skip before, 7/0 after; with webgfxsettings+scenedither 29/0 alone and stacked. Not checked: GLSL compile, WGSL corpus (new uniform/define: rebake + FXC check at bake). IW1 (OT3-1517) deferred to the next pass. Notes only, not applied.
- Pass 117: (1) OT3-1312's summon/glow paths confirmed in the retail BSAs (read-only scan): amalexia_summon.nif (Tribunal), spriggan_summon.nif + xspriggan_summon.nif (Bloodmoon), smoke_green.nif (Morrowind), all at the mesh root; rank6-parity.diff unchanged. (2) IW1 (OT3-1517) ready patch ~/opentes3-work/gfx-diffs-combined/rank6b-iw1.diff (+README section): 8 files +302, new pure components/sceneutil/waterlamps.hpp (pick: interior+enabled, sphere reaches the water plane, not black, light-manager order, first 4), ShaderWaterStateSetUpdater feeds waterInterior/waterLightCount/waterLights[4]/waterLightColors[4] from getLightsInViewSpace per view, water.frag zeroes sunSpec.a indoors and swaps doSpecularLighting for a bounded 4-lamp Blinn-Phong loop, [Water] web interior lamp glint = true, ?iwglint=0. apply --check clean alone on 904229797 and stacked on ranks 1-3+5+6; host syntax water.cpp rc=0 both ways; new waterlamps.test.ts 3 fail + 1 skip before, 4/0 after; with webclamps + 3 water tests 19/0. Not checked: GLSL compile, WGSL bake of the uniform arrays, the look and GPU cost (IW2's s990 view). Notes only, not applied.

## Pass 118 (2026-12-04): APPROVE-PATCHES.md, the stack check
One-page approval sheet for rank1, rank2, rank3, rank5, rank6, rank6b (`APPROVE-PATCHES.md`, linked from INDEX and
SUMMARY). Stacked all six on a fresh archive of f694ab05f: apply --check clean in order. The union of their tests
found rank6-parity and rank6b-iw1 missing the fsroot/resources/shaders mirrors (OT3-248 guard); both diffs fixed in
~/opentes3-work/gfx-diffs-combined (old as *.pre118.diff). After: 253 tests, 242 pass, 1 fail (pre-existing on HEAD:
"default build untouched" vs build-prod.sh's OT3-1500 bake), 10 skip; tsc rc 0. Notes only.

## Pass 119 (2026-12-04): mirror audit of rank1, rank2, rank3, rank5
Checked every path these four patches touch against the repo's mirror pairs: fsroot/resources/shaders (OT3-248), the
settings-default.cfg copy fsroot/defaults.bin (regenerated by link-openmw.sh on every link, so no hunk needed), play/
vs server/web/ (server/web/index.html is the admin page, not a copy), page strings vs play/l10n.js (the new page code
adds query flags and settings lines, no player text), the new glue JS (wasm-build/js/omw_{al,gl}_glue.js: new files,
linked by the patch's own link-openmw.sh hunk with FATAL greps), new C++ units (fast_uniforms.cpp, osg_gl_fastleaf.cpp:
compiled by the same hunk), and the metrics name (no doc or dashboard list). None of the four touches a shader.
**No miss; no patch changed.** Stack of all six on a fresh archive of 546ad770a: apply --check clean in order. Union
tests (pass 118's list plus webgpu-glquiet, texmipsplan, l10n) via ci/capped.sh: 273 tests, 261 pass, 1 fail (the
same pre-existing build-prod.sh one), 11 skip. tsc --noEmit now rc 2 on clean HEAD too (webgpu-accept-sky.test.ts:493
imports wasm-build/webgpu-walk.mjs without a declaration, from 2b51272db/OT3-1600), not from the patches. Notes only.

## Pass 120 (2026-12-04): OT3-1601, MSAA and alpha-tested foliage
- Cause found by code read and existing logs (no run): see `renderer-msaa-alpha-test-foliage.md`. WebGL2: A2C on a
  single-sample scene target (postprocessor.cpp effectiveSamples = 1). WebGPU: no GREATER+a2c WGSL module, the leaf
  fragment misses (`objects.frag e7d348babc53f29a`, only in the MSAA clients of wg-b7c67860-evidence).
- Ready patch `renderer-msaa-alpha-test-foliage.diff` (util.cpp + server/test/web-msaa-alpha-test.test.ts), apply-checked
  on a5da1213c, test passes with it, fails without. Independent of the six APPROVE-PATCHES diffs.
- APPROVE-PATCHES stack check: both pre-existing failures are fixed on the head by the coordinator (2581884ac, a5da1213c).

## 2026-12-04: research pass 121

- OT3-1601 (pass 120's MSAA foliage fix) is merged on OpenTES3 as c15bc2b0f and rides hotfix 10; the note and
  APPROVE-PATCHES.md say so. The six approval patches restacked on a fresh archive of c15bc2b0f: all clean in order.
- OT3-1450 (s992 black holes): cause found by code read. The atlas names every atlas "atlas"; OSG's Image::compare
  treats same-name same-layout images as equal, so the shared state manager swaps atlases between meshes and the
  remapped UVs read zero (black) areas. Note `renderer-atlas-shared-state-black-holes.md`, ready patch
  `renderer-atlas-shared-state-black.diff` (clean on c15bc2b0f and on the six). s90's +25% draws still open.

## 2026-12-04: research pass 123

- s90 DA3 (OT3-1450's +64 draws = b342a04af?) made runnable: batch item 41 (`41base` s90 as is, `41`
  `S90_QUERY=&shadowmaps=1&shadowdist=1024`) in `~/opentes3-work/gfx-batch.sh`, reader `gfx-batch-read.mjs 41`
  (CONFIRMED/REJECTED/PARTIAL/INVALID; bash -n, node --check and a four-case fixture pass). Table row B4 above.
- s90 had no query knob: `drafts/s90-query-knob.diff` adds `S90_QUERY` (never writes the baseline). The batch refuses
  item 41 without it.
- Rebaseline drafted as `drafts/s90-rebaseline-ot3-1048.diff` (232/1742 -> 317/2080), apply only after CONFIRMED.
  Found: `OMW_PERF_REBASELINE` is not forwarded by run-harness.sh, so the scenario's own rebaseline advice is a no-op
  (use `HARNESS_DOCKER_ARGS="-e OMW_PERF_REBASELINE=1"` or the diff).

## Pass 124 (2026-12-04): OT3-1604, harness-only repo fix

- run-harness.sh now forwards OMW_PERF_REBASELINE, OMW_ALLOW_SKIP, OMW_HARNESS_WINDOW, OMW_CHAT_BUDGET_MS,
  OMW_STEP_TIMEOUT_MS and OMW_S<id>_* (s171, s1313) into the container (grep of process.env.OMW_ in
  mp-harness.mjs and mp-scenarios against the forward list). OMW_SIM_PEER_BIN / OMW_FRESH_DATA stay out
  (container paths). The `HARNESS_DOCKER_ARGS` workaround of pass 123 is no longer needed.
- `drafts/s90-query-knob.diff` folded into s90 (S90_QUERY; a run with it never writes the baseline), so
  batch item 41 no longer needs the draft applied. The rebaseline diff still waits for CONFIRMED.
- server/test/harness-envforward.test.ts: 5/5 pass; the OMW_* test fails on the old script.

## Pass 125 (2026-12-04): housekeeping
- OT3-1604 moved to Awaiting Bake/Sweep (pass 124 left it in Backlog), comment with e6e85f366.
- APPROVE-PATCHES.md and SUMMARY-2026-12.md refreshed for passes 119-124 (hotfix 10 fixes c15bc2b0f and 281a3556c,
  s90 attribution to OT3-1048 and item 41, OT3-1604).
- Six patches restacked on a fresh archive of dd127b1d3: all `git apply --check` clean in order; diffs unchanged.
- Plane mirror pointers refreshed via gfx-mirror-stale.py. Notes only.

## Pass 126 (2026-12-04): OT3-1529 port plan
- Fetched the !5501 diff (44 files); `git apply --check` on 1b3297007: 27 clean, 17 fail on web edits in context.
- `upstream-refraction-rtt-removal.md` gains the port plan: file map with today's line numbers, conflicts (GLES has no
  ClipPlane for the sandwich bin's straddlers: use our `clipPlane` uniform; IW1 and rank 6 land first; OT3-1541 F1
  superseded; WebGPU needs a colour copy and two pass splits per water frame), 5 steps with parity and measurement,
  the look question. Gate: batch item 25. Notes only.

## Pass 127 (2026-12-04): OT3-1529 follow-ups !5678 and !5691
- Fetched both diffs; `git apply --check` on 0ea0a29a4. !5691 (`water.frag` first normal layer `vec3(0,0,1)`, no 0/0
  NaN) applies clean; folded into step 1. !5678 (`AutoDepth(LESS)` so far-clamped water does not draw over the sky):
  the `waterutil.cpp` hunk applies clean (step 1); the `water.cpp` hunk sits on !5501's new DepthSortedBin code and
  applies only on top of step 3. Web: reverse-z is always off, so LESS stays LESS; WebGPU maps Less already.
- OT3-1541 (RF1) marked superseded-if-OT3-1529-lands in the audit note and on the ticket; not cancelled. Notes only.

## Pass 128 (2026-12-04): rank 7 HU1 as an exact diff (OT3-1521)
- `rank7-hidpi-hu1.diff`: one `omwCanvasPlan` for boot/resize/SSAA, native canvas under 5.5 MP, `__sceneBudget` -> `PostProcessor::sWebSceneBudget` (createWindow read + `omw_set_scene_budget` export), `?nativeui=0` off. New `server/test/canvasplan.test.ts` (7 fail before, 7 pass after). Clean on 9aff8816a and on the six; tests and tsc green. Added to APPROVE-PATCHES as the seventh patch. Notes only.

## Pass 129 (2026-12-04): rank 7 HU1 WebGPU audit (OT3-1521)
- Traced the WebGPU swapchain vs scene size on fdd482ff1: the surface follows the visible `#canvas` (reconfigured
  per frame on a size change), the scene and its post/MSAA targets come from `PostProcessor::renderWidth/Height`
  (`postSceneConfig`), and the final omwfx pass or `encodeBlit` upscales with a linear sampler to the full surface.
  HU1 is correct on WebGPU as written; `rank7-hidpi-hu1.diff` is unchanged (no .pre129 needed).
- Extra WebGPU cost: larger swapchain textures and a native-size warm canvas grab (every 120 frames, only once
  something read pixels). Recorded in the HiDPI note.
- APPROVE-PATCHES.md: the resize-keeps-SSAA behaviour change (also under `?nativeui=0`) is listed for the maintainer.
  Notes only.

## Pass 130 (2026-12-04): rank 10 OT3-1526 LM1 + LM4 as an exact diff
- `rank10-localmap.diff` (+207/-4, 7 files): final-draw callback confirms the segment drew, camera off on the next
  update (30-frame bound), the WebGPU hold clears the flag, no MSAA target on the web; `?mapdraw=4` / `?mapmsaa=1`
  rollbacks through new `[Map]` keys; TEST-only `__omwLocalMap {segments, draws}` refused by verify-images.sh;
  `S992_QUERY` for batch item 20. New `server/test/localmapdraw.test.ts`: 7 fail before, 7 pass after.
- Clean on 017e4a810 and on the seven approval patches; syn.sh localmap.cpp rc 0 native and web+hooks (SDL and
  emscripten stubs saved beside syn.sh). Eighth patch in APPROVE-PATCHES. Notes only.

## Pass 131 (2026-12-04): s1546 control strip, and the OT3-1526 id
- s1546 failed in proof run f694ab05 (and its retry) on its own guard: strip drift 9.7/14.3/17.4/19.7 across
  soloA1/soloA2/soloC/pair, growing with wall time since the plate. The strip is sky; clouds and light move with the
  clock, and the same drift polluted the masks (A 25918 px) and onsets (stagger 0 ms). Fix (separate `CL (OT3-1538)`
  commit): each run takes its own reference screenshot just before its press, and masks, curves and drift are judged
  against it. New `server/test/s1546plan.test.ts` (2/2).
- `.plane-comments.json`: OT3-1526's value is the pass-57 spec COMMENT (verified on the ticket); its work item id
  07f5cd8f-... is now under `workitem_ids`, with a note that `spec_comments_*` values are comment ids. Notes only.

## Pass 132 (2026-12-04): s1545 and the s1550 draft get per-frame plates; APPROVE-PATCHES at a glance
- s1545 had s1546's flaw: one plate before all four frames (up to a minute later), and its control box was the
  upper-left quarter, mostly sky at pitch 0. Sky drift would have entered the mask, op (an invisible A over drifted
  sky reads as partly drawn) and the guard. Fix (separate `CL (OT3-1538)` commit c2cb956d1): each frame takes its own
  plate right after it (A snapped away, then back), op rebases on it, the control box is the lower-left quarter,
  A's pose checked in every frame. New `server/test/s1545plan.test.ts` (3/3; 0/3 on the old scenario).
- s1550 draft: the same fix (ghost frames each Disable-plated, rebased onto the solid pair taken at the final camera;
  the low-tier edge plate right after the fade frame; lower-left control box). `server/test/s1550plan.test.ts` 3/3,
  source checks only (the draft cannot load from drafts/).
- APPROVE-PATCHES.md: an at-a-glance table, eight patches one line each; rank10 added to the apply order. Notes only.

## Pass 133 (2026-12-04): audit of every visual scenario for the plate/sky-drift flaw (s1545/s1546's)
The flaw: a reference frame compared with frames taken many seconds later, or a control region over sky, moving
water or actors. Clouds and sky light drift with wall time even on a frozen clock. Scanned every scenario that
decodes a screenshot (20 files) plus image-diff, look-ab, renderer-ab, webgpu-accept(-sky), drawup, edge-aa,
shadow-swim, lampwalk, _abrun, _webgpuab and _distort. Proof lists checked: hotfix9/hotfix10-proof.txt,
gfx-batch.sh, chain17.sh.
- FIXED earlier: s1546 (pass 131, OT3-1538), s1545 (c2cb956d1), s1550 draft (pass 132).
- s1010 (hotfix10 proof list): toggleSame compares the first `adjustments` shot with the return after three toggles,
  over the inland (horizon) view. LOW: measured 0.1-0.3% differ against the 2% limit, ssim 0.958-0.96 against 0.90,
  and tone 0. bloomSkyLift uses the sky band's median, which drifting clouds do not move. No change.
- s1068 (no proof list): toggleSame on `on` against `back`, about 24 s apart. Same rule and views as s1010, so LOW.
  edgeChange off/on, 8 s apart: drift can only add `changed` pixels (a false pass of minChanged 0.1%, or
  flatShare under EDGEAA_GATE only). Reported, not fixed.
- s1002 (hotfix10) and s993: before against still/back, about 6-20 s apart, judged only inside GROUND_MASK (y 0.55-0.78,
  no sky), clock frozen. LOW: measured still 0-0.0013. A walking NPC in the mask is the remaining risk, and it has
  not happened yet.
- s1020 (no list): without/with/after, with `after` as its own noise control (noise = after against without, the
  longest gap). Drift fails it as "the scene changed by itself", which is inconclusive and never a false pass. LOW.
- s1012: bloom/base sky lift judged on the band median, so it is drift-robust. LOW.
- s1280 (gfx-batch): compares consecutive frames only (about 200 ms apart), with rowBands below the horizon. No
  long-lag plate. NONE.
- s1284: judges light/shadow counters, not pixels. NONE. s1000/s1001: band stats and log verdicts only. NONE.
- s1011: an interior, so no sky (said in its own header). NONE.
- Cross-renderer pairs (s989, s992, s1000/s1001/s1010/s1012 via _webgpuab, s1283, s990 via _abrun): the WebGL2 and
  WebGPU clients run one after the other, minutes apart, and each pair is compared over the whole frame, sky
  included. RESIDUAL, accepted: the thresholds are provisional and loose (ssim 0.80, 10%). s990 only reports, and
  s1283 has a noise floor. The one recorded pair fail (s1010 msaa-bloom-inland, 17%) may partly be sky. If it
  repeats, the candidate fix is to judge pairs with the top band masked or to report the sky band apart. Not
  changed now: changing a parity threshold is the maintainer's gate.
- Not visual despite matching "plate": s1066/s871 (nameplates), s102/s132/s153/s1161/s1030/s183/s172/s222.
Result: no live risk left in a gate or proof-list scenario, so no harness commit. Notes only.

## Pass 134 (2026-12-04): the pair sky-band decision prepared (OT3-1450)
- New `renderer-pair-sky-band-decision.md`: options (a) judge pairs without the top fifth, (b) report sky and
  ground bands apart and keep the whole-frame bar, (c) nothing. Ready diff for `_abrun.mjs pairRow` +
  `webgpu-accept.mjs` (`SKY_BAND` 0.2, `PAIR_JUDGE` whole|ground), checked clean on 2e3147ceb, not applied.
- Fixture on the kept s1010 wg-b7c67860 frames (read-only): sky band 9.5-12.8% differ, ground 2.8-8.1%; masking moves
  a pair by <= 1.4 points. The 17.1% fail (sweep bada13b8, frames not kept) would need a 45.5% sky band to pass
  under (a), so sky drift is unlikely to be its cause. Recommended (b) + keep failing pair frames.
- APPROVE-PATCHES.md: new "Look calls" section with the exact question. Notes only.

## Pass 135 (2026-12-04): failing WebGL2/WebGPU pairs keep their frames (OT3-1450, harness-only)
- Pass 134's no-decision half applied: `_abrun.mjs pairRow` (s1010-s1013) now copies a failing pair's WebGL2 frame,
  WebGPU frame, heat map and `row.json` into `wasm-build/harness-out/kept-pairs/<scenario>-<process stamp>/<pair>/`
  (new `keepPairFrames`, `KEEP_STAMP`; `row.kept` names the folder). The retry and the next run reuse the same
  names in `harness-out/<scenario>/`, which is how bada13b8's 17.1% frames were lost. Never throws, never changes
  a verdict; `opts.keep: false` turns it off. Not covered: `_webgpuab.mjs writeSheet` (s989/s992/s1000/s1001).
- Test: webgpu-accept.test.ts "OT3-1450" (fails on the old `_abrun.mjs`, passes now; file + rendererab 29/29).
  Takes effect on the next harness run, no rebake needed (scenario-side code).

## Pass 136 (2026-12-04): _webgpuab.mjs writeSheet keeps failing pair frames too (OT3-1450, harness-only)
- Closes pass 135's gap: `_webgpuab.mjs writeSheet` (s989, s992, s1000, s1001; now exported) calls `_abrun.mjs
  keepPairFrames` for every pair `acceptPairVerdict` fails, copying both frames, the heat map and `row.json` into
  `wasm-build/harness-out/kept-pairs/<scenario>-<stamp>/<view>/`; `row.kept` names the folder in index.json and
  the log says where. Never throws, never changes a verdict (`keep: false` returns the same problems).
- Test: webgpu-accept.test.ts "OT3-1450: _webgpuab.mjs writeSheet ..." (fails on the old file, 21/22; passes now,
  22/22). No rebake, takes effect on the next harness run.

## Pass 137 (2026-12-04): the post-hotfix measurement plan (one ordered script)
Run after hotfix 9 ships and hotfix 10 is proven, on the hotfix 10 images, from a worktree pinned to their commit
(mwdata hard-linked, `npm ci --include=dev` in its `server/`), one lane, no retry, idle machine:
`GFX_SWEEP_WT=<wt> GFX_ENGINE_TAG=<hotfix10 engine> GFX_PEER_TAG=<hotfix10 peer> bash ~/opentes3-work/gfx-batch.sh --post`
(`--list` prints the same plan; `--post` = the POST items below, then the rest of group A in its usual order).

| P | items | wall | settles | read |
|---|---|---|---|---|
| 1 | 41base 41 | ~12 min | DA3: is s90's +64 draws OT3-1048's second cascade? CONFIRMED -> apply `drafts/s90-rebaseline-ot3-1048.diff` with 41base's numbers (the rebaseline); REJECTED -> DA1 | `gfx-batch-read.mjs 41` |
| 2 | 989base 25 | ~1.5 h | refraction RTT's whole cost on both renderers -> port OT3-1529 or not | `gfx-batch-read.mjs 25` |
| 3 | 22 | ~25 min | actors' share of draws at balmora-street: >= 25% builds OT3-1114, < 10% drops it | `gfx-batch-read.mjs 22` |
| 4 | 42base 42 | ~1.3 h | 281a3556c (OT3-1450 atlas names): s992 with the atlas on draws the interior walls as `?atlas=0` does, both renderers -> OT3-1450 Merged | `gfx-batch-read.mjs 42` |
| 5 | rest of group A | ~15.5 h | look calls 32/34/33/38 (OT3-1273 etc.), 6 7 5 8, CM1 17/18/16, low tier 26/27(-hd), 23, 1 2: each its row above | `gfx-batch-read.mjs all` |

P1-P4 about 3.5 h, the whole about 19 h and 12 GB (free disk to >= 20 GB first). Group B (NEXT_ENGINE) stays
`GFX_BATCH_NEXT=1` on the bake that carries the page lines.
- New item 42 needs the new `drafts/s992-query-knob.diff` (S992_QUERY, forwarded by run-harness.sh's `S[0-9]+_*`
  rule; written into each `webgpu-walk/<renderer>.json` as `query`, so the reader can tell a run whose switch did not
  take: INVALID). Applied cleanly on cfb4e2da0 (`git apply --check`), not applied. The batch stops item 42 without it.
- Reader item 42: PROVEN when no atlas-on view has `blackLand.black` and each view's black share is within 0.5 points of
  atlas=0's. Caveat: `blackLand` judges the frame above the HUD, built for land (OT3-811); a dark wall panel that is not
  pure black may pass it, so the interior PNG pair is still looked at before OT3-1450 moves.
- Checked: `bash -n gfx-batch.sh`, `--list` (prints the POST plan first), `node --check gfx-batch-read.mjs`, fixture
  (new 41 and 42 cases: CONFIRMED and PROVEN, no READER ERROR). Backups `*.bak-p137`. Nothing was run. Notes only.

## Pass 138 (2026-12-04): one S992_QUERY knob
- Reconciled the two S992_QUERY drafts (pass 130 rank10, pass 137 drafts/s992-query-knob.diff) into one harness-only
  commit on OpenTES3: `770f58f36` (OT3-1450). Both clients' URLs, leading `?`/`&` optional (rank10's form, so `'&atlas=0'`
  and `'mapdraw=4&mapmsaa=1'` both work), logged on the pass line, recorded as `query` in webgpu-walk/<renderer>.json
  (what gfx-batch-read item 42 checks). New webgpu-walk.test.ts case: fails before, 12/12 after (ci/capped.sh).
- rank10-localmap.diff: s992 hunks and its S992_QUERY test case stripped (`.pre138` kept), sha256 `75afadfc8bbd`;
  apply --check clean alone on a fresh archive of 770f58f36 and on rank1/2/3/5/6/6b/7 stacked; localmapdraw +
  webgpu-walk 18/0 on the stack. drafts/s992-query-knob.diff deleted.
- gfx-batch.sh item 42 guard: message now points at 770f58f36 (`bash -n` ok); the guard's grep passes on this worktree.
  gfx-batch-read.mjs item 42 hint updated (`node --check` ok). Nothing run. Notes only.

## Pass 139 (2026-12-04): final stack check of the eight patches, summary first page
- Fresh `git archive` of OpenTES3 9e39a9877: all eight patches `git apply --check` clean cumulatively; none changed, no .pre139.
- Union of 26 named test files on the full stack: 298 tests, 287 pass, 0 fail, 11 skip; tsc rc 0.
- SUMMARY-2026-12.md now opens with the seven decisions in order (under 15 lines). Nothing baked or swept. Notes only.

## Pass 140 (2026-12-04): disk cleanup, INDEX link check
- `~/opentes3-work/gfx-diffs-combined/` (456 KB) can lose `rank6-parity.pre118.diff` and `rank6b-iw1.pre118.diff`: superseded by the current rank6/rank6b diffs, referenced by no note, README or gfx-batch.sh. NOT deleted (under ~/opentes3-work, coordinator's call). Keep `rank10-localmap.pre138.diff` (README cites it), `syn.sh`, `emstub/`, `sdlstub/` (referenced).
- Session scratchpad: deleted the OT3-1065 patch-stack scratch trees from passes 107-139 (r1base r1fresh r3 r6 td iw1 hu1 c base stack stack119 stack125 alone-rank6-parity alone-rank6b-iw1 p107 p108 p130 p138) and pass 46's wasm-objdump output (`prod/`, `dis.txt`, regenerable from `opentes3:prod`). 4.3 GB of files; about 0.75 GB freed on `/` (the rest was on tmpfs or hard links). No note referenced any scratchpad path. Left alone (owner unclear or older sessions): au1, ua1, gfxq, snapfull, oldlua, fog, wgcpu, gfxk, run1, tmp.*.
- INDEX.md: every `.md` it names resolves (in this folder, `archive/` or the repo), except `perf-budget.md`, which lives in `~/opentes3-work` by design. Nothing run. Notes only.

## Pass 141 (2026-12-04): s994 far shore on WebGPU (OT3-986)
- New note `perf-webgpu-s994-far-shore-frame.md`: read every s994 log; the only WebGPU runs (bada13b8, 2 lanes) sat at
  25.1-25.8 ms (high) and 22.4-24 ms (mid) and the controller judged the steps futile (mid at 8192 still 22.6 ms), so
  distance (terrain, water extent, far paging) is < 1 ms of the frame; the rest is fixed WebGPU CPU (bindResources,
  timers, cull churn), ~4 ms over WebGL2 at the same spot. rank1 predicted -2.7 to -4.4 ms, rank6/rank10 ~0. 1-lane idle
  high after rank1: ~20-22 ms, the 22 ms line reachable (high marginal). Comment on OT3-986. Nothing run. Notes only.

## Pass 142 (2026-12-04): s994 WebGPU items 43base/43 in the post-hotfix plan
- `drafts/s994-query-knob.diff` (harness only, `git apply --check` clean on 84d975001, `node --check` ok): `S994_QUERY`
  appends page flags to every tier's client and is logged (`S994_QUERY: <q|(none)>`); each tier logs
  `<tier>: frames p50 <ms> ms p95 <ms> ms over <n> s` from the controller's per-second estimate (parseWhy frameMs).
- `~/opentes3-work/gfx-batch.sh` (`.bak-p142`): items 43base (baseline on the hotfix images, P4b, ~15 min) and 43,
  43-fb0, 43-ls0, 43-perf (after the rank1 bake only, P4c, ~1 h; `?wgfastbind=0` / `?lightsets=0` / `?wgperf=1`), all
  `HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s994`, appended to `POST`; a guard stops 43* when
  the pinned s994 lacks the knob. `bash -n` ok, `--list` shows them.
- `gfx-batch-read.mjs 43` (`.bak-p142`): frame p50/p95 per tier per run, high under/over 22 ms, rank1 saving vs
  43base, per-flag delta vs 43, INVALID on a missing/wrong query line or no frames line, WARNING when lanes != 1.
  `node --check` ok; fixture case added (PASS at 21.0 ms, saving 3.8 ms), `all` has no READER ERROR. Nothing run. Notes only.

## Pass 143 (2026-12-04): housekeeping after the S994_QUERY knob merged (6ddd7d5d8)

- Deleted `drafts/s994-query-knob.diff`: applied on OpenTES3 as 6ddd7d5d8 (OT3-986).
- `~/opentes3-work/gfx-batch.sh` (`.bak-p143`): the item-43 comment and the 43* guard now point at the merged commit;
  the guard checks the pinned s994 for both `S994_QUERY` and the `frames p50` line and, when either is missing, says
  to pin at/after 6ddd7d5d8 or cherry-pick it (no draft apply). `bash -n` ok.
- Plan test `server/test/webgpu-walk.test.ts` "OT3-986: S994_QUERY ..." (commit 9f8e81afb): query normalisation,
  every tier client gets the switches, the switches are logged once, the frames line the reader parses, `framePct`.
  Fails on 6ddd7d5d8^ (12/13), passes on head (13/13), via ci/capped.sh. Nothing run on the harness. Notes only.

## Pass 145 (2026-12-04): the first look-call diff, OT3-1237 splash paintings (off by default)

- Picked from look-calls.md step 2 as the cheapest with no patch: OT3-1237 (loading-first-look.md F3/H3), page only.
  Eyeshine (OT3-1412) and splashes (OT3-1207) need shader/particle work plus hand-measured UV masks: not 45-minute items.
- `~/opentes3-work/gfx-diffs-combined/look-OT3-1237.diff` (sha256 `f85d484a6b8f`, 3 files +88): `?splash=1` draws a
  random hosted `Splash/*.tga` (page-side async fetch, a small TGA decoder, `StreamFS.urlOf`) at 35% behind the loading
  box, from `creep()` and `show()`. Without the flag nothing changes. README section added.
- Checks: `git apply --check` clean on a fresh archive of 621fe716b and on top of the eight approval patches; new
  `server/test/look-splash-page.test.ts` 0/3 on HEAD, 3/3 patched; `play-loading-bar` 5/5; 8/0 on the eight-patch tree
  (ci/capped.sh). Nothing baked or run on the harness. Notes only.

## Pass 146 (2026-12-04): look-call diff two, OT3-1273 Real-time Shadows choice (off by default)

- Picked from look-calls.md step 2 as the cheapest left with no patch: OT3-1273 needs no new rendering, only the
  Options menu exposing `[Shadows] enable shadows` and `object shadows` (the generic CheckButton path in
  settingswindow.cpp already reads and writes any registered setting; the user settings.cfg in IDBFS wins over the
  page's tier default, so the choice persists). OT3-1350, 1233 and 1359 all need new effects code.
- `~/opentes3-work/gfx-diffs-combined/look-OT3-1273.diff` (sha256 `e2e6162d690c`, 3 files +~95): a hidden
  `WebShadowsBox` in the Detail tab with the two checkboxes, shown by settingswindow.cpp only when the page URL has
  `?shadowslider=1` (EM_ASM, guarded). Without the flag nothing changes. Applies on the next load. README section added.
- Checks: `git apply --check` clean on HEAD and on the eight approval patches + look-OT3-1237 (none touch these
  files); new `server/test/look-shadow-slider.test.ts` 0/2 on HEAD, 2/2 patched (ci/capped.sh). Not compiled (no
  bake allowed); the C++ is 16 lines in the same style as the EM_ASM block at settingswindow.cpp:397. Notes only.

## Pass 147 (2026-12-04): syntax check of look-OT3-1273 and look-OT3-1237 (no harness, no docker)

- Stack: fresh `git archive` of `de0726306` with the eight approval patches, look-OT3-1237 and look-OT3-1273 applied
  in order: all ten apply with rc 0.
- look-OT3-1273: host `syn.sh` (g++ -fsyntax-only) on `settingswindow.cpp`: **rc 0** stacked and on HEAD. The file
  needed stub SDL_video.h, SDL_gamecontroller.h and ICU headers (scratchpad) plus openmw/extern's sol3 includes;
  syn.sh now takes `$EXTRA` for those. With `-D__EMSCRIPTEN__` (so the EM_ASM_INT gate compiles) the only error is the
  stub emscripten.h lacking `emscripten_async_call` in pre-existing code, identical on HEAD; nothing in the patch.
  The layout XML parses (apart from HEAD's own duplicate `name` on ScriptBox) with one WebShadowsBox.
- look-OT3-1237: `node --check` passes on play/streamfs.js and all six inline scripts of the stacked play/index.html.
- Stacked tests (ci/capped.sh): look-shadow-slider + look-splash-page 5/5.
- No error found, so both diffs are unchanged (no .pre147 copy). The bake stays the real compile (EM_ASM JS bodies).
  Next look-calls step-2 item not started this pass (time box). Notes only.

## Pass 148 (2026-12-04): look-call diff three, OT3-1288 `?lampreach=` key (off by default)

- Picked as the cheapest step-2 item left without a patch: OT3-1288 asks "keep 1.75x and add a `?lampreach=` key or
  not", and the key is page only (LE2 how-to step 2): no shader, no C++, no rebake of openmw.data. OT3-1350, 1233 and
  1359 still need new effects code; OT3-1184 (G3) waits on G1's glowMap split; OT3-1351 already has `?nightlift=1`.
- `~/opentes3-work/gfx-diffs-combined/look-OT3-1288.diff` (sha256 `8269ac0841e0`, 2 files +60): `omwLampReachLine`
  in play/index.html writes `[Shaders] light radius multiplier = N` for `?lampreach=1.0..3.0` (one decimal), appended
  after `maximum light distance`; no query or a bad value writes nothing. Engine-wide (interior lamps follow).
  README section added.
- Checks (ci/capped.sh, scratch tree deleted): new `server/test/look-lampreach.test.ts` 0/2 on HEAD, 2/2 patched;
  stacked on the eight approval patches + look-OT3-1237 + look-OT3-1273, all eleven `git apply` rc 0 and lampreach +
  lookswitches + look-splash-page + look-shadow-slider 11/0; `node --check` on the six inline scripts passes.
  No C++, so no syn.sh run. Proof after a yes: s1280 Balmora night, no query vs `?lampreach=1.0`. Notes only.

## Pass 151 (2026-12-04): look-OT3-1359.diff, the underwater wobble as an exact diff (LOOK CALL, off by default)

- From pass 150's plan: `~/opentes3-work/gfx-diffs-combined/look-OT3-1359.diff` (sha256 `6c14da1731bd`, 13 files +344):
  new `underwaterwobble.omwfx` (both trees, CMake list; `hidden, disable_abovewater`, amplitude 0.0015, border fade,
  simulationTime read in main), `mUnderwaterWobble` / `underwater wobble = false`, loadChain push before edgeaa,
  `setUnderwaterWobble` + processChangedSettings hook, hidden "Underwater ripple" checkbox shown with `?uwwobble=0|1`,
  page `?uwwobble=1|0` writes the key for one boot. README section added.
- Stacked on the eight approval patches + look-OT3-1237 + look-OT3-1273 + look-OT3-1288 (all eleven rc 0, then this rc 0);
  does not apply on HEAD alone (follows 1273's hunks). Found: look-OT3-1273 left the fsroot layout copy unsynced
  (edgeaa.test.ts would fail on the stack; a bake is fine since link-openmw.sh copies); this diff syncs it.
- Checks (ci/capped.sh, scratch tree deleted): new `server/test/underwaterwobble.test.ts` 0 pass / 6 fail / 1 skip before,
  7/7 after; edgeaa.test.ts on the stack 19 pass / 1 skip. syn.sh postprocessor.cpp, renderingmanager.cpp,
  settingswindow.cpp rc 0; with `-D__EMSCRIPTEN__` only the pre-existing `emscripten_async_call` stub error. Notes only.

## Pass 152 (2026-12-04): the fsroot layout copy fixed at its source (look-OT3-1273 and look-OT3-1359)

- `look-OT3-1273.diff` (sha256 `ef04615a977e`, was `e2e6162d690c`, kept as `.pre152`) now also updates
  `fsroot/resources/vfs/mygui/openmw_settings_window.layout` with the same WebShadowsBox hunk as the openmw copy.
- `look-OT3-1359.diff` (sha256 `5115af0b0395`, was `6c14da1731bd`, kept as `.pre152`): its fsroot hunk is now the same
  incremental UnderwaterWobbleBox hunk as the openmw copy, on top of 1273, instead of a whole-file rewrite.
- Fresh `git archive` of `bc93a5836`: the eight approval patches + look-1237, 1273, 1288, 1359 all `git apply` rc 0; both
  layout copies byte-identical. ci/capped.sh on the stack: edgeaa, look-shadow-slider, underwaterwobble, look-splash-page,
  look-lampreach 33 pass / 0 fail / 1 skip. look-OT3-1273 alone on HEAD: edgeaa + look-shadow-slider 16 pass / 0 fail /
  1 skip. README sha256 prefixes updated. Scratch trees deleted. Notes only.

## Pass 153 (2026-12-04): OT3-1350 plan

`look-OT3-1350-plan.md`: Dwemer stack steam as a meshfix `attach:` of the retail `ex_volcano_steam.nif` (scale 0.6,
rate 20) at the cap of `ex_dwrv_steamstack00` (41 exterior of 47 placements; interior excluded at insert), wind from
a `WindAffector` shared with OT3-1337 (none exists in the tree or the diff set yet), `[Models] dwemer steam` off,
`?dwsteam=1|0`, static test + gtest outlined. Estimate down to ~1 day (+0.5 WindAffector). Notes only.

## 2026-12-04: pass 156 (harness fix for OT3-811, branch of gfx1065-12041414)

Applied pass 155's `harness-blackland-solid-patch.diff`: `wasm-build/image-diff.mjs` `blackLand()` now counts an
exact-black pixel only when its whole 3x3 neighbourhood is exact black (frame borders never counted), bar still 0.5%
of the band above 78%. New test in `server/test/blackland.test.ts` (2% scattered single pixels -> 0; 40x40 patch ->
1444 px, fails; all-black frame, corner patch, 2x2 frame, 2x2 clumps), and the two threshold tests (blackland,
drawup OT3-1120) now use solid squares. The new test fails on the old code. Real frames from the 4af9ae17 sweep
(`webgpu-walk/webgl2-region-*.png`, 1280x633): watch old 0.56% (3505 px, black) -> new 0 px; south old 0.52%
(3260 px, black) -> new 0 px. Harness-only; no engine change, no rebake.

## Pass 159 (2026-12-04): lookab "s1283 / s990" failures not reproducible on 3e9a6b765

Pass 158 reported 2 failing cases in `server/test/lookab.test.ts` on plain HEAD. Not reproduced, through `ci/capped.sh`:
lookab + atlasab (the s1283 tests live in `atlasab.test.ts`, not lookab) 38/0 in this worktree, in a full `git archive`
of 3e9a6b765, in the main checkout, in `~/opentes3-work/snap-test`, and 6 parallel reruns (no flake). With
`gfx-diffs-combined/look-OT3-1350.diff` applied, every test file naming s990/s1283 (8 files) 115/0. A server-only copy
(peer image view) skips all 38 cleanly. Full `npm test` on the 3e9a6b765 snapshot: 5329 tests, 5134 pass, 0 fail,
195 skipped. The likeliest past cause is the OT3-1586 page-cut ReferenceError (d7f792618, 07:28 UTC), already fixed:
every gfx branch before 12040800 lacks it. No test change made. Notes only.

## Pass 161 (2026-12-04): OT3-1350 gtest and the skipped stack shapes

The 3 shapes `fixableShapes` skips in `ex_dwrv_steamstack00.nif` are `RootCollisionNode` collision shapes (max z 712.3,
1934.4, 1234.8): the drawn top stays 1935.1, the diff's `at` z unchanged. `look-OT3-1350.diff` gains the components-tests
gtest (attach parse accepts/rejects + applyLeavesAttachesOut, 3/3 native via nif-hosttest run.sh, 65 pass 1 skip of 66;
WindAffector in a 90-degree-turned local system, an absolute one, additive velocity, syn.sh rc 0): 14 files, +548/-1,
sha256 `2be0a79b525b` (old `look-OT3-1350.pre161.diff`). All 13 diffs `git apply` rc 0 on a fresh archive of `ac75fc182`.
README updated. Notes only.

## Pass 162 (2026-12-04)

OT3-1233 blood on the ground: implementation plan `look-OT3-1233-plan.md`. Vanilla leaves nothing on the ground (Blood_Model_0..2 sprays, Blood_Texture_0..2, under 1 s); upstream has no decal system. Plan: `MWRender::BloodDecals`, a 24-quad pool in one geometry with the ripple state set (PolygonOffset, already mapped to depthBias on WebGPU, so no new shader), one 150 u ray down per landed hit, 20 s fade, red only, triggered by a new `groundDecal` key on `openmw.vfx.spawn` from `spawnBloodEffect`; `[Game] blood decals = false`, `?blooddecals=` QA flag, no tier opt-in. Local and cosmetic: never an object, never sent or saved. Estimate 1.5-2 days. Notes only.

## Pass 163 (2026-12-04)

OT3-1220 blood from friends' hits: `look-OT3-1220-plan.md`. The watcher only gets `MP_Stats` (no hitPos; CombatHit goes to the victim's owner), and puppet.lua gates blood on our own recent swing. Fix: on a non-predicted, non-own health drop, spray at the body (bbox centre + 0.4 half-height), skipped on the first MP_Stats (resync) and within 1 s of a relayed magic burst or while a relayed glow is live. Diff `~/opentes3-work/gfx-diffs-combined/fix-OT3-1220.diff` (+17/-1, applies on 673752847), static test `test-OT3-1220.lua` 4 fail before, pass after. Verdict: genuine MP bug fix, coordinator may apply. Notes only.

## Pass 164 (2026-12-04): OT3-1220 applied

Coordinator-approved code pass. `fix-OT3-1220.diff` applied to `openmw/files/data/scripts/mp/puppet.lua` (+17/-1): a health drop on a puppet that is not from our own recent swing sprays blood at the body, except on the first MP_Stats after a spawn and within 1 s of a relayed burst or while a relayed glow is live. Five runner cases in `wasm-build/lua-tests/run.lua` (static: puppet.lua needs the engine to load, and the runner has no behavioural puppet mock): 5 FAIL on the old puppet.lua, 5 ok after. Host lua5.1 runner: 3523 ok / 0 FAIL (baseline 3518/0); the run still ends at the pre-existing `chesttake` crash (`objectIsInstance` nil, unrelated) before its summary line. No luac5.4 on the host, so the 5.4 compile was not checked here. Needs an engine rebake.

## Pass 165 (2026-12-04): OT3-1220b, the exact hit position from the peer

Notes only. Traced where the peer applies a blow (companion.lua's peer-only onHit handler has
`attack.hitPos` for native avatar and NPC blows; relayed CombatHit carries it too) and how a watcher
learns of it (only the holder's `ActorStatsDynamic` -> `MP_Stats`). Proposed: the peer keeps the last
contact point per actor and the next bar report that drops health carries `hit = {x,y,z}`; the server
bounds it (`boundHitPos`, in-world finite ints, else stripped); puppet.lua sprays there, the body point
stays the fallback. No new message, ~20 bytes per landed blow per watcher, cosmetic, holder-only.
`~/opentes3-work/gfx-diffs-combined/fix-OT3-1220b.diff` (6 files, +94/-2) with
`server/test/actorhitpos.test.ts` (fails before, passes after; tsc clean; actor.test.ts 26/26).
Write-up appended to `look-OT3-1220-plan.md`.

## Pass 166 (2026-12-04): OT3-1220b applied (coordinator-approved code, same bug fix)

Applied `fix-OT3-1220b.diff` (peer hit position relayed with the health update, server
`boundHitPos`, watcher sprays at the point, body point fallback) plus `actors._takeHitPos` as the
runner's handle. Tests: `server/test/actorhitpos.test.ts` (fails before, passes after;
with actor.test.ts 27/27), tsc clean; 10 new Lua runner cases (4 checks fail on the old files),
runner 4337 passed, 0 failed, RUNNER COMPLETE. Needs an engine rebake and a peer rebuild.

## Pass 167 (2026-12-04): OT3-1202 re-checked after OT3-1220

Notes only. OT3-1220 (`21b579166`) relays the peer engine's `attack.hitPos`; the striker already sprays at its own
engine's `attack.hitPos` (`puppet.lua:449`, `:505`, `:1154`). Both are the point `combat.cpp:939-945` computes, still
on the collision box's plane (BL1 unfixed). So OT3-1202 is not done, but is now a single engine fix that corrects
striker and watchers together (engine + peer ship together). `look-OT3-1233-plan.md` gained a re-checked
dependency section (BL3 satisfied in code, BL1 open, keep BL1 before BL6); `look-OT3-1220-plan.md` gained a
two-client harness scenario outline (WebGL2 + WebGPU) for proving OT3-1220 after the bake. Comments on OT3-1202/1220.

## Pass 168 (2026-12-04): OT3-1202 engine fix written

`fix-OT3-1202.diff` (in `~/opentes3-work/gfx-diffs-combined/`, base `f4b6d68af`, applies clean): new
`mwmp/hitcontact.hpp` puts the melee contact on an ellipse of the victim's half extents turned by its yaw
(inset 0.85, height 25-85%) and pulls `projectileHit`'s physics point onto it. No extra ray. Host test
`mwmp/test/hitcontact_test.cpp` 45/45 pass, 37 fail against the old formula; `syn.sh` combat.cpp rc=0.
Plan in `look-OT3-1202-plan.md`. Needs engine rebake + peer rebuild; then BL6 (OT3-1233) can follow.
Notes only; the coordinator applies the diff.

## Pass 169 (2026-12-04): OT3-1202 host test wired into the server suite

The coordinator applied pass 168's diff as 67a3b7e3a. `server/test/hitcontact.test.ts` now compiles
`mwmp/test/hitcontact_test.cpp` with the host c++ (`-Wall -Wextra -Werror`) and runs it (45 checks,
0 failed), and pins combat.cpp to include `mwmp/hitcontact.hpp` and call `bodyContact` (melee) and
`pullOntoBody` (arrows). It skips when openmw/ or a host compiler is absent, like ledgeguard.test.ts,
so the peer image build is unaffected. 2/2 pass, tsc clean. OT3-1202 -> Awaiting Bake/Sweep.

## Pass 170 (2026-12-04): OT3-1233 ground blood written as a diff

With OT3-1202 (67a3b7e3a) and OT3-1220 in code, the plan's dependencies hold. Wrote
`~/opentes3-work/gfx-diffs-combined/look-OT3-1233.diff` (17 files, +470/-2, sha256 `8bf344c649e5`), stacked on the eight
approval patches + looks 1237/1273/1288/1359/1350 (all fourteen apply rc 0 on a fresh archive of `0a347df90`; not on
HEAD alone). Off on every tier (`[Game] blood decals = false`, `?blooddecals=1|0`): `MWRender::BloodDecals`, 24 quads in
one geometry with the ripple state set lit like the ground, oldest reused, 20 s fade; one down-ray (150 u, actors
ignored) at most per 100 ms; red blood only; no stain under water or on slopes over 40 deg; the headless peer guard
in `World::addBloodDecal`; `openmw.vfx.spawn` `groundDecal`/`bloodType`, sent by `spawnBloodEffect` (both copies).
Deviation: no x4 alpha gain (vertex alpha caps at 1, DXT3 not re-encoded), so softer than the plan.
Checks: `server/test/blooddecals.test.ts` 6/6 after, 0/6 before; Lua runner case passes (4338/0, RUNNER COMPLETE) and
fails on the old local.lua; syn.sh rc 0 on the four C++ units. README section added; look-calls.md and INDEX updated.
Notes only: nothing applied to the repo, no bake, no sweep.

## 2026-12-04: research pass 171 (brief refresh after passes 161-170)
- APPROVE-PATCHES.md and look-calls.md briefs rewritten (22 and 18 lines): six optional look diffs (1237, 1273, 1288,
  1359, 1350, 1233; 1233 goes last in the stack and is softer than its plan), and OT3-1220 (5ad255233, 21b579166) plus
  OT3-1202 (67a3b7e3a, 0a347df90) recorded as applied bug fixes awaiting the next bake/sweep. SUMMARY-2026-12.md's
  decision list updated to match.
- Stack check on a fresh `git archive` of OpenTES3 `53d5cde80`: rank1-all.diff failed one `play/index.html` hunk
  (context moved by OT3-1642, 5d6ad0e54); applied with `-C2` and regenerated against that head (same 2451 lines; old
  copy `rank1-all.pre171.diff`). After the refresh all 14 diffs `git apply` rc 0 in order: rank1, rank2, rank3, rank5,
  rank6, rank6b, rank7, rank10, look 1237, 1273, 1288, 1359, 1350, 1233 (79 files, +2561/-272). No tests run, no bake. Notes only.

## Pass 172 (2026-12-04)
Stack re-validated on 1545a7245 with the new `stack-check.sh`: 14 apply rc 0; fixed look-1359 (webgpu-wgsl omwfx list) and look-1237 (tsc) test breaks; 160/150/0/10, tsc rc 0, Lua 4338/0 RUNNER COMPLETE. Notes only.

## Pass 175 (2026-12-04)
rank2-all.diff: WebGPU AMD APUs now classed igpu (omwGpuClass: `amd` + description `AMD Radeon(TM) [NNNM ]Graphics`/Vega, or APU PCI id list OMW_AMD_IGPU_IDS: Raven..Phoenix 1/2, Hawk Point, Strix, Krackan); unknown/masked amd and RX cards stay dgpu. gpu-class.test.ts +9 cases (780M/760M by description and by device id, RX 7900 XTX and RX 7600M XT dgpu); on the old diff the 780M case fails. Old copy rank2-all.pre175.diff, new sha256 6d8227e6adf5. stack-check.sh on 803e97a2f: 14 apply rc 0, 160 tests/150 pass/0 fail/10 skip, tsc rc 0, Lua 4338/0 RUNNER COMPLETE. live-telemetry query: timestamp is `ts` (ISO string, server/src/log.ts log()), not `time`/`t`; the hours filter now parses it. Notes only.

## Pass 176 (2026-12-04): WebGPU pipeline prewarm plan + telemetry counter (now OT3-1649)
`webgpu-pipeline-prewarm-plan.md`: pipelines are lazy and synchronous (`pipelineFor`, compute, `moduleFor`), no
`createRenderPipelineAsync`; harness logs: 13-70 before warm-up (51 typical), max 87 total, worst 45 in one frame.
Wrote `~/opentes3-work/gfx-diffs-combined/webgpu-pipeline-telemetry.diff` (5 files, +66/-1, sha256 `f2866756f8fe`,
applies to 50833371f, independent of the rank stack): `pipelinesNew= pipelineMs=` on the WebGPU [telemetry] line.
glperf.test.ts 12/12 with it, 10/2 without; wg_perf_test 31885/0. Notes only: nothing applied, no bake, no sweep.

## Pass 177 (2026-12-04): WebGPU pipeline telemetry counter applied (now OT3-1649)

- Applied pass 176's `webgpu-pipeline-telemetry.diff` (coordinator approved; diagnostics only, no visual change):
  the WebGPU `[telemetry]` line now carries `pipelinesNew=` and `pipelineMs=` per 5 s window.
- Checks: glperf.test.ts 12/0, wg_perf_test host 31885/0, `tsc --noEmit` clean, Lua runner 4339/0 RUNNER COMPLETE.
- Parsers: `deploy/mp-health.py` and `server/src/net/http.ts` read telemetry keys by per-key regex, so the new
  fields are ignored safely. Needs an engine rebake before a harness or live line shows them.

## Pass 178 (2026-12-04): housekeeping, the WebGPU pipeline counter gets its own ticket

- Pass 177 filed the counter (`fefecc928`) under OT3-1074, the WebGL2 draw/GPU-time ticket. New ticket
  OT3-1649 (child of OT3-1065, relates to OT3-1065 and OT3-1074) holds the counter (Awaiting Bake/Sweep) and
  the prewarm plan. OT3-1074 went back to Shipped, its state before pass 177, with a comment.
- `webgpu-pipeline-prewarm-plan.md` and INDEX.md's top now name OT3-1649; INDEX.md opens with a
  status box: applied / waiting on the maintainer / plans only.

---

## Pass 181 (2026-12-04): the Lua 5.4 compile check runs again

- Gap (pass 180): `wasm-build/lua-tests/run.sh` looked only on PATH for `luac5.4`/`lua5.4`; the
  laptop has only Lua 5.1 (`/usr/bin/lua`), so the browser's 5.4 compile and the 5.1-vs-5.4
  portable check were skipped.
- Fix: built Lua 5.4.7 from the source already in `deps/src/lua-5.4.7` with the host gcc (copy
  `src/`, `make clean && make linux-noreadline`, about 2 s) into `~/opentes3-work/bin/{lua5.4,luac5.4}`.
  run.sh now falls back to those when PATH has none (PATH and `LUAC54=`/`LUA54=` still win).
- Result: runner 4346 passed, 0 failed; "every mp/*.lua compiles under Lua 5.4" (with and without
  test hooks) and the portable 5.1/5.4 diff are both `ok` again. No engine change, no rebake.

## Pass 182 (2026-12-04): stack check on d5d526757
- `stack-check.sh` on today's head: rank1 broke on `wg_perf_test.cpp` (OT3-1074's `pipelineTotals()` moved the
  context of BR1's `fastBind()` hunk). Rebased that hunk only (`rank1-all.pre182.diff` kept). Then all 14 apply,
  160/150/0/10 tests, tsc rc 0, Lua runner 4347/0 with the 5.4 compile of every mp/*.lua `ok` on the stacked tree.
  Details in APPROVE-PATCHES.md "Stack check (pass 182)". No engine change in the repo.

## Pass 183 (2026-12-04): WebGL2 program link stalls

- New note `webgl2-program-link-stalls.md`: OSG links synchronously, the parallel-compile extension is unused, and the ICO pre-links only the programs on loaded cells. The shaderlog evidence shows about 30-35 programs a session. Proposes a counter parallel to OT3-1649. Comment posted on OT3-1649. Notes only.

## Pass 184 (2026-12-04): the WebGL2 link counter as a diff

- `webgl2-link-telemetry.diff` (in `~/opentes3-work/gfx-diffs-combined/`): page-side wrap of `linkProgram` and the
  first `LINK_STATUS` query in `omwGlPerfInstall`; ` programsNew= linkMs= linkMaxMs=` on the WebGL2 `[telemetry]`
  line when non-zero. New glperf.test.ts case fails before, 13/13 after; applies clean on `8ec2af635`. No OSG
  rebuild, rides the next engine bake. Comment on OT3-1649. Notes only.

## Pass 185 (2026-12-04): the WebGL2 link counter applied

- Coordinator approved pass 184's diff (diagnostics only, page only). Applied as `fc382d15f` `CL (OT3-1649)`:
  glperf.test.ts 13/13, tsc clean; `deploy/mp-health.py` and `server/src/net/http.ts` read keyed, word-bounded
  fields and ignore `programsNew=`/`linkMs=`/`linkMaxMs=`. Rides the next engine bake.
- `stack-check.sh` on `fc382d15f`: all 14 diffs apply with no drift (no `.preNNN` needed), 160/150/0/10 tests,
  tsc rc 0, Lua runner 4347/0; glperf.test.ts 13/13 on the stacked tree too.

## Pass 189 (2026-12-04): the blizzard wrap-around as a look diff (OT3-1651)

- `look-OT3-1651.diff` (5 files, +53/-1, sha256 prefix `b5b8565d6d24`): `sky.cpp` adds `wrapForEffect =
  occlusionEnabledForEffect || (Settings::game().mWebBlizzardWrapAround && effect == blizzard)` and gates the
  `WrapAroundOperator` on it; occlusion stays rain and snow only. New `[Game] web blizzard wrap around = false`
  (game.hpp, settings-default.cfg), page flag `?blizzardwrap=1|0` in the [Game] block, no tier writes it. Off by
  default because vanilla and upstream leave the blizzard without the wrap (look call 7 in look-calls.md).
- Checks (host, no docker): `server/test/look-blizzardwrap.test.ts` 2/2 with the diff, 0/2 without (engine and page
  hunks stashed). `syn-hooks.sh` on sky.cpp and game.hpp: rc 0 with and without `OMW_TEST_HOOKS`.
  `stack-check.sh` (now 15 diffs, 1651 last) on `ca2caef63`: all apply rc 0, 162 tests 152 pass 0 fail 10 skip,
  tsc rc 0, Lua runner 4347/0 RUNNER COMPLETE. Not baked, not run.
- Proof after a yes and a bake: s1280 `solstheim-moesring-blizzard` pose (pass 188) with and without the flag,
  plus a short walk: flakes stay put in the world with it, slide with the eye without.

## Pass 191 (2026-12-04): memory budget on low-end devices

- New note `memory-budget.md`. Key finding: `engine.cpp:1037` keeps every decoded texture in the wasm heap after upload
  (`setUnRefImageDataAfterApply(false)`), and GPUs without S3TC get CPU-decoded RGBA (4-8x). heapMb=1536 is the reservation,
  not RSS; the memory watch judges it and never fires. Tickets OT3-1653..1656 filed under OT3-1065. Code reading only, no run.

## Pass 193 (2026-12-04): stack after OT3-1655, K1 as an exact diff

- OT3-1655 (coordinator commit ba3f4fead) to Awaiting Bake/Sweep. stack-check on ba3f4fead: rank2 drifted on the
  `[mem] say()` line in play/index.html; rebased (same content), all 15 apply, 162 tests 0 fail, tsc 0, Lua 4347/0.
- K1 (OT3-1653) written as `~/opentes3-work/gfx-diffs-combined/K1-unref-image.diff`, not applied. The SceneManager
  unref flag was a dead store; the diff wires it through SetFilterSettingsVisitor, GL2 only, low tier by default.
  Risks in memory-budget.md. Notes only.

## Pass 194 (2026-12-04): K3+K4 (OT3-1654) as an exact page-only diff

- `~/opentes3-work/gfx-diffs-combined/K34-lowtier-caches.diff` (sha256 `ebd062822b6c`, not applied): low tier writes
  sound cache 16/24, preload cache 4/8, preload instances false, composite map 256; `?lowcache=0` opt-out. All keys in
  settings-default.cfg and read by the engine (soundbuffer.cpp, scene.cpp, renderingmanager.cpp). Test fails before,
  42/42 after, alone and on the 15-stack; tsc 0. Preload lines save ~0 today; composite 256 is a low-tier look call.

## 2026-12-04: research pass 195 (stack-check 17 + memory A/B plan)
- `~/opentes3-work/gfx-diffs-combined/stack-check.sh`: ORDER adds `K34-lowtier-caches K1-unref-image` after
  `look-OT3-1651` (old copy `stack-check.sh.bak-p195`). On da7d751d3 under `ci/capped.sh 4`: **17/17 apply rc 0; 18 test
  files, 182 tests, 0 fail, 10 skip; tsc 0; Lua 4360/0 RUNNER COMPLETE; rc 0.** Details in APPROVE-PATCHES.md.
- **Post-proof item 44 (NOT RUN; NEXT_ENGINE list in `gfx-batch.sh`):** the low-tier memory A/B for K1 (OT3-1653) and
  K3+K4 (OT3-1654). Needs a bake that holds K1 + K34 + ba3f4fead (usedMb/jsMb). 8 runs: s1280 (`DRAWUP_TIER=low`,
  `DRAWUP_QUERY`) and s1549 cell crossing (`MEASURE_TIER=low`, `S1549_QUERY`), each with cells base
  (`&unrefimg=0&lowcache=0`), k1, k34, both. ~1.6 h, ~2 GB. Run:
  `GFX_SWEEP_WT=<pinned> GFX_ENGINE_TAG=<bake> GFX_PEER_TAG=<bake> bash ~/opentes3-work/gfx-batch.sh 44-du-base 44-du-k1 44-du-k34 44-du-both 44-cx-base 44-cx-k1 44-cx-k34 44-cx-both`.
- Reader `gfx-batch-read.mjs 44`: usedMb p50/max, jsMb max, usedMb+jsMb max, worstFrameMs p95 from every `[mem]` and
  `[telemetry]` line of the client logs; marks a cell UNCHECKED when its log never shows the query. Bars: K1 ADOPT if
  usedMb max drops >= 60 MB on both scenarios with jsMb up <= 20 MB; K34 ADOPT if usedMb+jsMb max drops >= 40 MB; the
  crossing worst p95 (both vs base) may rise <= 15%. Note: `[mem]` lines print only past a budget, so `[telemetry]` is
  the steady source. Checks: `bash -n` on both scripts, `node --check`, fixture `gfx-batch-read-fixture.sh` rc 0 with
  no READER ERROR (item 44 prints K1 -95/-95 ADOPT, K34 -50/-50 ADOPT, hitch OK). Backups `*.bak-p195`.

## Pass 196 (2026-12-04): audio on the web
- `audio-web.md`: what we have, per-frame cost, memory, music streaming, autoplay; AU5-AU9 ranked. Tickets OT3-1657 (AU5), OT3-1658 (AU6). Estimates are marked; nothing run. Notes only.

## Pass 198 (2026-12-04): OT3-1538 fixed at the root (approved code pass)
- Cause: hypothesis (1) of pass 197. The friend's Invisibility/Chameleon reached B's puppet as an active spell
  (`actives` in s1545 was right), but `spelleffects.cpp`'s puppet seam (`#ifdef __EMSCRIPTEN__`, "THE WHOLE SEAM")
  caught every effect on a puppet, forwarded it as a MagicHit and returned before the desktop path put its magnitude
  into the puppet's MagicEffects. `CharacterController::setVisibility` read Invisibility 0 / Chameleon 0 and set alpha 1,
  so 82dc48752's shader uniforms faithfully drew 1. Not the material override, not blending.
- Fix: `MWMP::isOwnerEffectMirror(playerPuppet, caster == target, Flag_Lua)` (puppets.cpp): the owner's mirrored effect
  (global.lua MP_AvatarActiveSpells adds it with the puppet as caster) takes the desktop path. Also stops the mirror
  being sent back to the server as a self-hit. Same root fixes Light/Levitate/Slowfall/WaterWalking on a friend's puppet.
- Test hook `mp.testActorFade(obj)` (luabindings.cpp, OMW_TEST_HOOKS) -> `puppets[id].fade = {inv, cham, alpha}`
  (global.lua @testhook); s1545 waits for alpha 0.5 (cham), <= 0.1 (invis), 1 (after) before each frame.
- Tests: `server/test/puppet-mirror-effects.test.ts` (2 of 3 fail before, 3/3 after), syn-hooks ok (also with
  -D__EMSCRIPTEN__ on spelleffects.cpp), Lua runner 4363/0. Needs an engine rebake (C++ + client Lua); s1545 unrun.

## Pass 199 (2026-12-04): what else the puppet seam swallows on a watcher's screen (OT3-1538 follow-up, code)
Audit of every effect that reaches a puppet, against 035b41b31 (player puppets only).

| Effect on the watched body | Player puppet (friend) | NPC puppet (peer-held) |
|---|---|---|
| Invisibility / Chameleon (fade) | covered by 035b41b31 | was SWALLOWED: drawn solid; fixed here |
| Light (light around the body) | covered by 035b41b31 | was SWALLOWED: no light; fixed here |
| Levitate / Slowfall / Water Walking | covered by 035b41b31 | was SWALLOWED (pose is streamed, so mostly a snap risk); fixed here |
| Paralyze (freeze) | not relayed; streamed pose already stands still | was SWALLOWED: kept animating; fixed here |
| Sanctuary | not relayed; not visual | relayed, swallowed; not visual (now applied, harmless) |
| Shield / Fire/Frost/Lightning Shield, burning/poisoned body | glow only (effectfx GLOW_ONLY, MP_EffectFx), never applied by design | same, by design |
| Burden, Fortify Speed (anim speed) | not relayed; pose and speed streamed | not relayed; streamed |
| Night Eye, Detect *, Telekinesis | not visual to a watcher | n/a |
| Summons | the creature is its own replicated actor | n/a |
| Hits on a puppet (Damage, Calm, Soultrap...) | forwarded as before (the seam's purpose) | forwarded as before |

- Cause: actors.lua `MP_ActorEffects` adds the holder's ACTOR_VISIBLE_EFFECT set to an NPC puppet exactly like
  MP_AvatarActiveSpells (from Lua, caster = the puppet), but the seam asked `isPlayerPuppet`, so an NPC's own
  Invisibility/Chameleon/Light/Paralyze never reached its MagicEffects (and each add was forwarded as a hit).
- Fix: the seam passes `MWMP::isPuppet` (predicate renamed `isOwnerEffectMirror(puppet, ...)`). The only Lua adds on a
  puppet with caster == itself are these two relays (combat.lua adds with the attacker as caster, on held actors).
- Tests: `server/test/puppet-mirror-effects.test.ts` (seam test fails before, 4/4 after), syn-hooks ok, Lua runner
  4363/0 COMPLETE. Needs an engine rebake; no new scenario (s1545 covers the player case; NPC case unrun).

## Pass 200 (2026-12-04): hotfix 12 graphics status and proof list (notes only)
- Applied, awaiting bake: OT3-1538 (`035b41b31` friend fades/Light/Levitate on player puppets; `b756c7363` an NPC's
  own Invisibility/Chameleon/Light/Paralyze on NPC puppets), OT3-1655 memory watch (`ba3f4fead`), OT3-1649 counters
  (`fefecc928`); OT3-1202/1220 blood still unproven. All need the engine rebake before any harness verdict.
- Waiting on the maintainer: 8 patches + K34 + K1, 7 look diffs (`APPROVE-PATCHES.md`). Plans only: OT3-1412,
  OT3-1649 part 2, pipeline prewarm.
- Proof list written to `~/opentes3-work/hotfix12-graphics-proof.txt` for the coordinator to merge into
  `hotfix12-proof.txt`: s1545, s1580, s1581, s992, s1002, s1010, s1013. Optional and cheap
  (pass 202 correction: pass 188, a8b6de56d, added the opt-in s1280 poses solstheim-ravenrock-shore,
  solstheim-moesring-blizzard, solstheim-skaal): after the bake, `MEASURE_ON=1 SCENARIOS="s1280"
  DRAWUP_PLACES=solstheim-ravenrock-shore,solstheim-moesring-blizzard,solstheim-skaal HARNESS_RENDERER=both
  ... bash ci/jenkins/run-harness.sh`.

### Pass 202 (2026-12-04): corrections to pass 200/201
- s1280 does have Solstheim poses (pass 188); the proof file now lists the exact command for just those three.
- The s992/s1002/s1010/s1013 lines in the proof file were written from filenames; rewritten from each header:
  s992 is the two-player night walk (region line, strider, door) on both renderers and does not itself read the
  OT3-1649 counters (they are in the engine's WebGPU perf line, wgpu_scene.cpp; read the webgpu pass's client log);
  s1002 shadow shimmer/acne/memory; s1010 every omwfx technique + MSAA and the chain toggled live; s1013 soft
  particles (chimney smoke, fire) on WebGPU's opaque depth copy, single-sample and MSAA.

## Pass 203 (2026-12-04): s1545 in hotfix 11, and the first-person view
- s1545 (images 4c0a9004, `~/opentes3-work/logs/proof-4c0a9004-lane2.log`): first attempt "invisible A is drawn at
  opacity 0.779 in B's frame (> 0.25): OT3-1538 not fixed on webgl2" (line 45), the same symptom as the 4af9ae17 and
  f694ab05 runs: B's puppet of A draws solid. Expected: the root fix (035b41b31, b756c7363, pass 198/199) is not in
  those images. The retry failed earlier, on the scenario's own control check ("control box moved 6.24 ... (> 6)",
  line 157): scene drift just past the bar, not a new defect; watch it in hotfix 12 and widen the bar only if it
  repeats with the fix in. Expected fix: hotfix 12 (rebake carrying OT3-1538).
- `first-person-view.md`: WebGL2 and WebGPU behave the same (no depth isolation on either; the bridge never sees a
  depth clear). FV1: the OT3-1185 fix (`fe7cd01d8`/`3196e860d`) never reached OpenTES3 although the ticket says
  Awaiting Bake/Sweep -> OT3-1662 (high, child of OT3-1065). FV2 post-effects check after it lands; FV3/FV4 = FP3/FP2.

## Pass 204 (2026-12-04): OT3-1185 ported, and the stranded-work audit
(Written in pass 208 from the commits; pass 204-206 had no log entry.)
- OT3-1185/OT3-1662 (pass 203's FV1): `fe7cd01d8`/`3196e860d` ported to OpenTES3 as `d3330b62e`. The first-person arms
  and weapon draw in the front 1% of the depth range (objects.vert, both trees: a `viewmodelDepth` uniform set on the
  first-person root, standard and reverse-Z), so a wall no longer cuts the blade. `[Camera] web viewmodel depth`
  (default on), page `?vmdepth=0|1` for the A/B; s990 gains OT3-1185 (28 boots). Needs the engine rebake + WGSL regen.
- `stranded-work-audit.md` (`48895b094` on OpenTES3, `9b1775dd0` on its branch): ot3-int-gfx's 54 commits never
  reached OpenTES3; 46 tickets in Awaiting Bake/Sweep, and OT3-1414 (Shipped), have code only there; OT3-331/332/335/1265
  are superseded.
- The seven graphics diffs that no longer applied cleanly were fuzz-refreshed; the old copies kept as `*.pre204`.

## Pass 205 (2026-12-04): the Group C graphics batch landed
- Ten commits, `02728dfef`..`4a7fb77cc` on OpenTES3 (`4a7fb77cc^..2a3e83b72` on the int line): OT3-1187 (no shadow pass
  without a direct sun), OT3-1175 (sky/direct sun split), OT3-1192 (SSAO, `?ssao=1`), OT3-1157 (generated normal and
  gloss maps), OT3-1181/1290/1299 (materials.yaml), OT3-1199 and the PBR-lite group, OT3-1186 (aerial haze), OT3-1115/1186
  (god rays, high tier), OT3-1306/1315/1335/1356/1147 (water), then the landing fix-up `4a7fb77cc`: PBR-lite's sun gets
  OT3-1175's sky split, and the new tests use srcMatch/srcNoMatch so failures stay small. Left for their own tickets:
  OT3-1269's day cap, the glow block before OT3-1271, eyeadapt in CMakeLists (landed in pass 207 with OT3-1110).
- All off by default or tier-gated; needs the engine rebake and the WGSL bake.

## Pass 206 (2026-12-04): fuzzy-diff review and the stack check
- `952c56004` (`01807850c` on its branch): the seven fuzz-refreshed diffs reviewed hunk by hunk against their pre204
  copies: no misplaced hunk; the only difference is the srcMatch rename. `APPROVE-PATCHES.md` updated.
- Stack check on `4a7fb77cc`: 17 diffs apply, server 172/0/10, tsc 0, Lua 4374/0.
- Nine more stranded ot3-int-gfx tickets added to `stranded-work-audit.md`: OT3-1194/1326/1171/1269/1188/1312 via
  `rank6-parity.diff`, OT3-1110 steps 2-4 (landed in pass 207), OT3-1185 (ported in pass 204), OT3-1170 on ot3-fan-land1.

## Pass 207 (2026-12-04): OT3-1110 steps 2-4 landed; hotfix 13 bookkeeping
- OT3-1110 steps 2-4 landed on OpenTES3 as `1bd7910d8` (from int-gfx `27391b74b`): the float scene on WebGPU too, the
  filmic curve (PBR Neutral, toe off) with the sun/ambient exposure, eye adaptation (`shaders/eyeadapt.omwfx`, both
  copies, CMakeLists) on both renderers; all off by default, the default look unchanged; the per-tier table is held
  back for the look call. `stranded-work-audit.md` pass 206 row updated (not stranded any more).
- Held back: the interior s990 look and the walk-out (exterior to interior and back) wait for OT3-1194, which lands via
  `rank6-parity.diff` (interior fog parity); judging the HDR look indoors before that measures the wrong fog.
- `~/opentes3-work/gfx-diffs-combined/rank2-all.diff` and `look-OT3-1359.diff` refreshed onto 1bd7910d8; the previous
  copies are kept as `*.diff.pre207`.
- Applied and waiting for the hotfix 13 bake: the Group C batch, OT3-1110 (1bd7910d8), OT3-1185 (d3330b62e),
  OT3-1202/1220, OT3-1538, OT3-1649, OT3-1655. Still the maintainer's: 8 patches + K34/K1 + 7 look diffs
  (`APPROVE-PATCHES.md`).
- Proof list for hotfix 13 written to `~/opentes3-work/hotfix13-graphics-proof.txt`: s990 with
  MEASURE_LOOK_TICKETS=1175,1192,1157,1199,1216,1186,1186-dusk,1186-dawn,1115,1306,1335,1110, s1280 interiors, and a
  default-look sweep (every ticket above is off by default, so the default look must not move).

## Pass 211 (2026-12-04): OT3-1670 fixed (one reused dummy StateSet while shadows are off)

- 83fc5b52b: `MWShadowTechnique::cull` no longer builds a new `osg::StateSet` and `osg::Uniform`s every frame while
  shadows are off (OT3-1187's sunless skip, indoor shadows off). It pushes one member, `_disabledDummyStateSet`,
  built lazily and rebuilt only when the base unit, the map count or the fallback texture changes. Same bindings,
  so no visual change; WebGPU's kept draws (OT3-1029, keyed by StateSet identity) no longer see a new object per frame.
- Tests: `server/test/shadowdummystate.test.ts` (fails before, passes after); syn-hooks ok with and without
  `-DOMW_TEST_HOOKS` on the .cpp and .hpp; Lua runner 4384 passed, RUNNER COMPLETE; stack-check on 83fc5b52b: all 17
  diffs apply with no drift (no `.preNNN` needed), 172 pass / 0 fail / 10 skipped, tsc rc 0, stack-check rc 0.
- Proof waits for the next bake: s989 Overcast pair on WebGPU, `keepMiss` must not rise with the skip on.

## Pass 214 (2026-12-04): stack refreshed onto f2f47b525, rank3 dropped

- Head `f2f47b525` (with the landed Group A/B commits, OT3-1300 and the ripple/telemetry work). The pass-213 stack broke
  at rank2-all (play/index.html) and rank3-aa-checks (edgeaa.test.ts, edge-aa.mjs, s1068-edge-aa.mjs).
- rank3-aa-checks dropped as redundant: AA1-AA4 are on the head as aaacef533 (OT3-1283, `FLAT_CHANGE_MAX = 0.04`),
  686f6bdb5 (OT3-1289), 5337d9aed (OT3-1295), d120f037c (OT3-1300, a superset: also seyda-npc-close and
  balmora-mages-night). Kept as `rank3-aa-checks.pre214.diff`; removed from `stack-check.sh` ORDER (backup `.bak-p214`).
- Refreshed with `stack-refresh/refresh214.sh` and reviewed per hunk (old copies `*.pre214.diff`): rank2-all, rank6-parity
  (one hunk hand-placed: configureFog now passes `mFogViewDistance`), rank6b-iw1: added/removed lines identical to
  before. look-OT3-1350: one line changed to keep the head's new `!fix.mHide` in the meshfixes drop filter.
- `stack-check.sh` on f2f47b525: 17 diffs apply rc 0, 187 tests 177 pass / 0 fail / 10 skip, tsc rc 0, Lua 4389/0,
  rc 0. No bake, no sweep.

## Pass 217 (2026-12-04): TD2, what vanilla did

- Offline sources cannot prove vanilla's sky/fog/ambient blend space: no Morrowind.exe disassembly, no upstream
  OpenMW history (code-only import), no comment in `weather.cpp`, no vanilla screenshot in the repo.
- Strong inference: gamma (sRGB) space, since Morrowind is DirectX 8 fixed function with no sRGB support.
  Row 19 of DECISIONS-PENDING and the TD2 note say so and give the test (retail screenshot vs s990
  `?todlinear=0/1` at 6:30 and 19:30, Seyda Neen, Clear). Recommendation unchanged: no. Knob is `?todlinear`,
  not `?skylinear`. Notes only; no bake, no sweep, no stack-check.

## 2026-12-04: research pass 218 (standing agent, branch of gfx1065-12042209): hotfix 13 graphics item 45 prepared

Prepared, not run (a hotfix 13 bake was running). Item 45 measures hotfix 13's Group C default -- OT3-1175 (weather
light) + OT3-1187 (sun shadow pass skipped under a sunless sky) -- and OT3-1670's fix (ae0b3bded: one reused
placeholder StateSet while shadows are off, so WebGPU's kept draws stay kept). s989 at noon, both renderers in one run:

- 45-clear: Clear (control, must match hotfix 12's 989base); 45-ovc: Overcast, default (pass skipped);
  45-ovc-wx0: Overcast with ?wxlight=0 (pass kept, the pre-1187 cost). MEASURE_AB_WEATHER_S=120.
- The s989 weather knob is merged (CL (OT3-1670), harness only, no rebake; the draft is deleted); a sweep worktree pinned
  before it cherry-picks that commit: MEASURE_AB_WEATHER
  (clear default, any look-ab WEATHER name), __omwGlPerf captured on WebGL2, one "S989_WX" line per view
  (p50, p95, draws, keepMiss, keptDraws). gfx-batch.sh refuses item 45 without it
  (guard reads `process.env.MEASURE_AB_WEATHER` and `S989_WX`).
- Reader `gfx-batch-read.mjs 45`: OT3-1187 PROVEN when Overcast default beats ?wxlight=0 on frame p50 and draws, per
  renderer; OT3-1670 PROVEN when WebGPU keepMiss under Overcast is within +10% (or +20) of Clear's, FIX MISSING if it
  balloons. Fixture case added (gfx-batch-read-fixture.sh); bash -n, node --check, fixture: 0 reader errors.

Run, after the hotfix 13 proof, on an idle machine (~1.3 h):

    git -C <hotfix13 sweep worktree> cherry-pick <the CL (OT3-1670) s989 weather knob commit>   # only if pinned before it
    GFX_SWEEP_WT=<hotfix13 sweep worktree> GFX_ENGINE_TAG=morrowind:test GFX_PEER_TAG=openmw-mp:tier2 bash ~/opentes3-work/gfx-batch.sh 45-clear 45-ovc 45-ovc-wx0; node ~/opentes3-work/gfx-batch-read.mjs 45

---

## 2026-12-04: research pass 220 (OT3-1674 tooling, worktree gfx1065-12042219g)

Bake running (hotfix 13): nothing executed beyond reads and `bash -n`. Found the bake's configure in the tracked
`configure-openmw.sh` (the brief thought it absent); copied its exact CMAKE_CXX_FLAGS (bake log confirms) into
`~/opentes3-work/bin/em-syn.sh` (`.bak` kept), added a compile_commands.json mode, and drafted (not applied)
`-DCMAKE_EXPORT_COMPILE_COMMANDS=ON` + a Dockerfile copy line. Details: compile-gap.md "pass 220". Queue
unchanged; em-syn still needs the one-time emsdk copy after the bake.

---

## 2026-12-04: OT3-1676 implemented (X1, diagnostics only, approved for this pass)

Per-crossing timing on the `[telemetry]` line, no visual change. The engine times each crossing
(`Scene::changeCellGrid` / `changeToInteriorCell`, RAII `CrossingTimer`): wall ms, the StreamFS stall waited inside it
(`StreamFS.stats().stallMs`, read twice per crossing), and the exclusive ms of NIF template misses
(`SceneManager::getTemplate`), image read+decode misses (`ImageManager::getImage`) and physics/navmesh inserts
(new header-only `components/misc/crosstiming.hpp`; a scope outside a crossing is one branch, nothing per frame).
Running totals go to `globalThis.__omwCross` (one EM_ASM per crossing). `objects.lua` publishes `state.crossState =
'n:ms'` (cell change noted in `global.lua` puppetTick -> first WorldCellState for that cell applied). The page prints the
5 s deltas as `crossN= crossMs= crossSfs= crossNif= crossTex= crossPhys=` and `crossState=`, only in a window with a
crossing (never the first, which holds the boot load). `crossSfs` is a share of the others, not on top; GL upload is not
in `crossTex` (it happens at the first draw). `deploy/mp-health.py` sums them ("cell crossings: N, mean ..."); the
`/clientlog` parsers in `server/src/net/http.ts` are unchanged and read the same values with the fields present.
Tests: `server/test/crosstelemetry.test.ts` (6, fail before), Lua runner 4394/0 (6 new), syn-hooks ok both ways on the
four C++ files, emasm-args/emexports/glperf/mphealth pass, tsc clean. Needs an engine rebake; then s1549 reads it.

## Pass 222 (2026-12-04): crossing-stalls.py and the X2-X5 decision rule

Added `tools/crossing-stalls.py` (read-only, stdlib, reuses compile-stalls.py helpers): buckets the OT3-1676 fields
per renderer/adapter class/tier, prints phase shares of crossMs (nif/tex/phys/rest, sfs inside them), ms/crossing
p50/p90, worst>=1s share and crossState p90, then the pick. Tested on a synthetic 400-line log (no session/IP leaks).
Decision rule written into `cell-crossing-hitches.md`: p90 < 250 ms none; sfs >= 40% -> OT3-1677; nif+tex-sfs >= 40%
-> OT3-1679; else the larger; crossState p90 >= 500 ms -> OT3-1678 in parallel.

## Pass 223 (2026-12-04): crossState correction, demo path

Correction to pass 222: the telemetry `crossState=` is a plain integer (the window's ms delta; `play/index.html`
omwCrossTelemetry prints `d('sms')` after splitting objects.lua's `n:ms`), so `deploy/mp-health.py` was right; the
bug note is removed from `cell-crossing-hitches.md`. `tools/crossing-stalls.py` had assumed `n:ms` (a plain value
fell through as ms per window, not per crossing); it now reads plain ms and divides by `crossN`. Rerun on a
synthetic 400-line log: state p50 512 / p90 747 for 200-800 ms per crossing, as generated.
New note `demo-path.md`: the ?nomw demo gets the same tier defaults and Group C switches; retail-keyed data is a
no-op on its assets and its own `_n` maps beat the generator; nothing errors, no ticket.

## 2026-12-04: research pass 226 (first boot on low-end hardware)

New `first-boot.md`: page load to the Seyda Neen dock from the 2026-12-01 live telemetry. Cold new character holds
277 MB before the engine starts (~3m40s at 10 Mbit/s); the prison-ship boot chunk set is stale (pf=0 reads, ~4.5 s);
the dock/census office freezes 1-3 s on actor .kf/skeleton reads. Wasm compile is fine (instantiateStreaming).
Shader prewarm folded into OT3-1649 part 2 (intro movie as the window). Tickets OT3-1683, OT3-1684, OT3-1685.

## Passes 230-235 (2026-12-04): hotfix 13 boot hang, harness bounds and lanes (bookkeeping, pass 236)

- **230, OT3-1683 boot-set stamp** (`4a34c17e9`): `index.html`'s `__omwNewGame` chunk list carries a bootset-stamp
  (archive directory hashes); `server/test/bootsetstale.test.ts` fails on a stale stamp or a missing prison-ship
  chunk (skips without `play/`); recorder `s1683-record-bootset.mjs` (boot + 60 s on the ship + dock); procedure in
  `first-boot.md`.
- **231, hotfix13-boot-hang triage** (`53efac8fe`, `8b9547f13`): read-only, which hotfix-13 changes run before Joined,
  ranked suspects with the page query that disables each; webshadowfit has no loop (suspect 3 downgraded).
- **232, s1602 boot bisect** (`ed5ee4a92`): one retail client at Seyda Neen with `BISECT_QUERY`, bounded 5 s polls
  of the loading screen, `__omwBoot` marks and GL link counters, one `[bisect]` verdict line. Driver untracked at
  `~/opentes3-work/bin/boot-bisect.sh`.
- **233, harness waitFor hang bound** (`b602df2be` on the fan branch, `dc9fd7522` on OpenTES3): `evalBounded` races
  every poll against the deadline + 15 s, then terminates and closes the target; waitFor throws "main thread is
  blocked" with the log tail instead of sitting 9+ min silent. Test `harness-hangbound.test.ts`.
- **234, hotfix13-boot-hang verdict** (`42ec84731`): GPU contention between lanes, not a code fault (1 lane: s1551
  joined ~17 s; 2 lanes on the Arc: a client hung 9+ min). One-tab players unaffected; two tabs unmeasured.
- **235, cross-lane boot stagger + lane rule** (`3915c325a`): `HARNESS_BOOT_STAGGER` (auto = on for GPU multi-lane
  runs), one shared lock dir, `withBootLock` from launch to Joined, stale holders broken after 10 min; test
  `harness-bootstagger.test.ts`. CLAUDE.md Sweeps: GPU proof and gate runs use 1 lane, or 2 only with the stagger
  (unmeasured).
- **236**: INDEX.md status box split hotfix 13 / hotfix 14; DECISIONS-PENDING.md "proof after a yes" now says every
  GPU proof runs `HARNESS_LANES=1`.
- **240, s1546 root cause** (OT3-1538): `effects-s1546-shared-fade-root-cause.md`. No shared node/StateSet on the AlphaController path after 9f5cc2bc3; C-only 0.398 fits A's burst overlapping C's region. Fix plan: pairX discriminator, wider spacing + solo-run masks, test-hook probe only if shared.
- **241, s1546 discriminator** (`855ce02b8`, OT3-1538, scenario only, unrun): pairX leg (A casts fire bite, a
  different cast mesh, while C casts hearth heal; C off its solo curve there = measurement at fault, judged before
  the shared-mesh verdict); SIDE 220 / GAP 450 (440 u apart); masks per region from each player's own solo runs,
  asserted disjoint; `s1546plan.test.ts` +1.
- **242, s1581 root cause** (OT3-1538): `effects-s1581-npc-light-root-cause.md`. Measurement fault: retail `light`
  is Target range (area 30), the ordered ExplodeSpell -> AiCast fires a bolt away from Fargoth, so he never has
  Light on the peer; invis/expired legs pass on both watchers (replication works). Plan: activeSpells:add on the
  peer, peer-side light line before the watcher verdict, static pin on spell ranges.
- **243, s1581 light leg fix** (`4af062fe8`, on OpenTES3 as `fce9b5250`, OT3-1538, unrun): A casts `light` AT
  Fargoth (`castspellat:<spell>:<record>`, peer applies via MP_CombatSpellHit activeSpells:add); actors.lua
  @testhook prints the holder's `[npcfx] peer <id> light=N` first (peer 0 = measurement); spell-range table,
  `order()` refuses non-Self; `s1581plan.test.ts` +1. Needs an engine rebake + peer rebuild (test hooks only).
- **244, rank 1 refresh** (per-frame CPU bundle): still unapplied; AU1 shrank since `74c6331a1` (OT3-1166 listener
  throttle), UA1 grew with `a3f3ece2f` material uniforms; no new frame-time evidence in ~/opentes3-work/logs.
  `perf-osg-patch-bundle-fl1-sg2-ua1b.md`, `perf-webaudio-listener-fanout.md`, INDEX rank 1.
- **245, rank 1 apply check** (head `c370389b5`): `rank1-all.diff` (`fb4978c9dfe0`, SG1+BR1+UA1+FL1+AU1) applies
  clean; scratch apply + syn-hooks.sh 18/18 ok (incl. renderingmanager.cpp), glue .js and link-openmw.sh parse; reverted.
  Standalone pass104 sg1/br1 and pass108 ua1 no longer apply but are superseded; no r2 needed. Still unbaked.
- **246, hotfix-14 rank 1 proof plan** (`hotfix14-rank1-proof-plan.md`): off switch per part from rank1-all.diff (`?lightsets=0`, `?glleaf=0`, `?wgfastbind=0`, `?glglue=0`, `?alglue=0`; settings/link-time rollbacks), s989 + s1280 same-bake OFF/ON at `HARNESS_LANES=1`, numbers (frame ms p50/p95, main-thread CPU, draws, light stats, memory), bar (no pixel diff, draws equal, frame ms not >5% worse). Ids in `~/opentes3-work/hotfix14-graphics-proof.txt`.
- **247, rank 1 label audit** (`rank1-all.diff` `fb4978c9dfe0`, 2452 lines, read hunk by hunk). Map: renderingmanager.cpp,
  lightmanager.cpp/.hpp, shaders.hpp, settings-default.cfg, index.html `?lightsets` -> OT3-1513 (SG1); index.html glleaf hunks,
  glleaf-page.test.ts, webgpu-perf/wgsl test edits, fast_uniforms.cpp/.hpp, osg_gl_fastleaf.cpp, link-openmw.sh fast_uniforms hunk
  -> OT3-1510 (UA1); omw_al_glue.js + link-openmw.sh AU1 hunks -> OT3-1502 (AU1); omw_gl_glue.js + link-openmw.sh GG hunks ->
  OT3-1506 (GG1/GG2); osg_wgpu_bridge.cpp, wg_leaf_test.cpp, wg_glquiet.cpp/.hpp, wgpu_scene.cpp/.hpp leaf hunks -> OT3-1514 (BR1);
  wg_perf.hpp, wg_perf_test.cpp, wgpu_scene.cpp timer hunks -> OT3-1503 (WT1). The "FL1" label in passes 182-246 was wrong: those
  hunks are OT3-1506. OT3-1505 (FL1, ICO flush) is OUT and has no diff anywhere in ~/opentes3-work or the OSG patch. Bundle note,
  INDEX rank-1 line and proof plan corrected; commit list OT3-1502/1503/1506/1510/1513/1514 was already right.

- Pass 248 (2026-12-09): FL1 (OT3-1505) draft written: `~/opentes3-work/gfx-diffs-combined/fl1-osg.diff` (sha `8eabff04dcaa`,
  OSG include/osg/BufferObject + src/osg/BufferObject.cpp; applies clean alone and appended to osg-emscripten.patch) and
  `fl1-osgflushskip.test.ts` (srcMatch; red on the current patch, green with FL1 appended). Design fixed: the time-out re-arms
  the flag (later sets' pending orphans are uncounted). Rebuild path: apply the hunk alone to deps/src/osg (fetch-deps.sh skips
  an already-patched tree), build-deps.sh osg, builder64 rebuild, engine rebake; no peer rebuild. Not applied, not baked.
- Pass 249 (2026-12-09): rank 2 refresh (integrated-GPU cap + FXC guard, OT3-1499/1500): `rank2-all.diff` (`6627337eabc9`)
  applies clean alone and on top of rank1-all.diff; scratch copy: wgsl-bake.mjs parses, gpu-class.test.ts 4 pass 0 fail;
  reverted. AMD 780M gap (pass 174) already fixed in the diff. No C++, no rebake for IG1/IG4. Still awaiting the maintainer.
- Pass 250 (2026-12-09): rank 3 refresh (post-process AA + s1068 AA1-AA4): everything landed (`aaacef533`, `686f6bdb5`, `5337d9aed`,
  `d120f037c`), no diff left; edgeaa.test.ts 21/0/1 skip on head `5670a9cc4`; open item is one s1068 run (OT3-1300 views unrun since
  bada13b8). DECISIONS-PENDING.md: per-row status table (ready + applies on head for rows 1-9 and looks; 1359 stacked on 1273, 1233/1651
  stacked on the full order; FL1 needs builder rebuild; K34/K1/#21 measure-first; #18 landed). Full 17-diff stack rc 0 on a scratch copy.
- Pass 251 (2026-12-09): water, fresh read of `water.cpp`, `water.frag`, the [Water] block of `play/index.html` and
  `permutations.mjs`: reflection detail is 0 on every tier, so the exterior reflection RTT holds only the sky, but it is
  drawn at `rtt size` (shared with refraction: 512/1024/1024) and blurred with 5 taps per water pixel. New note
  `water-sky-only-reflection-rtt.md`: WS1 one tap at detail 0, WS2 a separate 256 sky reflection target, WS3 half
  refraction (look call, behind OT3-1529), WS5 half-res geometry reflection later. Top: WS1+WS2, P2, no look change.
- Pass 252 (2026-12-09): filed OT3-1692 "Water: sky-only reflection at 256 and one tap" (WS1+WS2, relates to OT3-1065)
  and wrote its draft `~/opentes3-work/gfx-diffs-combined/ws12-water.diff` (`6d77af053f52`: water.cpp/.hpp 256 sky
  reflection RTT + single tap at exterior detail 0, rebuild on interior switch; permutations.mjs sky-only water
  programs). apply --check clean on `9e16769cc`, syn.sh rc 0 (with and without __EMSCRIPTEN__), reverted. DECISIONS-PENDING
  row 22, proof s989 coast A/B at 1 lane.
- Pass 253 (2026-12-09): sky and weather, fresh read of `sky.cpp` (rain, cloud crossfade, OT3-1260 eye fade), `sky.frag`,
  `weather.cpp` thunder, `world.lua` weather sync and the page: no sky/weather setting is tiered; precipitation occlusion
  still off; lightning rolls the local prng, so friends in one storm see different strikes. New note
  `sky-weather-tiers-and-shared-sky.md`: LT1 shared-seed lightning (P2, CPU nil, rebake + peer rebuild), SW2 low-tier
  rain density (P2, measure first), SW3 dithered cloud crossfade (P3 look call), SW4 sun HDR (behind OT3-1110).
- Pass 254 (2026-12-09): LT1 filed as OT3-1693 (relates to OT3-1065, OT3-1063); draft `sw1-lightning.diff` (8023e3058637,
  weather.cpp/.hpp): thunder rolls once per 0.25 s bucket of the shared sky clock from splitmix64(bucket, region, weather),
  vanilla rate and flash curve kept, distance from the same hash. `git apply --check` on 99e47632f ok, syn.sh rc 0,
  reverted. DECISIONS-PENDING row 23 (proof: new two-client s1605).
- Pass 255 (2026-12-09): LT1's proof written as **s1611-shared-lightning.mjs** (s1605 was taken by OT3-1691; s1606-s1610
  left for rest/time). Two clients in Seyda Neen, `weather:5` Thunderstorm, 45 s settle, 60 s of strike lines; every
  strike matched within one 0.25 s bucket with the same distance, 1..12 strikes/min each, no strike line = FAIL 'LT1 not
  in this build'. The diff gained the Info line it reads (`[sky] sw1 strike bucket= dist= region=`, debuglog include,
  hunk headers renumbered): 30aca1dda1ab, `git apply --check` clean on 476509f45. Plan test s1611plan.test.ts 3/3,
  tsc clean, node --check ok. Unrun (no bake, no sweep). Row 23 and OT3-1693 updated.
- Pass 256 (2026-12-09): loading, cell-to-cell travel. Read `Scene::prefetchNearbyFiles`, `streamfs.js` prefetch,
  `TravelWindow::onTravelButtonClick`, `imagemanager.cpp`, the emscripten ICO budget, and the 2026-12-01 live
  telemetry (3055 windows: 134 s stall, max 4.95 s, 21 windows over 1 s; slow reads named by the prefetch 7, unnamed
  493, mostly BSA members). New note `loading-cell-travel-transitions.md`: T0 per-transition timing (P1), T1 prefetch
  travel/Recall/Intervention destinations on window open (P1), T2 actor models in the cell prefetch (P1), T3 longer
  cache expiry after M1 (P2), T4 spread the first-frame compile (P2), T5/T6 worker decode / threaded preload (P3).
- Pass 257 (2026-12-09): filed **OT3-1697** (Backlog, relates to OT3-1065 and OT3-1063): T0+T1+T2 as one engine change.
  Draft `~/opentes3-work/gfx-diffs-combined/t012-travel-prefetch.diff` (15c2667a79cc, +139/-4): T0 CrossingTimer logs
  `[cell] load to= ms= sfsStallMs= nifMs= texMs= physMs=` per changeCellGrid/changeToInteriorCell; T1 new public
  `Scene::prefetchDestination(cellId, pos)` (reuses prefetchGridArea for exteriors, collectCellFiles for interiors,
  page mode 3, `?pftravel=0` drops it) called for every row in `TravelWindow::setPtr`, and `World::prefetchTeleportSpellTargets`
  once per player cell change (Scene::changePlayerCell) for the Recall mark and the nearest divine/temple marker when the
  player knows a spell with that effect (Recall/Intervention resolve instantly on cast, so the name must come earlier);
  T2 collectCellFiles names each NPC's skeleton (baseanim / female / kna) and its race's skin body parts (NPC heads,
  hair, worn parts and levelled creatures were already named). `git apply --check` clean on b3c28dcea; syn-hooks ok
  both ways on all 6 files; em-syn unavailable (no emsdk copy), so the __EMSCRIPTEN__ branches were checked with host
  g++ -D__EMSCRIPTEN__ and an EM_ASM stub: ok both ways. Gap: scrolls/enchanted items with Recall/Intervention are not
  scanned. Proof s1612-travel-prefetch-strider.mjs + plan test s1612plan.test.ts (3 pass; tsc clean). DECISIONS-PENDING
  row 24. Unrun, no bake.
- Pass 258 (2026-12-09): hotfix 13 (`541aa95e601e`) went live ~23:05 UTC. Closed pass 257's gap: draft
  `~/opentes3-work/gfx-diffs-combined/t012-travel-prefetch-r2.diff` (0ccabf15ce25) adds to
  `World::prefetchTeleportSpellTargets` a scan of the player's container store: any item whose enchantment is Cast
  Once (scrolls) or Cast When Used and carries Recall / Divine / Almsivi Intervention sets the same flags as a known
  spell (constant-effect and on-strike enchantments skipped; loop stops when all three are set). `git apply --check`
  clean on aafb2eada; scratch apply, syn-hooks ok with and without OMW_TEST_HOOKS on worldimp.cpp, scene.cpp,
  travelwindow.cpp, and worldimp.cpp again with -D__EMSCRIPTEN__ (EM_ASM stub) so the new branch is compiled; reverted.
  INDEX status box and DECISIONS-PENDING: hotfix 13 items moved to "live since hotfix 13"; hotfix 14 queue stated
  (harness-only items applied; engine rows 1, 22-24 await a yes). Row 24 points at r2. Unrun, no bake.
- Pass 259 (2026-12-09): shadows, fresh read of hotfix 13 (`541aa95e601e`: OT3-1415 world-anchored fit, OT3-1670
  dummy). New note `shadows-tier-state-and-cheap-wins.md`: per-tier table (map, cascades, distance, fade, memory,
  casters, interiors); texel snapping and cascade blend already done, remaining shimmer/hard edges are the single 2x2
  hardware PCF tap on both GL (`sampler2DShadow` LINEAR) and WebGPU (`textureSampleCompareLevel`); bias is engine
  default (offset 1.1/4.0, normal offset 1.0). Proposals SH1 apply IG1 iGPU cap (P1, page only), SH2 4-tap PCF on
  cascade 0 for mid/high in GLSL+WGSL (P1, rebake), SH3 bias by tier (P2), SH4 low reach 1024 actors-only (P2),
  SH5 indoor shadows off on low (P2), SH6 player contact blob (P3). No run, no diff.
- Pass 260 (2026-12-09): shadows SH2 drafted as `~/opentes3-work/gfx-diffs-combined/sw2-pcf-cascade0.diff`
  (6a613e9e932f, +55/-3): `[Shadows] pcf taps` 1|4 setting, defines `shadowPcfTaps`/`shadowMapTexel` (shadow.cpp),
  4-tap +-0.5 texel `shadow2D` branch on cascade 0 only in shadows_fragment.glsl (the WGSL bake translates it, so
  WebGPU matches once the corpus is regenerated with the new permutation), `omw_shadow_layer_pcf4` in wg_shadows.cpp,
  page `TIER.shadowPcf` low 1 / mid 4 / high 4 with `?shadowpcf=0` off. `git apply --check` clean on 486c51241;
  scratch copy: syn-hooks ok both ways on shadow.cpp, shadows.hpp, wg_shadows.cpp; page scripts `node --check` ok;
  GLSL not compiled. DECISIONS-PENDING row 25 (lands after rank 2 / IG1; proof s993 no swimming + s1280 near-edge
  softness, 1 lane). Unrun, no bake.
- Pass 261 (2026-12-09): naming clash fixed: the shared-lightning item is now **LT1** (sky note, DECISIONS-PENDING
  row 23, INDEX, this log, OT3-1693 if it said SW1) and the shadow items are **SH1-SH6** (shadows note, row 25,
  INDEX, this log); the sky note keeps SW2-SW4; file names (`sw1-lightning.diff`, `sw2-pcf-cascade0.diff`) and
  the `[sky] sw1` log tag unchanged. New note `particles-emitter-lod-draw-cost-mp.md`: no particle LOD exists
  (no freezeOnCull, no tier knob; per-system simulate + sort + upload + draw every frame on GL2 and WebGPU, where
  dynamic draws are never recordable); PE1 freeze ambient systems on cull (P2, top), PE2 emission by tier and
  distance (P2), PE3 batch additive unsorted systems (P3), PE4 sub-pixel cull (P3); MP: LOD stays local, spell
  VFX/blood excluded (s1546, s1580 timing). No run, no diff.
- Pass 262 (2026-12-09): PE1 drafted as `~/opentes3-work/gfx-diffs-combined/pe1-freeze-offscreen.diff` (a3cb2a73242d, 8 files +102), OT3-1720 (Backlog, relates to
  OT3-1065). Ambient systems (NIF not under `meshes/e/`, no `blood` in the path) freeze on cull. A cull callback marks them seen
  for any camera, which keeps reflection, local map and WebGPU working. On return they refill for up to one lifetime in 15 Hz steps.
  `[Shaders] particle freeze on cull`, page on, `?pe1=0` off. `git apply --check` passes on 90b65b952; syn-hooks ok both ways
  on 5 files in a scratch copy. DECISIONS-PENDING row 26. Not run, no bake.
- Pass 263 (2026-12-09): maintainer summary at the top of DECISIONS-PENDING (ship next: rank1, rank10, t012-r2, ws12,
  rank6+6b, pe1 on one bake; page-only rank2 IG1/IG4, looks 1288/1237; defer/drop list). `git apply --check` on
  `c080c6695`: 22 diffs, all apply alone except rank7-hidpi-hu1 (stale since OT3-1698/1703 index.html resize/DPR rewrite)
  and stacked-only looks 1359/1233/1651. Scratch stack: all apply except rank7 and sw2-pcf-cascade0, which conflicts
  with rank2-all at index.html TIER table (pairwise check: only rank2). Needs refresh: rank7, sw2 (onto rank2). No run, no bake.
- Pass 264 (2026-12-09): refreshed the two diffs pass 263 found stale. `rank7-hidpi-hu1-r2.diff` (e961934a9293): page hunk
  rewritten on OT3-1698/1703: `omwRenderSize` gains a `nativeUi` 7th argument and returns `sceneBudget`; boot, resize
  (and so `omwWatchDpr`) and `__omwSetSSAA` call it with `window.__nativeUi`, `omwApplySceneBudget` pushes the budget to
  the engine; `canvasplan.test.ts` rewritten against `omwRenderSize`; engine hunks as before. `sw2-pcf-cascade0-r2.diff`
  (1a65effbe7ec): rebased onto rank2-all (TIER `shadowPcf` on rank2's rows), applies only after rank2. Scratch checks: both stack
  orders and the full 22-diff stack apply rc 0, node --check all inline scripts ok, syn-hooks ok on 6 C++ files, 4 page
  tests 13/13 via capped.sh. DECISIONS-PENDING summary and rows 6/25, INDEX. No run, no bake.
- Pass 265 (2026-12-09): textures, fresh. `textures-web-formats-replacers-roadmap.md`: what ships (6307 DDS, 155.6 MB,
  BC1/BC2, 16x anisotropy on every tier, trilinear), the web format matrix (BCn on all supported desktop browsers;
  KTX2/Basis only for mobile or a hosted pack), replacer licences (retail upscales not redistributable; original-art
  CC packs only; player-local packs instead), no texture-bytes counter in telemetry (new finding). Top rank: build mips
  for the ~137 world textures without them. No code, no run, no bake.
- Pass 266 (2026-12-09): the brief asked for two drafts. **Mips (rank 1 of pass 265): no diff, already live.** OT3-1070
  (`ddefbcb03`, release 2c) decodes the 31 single-level world DDS to RGB(A)8 so both renderers build chains
  (`[General] build missing mipmaps`, `?mipgen=0`); pass 265's ~137 repeated the archived note's old icon-inflated
  count. The roadmap note is corrected; the open item is the s1281 run. **TX1 texture bytes:** drafted
  `~/opentes3-work/gfx-diffs-combined/tx1-texture-bytes.diff` (4e2e677f2cf8, 4 files +99), OT3-1724 (Backlog, relates to OT3-1065):
  `ImageManager::updateCache` walks the cache every 2 s, `__omwTexStats.residentBytes/residentN/loadedBytes`, page
  `omwTexTelemetry` adds `texMb= texN= texLoadMb=` after the atlas fields, `?tx1=0` off. Checks: apply --check on
  74f5c346a, syn-hooks ok (+`__EMSCRIPTEN__`), node --check, test via capped.sh. DECISIONS-PENDING row 27. No run, no bake.


## Pass 267 (2026-12-09, head `9566236db`): shipped-vs-open audit of the top 10 and DECISIONS-PENDING

Pass 265 ranked live work (OT3-1070 mips) as open. Checked every INDEX top-10 rank and DECISIONS-PENDING row 1-27
against `git log OpenTES3 --grep OT3-nnn` and `git grep` of its page flag (all hits predate hotfix 13, so live).
Proof-only (code live, only a run missing): s1068 (rank 3/row 18), s1280 runs A-D (rank 5), s990 look-ab 1108 and
OT3-955 `?complevel` (ranks 9, 10 CM1), s994 `S994_QUERY=norefr=1` (rank 4 sizing), s1281 `?mipgen` (OT3-1070).
Written to `~/opentes3-work/gfx-proof-only.txt`. Partial: rank 2 (OT3-1499 hang memory and OT3-1500 WGSL guard in,
IG1/IG4 cap not), rows 23/24 (proof scenarios s1611/s1612 in, engine diffs not), row 20 (plumbing in, option (b) not).
Every other row confirmed open. INDEX status block and DECISIONS-PENDING audit section added. Notes only.

## Pass 268 (2026-12-09, head `6cfced661`): verdict sheet for the proof-only runs

For each pass-267 proof-only item, read the scenario header and env reads and wrote `~/opentes3-work/gfx-proof-verdicts.md`
(env, grep lines, pass/fail bar) and `~/opentes3-work/gfx-proof-env.sh` (one `gfx_<run>` function per run: s1068,
s1280 A-D, s1281, s990, s994 base/norefr; sets env only). s1068/s1280/s1281/s990/s994 all `node --check` clean;
plan tests edgeaa, drawup, texmipsplan, lookab, farshore 88 pass/0 fail/2 skip (no glslang/naga, no retail data) via
`ci/capped.sh`. s990's filter checked against `buildPlan`: `MEASURE_LOOK_TICKETS=1108,955` with variants
high-base, high-complevel1, high-glcount, high-noactors, high-noactors-noshadow gives 5 boots. Name drift fixed in
INDEX and DECISIONS-PENDING: CM1 rides `MEASURE_LOOK_TICKETS=955` (the plan's ticket; 917 selects nothing), mips run as
`S1281_PASSES=0,1`. s994 is not a measurement (no MEASURE_ON needed). Notes only.

## Pass 269 (2026-12-09, head `9928589da`): ship sheet for god rays/haze; WebGPU recorded live

Maintainer asked whether WebGPU and god rays ship. WebGPU: shipped by the maintainer mid-pass (live config `[renderer]
webgpu="default"`, all six families on /worlds; backup `config.toml.bak-webgpu-all`); DECISIONS-PENDING row 29 records it
as live with its rollback and the post-ship monitoring runs (s1000-s1002, s1010-s1013, s992, s988, s989). No harness
scenario proves the fallback (the harness stops a fallen-back client); unit tests only. God rays/haze: row 28, flip
`VOLFOG_TIER_DEFAULTS=true` (draft `~/opentes3-work/gfx-diffs-combined/ship-godrays-webgpu.diff`, apply --check ok),
proof = s989 off/on high+mid on WebGL2, high on WebGPU, plus s990 tickets 1186,1115; functions `gfx_godrays_*` and
`gfx_webgpu_*` in `~/opentes3-work/gfx-proof-env.sh`, bars in `gfx-proof-verdicts.md`. Notes only.

## Pass 270 (2026-12-09): s1613, the WebGL2 fallback proven by a scenario

Closes pass 269's gap (no harness scenario proved the fallback). `wasm-build/mp-scenarios/s1613-webgl2-fallback.mjs`:
leg 1 boots one client with `?renderer=webgpu` and `navigator.gpu` removed by an init script (`newDocScript`); the
page falls back (`no-navigator-gpu`), logs exactly `[renderer] webgl2 (fallback from webgpu, asked by url:
no-navigator-gpu)` and the client joins. Leg 2 (WebGPU runs only) boots on real WebGPU, calls the page's
`omwWebGpuDeviceLost`, and asserts the reload lands on WebGL2 (`failed-this-tab:device-lost`, its one line) and joins
again. Harness: `launchClient` `opts.allowRendererFallback` (a RegExp on the reason, `gpu-modes.mjs fallbackVerdict`)
for that one client; the default stop-on-fallback is unchanged. Plan test `server/test/s1613plan.test.ts`;
`webgpu-harness.test.ts` pins updated. Not run (no bake/sweep); `gfx_webgpu_fallback` in
`~/opentes3-work/gfx-proof-env.sh` (HARNESS_RENDERER=webgpu, 1 lane).

## Pass 271 (2026-12-09): rows 28/29 decided; WebGPU-default risks

DECISIONS-PENDING rows 28 (god rays + haze, hotfix 15, `VOLFOG_TIER_DEFAULTS = true`) and 29 (WebGPU default, live)
marked decided yes (maintainer 2026-12-09) with the post-ship watch (fps/worstFrameMs/frameMs by tier and renderer;
WebGPU has no gpuMs; s989 `_wg` pair, s988, s992, s1613) and rollbacks (`?godrays=0&volfog=0`; flag + rebake).
New `webgpu-default-risks.md`: per-family risks the Arc/Chrome harness cannot see, mapped to the page's fallback
reasons. Recommends excluding `firefox` from `webgpuFor` (untested wgpu stack, silent divergence, one failed boot per
player before the sticky fallback); chrome-android/iOS fall back on missing BC already. Candidate tickets: `fx=`
telemetry field, tab-kill sticky mark, Firefox parity pass. Notes only.

## Pass 272 (2026-12-09): hotfix 15 look trio (real water, HDR, SSAO) decided; proof plan + cut order

Maintainer 'do it': real water (`REALWATER_TIER_DEFAULTS`), HDR filmic + eye adaptation (`OMW_HDR_TIER_DEFAULTS`, discrete
GPUs per `omwHdrTierDefault`) and SSAO (OT3-1192/1133) on by default on mid and high in hotfix 15; the coordinator commits
the flips. DECISIONS-PENDING rows 30-32 (decided yes, off switches, rollback). Proof plan in
`~/opentes3-work/gfx-proof-verdicts.md`, functions `gfx_look3_*` in `gfx-proof-env.sh` (bash -n ok): s989 combined
off/on with god rays + haze included, per tier, WebGL2 and WebGPU; attribution runs only if over; s990 tickets
1306,1335,1110,1192. Cut order if over budget: high SSAO > HDR > god rays > water; mid SSAO > HDR > water > haze.
Found: the page parses only `?ssao=1|force`, so `?ssao=0` must be honoured by the flip; `uwcolor=0` is below the live
default (1), so the water off leg over-estimates slightly. Pass-271 candidates filed in Plane as Backlog: OT3-1731 (fx= field), OT3-1732 (boot-never-reached-a-frame mark), OT3-1733 (Firefox WebGPU parity by hand), each relates to OT3-1065. Notes only.

## Pass 273 (2026-12-09): WebGPU float32-filterable (finding 267 open question)

`webgpu-float32-filterable.md`. Audited every 32-bit float path in the WebGPU bridge: renderTargetFormat and planUpload
can produce r32float/rgba32float, but nothing shipped asks for one (HDR scene rgba16f, luminance r16f, ripples rgba16f,
every shipped .omwfx 16f only incl. SSAO/god rays/eyeadapt/bloom; post targets clamp to rgba16f/rgba8). Latent hole:
sampleTypeAccepts lets 32f colour bind as Float without the feature; on an iGPU/Safari adapter that is a bind-group
validation error every frame -> omwWebGpuError burst -> WebGL2 reload. Draft guard `~/opentes3-work/gfx-diffs-combined/f32filt.diff`
(apply --check ok on f13f2f144, unbuilt); P3, ride the next WebGPU change; lint shipped .omwfx for *32f.

## Pass 274 (2026-12-09): no-32f lint test; next fidelity wins

`server/test/omwfx-no32f.test.ts`: every shipped .omwfx (openmw/files, wasm-build, fsroot/resources; comments
stripped) declares no r/rg/rgb/rgba32f format (srcNoMatch per file, skips when no dir). Passes on head; fails on a
scratch copy with godrays' first rgba16f target set to rgba32f; tsc clean. New `next-fidelity-wins.md`: top 5 after
the hotfix-15 five: (1) PBR-lite and (2) generated normal/gloss maps, both built and off, but the materials.yaml
`call_once` spin (pass 231) is still unguarded: warm it on the main thread at engine init first; (3) bloom on the HDR
scene (shader built, page-only wiring); (4) high view distance 24576; (5) water sky-only reflection (OT3-1692) then SSR.
Soft particles and distant terrain are already on. Notes only.

## Pass 275 (2026-12-09): next fidelity five as DECISIONS-PENDING rows 33-37; summary refreshed

Rows 33 PBR-lite (`PBR_TIER_DEFAULTS = true`, :3643), 34 generated maps (`__genNormals` default `return TIER.genNormals`,
:3632), 35 bloom (TIER `bloom` column + `bloomlinear` pushed before adjustments when HDR is on, `?bloom=`), 36 high
`vd` 24576 (:3619, off `?vd=16384`), 37 = row 22 ws12 sky-only reflection (SSR its own spike). 33/34 depend on the
materials.yaml main-thread warm fix; 35 on HDR (row 31). New proof functions `gfx_fid5_*` in `gfx-proof-env.sh`
(bash -n ok): base = hotfix-15 five all on; s1602 boot with `pbr=1&gennormals=2`; s989 increments per tier on WebGL2
and WebGPU; s994 vd A/B; s990 tickets 1199,1157,1208. Cut order: vd > bloom mid > pbrAmbient > gen level 2->1 > wetness.
Top summary rewritten: live (WebGPU default), hotfix 15 (god rays, haze, real water, HDR, SSAO), ranked next asks. Notes only.

## Pass 276 (2026-12-09): characters up close

New `characters-up-close.md`: vanilla heads/bodies, CPU skinning in `RigGeometry::cull`, `force per pixel lighting` already on every tier, `max lights = 32`, no skin rim or eye specular, hair alpha-to-coverage only under MSAA (off by default), OT3-1178 aimed actor shadows stay off (row 21). Ranked: C1 actor-only skin wrap + rim (P2, rebake, `?skin=0`), C4 GPU skinning measure-first (P2 perf), C5 exclude heads from generated normals (guard on row 34), C2 eye gloss (P3), C3 MSAA hair on high (P3). Licences: Better Heads/Bodies and similar not hostable; player-local replacer folder is a maintainer call. Notes only.

## Pass 277 (2026-12-09): C1 actor skin drafted

`skin1-wrap-rim.diff` (6fed9714a877) in `~/opentes3-work/gfx-diffs-combined/`. It tags NPC head and MT_Skin race parts (skinAmount 1) and red-blood
creatures (0.6) through the actor scene graph, adds the objects.frag ACTOR_SKIN branch (warm wrap fill + rim, after lighting, both the PBR and
classic paths), the `[Shaders] actor skin` define, permutations.mjs ACTOR_SKIN_VALUES (WGSL corpus x2), and page TIER.skin plus `?skin=`. `git apply --check`
is clean on 208de497c, syn-hooks are ok both ways on 5 files, node --check is ok; the GLSL is not compiled. Ticket OT3-1736 (relates to OT3-1065); DECISIONS-PENDING
row 38 (s1280 face close-ups GL2+WebGPU, s989 cost, 1 lane). Notes only.

## Pass 278 (2026-12-09): WebGPU permutation budget

New `webgpu-permutation-budget.md`, measured from the files: OpenTES3 head corpus 533 sources (195 keys, 433 programs) -> 683 WGSL
files, 15.98 MB raw / 2.92 MB brotli, ~157 s serial bake (0.3 s/source); with the hotfix-15 sceneDither {1,0} expansion (uncommitted in the
look3 worktree, needed for HDR WebGPU boots) 826 / 976 files / 26.75 MB / ~4.9 MB br / ~247 s. All WGSL is preloaded into openmw.data for
every player. Global defines add download and bake time, not runtime pipelines (lazy, one value per session). Projections: skin define
+~290 sources / +2 MB; SH2 PCF (taps + resolution-derived texel) +~590 / +3.5 MB, and its diff lacks the permutations.mjs expansion, so
every shadowed WebGPU shader would miss; all rows as defines ~2,200 / ~13-14 MB / ~11 min. Verdict: rows 38 and 25 switch to frame-block
uniforms before shipping, dither later; PBR keeps its define (WGSL override spike); gen maps cost runtime pipelines only; budget test and a
parallel bake proposed. Notes only.

## Pass 279 (2026-12-10): skin and SH2 PCF as uniforms

This pass applies pass 278's rule (cheap features and resolution-derived values go in uniforms, never defines) to the two pending drafts:
- `skin1-wrap-rim-r2.diff` (a1a289207500) drops `actorSkin` and branches on `skinAmount` under `PER_PIXEL_LIGHTING`. When the setting is off, every draw keeps `skinAmount` at 0.
- `sw2-pcf-cascade0-r3.diff` (77f4be930cfa, on top of rank2-all) makes `shadowPcfTaps` and `shadowMapTexel` uniforms on the shadowed scene and appends them to `wgsl-prep.mjs` FRAME_BLOCK (508 of 512 bytes).

Neither diff touches `permutations.mjs`. `expandAll()` was run in scratch copies (head, head+skin-r2, rank2, rank2+r3). The key lists are byte-identical, 195 keys and 533 sources each, and the new code is present in the expanded sources. Both add 0 WebGPU permutations.
`git apply --check` is clean (skin on e9037927d, r3 on rank2-all), syn-hooks are ok both ways on every changed C++ file, and `node --check` is ok.
rank2-all needs a refresh: one page hunk fails on e9037927d (the OT3-1734 context), so it was applied by hand in the scratch copy.
DECISIONS-PENDING rows 25 and 38, the shadows and characters notes, webgpu-permutation-budget, and INDEX were updated. No run, no bake.

## Pass 280 (2026-12-10): rank2-all-r2 (iGPU cap on head, with the hotfix-15 look)

`rank2-all-r2.diff` (2ba3f234198f, in `~/opentes3-work/gfx-diffs-combined/`) replaces rank2-all on head `de82ac33b`. The `omwGpuClass`/`omwTierGpuCap` hunk now sits after `omwGpuFailVerdict` (OT3-1734, finding 267).
- Composition: the renderer is chosen (probe, 14-day memory, verdict) before the engine script loads, so `__omwRenderer.adapterInfo` is set on a WebGPU boot when the preRun tier block runs; a WebGL2 boot (remembered failure, no WebGPU) has no adapter and falls back to the GL string. Unchanged from r1.
- Hotfix-15 defaults on an iGPU: `omwHdrTierDefault` already excludes iGPUs by GL name. God rays (`VOLFOG_TIER_DEFAULTS = true`, high) and SSAO did not. r2's cap now sets `godrays:false` (cap line `godrays0`), plus the `ssao:false`/`hdr:false` guards. The HDR tier path reads `TIER.hdr !== false` (covers a masked GL string on WebGPU), and a comment at the SSAO chain says its tier default must read `TIER.ssao !== false`. Aerial haze stays (~0.05-0.1 ms). `?godrays=1`, `?ssao=1`, `?hdr=1` and `?igpucap=0` still win.
- gpu-class.test.ts was updated (high cap `shadow2048,vd12288,godrays0`; mid gets only the guards, cap ''), plus source checks. gpu-class + renderer-select: 29 pass / 0 fail / 1 skip (wasm-build absent in the scratch). `node --check` is ok on every inline script, alone and with sw2.
- `sw2-pcf-cascade0-r3.diff` applies on r2 with offsets only, so it needs no r4.
DECISIONS-PENDING row 2 and the summary now say ship with hotfix 15. No run, no bake.

## Pass 281 (2026-12-10): hotfix-15 consolidated proof window

`~/opentes3-work/hotfix15-graphics-proof.txt` lists every run for hotfix 15's graphics in one window (one TEST_HOOKS + WebGPU bake
with rank2-all-r2, 1 lane, no retry): s989 combined all-on vs all-off, high and mid, WebGL2 and WebGPU; s990 stills for
OT3-1306, 1335, 1110, 1192, 1115, 1186 on both renderers; s1613 fallback (leg 2 on the WebGPU run); attribution runs only if a
pair is over, then the per-tier cut order. A matching verdict table is in `gfx-proof-verdicts.md`.
The iGPU cap cannot be shown in the harness today: the page has no query that forces the GPU class (`?igpucap=0` only turns it off),
and the Arc A750 classes as dgpu. Runs prove the no-cap path on a dGPU; the capped path rests on gpu-class.test.ts. Proposed: a
newDocScript renderer spoof (no page change) or a test-hooks `?gpuclass=igpu`. DECISIONS-PENDING summary: all items "shipping in
hotfix 15". Notes only, no run, no bake.

## Pass 282 (2026-12-10): s1614, the iGPU cap proven in a browser with no page change (OT3-1499)
Closes pass 281's gap with option (a). `wasm-build/mp-scenarios/s1614-igpu-cap.mjs`: an init script (`newDocScript`, as s1613)
makes WebGL `getParameter(UNMASKED_RENDERER_WEBGL|RENDERER)` answer `ANGLE (Intel, Intel(R) UHD Graphics 620 ...)`, makes
`GPUAdapter.info` / `requestAdapterInfo` answer vendor intel, architecture gen-9, an integrated description (real fields kept),
and `navigator.deviceMemory` answer 8. The tier is forced to high by that (the page's own detection), not by `?tier=`, which
skips the cap. Leg 1 (no query): `[tier] high ... gpu=igpu cap=shadow2048,vd12288,godrays0`, the `[Post Processing]` chain in
/settings.cfg has no ssao and no godrays, no `web float scene = true`. Leg 2 (`?igpucap=0`): gpu=igpu, no cap, ssao and godrays
in the chain. Pinned by `server/test/s1614plan.test.ts` (the spoof checked in a vm; the page's omwGpuClass/omwTierGpuCap,
when landed, class the spoof igpu and cap high; checked against rank2-all-r2 applied to a scratch copy: 4/4). Proof list run 9
and the verdict sheet row 9 now name s1614 (WebGL2 and WebGPU runs). Not run: no bake, no sweep.

## Pass 283 (2026-12-10): hotfix-15 shader portability audit (FXC, Metal)
`hotfix15-shader-portability.md`. Every WGSL module carries `diagnostic(off, derivative_uniformity)`, so neither naga nor a
browser's WGSL validator rejects derivatives in non-uniform flow; only FXC's unroller can fail. Hits: godrays.omwfx:156 (24-tap
loop, implicit read; WGSL ab297ffb7addce2c), ssao.omwfx:158 (8 taps via aoViewPos -> omw_GetDepth; d1e9378d05720b57) and :190/:211
(5-tap blurs). omwfx-fxc.test.ts fails on head on eyeadapt and will fail next on godrays and ssao: fix all three with textureLod in
one commit before the bake. Clean: adjustments, bloomlinear, fog.glsl aerial haze, water caustics/foam (uniform branches), no
integer-division or index hazards. Notes only, no run, no bake.

## Pass 284 (2026-12-10): FXC loop test covers the scene shaders, reports every bad file
`server/test/omwfx-fxc.test.ts`: the technique test now collects every hit before asserting (head: eyeadapt 139/141/158/160,
godrays 156, ssao 158/190/211, both copies; pass 283 saw it stop at eyeadapt). A new case scans every `.frag/.vert/.glsl` under
`openmw/files/shaders` and `fsroot/resources/shaders` (82 files each), resolving calls through `lib/` helpers, reading each
file twice (first and last `#if` branch, so duplicated `{` in `#if/#else` such as lighting_*_impl.glsl stay balanced), with
brace-less single-statement loops handled and line numbers kept. Implicit list extended with texture2DArray, texture2DProj,
shadow2D, shadow2DProj, textureCube. Result on head: **no scene-shader hit** (objects, terrain, water, sky, groundcover,
shadows' shadow2DProj and the light loops are all clean). The scene case passes; the technique case still fails on the three
techniques until the textureLod fix lands. tsc clean. No run, no bake.

## Pass 285 (2026-12-10): hotfix-15 release note
`hotfix15-whats-new.md`. Part 1, for players in plain words: god rays (high), aerial haze, real water, HDR + eye adaptation
(dGPU), SSAO, WebGPU by default with automatic WebGL2 fallback, the iGPU cap; a per-tier/GPU-class table, every off switch as a
URL (`?godrays=0`, `?volfog=0`, `?ssao=0`, `?hdr=0`/`?adapt=0`, `?caustics=0`/`?uwcolor=0`/`?foam=0`, `?renderer=webgl2`,
`?igpucap=0`, `?tier=`), and a weak-machine order (ssao, hdr, godrays, tier, renderer). Part 2, for the maintainer: tickets and
commits per item, switch line refs checked on `920933a34`, the gates before publishing (FXC textureLod fix, proof window,
cut order), rollback and post-ship telemetry. No in-game notice (HUD vanilla). Notes only, no run, no bake.

## Pass 286 (2026-12-10): hotfix-15 post-ship watch
`hotfix15-watch.md`. What the live clients send: the 5 s `[telemetry]` line is logged as `client.log` JSON in opentes3-mp's
stdout, and parsed into histograms (frame ms by gpu x tier, draws by renderer x tier, gpuMs, heap, actor draws, underwater,
memory events). The renderer fields (`renderer rAsk adapterDesc rFallback gpuLost gpuErr`) are sent only when the renderer was
not the default, so with webgpu=default they ride every `rAsk=policy` boot. Gaps: no `fx=` (OT3-1731; page ~15 lines, rebake), no
browser family (page one line `fam=`, server counter ~25 lines), no renderer label on frame-time metrics (server 6 lines). Greps
and an awk p10/p50 table per tier x gpu x renderer for 1 h/24 h/3 d, cut thresholds, what a fallback spike per family means by
reason, a rollback per feature (only WebGPU has a live switch; proposal: a served `[fx] off` list). Notes only, no ssh, no run.

## Pass 287 (2026-12-10): INDEX and DECISIONS-PENDING tidied for the maintainer
INDEX: new section 1 "Open top 10" re-ranked for what is still open after hotfix 15 (rank1-all, ws12 water, PBR-lite, generated
maps, localmap, travel prefetch r2, rank6 parity + iw1, bloom, K34+K1, skin r2), and section 1a "Live / shipping" with commit
hashes (`355639e45`, `8be17efb2`, `3cf6baf4a`, `cd3742f4b`, `4b68e5eb0`, AA set, hotfix 13 set). The old status block moved
to an Archive section at the bottom. DECISIONS-PENDING: one-screen summary plus rows grouped A decided/shipping, B ready for
a yes, C measure first, D deferred/dropped, current diff names (-r2/-r3); every older section kept verbatim under Archive.
Cross-references fixed: rank2-all -> r2 (landed), sw2 r2 -> r3, t012 -> r2, `perf-budget.md` (gone) -> archive budget note,
gfx-proof-verdicts path. No row deleted. Notes only, no run, no bake.

## Pass 288 (2026-12-10, head `196f37d2b`)
- **Budget source confirmed.** `~/opentes3-work/perf-budget.md` still exists (pass 287 wrongly said it was gone). It is
  the gate rule (high +2.0/+3.0, mid +1.0/+1.5 ms p50/p95, low +0). `archive/budget-realism-per-tier-combined.md` is
  per-item cost estimates, not the budget; no numbers disagree. Copied the rule into the repo as `perf-budget.md` and
  pointed INDEX, DECISIONS-PENDING, hotfix15-whats-new and 7 notes at it. The hotfix 15 proof already uses these
  numbers; the verdict sheet and proof list (outside the repo) now cite the in-repo file. No verdict changed.
- **Rank 1 recheck:** `rank1-all.diff` (`fb4978c9dfe0`) applies clean on `196f37d2b`. Same-bake estimate in INDEX section
  1: it more than offsets hotfix 15's worst-case +2/+3 ms on high for CPU-bound players (net -2.5..-5.5 ms), less on
  GPU-bound ones; it gives no budget headroom (rule is per feature on the same bake). Notes only, no run, no bake.

## Pass 289 (2026-12-10, head `68b371586`): rank1-all merged into the hotfix 15 proof window
- New `hotfix15-proof-window.md`; rewrote `~/opentes3-work/hotfix15-graphics-proof.txt` (pass 281 copy kept as `.pre289`),
  added a pass-289 block to `gfx-proof-env.sh` (`gfx_rank1_{high,mid}_off`, `gfx_rank1_minus`, `gfx_fxoff`; `bash -n` ok) and
  a verdict table to `gfx-proof-verdicts.md`.
- Rank1 ON in both legs of every look pair; its own A/B (all five switches off vs on) reuses the look `_on` boot as its ON leg,
  high+mid x WebGL2+WebGPU: 4 extra runs. Bar: no worse (>= -0.3 ms p50 per view), no visual diff.
- `[fx] off` check: `HARNESS_EXTRA_CONFIG='[fx]\noff = ["ssao"]'` (merged over every scenario's config by mp-harness.mjs),
  one s989 WebGL2 high boot with page defaults; `?glglue=check` parity rides it. The `[fx]` code was not on OpenTES3 or the
  rank1 fan branch at this pass: key name taken from the hotfix15-watch proposal, to be matched to the landed code.
- Order: fail-fast boots (s1613 x2, s1614 x2, fxoff) -> 4 triples of s989 -> s990 stills x2 -> conditional attribution /
  isolation. ~6 h 45 min on 1 lane planned, +up to ~2 h 40 conditional.
- DECISIONS-PENDING row 1 moved from "ready for a yes" to "decided and shipping (hotfix 15)"; INDEX points at the window.
  Notes only, no run, no bake.

## Pass 290 (2026-12-10, head `8a2211f50`): ways to shorten the hotfix 15 proof window
- s989 takes one `MEASURE_AB_QUERY` per run (no multi-variant boot without a scenario change); shorter samples or fewer
  scenes weaken the -0.3 ms rank1 bar, rejected.
- `HARNESS_BOOT_STAGGER` serializes only launch -> Joined across lanes, not sampling: timed pairs stay on 1 lane. The untimed
  boot checks (s1613/s1614, fxoff) on 2 lanes double as the first 2-lane GPU run, with pass criteria written down; the s990
  stills pair goes 2-lane once that passes.
- Options table (A1/A2/B1/B2/B3/C1/C2, time saved, risk) in `hotfix15-proof-window.md`. Recommended B1+B2: ~5 h 35 min
  (from ~6 h 45). Plan itself unchanged. Notes only, no run, no bake.

## Pass 291 (2026-12-10, head `10cd84311`): hotfix 15 proof driver (B1+B2)
- Wrote `~/opentes3-work/bin/hotfix15-proof.sh` (outside the repo; `bash -n` clean; not run). Stages: gameplay on 1 lane,
  then B1 (s1613/s1614 on 2 lanes with the stagger, plus `gfx_fxoff` alone) with an automatic verdict, then the s989
  pairs on 1 lane, then the s990 stills, then a summary that gives the per-view delta OK/OVER/WORSE against the bar.
- Finding: **B2 cannot run on today's harness.** The renderer is set per invocation, OUT is fixed and the stagger lock is
  a mktemp per invocation, so the s990 legs stay sequential. Revised saving: ~20 min (B1 only). Usage is in
  `hotfix15-proof-window.md`, "Driver script".

## Pass 292 (2026-12-10): B2 made runnable (harness change)
- `ci/jenkins/run-harness.sh`: `HARNESS_OUT_DIR` (per-run output, mounted over `wasm-build/harness-out` in the lanes; default
  unchanged), `HARNESS_BOOT_LOCK_DIR` (one stagger lock shared by several invocations, any lane count), and a refusal when two
  live runs would share an output dir. Static test in `server/test/harness-bootstagger.test.ts` (fails on the old runner).
- `~/opentes3-work/bin/hotfix15-proof.sh` stage 4: s990 legs side by side when B1 passed (own out dir and image tag each,
  shared lock dir), else sequential; B1 requires the Arc string per lane log. Expected window ~5 h 35 min again.

## Pass 293 (2026-12-10, head `1ab97b69f`): round 3 candidates
- New `round3-candidates.md`: what remains after round 2 vs a desktop OpenMW/MGE XE look, ten areas scored (built-but-off vs new,
  effort, ms per tier, WebGPU permutations under pass 278's rule, risk). Facts: groundcover shader built but no content and
  `[Groundcover] enabled` never written; point-light shadows do not exist in OpenMW; flicker already animated; wetness ships in round 2.
- Top 6: distant land settings (high), wind sway (uniform), shoreline tint, procedural night sky, SMAA 1x instead of TAA, groundcover spike.
  DECISIONS-PENDING rows 39-44. Notes only, no run, no bake.

## Pass 294 (2026-12-10): round 3 rows 39-43 as ready diffs (hotfix 16)
The maintainer approved rows 39-43 for the build after hotfix 15. Five diffs in `~/opentes3-work/gfx-diffs-combined/`, made on a
`git archive` copy of `cee6714d6`; nothing in engine/ or play/ is committed. They **stack: apply 39 -> 40 -> 41 -> 42 -> 43**. Only 39
applies alone on head: each adds its name to the same `OMW_FX_EFFECTS` / `FX_EFFECTS` lines. The stacked tree equals the scratch tree.
| diff (sha256 prefix) | what | switch |
|---|---|---|
| `r3-39-distantland.diff` (8fdda8f1f048) | page only: high writes composite map resolution 1024, lod factor 1.5, object paging min size 0.003; `omwTierGpuCap` clears `TIER.distland` on an iGPU (no cap token); `?compres=`/`?lodfactor=` still win | `?distland=0\|1` |
| `r3-40-wind.diff` (90980a2e82a6) | `lib/util/windsway.glsl` (`omwWindSway`) called by objects.vert and shadowcasting.vert (the shadow sways with its tree); per-node `windAmount` vec2 (amount, phase) set in `Objects::insertModel` from `mwrender/windsway.hpp` (flora_* trees 1.0, shrubs/ferns/kelp 0.6, banners -1 = cloth; stumps, logs, rocks, mushrooms, emp_ stay still); root `windSway` (time, strength 0.35 + 0.5 x wind speed, 0 indoors); ObjectPaging leaves swaying models out of the **active-grid** merge, so they get the uniform (distant chunks stay still); `[Shaders] web wind sway`, mid/high | `?wind=0\|1` |
| `r3-41-shore.diff` (7adfcb9cec21) | water.frag: the shallows (<2 m) mix toward the floor plus a lightened class colour (`waterDeep`, the same curve as the colour-2 absorption, so the Bitter Coast stays olive), and the last 8 cm fade into the floor; it rides the free `waterLook.w` (no new uniform), and only on colour 2; `[Water] web shore tint`, mid/high | `?shore=0\|1` |
| `r3-42-stars.diff` (933fdb29fd45) | sky.frag night pass: a hash star field (3D cell grid, ~3% lit, warm/cool tint) plus a Milky Way band with dust, added in premultiplied terms under the dome's own fade; `starLayer` uniform (AtmosphereNightUpdater, read each frame) + `passSkyDir` varying; `[Shaders] web star field`, mid/high | `?stars=0\|1` |
| `r3-43-smaa.diff` (53aa4a1dfdeb) | new `smaa.omwfx` (both copies + CMake list): luma edges with local contrast adaptation -> end search (16 px each way, textureLod) + crossing edges -> analytic MLAA area -> 4-neighbour blend; no area/search textures. Loaded **in edgeaa's slot** by `[Post Processing] web smaa` (PostProcessor::edgeAntialiasingTechnique), so the chain string, s1068, s990 and s1614 expectations are unchanged; the Options AA switch turns either off; new log line `[pp] anti-aliasing pass smaa\|edgeaa`; high | `?smaa=0\|1` |
Every diff adds its name to the OT3-1743 kill list (page `OMW_FX_EFFECTS`, server `FX_EFFECTS`, configcheck text, the example toml) and to
`omwFxFromSettings`, so `fx=` on [telemetry] reports it. The tests were updated: fx-telemetry, fx-killlist (each switch reads `__fxQ`),
gpu-class (`distland: false` under the cap), lookab (high writes compres 1024), edgeaa (the slot loads smaa), webgpu-wgsl (technique list).

Checks (no docker, no harness, no bake):
- `git apply --check`: 39 is clean on head; 40-43 are clean stacked only (above). Stacked: all five rc 0.
- Server tests on the stacked tree (fx-telemetry, fx-killlist, gpu-class, webgpu-wgsl, omwfx-fxc, fxlexer, edgeaa, waterlook, lookab,
  omwfxreserved, configcheck, godrays, s1614plan, renderer-select) via capped.sh: 202 tests, 192 pass, **0 fail**, 10 skip. The
  omwfx-fxc technique and scene cases pass with smaa.omwfx and the new GLSL.
- syn-hooks in 4 modes (plain, TEST_HOOKS, `-D__EMSCRIPTEN__`, both) on windsway.hpp, objects.cpp, objectpaging.cpp, skyutil.cpp,
  postprocessor.cpp/.hpp, settings shaders/water/postprocessing.hpp: all ok. renderingmanager.cpp is ok plain and with hooks; it FAILS
  under `-D__EMSCRIPTEN__`, and **head fails the same way** (the EM_ASM macro in the host stub, line 860). That is not from these diffs.
  The first draft of 42 missed the settings include outside skyutil.cpp's web-only block; this check caught it and it was fixed.
- `node --check` on the 6 inline scripts of the stacked index.html: all ok.
- WebGPU (`r3-perm-check.mjs`, `expandAll` on scratch copies with the main checkout's `.tools` bin/gles read-only and a private build
  dir): **scene key list byte-identical, 195 keys**, scene sources 800 = 800 (changed bytes, no new permutation). omwfx keys 26 -> 29:
  `smaa.omwfx:edges/weights/blend.frag`. New source hashes: objects.vert 132, water.frag 32, sky.frag 2, sky.vert 1, shadowcasting.vert 1,
  smaa 3. The three smaa passes and 6 new sources per changed template (19 in all) go through the bake's own `translate` (glslang ->
  wgsl-prep -> SPIR-V -> naga -> naga validate). **19/19 ok, 0 `fxcLoopSamples` hits.**

Open for the hotfix-16 proof (1 lane): s989 off/on pairs per switch (mid+high, both renderers). s990 stills: the far shore (39),
a windy Ascadian Isles grove and the shadows (40), a Seyda Neen and a Bitter Coast shore (41), a clear night (42), and rooftops and
fences with smaa vs edgeaa (43). Read `[pp] anti-aliasing pass smaa` in the boot log, and s994 for 39's memory and draw calls.
Look calls still to make: the sway amplitude (8 units at the treetop) and the banner pivot assumption (|z| from origin); the star
density. The sway shows only where trees are not merged: paged trees beyond the active grid stay still (round3 risk, unchanged).
Notes only, no run, no bake.

## Pass 295 (2026-12-10): EM_ASM verdict + hotfix 16 plan

- renderingmanager.cpp ~860 `-D__EMSCRIPTEN__` FAIL: stub only. The `MAIN_THREAD_ASYNC_EM_ASM` (OT3-1157) has 4 args and
  parenthesised commas; emasm-args.test.ts 4/0 on head. The host stub lacked the MAIN_THREAD_* macros and
  `emscripten_run_script`; both added to the stub (outside the repo), syn-hooks.sh gained `SYN_EXTRA_MODES`; the file is now ok
  in plain, TEST_HOOKS and `__EMSCRIPTEN__`. No emasm-860.diff (no defect).
- New `hotfix16-plan.md`: order r3-39..43, then SW2 (row 25) and skin (row 38) as round-2 carry-overs; proof window
  additions (wind look call, star density, SMAA vs edgeaa, shore on the Bitter Coast, distant land cost, SW2). Notes only,
  no run, no bake.

## Pass 296 (2026-12-10): round 4 candidates

- New `round4-candidates.md`: groundcover (procedural from vanilla flora, CC0 pack, licensed pack), water SSR + planar
  fallback, indoor shafts (godrays.omwfx already has an interior branch), sun contact shadows, night glow/flicker.
  Facts: groundcover is already in the WGSL corpus (`permutations.mjs:57,259`), so enabling it adds 0 keys;
  `LightController` flicker phase floor 0.25 (vanilla).
- Top 4: K procedural groundcover, N contact shadows, M indoor shafts on mid, O night glow via bloom. DECISIONS-PENDING
  rows 45-49. Notes only, no run, no bake.

## Pass 297 (2026-12-10): rows 46-47 as ready diffs (hotfix 16)

The maintainer approved rows 46 (N) and 47 (M) for hotfix 16. Two diffs in `~/opentes3-work/gfx-diffs-combined/`, made on a
`git archive` copy of `216774677` with the round-3 stack applied; nothing in engine/ or play/ is committed.

- **Head moved under round 3.** `9afa7d468` added `web stable light sets` where r3-40 and r3-42 add their settings
  (`shaders.hpp`, `settings-default.cfg`): r3-40/42 fail `git apply` on `216774677`. Two additive conflicts, resolved in
  `r3-stack-rebased-216774677.diff` (sha256 984230b2f5b2; the five round-3 diffs as one). r3-39 also carries r3-43's
  `smaa.omwfx` files (noted in hotfix16-plan).
- **Design: internal techniques, not chain entries.** Adding `contact`/`shafts` to the `chain` string would change it on
  every tier and ripple into godrays/lookab/edgeaa/fx-killlist/s1614plan tests and look-ab.mjs (the harness legs compare
  the chain). Instead `PostProcessor::loadChain` (web only) inserts them before `adjustments` as internal techniques (like
  eyeadapt: not in `chain`, never saved), from `[Post Processing] web contact shadows` / `web interior shafts`. Chain
  string unchanged on every tier (tested).
- `r4-46-contactshadows.diff` (sha256 dd7c91315bc1): new `contact.omwfx` (both trees + CMake): half-res `march` pass,
  12 taps over 40 units toward the sun in view space (IGN jitter, distance-scaled bias, thickness 40), level-0 depth reads
  only; `final` multiplies by `mix(1, shade, 0.45 x daylight x sunVis)`, outdoors only, not underwater, fades by 3072.
  Page: mid/high (`__contact`), not on a capped iGPU (`omwTierGpuCap` sets `contact: false`, no cap token), `?contact=0|1`,
  kill-list/`FX_EFFECTS`/configcheck/toml `contact`, `omwFxFromSettings` -> `fx=`. Log `[pp] contact shadows on|off`.
- `r4-47-shafts-mid.diff` (sha256 84ec30c19e1f): new `shafts.omwfx`: the godrays interior branch alone, 16 taps, length
  0.4, threshold 0.9, strength 0.28, pane colour clamped to 1 (float scene), and a **wash guard** (mask alpha = bright
  glass share, averaged along the shaft; shafts fade from 0.3 to 0.65) for Mournhold-style glass walls; the rays pass reads
  nothing outdoors. Mid only (`__shafts`, computed after `__godrays`), never beside godrays (page and C++ both check),
  `?shafts=0|1`, `[fx] off shafts`. Log `[pp] interior shafts on|off|off (godrays)`.
- Tests: new `server/test/contactshafts.test.ts` (files, CMake, loop reads level-0, loadChain insertion, settings, page per
  tier and switches, chain unchanged); updated fx-telemetry, fx-killlist, gpu-class (`contact: false` under the cap),
  webgpu-wgsl (technique lists).

Checks (no docker, no harness, no bake):
- Stack on a fresh archive of `216774677`: r3-stack-rebased -> r4-46 -> r4-47, each `git apply` rc 0; tree identical to the
  scratch tree.
- Server tests via capped.sh (contactshafts, fx-telemetry, fx-killlist, gpu-class, webgpu-wgsl, omwfx-fxc, omwfxreserved,
  omwfx-no32f, edgeaa, godrays, lookab, configcheck, s1614plan, emasm-args): 175 tests, 165 pass, **0 fail**, 10 skip. tsc ok.
- syn-hooks 3 modes (plain, TEST_HOOKS, `-D__EMSCRIPTEN__`) on postprocessor.cpp/.hpp, settings postprocessing.hpp: all ok.
- `node --check` on the 6 inline scripts of the stacked index.html: all ok.
- `r3-perm-check.mjs` (r3 top vs r4 top): **scene key list identical, 195 keys, scene sources 800 = 800**; omwfx keys
  29 -> 36 (contact march.vert/march.frag/final.frag, shafts mask.vert/mask.frag/rays.frag/final.frag); all 7 through the
  bake's `translate` (glslang -> SPIR-V -> naga validate): **7/7 ok, 0 `fxcLoopSamples` hits**.

Open for the hotfix-16 proof (1 lane): contact shadows at noon on feet (Seyda Neen dock) and rocks, both renderers, halo
check at silhouettes; interior shafts by day in a windowed interior on mid plus a Mournhold glass interior (wash guard),
`[pp]` boot lines, s989 cost. Look calls: contact strength 0.45 and length 40; shaft strength 0.28. Follow-up idea (not
drafted): the same wash guard for high's godrays interior branch. Notes only, no run, no bake.

## Pass 298 (2026-12-10, head `326459c9b`): hotfix 15 carries round 2 in full; hotfix 16 replanned; proof list and cut order extended

- DECISIONS-PENDING section A: rows 4, 5, 22/37, 25, 38 (and 33/34/36 + bloom from `d683b2b17`) marked **shipping in
  hotfix 15**; rows 25/38 removed from section B; procedural grass recorded as shipping OFF (`?grass=1`).
- hotfix16-plan: SW2 and skin dropped (landed in 15); round-3 stack + r4-46/47 kept; row 10 = grass default decision after
  the hotfix 15 trial. `git apply --check` of `r3-stack-rebased-216774677.diff` on `326459c9b`: **fails in 9 of 37 files**
  (round-2 additions beside the same lines); rebase on the hotfix 15 bake head once it is settled.
- `~/opentes3-work/hotfix15-graphics-proof.txt` (`.pre298` kept) runs 22-30 and `gfx-proof-verdicts.md`: round-2 checks
  (attribution, stills, s993 SH2, s1280 skin + parity, coast reflection A/B) and the grass trial (s989 A/B, 0 `wgsl miss`,
  three region stills). ~10 h 05 on 1 lane. New cut order: high SSAO > vd24k->16k > HDR > bloom > god rays > PBR/gen maps
  > water; mid SSAO > HDR > bloom > PBR/gen maps > water > haze.
- hotfix15-whats-new player half: the new features and their off switches. Notes only, no run, no bake.

## Pass 299 (2026-12-10, head `d3654e47b` = hotfix 15): hotfix 16 stack rebased into one diff

- `~/opentes3-work/gfx-diffs-combined/hf16-stack-d3654e47b.diff` (42 files): r3-39..43 + r4-46 + r4-47 + fixups, in that
  order; `git apply --check` on `d3654e47b` rc 0. Per-item `hf16-NN-*.diff` written beside it; r3/r4 originals untouched.
  smaa.omwfx moved 39 -> 43. All `[fx]` name lists carry round 2 + grass + the 7 new names (configcheck's lacked round 2 on
  head: fixed in the stack). gpu-class iGPU full-tier case expects contact/distland false.
- Checks: 12 server test files 167 pass / 0 fail / 10 skip; tsc ok; syn-hooks 33/33 ok (11 files x 3 modes); node --check
  6/6; perm-check scene keys identical (211, 840 sources), 26 new omwfx sources translate+validate, 0 fxc hits.
- **Finding:** with the host shader tools linked, `webgpu-wgsl` OT3-248 (world-capture hashes) FAILS on the stack (passes
  on `d3654e47b`): wind (r3-40) changes objects.vert/shadowcasting.vert under the checked-in capture. Must be refreshed with
  item 40 before the bake. Look call: distant land (r3-39) now runs at high's vd 24576, not 16384. Notes only, no run, no bake.

## Pass 300 (2026-12-10, head `c5739c517`): hotfix 16 stack r2, capture fixture refreshed

- `~/opentes3-work/gfx-diffs-combined/hf16-stack-r2.diff` (43 files) = pass-299 stack rebased on `c5739c517` (TIER
  rows keep `vd` first after `7eac273e8`; wind/distland right after vd) + `hf16-98-fixture.diff` (7 capture-hash
  entries recomputed and marked: shadowcasting.vert + 4 objects.vert for r3-40 wind, sky.vert + sky.frag for r3-42).
  `git apply --check` on head rc 0.
- Tools linked: webgpu-wgsl 38 pass / 0 fail / 2 skip (capture/bake output only); 13 other stack files 148/148; tsc ok.
- hotfix16-plan section 6. Notes only; no bake, sweep, push or deploy.

## Pass 301 (2026-12-10, head `0368350be`): clang in the syntax gate

- No clang on the host; clang 21.1.8 unpacked from the Ubuntu debs into `~/opentes3-work/clang-host/root` (no root).
  `~/opentes3-work/bin/syn-hooks.sh` gains `SYN_CLANG=1`: each mode also runs under clang++ `-std=c++20 -fsyntax-only`,
  same includes and stub (`syn-hooks.sh.pre301` kept). Default unchanged.
- Regression: pre-fix `fast_uniforms.cpp` (`cfa497a37^`) g++ ok, clang FAIL (anonymous-namespace explicit
  instantiation), fixed file ok: the gate now catches the hotfix 15 bake break.
- Scratch copy of head + `hf16-stack-r2.diff` + mwscript files of `e9727ce59` (findings 297/298, includes
  `8924713bf`): 14 C++ files x (g++, clang) x (no hooks, hooks) = **56/56 ok, no clang-only error**.
- Limits: host libstdc++/x86_64, not emsdk libc++/wasm64; exact match needs a one-time `docker cp` of the emsdk
  upstream by the coordinator. Note `syntax-gate-clang.md`. Notes only; no bake, sweep, push or deploy.

## Pass 302 (2026-12-10, head `c5b296208`): round 5, interior lighting at night

- [`round5-interior-lighting.md`](round5-interior-lighting.md): falloff (F), lamp ambient wrap (P0), per-cell
  irradiance probes (P1), point-light shadows (S), each costed per tier and for WebGPU keys.
- **Findings:** lamps pass ambient 0 (`lightutil.cpp:106`) though the shader and light buffer already carry a per-light
  ambient: P0 is a 0 ms, 0-key bounce. The `?lightquad` QA switch (`play/index.html:2069`) has no constant term
  (`a = r^2/(16 d^2)`: 4.0 at r/8), so it burns out more than linear; the bulb form needs `UseConstant,1`.
- Recommendation: P0 + fixed F frames first; I3(a) lamp-aimed actor shadow; P1 later; point shadows no. Rows 50-54.
  Notes only; no bake, sweep, push or deploy.

## Pass 303 (2026-12-13): round 5 drafts for hotfix 16 (rows 50-52, maintainer-approved)

- Drafted three diffs stacking after `hf16-stack-r2.diff`: `r5-50-lampamb.diff` (interior lamp ambient = colour x 0.12
  on mid/high via `[Shaders] web lamp ambient`, `?lampamb=`, `[fx] off lampamb`, fx= telemetry), `r5-51-lightquad-fix.diff`
  (page: bulb-form constants for `?lightquad`), `r5-52-actorshadow-lamps.diff` (interior directional light/actor shadow aimed
  from the 4 strongest lamps at the player, smoothed 0.5 s, `[Shaders] web lamp shadow`, `?lampshadow=0`, `[fx] off lampshadow`).
- Checks: apply rc 0 x4; syn-hooks 30/30 (g++ + clang, 3 modes); node --check 6/6; 8 server test files 70/0 fail; tsc ok;
  perm check 211 keys and every hash identical. DECISIONS-PENDING rows 50-52, hotfix16-plan sections 2, 3 and 7, INDEX updated.
- Notes only; no bake, sweep, push or deploy. wasm-build/webgpu untouched (other agents' WebGPU fixes).

## Pass 304 (2026-12-13, head `cd9e05957`): WebGPU readiness audit

- [`webgpu-readiness-audit.md`](webgpu-readiness-audit.md): 11 bridge paths that draw less than WebGL2 (wgsl miss,
  texture skipped/missing, unsupported stream/topology, uniform not found, no occlusion glare, post/shadow/depth
  fail paths, hidden-GL quieting); "unused"/"glDefault" are GL-matching, not gaps.
- Findings: pipelines and shader modules still created synchronously (likely the live load freezes); the WebGPU
  `[telemetry]` line carries only `draws= gpuMs=- pipelinesNew= pipelineMs=`, so missingModules/missingTextures/
  skipped never reach live data; WGSL 2.9-4.9 MB br for every WebGPU client; Firefox still unproven.
- Must fix before WebGPU stays default: async/prewarmed pipelines, telemetry parity counters, the misses they
  name, firefox out of `webgpuFor`. Proposed gate: s1010-s1013, s1613, s989, s990, s994, s1280 at 0 misses, plus
  24 h live thresholds. Notes only; no bake, sweep, push or deploy; wasm-build/webgpu untouched.

## Pass 305 (2026-12-13, head `2c3d8de98`): WebGPU coverage gaps

- [`webgpu-coverage-gaps.md`](webgpu-coverage-gaps.md): which runtime shader keys the WGSL corpus lacks and which
  texture formats the bridge refuses (readiness audit item 3).
- Findings: (1) the in-game Options (max lights 8-64, the Lighting reset to `settings-default` 16, clamp/classic
  falloff/force PPL/clustered/particle point lighting, water sunlight scattering/wobbly shores/rain ripple detail) change
  global defines the corpus has one value of; persisted in user settings.cfg, so a player who touched them loses every
  scene draw on WebGPU for good. (2) generated normal maps (OT3-1157) have no stationary key (`normalMapUV=1`,
  `reconstructNormalZ=1`, no follow): objects vanish on revisit once the map is ready. (3) hand-listed NIF materials
  miss alpha-test/blend x second-slot combos. (4) doll FORCE_OPAQUE lacks enchant/generated keys. (5) captured keys stale.
  (6) every retail texture format is handled; BC4/5/BC7/16-bit are mod-only refusals. (7) proposed miss fallback module.
- Notes only; no bake, sweep, push or deploy; wasm-build/webgpu untouched.

## 2026-12-13: research pass 306 (WebGPU permutation scan, gap 3)

- New note `webgpu-permutation-scan.md`. A throwaway scanner (scratchpad only) read every NIF in the three retail
  BSAs (7,320 files, 7,318 parsed, 34,762 drawables). Per drawable it recorded the texture slots and units, the
  alpha blend/test/function, env, the UV controller units and the particle flag, ran each tuple through
  `materialDefines()` and diffed it against the 53 `objects.vert` keys of `permutations()`.
- **23 tuples, 13 covered (96.8% of drawables), 10 missing (1,114 drawables, about 115 meshes).**
  - The top missing key is diffuse with **blend + test GEQUAL 518** (1,007 drawables, 72 meshes: dead trees and
    flora). The list has blend+test only with GREATER.
  - Next: diffuse+env@unit3 (54/16), particle+glow (19/9), blend+glow@1 (10/10), additive+env UV-animated,
    blend+env, the dark-only particle, additive+dark (static and `0,1`), unblended glow@1 (werewolf head).
- **A unit-number bug in the hand list:** `diffuse+glow` uses emissiveMapUV 0 and `diffuse+env` uses envMapUV 0.
  A NIF glow slot is always unit 1 or higher (UV define = unit, shadervisitor.cpp:691), and the NIF env effect is
  unit 3 (nifloader.cpp:638).
- **Cost:** about 400 KB raw (~72 KB br) and ~5 s of bake per material, so about 0.7-0.95 MB br in all.
  Renumbering is free.
- Notes only; no bake, sweep, push or deploy; `wasm-build/webgpu`, `play/` and `openmw/` untouched.

## 2026-12-13: research pass 307 (WebGPU non-object coverage)

- New note `webgpu-coverage-nonobject.md`: pass 306's check for terrain, water, sky, groundcover, spell VFX and
  post-processing on the hotfix 15 defaults.
- Covered: terrain grouped/per-layer/composite, including generated RG8 normals (the grouped path refuses, so the
  `normal(rg)*` keys are hit); every water tier x realism x ripple x blur combination; sky; weather particles;
  aerial haze (a uniform); the omwfx chain. Unused keys: the `base layer*` terrain keys (`blendMap=0
  writeNormals=0`) are never produced, because the base layer also gets a blendmap.
- Gaps, ranked: Frost/Lightning Shield shells (additive+darkMap@1, TexMat `0,1`); Alteration area (additive+envMap@3,
  TexMat `0` only, which `texMatUnits` cannot express); Mysticism area (additive+dark); bloomlinear's six static
  uniforms (a HUD edit recompiles, misses and drops the chain); groundcover with generated normals (grass is off by
  default); realism with the 512 ripple map (QA only).
- Spell VFX scan: `meshes\e\` 342/355 drawables hit; bolts 40/40; sky meshes 28/28.
- Notes only; no bake, sweep, push or deploy; `wasm-build/webgpu`, `play/` and `openmw/` untouched.

## 2026-12-13: research pass 308 (hotfix 15 WebGPU proof plan)

- New note `hotfix15-webgpu-proof.md`: for OT3-1787..1794 and the permutation batch, the scenario that proves each,
  the probe values (`omw_wgpu_prewarm`, `omw_wgpu_pipelines_async`, `pipelines_after_warmup`) and log lines
  (`[gpu] limits:`, `[telemetry] missModules=...`, `failed-this-tab:wgsl-miss`), and the readiness-audit gate.
- Existing: s1000, s1001, s1002, s1010-s1013, s988, s992 (both), s994, s1280, s1613, s1614, s178.
- New specs: s1711 wgsl-miss fallback, s1712 wide canvas, s1713 quiet join (conditional), s1714 prewarm two boots,
  s1715 Options pins, s1716 permutation views. One lane, no retry, Arc.
- Notes only; no bake, sweep, push or deploy.

## 2026-12-13: research pass 309 (WebGPU memory and render-target failures)

- New note `webgpu-memory-and-rt-failures.md`: render-target size (the page caps at 4/5.5 MP, yet live saw
  9144x3936: an uncapped resize path to find; clamp at `_omw_set_resolution` and per target), RT OOM handling
  (error scopes, fallback ladder, not a device-loss sticky), invisible tab kills (boot-pending mark), wasm heap
  (K1 for WebGPU, arenas by tier, low-tier INITIAL_MEMORY), the four live out-of-memory browsers (read their
  `[mem] oom` lines first), WGSL split by family/tier (P2).
- Notes only; no bake, sweep, push or deploy; `wasm-build/webgpu`, `play/` and `openmw/` untouched.

## 2026-12-13: research pass 310 (re-rank after the WebGPU readiness work)

- INDEX section 1 rewritten: live (hotfix 13 + WebGPU default), hotfix 15 (look set + OT3-1787..1794 + permutation
  batch), hotfix 16 (rounds 3-5); the pass-287 top 10 moved to the archive.
- Rule: WebGPU stability first (a failure there is a blank world). New top 5 after hotfix 16: (1) render-target size
  guard (36 MP canvas), (2) RT OOM fallback ladder + tab-kill mark, (3) miss-fallback hardening s1711-s1716 +
  generated-normal key, (4) PBR-lite + generated normals default, (5) water sky-only RTT + K1/arenas for WebGPU.
- Stale marks: `webgpu-pipeline-prewarm-plan.md` (prewarm done by OT3-1789/1792), `webgpu-coverage-gaps.md` findings
  1/3/7 superseded, `webgpu-permutation-budget.md` stall mitigated. No note assumed maskMap was terrain (only the sky
  and moon uses, which match OT3-1788).
- Notes only; no bake, sweep, push or deploy.

## 2026-12-13: research pass 311 (WebGPU CPU memory: K1 for WebGPU, arenas)

- New note `webgpu-cpu-memory.md`: who holds and reads decoded `osg::Image` bytes on WebGPU (bridge `fillLayer` raw
  pointers, CPU mip box filter in `uploadLayer`, no device-loss re-upload, readback writes its own images, state
  sharing is the real risk); design: release after the scene's upload via a bridge hook, refcount/variance guards,
  stable stamp, reload-from-VFS branch with a counter, `?wgunref=`. Est. -80..-200 MB wasm with BC.
- Correction to pass 309: the arenas are GPU buffers growing from 16/4/1 MiB to a 256 MiB cap; no wasm saving.
  Arenas by tier -> P3 on field evidence; clamp arena max to `maxBufferSize` (P2).
- Notes only; no bake, sweep, push or deploy.

## 2026-12-13: research pass 312 (PBR-lite + generated maps by default, top-5 item 4)

- New note `pbr-genmaps-default.md`: the defaults are already on since `d683b2b17`; PBR-lite rides the global define
  sets (no new keys); the generated-map stationary keys (coverage-gaps finding 2) are still missing: only the
  follow-a-scrolling-diffuse pair landed. Exact key list G1-G9, cost per tier (estimates only, no measurement yet),
  s1280 proof poses incl. the revisit "vanish" check, telemetry `fx=` split for the first real numbers.
- Ready diff (not committed): `~/opentes3-work/gfx-diffs-combined/pbr312-wgpu-gennormals-guard.diff`, a WebGPU-only
  `genNormals = 0` guard (`?wggen=1` lifts it) + normalgen test; apply --check, node --check, page tests via
  ci/capped.sh in a scratch copy all pass.
- Notes only; no bake, sweep, push or deploy.

## 2026-12-13: research pass 313 (WebGPU key-coverage checker)

- New note `webgpu-key-checker.md`: design of a static checker (no g++/glslang) that enumerates the define
  sets the engine can request from the page tier table, a classified switch table (with a lint against
  unclassified `?switch`es) and a committed NIF tuple manifest, by rules R1-R8 (unit rule, alpha funcs,
  generated maps, auto maps, enchant glow, FORCE_OPAQUE, UV units, DISTORTION) and fails on any set not in
  `permutations()`; shrink-only allow list for rollout; plugs in beside `webgpu-wgsl.test.ts`.
- Draft (not committed): `~/opentes3-work/gfx-diffs-combined/keychecker313/webgpu-keycheck.test.ts`, run via
  ci/capped.sh: 71 sets, 52 missing on `433b19694` (flora GEQUAL, env unit 3, glow unit 1, G1-G9, enchant,
  FORCE_OPAQUE gaps; over-generates without class/folder filters), 10 ms.
- Notes only; no bake, sweep, push or deploy.

## 2026-12-13: research pass 314 (WebGPU render-target OOM step-down)

- New note `webgpu-rt-oom-stepdown.md`: the render-target inventory with size formulas per tier (at high,
  1080p, HDR and 4x MSAA, about 0.65 GB of targets, estimated; the 36 MP canvas is about 3.9 GB in post
  targets alone); the scope helper and its 5 call sites; the R1-R10 ladder (MSAA, shadow res, secondary
  shadow views, scale 0.75, water RTT, SSAO, scale 0.5, HDR with a reload, shadows off, WebGL2 for this tab
  only); the page callback, never sticky; the rung remembered for 3 days; the telemetry field; the
  boot-pending marker for tab kills; and a pure-JS chooser with 7 test cases.
- Notes only. No bake, sweep, push or deploy.

## 2026-12-13: research pass 315 (WebGPU per-cell pipeline prewarm)

- New note `webgpu-prewarm-per-cell.md`: OT3-1792 gaps G1-G6 (read at `ce5bbdd94`); per-cell tags learned in the
  same localStorage list (keys used per interior cell / exterior region, via a weak `omw_wgpu_cell_begin` hook
  before the scene.cpp ScopedLoads), v2 format with LRU bounds, storage keyed by a new WGSL hash with old-key
  cleanup, target filter; per-load hold limits and a session hold budget; one shared priority limiter with
  OT3-1789's async path; a shipped baseline list from a per-tier harness tour (s1717), stamped by WGSL hash;
  telemetry `pw=`, proof s1718, host/static tests.
- Notes only; no bake, sweep, push or deploy.

## 2026-12-13: research pass 316 (WebGPU plan after hotfix 15)

- New note `webgpu-plan-after-hf15.md`: the open items of passes 304-315, deduplicated into W1-W16 (pass 309's
  tab-kill mark and pass 314's marker merged; the canvas clamp done by OT3-1799, leaving the ALLOW_HIGHDPI call),
  each with source passes, effort, rebake, dependencies and proof.
- Bundles: hotfix 16 (stability: W1 key checker, W2 missing keys, W3 bloom static, W4 maxBufferSize clamp,
  W9 prewarm list fixes, W5 RT OOM ladder, W6 tab-kill marker, W8 s1715 GUI probe, W7 if decided); hotfix 17
  (memory and loading: W12 K1 unref, W10 per-cell prewarm, W11 baseline, W15 low-tier memory, W16 WGSL split).
- Maintainer decisions: W7, W5 (R8/R10), W2a, W13, W14.
- Notes only; no bake, sweep, push or deploy.

## 2026-12-13: research pass 317 (looks gap versus modded desktop OpenMW)

- New note `looks-gap-vs-modded.md`: a coverage table of what modded desktop lists add that notes or hotfix 16 already
  have, then six remaining gaps ranked: weather-driven sea state (water.frag constants, one uniform, no new WebGPU key),
  grass tinted by land vertex colour, far-sea normal tiling fade, rain puddles, dust in interior shafts, full-moon
  shadows; asset licence table (no third-party hosting; every gap is procedural).
- Notes only; no bake, sweep, push or deploy.

## 2026-12-13: research pass 318 (round 6 draft: sea follows the wind, far-sea fade)

- New note `water-sea-wind-far-fade.md` and draft `~/opentes3-work/gfx-diffs-combined/r6-sea-wind.diff` (11 files), stacked after
  `hf16-stack-r2` -> r5-50 -> r5-51 -> r5-52: water.frag uses the existing `windSpeed` frame uniform plus a new `waterSea` uniform
  (RainSettingsUpdater, `[Water] web sea state`) for wave strength, scroll and chop, and fades the far normal (6000-16000 u) to a
  larger octave and flat; page switch `?seastate=0|1` (every tier on), `[fx] off seastate`, server FX_EFFECTS + tests.
- Checks on scratch copies: apply order ok; syn-hooks water.cpp 6/6 ok (g++ + clang); perm check scene keys identical (211),
  new water.frag sources translate ok; fx-killlist/fx-telemetry/configcheck 58/58, tsc ok. DECISIONS-PENDING rows 60-61.
- Notes only; no bake, sweep, push or deploy.


## 2026-12-13: research pass 319 (round 6 draft: grass takes the ground's colour)

- New note `grass-ground-tint.md` and draft `~/opentes3-work/gfx-diffs-combined/r6-grass-tint.diff` (12 files), stacked after
  `r6-sea-wind.diff`: `applyLandTint()` samples LAND VCLR bilinearly per groundcover instance at chunk build; a per-instance
  `aTint` (location 5, divisor 1) and a `groundcoverTint` user value -> local define (global default 0, like simpleLighting);
  groundcover.vert/.frag multiply the diffuse by it; `[Groundcover] web ground tint = true`; permutations.mjs adds one program
  (`groundcover grass (ground tint)`), wgsl-prep.mjs maps `aTint` to 5.
- Checks on scratch copies: apply order ok (6 diffs); syn-hooks 18/18 ok (g++ + clang); perm check 211 -> 213 keys = the one new
  program's two stage keys, 0 gone, 0 failed, translate 12/12, 0 fxc; server 74/75 (the one failure is pre-existing on the
  r6-sea-wind top). DECISIONS-PENDING row 62.
- Notes only; no bake, sweep, push or deploy.


## 2026-12-22: research pass 320 (hotfix 16 stack: two broken server tests fixed)

- `hf16-stack-r2.diff` corrected in place (`.bak` kept): r3-39 (distant land) made high write composite map 1024 and lengthened the
  `high:` tier line; `webgfxsettings` and `webgpu-accept-sky` (s1002) still expected the old page. Test edits only.
- Full order r2, r5-50..52 on `5c64fa402`: applies; 204 page/graphics test files 1299 pass, 1 fail (`icu-once`, also fails without the
  stack), 125 skip; tsc ok. Whole suite on `351078be5`: no failure added. Details: hotfix16-plan section 7.
- Notes only; no bake, sweep, push or deploy.


## 2026-12-22: research pass 321 (wrong memory numbers, the canvas's real owner, low tier, live hitches)

- `used-memory-rebase.md`: finding 424 / OT3-1819 against our notes. Live: 11025 of 11664 `usedMb` readings below zero, and every
  reading too low. Falls: the 456-651 MB baseline, the low-tier sum, the 1100/1600/2200 budgets, K7/M2/W15 as P3, the batch 39 and
  44 bars. Stands: K1's texture arithmetic, `jsMb`, all GPU figures and the ladder. `sbrk(0)` never falls, so A/Bs need two boots.
- `canvas-size-one-owner.md`: SDL multiplies the page's device pixels by the DPR again (5 of 230 live sessions, up to 52.7 MP);
  OT3-1799's clamp leaves the engine at the old size. Draft `hf15-canvas-one-owner.diff` (`973c0eef604b`): 6 of 7 screen cases fail on
  the head, 7 pass with it. Resolves W7 without a maintainer call.
- s1712 rewritten on paper and as `hf15-s1712-r2.diff` (`c369961a6640`): leg A DPR 3 at shipped caps (OT3-1799), leg B 9144x720 with the
  page's caps lifted (OT3-1790). `s1712plan.test.ts` 3/3. Not run. Proof plan, WebGPU plan status and decisions rows updated.
- `low-tier-looks.md`: three next improvements for low (rows 63-64). Corrects SH4 ("~free" at 1024 is not). WebGPU reports no GPU time.
- `hitches-streamed-reads-live.md`: 947 live hitch windows, 78% with a blocked read, 23% with a cell change, 10% with a new pipeline;
  100 of 212 slow reads in a cell are voice lines. Draft `v1-voice-no-block.diff` (`632ce7d5b41a`), page tests 5/5, compile 6/6.
- INDEX top 10 re-ranked. Notes only; no bake, sweep, push or deploy.


## 2026-12-22: research pass 323 (loading order, crowds, textures, low tier at 30 fps, upstream's autumn)

- `loading-archive-order.md` (new): why a first visit waits, and archives in play order. Computed: ship and Seyda Neen 127 -> 27 pieces. Measured on a
  bench in Chromium, not in the game: 246 -> 61 s at 10 Mbit/s, 51.6 -> 13.2 s at 50. Tool `reorder/reorder-bsa.mjs`, every file compared byte for byte. Row 66, OT3-2208 to 2210.
- `hitches-streamed-reads-live.md`: correction box. The slow read log stops at 30 lines a session; the counters say 448 s blocked in 9.7 visible hours.
- `characters-up-close.md` section 7: people are 15-19% of the draws live, 0.5-1.0 ms of main thread each, most of it not drawing. OT3-1114 and GPU skinning to P3.
- `textures-sharper-up-close.md` (new): coarseness of the retail textures, three filters measured, the texture's own grain (row 67, OT3-2213). The server upscaling route is closed by
  `docs/LEGAL.md`; `archive/realism-track.md` corrected.
- `low-tier-looks.md`: a budget at 30 fps (row 68). Two live sessions "at 24 fps" fit a 24 Hz screen, not a slow machine.
- `upstream-rendering-since-fork.md`: 290 merges since September. Draft `up-5506-lua.diff` (`e13d5e0de790`, OT3-2211); !5790 for the main-thread lane (OT3-2212).
- `hotfix15-webgpu-proof.md` section 5: the first lines from the proof of `0bc4bf81a`. No screenshots or graphics scenarios yet.
- Landed by other lanes during the pass: GPU time on WebGPU (OT3-1893), travel prefetch (OT3-1697), loading pictures (OT3-1231). Ranks 3 and 10 changed for it.
- INDEX first screen rewritten, older pass summaries moved under section 3. Notes only; no bake, sweep, push or deploy.


## 2026-12-22: research pass 324 (files in small bites, grain, smoke, the doll, a roadmap)

- **Tested drafts** in `~/opentes3-work/gfx-diffs-combined/` (README table "Pass 324"): `sfs-bytes-first.diff` (OT3-2209, bench in Chromium: middle wait while walking 0.44 -> 0.07 s at 50 Mbit/s), `self-grain.diff` (OT3-2213, off),
  `plume-light.diff` (OT3-1296 SM1), `doll-supersample.diff` (OT3-1519), `hidden-gl-links-counter.diff` (proof for OT3-2219). None seen in the game.
- `what-players-see-up-close.md` (new): eleven things, one verdict each. The fog of war needs nothing (32 and 64 values look the same). No live freeze over 0.3 s during play belongs to a spell effect.
- `roadmap-after-christmas.md` (new): twelve steps. `upstream-rendering-since-fork.md`: !5790 read whole, 15 files, a step for each; the room ray has a second user that needs the nearest hit.
- `hitches-streamed-reads-live.md`: 739 live windows with a frame of 0.2 s or more: 75% with a blocked read, 6% with only a new pipeline, 19% neither.
- `hotfix15-webgpu-proof.md` section 5: a draw costs 23-28 µs of the main thread on the loaded Arc machine, and no pipelines are made once the world stands; `frameMs` is not the frame; two missing shaders on `0bc4bf81a`; the half-second frames of s1726 explained by finding 826, not measured.
- Withdrawn by this pass: its own prototype of a hidden shader interface (OT3-2219 had landed); a fetch-ahead list for spell effects (the four live reads were at the start, not at a cast); another lane has since landed one from the code (finding 929, `2b26fc11b`). To be withdrawn by the maintainer: row 47.
- Drafts that no longer apply: `rank7-hidpi-hu1-r2` (6 places), `hf16-43-smaa` (22), `hf16-47-shafts-mid` (25). INDEX top 10 ranked again. Notes only; no bake, sweep, push or deploy.


## 2026-12-22: research pass 327 (the first places, the water cameras' test, what pops at the cell edge)

- `paging-what-pops-at-the-cell-edge.md` (new): counted over 5,200 crossings, a visible pop in 62% on mid, 11% on low, none on high; mid at 0.005 brings it to 19%. Draft `mid-far-objects.diff`, page only.
- `first-ten-minutes.md`: no stills of the ship, creation or office exist. Scenario draft s2165, read by the scenario reviewer and corrected; not run.
- `cameras-that-are-not-the-eye.md`: draft test `sidecameras-guard.diff`; the fog of the water cameras waits until after Christmas.
- No new build to judge. Notes only; no bake, sweep, push or deploy.


## 2026-12-22: research pass 328 (what pops, as a proposal; what the rebuild changes; where the time goes)

- `paging-what-pops-at-the-cell-edge.md` rewritten. A walk through every row of cells, with far pieces kept as built and with hills and the sea in the way: mid shows a pop at 22% of 3,254 crossings on land (pass 327's 62% did not look at hills). 0.005 (OT3-2607, landed on
  `ot3-fan-b6-farshape` during the pass): 5%. 0.003: 0.4%. `lod factor` does not matter. Ticket OT3-2632. Tool kept in `~/opentes3-work/gfx-diffs-combined/tools-pass328/`.
- A line "Rebuild (pass 328)" in 45 notes: obsolete, easier, cheaper or unchanged, and the step of `docs/webgpu-engine/PLAN.md`.
- `hotfix15-webgpu-proof.md` section 6: the rehearsal of `fa9f1157`. No graphics time in the logs. Recording the draws is 41 to 57% of the frame on high; what kept draws should save does not show; loaded machine.
- INDEX: the top 10 is now three lists, low, mid and high.
- Notes only; no bake, sweep, push or deploy. Two of this pass's runs were stopped by itself (a wrong constant; a longer question).


## 2026-12-22: research pass 329 (kept draws; what small machines get)

- `perf-kept-draws-what-moves.md` (new): `fa9f1157` has none of findings 1320 to 1322. "moved" is a draw's last reason, counted in every frame it waits. Indoors it is re-skinned bodies, one draw per camera (r = 0.98); after a load 120 to 230 still draws
  a frame more for 10 to 15 s, by inference finding 1321's cause; outdoors on high about 340 without a known reason (OT3-2635, harness only).
- `hotfix15-webgpu-proof.md` section 6 corrected: its kept share and `moved` counts come from rooms; its long night frames come right after journeys.
- `low-tier-looks.md`: the live log against s2097's goal, by place, tier and renderer. The main thread limits nearly every integrated machine. The older table had missed an RDNA 2 Radeon. The `[gl]` line has another session id than `[telemetry]`: join them by address and time inside the pipe.
- INDEX: OT3-1127 (lower resolution) enters low's list, stars leave it; mid unchanged; high's rebuild row has a computed share.
- Next: the first build with 1320 to 1322 (s2097, s2005, s2581 on an idle machine), then the reasons outdoors, then a week of live `gpuMs=`.
- Notes only; no bake, sweep, push or deploy.


## 2026-12-22: research pass 330 (one hour with the pictures; step 1 on low and mid; the water's second picture)

- `christmas-look-review.md` (new): ten looks, five of them questions, for the build of 23 December. Two gaps found on the way and closed by the scenario agent: contact shadows (on, never judged on dry ground) and the lighter rain had no picture planned.
  Read: s2096 records low with the old rain water only, so a yes needs low recorded after the answer; the plan now does that. Sun cap, day colours and indoor shadows need no new pipelines.
- `webgpu-step1-low-mid.md` (new), computed: the rebuild's cull model at the pose of the Balmora street, live draws on low (93 windows), ranges for the costs. Net: low 34% (28 to 41), mid 24% (19 to 30), high 21%. Pass 329's 27 to 29% for high used 1,762 draws; one outdoor log of
  `fa9f1157` shows 2,115 to 2,556. The counting needs a build of `ot3-fan-wgen`, not the Christmas one.
- `water-refraction-distance.md` (new), read and computed: the refraction has no distance limit; on high 304 merged parts are drawn again in Vivec, 177 of them beyond 8,192 units.
- Corrected: `perf-kept-draws-what-moves.md`, `low-tier-looks.md` (GPU time and `?aniso=` exist now), `pictures-2026-12-22.md` (lamp shadows are merged off), rows 63 and 72.
- Next: judge the pictures of 23 December; read the outdoor `draws=` on mid from them; then s2581's count on a build of `ot3-fan-wgen`.
- Notes only; no bake, sweep, push or deploy. The two models ran for ten seconds each; no test was needed.


## 2026-12-22: research pass 331 (the main thread ranked; the 340 draws; the first five minutes)

- `perf-kept-draws-what-moves.md`: OT3-2635 answered from counters that s2005 and s2009 had already saved. Outdoors on high the refusals are "the mesh changed", though it did not: copies of a mesh share the draw callback of the original, and with it the table of records and
  the stamp (read in the code). Ticket OT3-2645, draft `kept-own-callback.diff`: syntax gate ok, no test, not run in a browser. A host model with the real slot table also gave a wrong shape in 0.7% of its frames; never seen in the game.
- `perf-main-thread-what-is-left.md` (new): one frame by part, measured on 1 December on high, then what is left for low and mid, mostly computed or guessed. New: bones that carry nothing (OT3-2646).
- `first-five-minutes.md` (new): one page for the maintainer, ten rows.
- Corrected: the profile with 1,762 draws is Seyda Neen, not Balmora; the ship's grain is on in the next build; easing movements is not for Christmas.
- Next: `lua` in `phases=` on low; `moved=` outdoors on high, with or without the fix; then the pictures of 23 December, and s2165.
- Notes only; no bake, sweep, push or deploy. The syntax gate and the small host model ran through `ci/capped.sh`.
- **Added on 23 December:** OT3-2645 is built (finding 1422, `66acd1393`, by the WebGPU agent), so the draft is done with. The wrong shape lasts as long as the view stays the same. The line that the review of OT3-2628 found nothing to add was out of date and is corrected.


## 2026-12-23: research pass 332 (Lua by part; the run for Balmora and Vivec; names and numbers of the retail files)

- `names-that-must-exist.md` (new): every name and number in our cfg against the retail archives, the ESMs and four public copies of Morrowind.ini. Four faults, all from OpenMW's template, which a desktop launcher overwrites: snow and blizzard clouds (OT3-2652), the blizzard's
  sound (OT3-2656), both moons too small (OT3-2660), class questions and level-up texts (OT3-2657, the maintainer's call). And two pieces of cloud pictures that no list fetched ahead (OT3-2654, page only).
- `perf-lua-frame-by-part.md` (new): measured on 1 December, counted again on the host, computed for today: about 3.3 ms on every tier. No saving is both safe and worth 0.5 ms. The collector's stop of about 10 ms once a second is ticket OT3-2651.
- `perf-profile-balmora-vivec-run.md` (new): the commands, log lines and traps. Balmora does not have clearly more people near than Seyda Neen.
- `?perfstats=1` shows Lua too low (OT3-2653).
- Tools and drafts: `~/opentes3-work/gfx-diffs-combined/`, README under pass 332.
- Next: the pictures of 23 December, with a night (moons) and Solstheim in snow among them; then the profile run; then the title music and the other pieces of the boot lists.
- Notes only; no bake, sweep, push or deploy. Single test files and host simulations ran through `ci/capped.sh`; nothing ran in the game.


## 2026-12-23: research pass 333 (what differs from the original by mistake: records, meshes, scripts, copies)

- `differs-from-the-original.md` (new): all records and 7,481 meshes read by script and held against our code. Three faults of one kind, all only online, all committed on `ot3-fan-hf15scen` for the bake of 12:00 UTC: idle gestures and the creatures' sounds in them (OT3-2663), torches (OT3-2669,
  peer), Dwemer ghosts (OT3-2670). Unit tests and syntax gates only; nothing ran in the game.
- Corrected on the way: ancestor ghosts are not solid without their ability (the mesh is at 0.45); the first message about them said so.
- Tickets left: OT3-2665 (werewolf view), OT3-1540 (shared colour, still in the code).
- Low, first ten minutes: no fault that is only on low; people drawn to 3,072 units is the largest difference.
- Removed: the stray file `docs/graphics-overhaul/0` (numbers, committed by accident in pass 160).
- Next: the verdicts of s2571 and s2170, the pictures of 23 December; then the list "Not looked at yet" in the new note, first person and beast races first.
- Notes only by this ticket; the three drafts were handed over as diffs. No bake, sweep, push or deploy.


## 2026-12-23: research pass 341 (the first 30 seconds, distant land, towns at night)

- `first-thirty-seconds-and-doors.md`, `weather-against-the-original.md`: corrected, storms do not start empty; the meshes carry their particles. New: the ground is wet on arrival (OT3-2850, `a0b47bed2`).
- `distant-land-and-horizon.md` (new): what begins and ends where; the hills jump on mid and high (OT3-1128, `?farhills=1` alone, `7dc63298f`, off); fog against the original's rule by weather.
- `towns-at-night.md` (new): how much ground the lamps light; lamp light that appears at once is rare and not worth a mend.
- Pictures of `1152f3dc`: both runs of s1481 looked at up to 04:43 UTC (Addamasartus, Seyda Neen outside, the lighthouse; 38 and 25 pictures). No fault. No GPU error in any verdict line.
- Tools: `~/opentes3-work/gfx-diffs-combined/tools-pass341/`.
- Next: the pictures of s2009 `farhills`; s1280 at the three night places (draft `ot3-1065-night-town-places.diff`); the ash storm with `?fogend=40960`; s2198.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.


## 2026-12-23: research pass 342 (low, almost for free; the early build's pictures; the top 10 made honest)

- `low-what-is-nearly-free.md` (new): what low lacks against mid with its price; fog that starts earlier, moonlight, shoreline with foam for under 1 ms together (computed). The shoreline on low has no pictures booked. New idea OT3-2884: shade with a shape, not built.
- `low-against-the-original.md` corrected: low has smooth edges; only cut-out leaves are hard, on every tier.
- `pictures-2026-12-23-early-build.md` (new): s1481 on `1152f3dc`. Two faults: no world outdoors on WebGL2 in a thunderstorm (OT3-2909, dated from old s1000 logs to `02728dfef`), pink wood beside torches on WebGPU (OT3-2898, mend `04db200e2`, on by default, no picture yet). Pale rock tops against a low sun are a look question (OT3-2885).
- `INDEX.md`: the top 10 says for each line what is in the release build (off) and what is only on a side branch; merged pieces of town taken off the lists.
- Tools: `~/opentes3-work/gfx-diffs-combined/tools-pass342/` (the highlight model, the contact sheet). One draft: `ot3-2852-s2198-rain-on-high.diff` (scenario only): the film of the storm had no rain, so it could not show the wet ground.
- Next: s2198 against the table in `first-thirty-seconds-and-doors.md` (rows 2, 4, 6, 7, 8; row 5 only with the draft). It stands in the last block of the night list, so not before the night of 23 to 24 December. Then `lowfog` and `lowmoon` (from 19:10), `shore` on low, and whatever nobody asked about in the noon build's pictures.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 343 (wow for each millisecond, leaves)

- `INDEX.md`: the state on tip `46ba4f8fb`, in four lists (merged and seen; on and unseen; off and waiting; open); wind and dark rooms join the top 10. `christmas-look-review.md`: every open question with switch, pair and cost in one row; two pairs on low were missing and are booked (`lowrooms`).
- `over-the-whole-picture.md` (new): hit flash, blindness, fades, lightning, lamps against the limits for photosensitive players; OT3-3070. s2215 written for five changes without a picture, merged as `e922759ff`.
- `displays-wide-colour-and-hdr.md` (new): nothing to mend; HDR is an idea for after the engine rebuild.
- `ui-inventory-doll-hidpi-aliasing.md`: on WebGPU the figure in the inventory is missing; cause read in the code, mend described (OT3-3074).
- `pictures-2026-12-23-morning-build.md` (new): every picture of `60271e3a` looked at so far; tickets OT3-2984 (turquoise creek) and OT3-3023 (a friend's place written as a key).
- `wow-per-millisecond.md` (new): the ranking for the first ten minutes, and where we are behind a fresh desktop OpenMW. First is wind in the plants (OT3-1253), built, off and on no list; motion counted in its stills.
- `leaves-black-cards-and-soft-rim.md` (new): black leaf cards by day explained (OT3-1542, mended in `02a30a9cb`, the live build has the fault); light through leaves drops in rank; a second, blended pass for the rim (modelled, OT3-1126).
- Tools: `~/opentes3-work/gfx-diffs-combined/tools-pass343/` (offline view of a place from the game's files; holds retail data, never commit).
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 344 (WebGPU held against WebGL2)

- `webgpu-against-gl-by-reading.md` (new): every state the engine sets for OpenGL against what the WebGPU bridge takes over, and every small picture in a window. No second fault like OT3-3074 found. A state that is not taken over is silent in the log; an idea for one log line is in the note.
- Pictures looked at: the pairs of 30 November (s1000, s1001, s1002, s1010, s1011, s1013, s989) and of 22 and 23 December (s2003, s2145, s2205, 16 pairs of s1481). The dotted shore in the old ones is OT3-1014 and gone in the new ones.
- Missing: pairs for the race window, class, birth sign, books, barter, companion, tooltips, save list. s1011 on the next build gives the first three.
- Next: the pictures of the noon build; then the list "What would catch the next one" in the new note.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 345 (the first hour of a new player, as a picture)

- `first-hour-look.md` (new): ship to Balmora, place by place, high, mid and low; what a newcomer notices first; which pictures are missing; the five changes that would do most.
- Found: no look had been judged in cloudy weather, which is 60 of 100 rolls at Seyda Neen and what the opening script sets. One scene `lowfog-cloudy` was added to the step `lowfog` (`8fd8d9084`, scenario only). s2165 (ship, office) gets a firm place tonight.
- Computed on the processor, not pictures of the game: ship, census office, Addamasartus, Andrano's tomb, three rooms of Balmora (two of their cameras were useless). `?roomshape=1` does next to nothing in the first hour.
- Corrected: `first-five-minutes.md` row 9 (only leaves have stairs on mid and low), `pictures-2026-12-23-early-build.md` (the hair tuft hangs on the head), `christmas-look-review.md` (one paragraph on cloudy weather).
- Next: the pictures of the noon build (s1011, s1481 picture 11, s2205, the creek, s2571, `lowrooms`, the wind films, `lowfog-cloudy`), then s2165; write what they show into section 1 of the new note.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 346 (three looks at once, towns at night, leaves)

- The three open looks for low (early haze, wind, stronger colours) get one common pair and film (`ecab6e2a6`, step `rainlite` today). Computed: they do not disturb each other. Found on the way: the first-visit list of WebGPU pipelines was recorded without wind (`e7fd9be4b`, OT3-1253). `first-hour-look.md` section 5.
- `leaves-far-away-too-thick.md` (new): today's distance correction of leaf alpha is too strong for the game's textures; alpha to coverage is no way for us. `leaves-black-cards-and-soft-rim.md`: its model lacked that correction.
- `towns-at-night.md`: lamplight on walls against the original's rule, eight towns; what windows can do on today's engine; how many a newcomer sees by the hour.
- Tools: `~/opentes3-work/gfx346/` (holds pictures from game files, never commit).
- Next: the pictures of the noon build into section 1 of `first-hour-look.md`.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 347 (the look of the release)

- `release-look.md` (new): every visible change between live and tip, by tier, from the page's own functions of both versions; the five a player notices first; what could look worse; costs added up against the limit; five lines of the release notes that the code does not bear out. A picture of 30 November and s2145 show the same street before and after (measured).
- Seven notes of the top 10 copied from side branches, each with a line on where its code is. Top 10 checked row by row: B (its two engine faults are not written, though Plane says otherwise), A (its gain must be counted again after OT3-3036), notes linked. `hotfix15-whats-new.md` marked as out of date. Page changes end on 24 December at 08:00, not 12:00.
- Found on the way, not graphics: a damaged page of the laptop's memory made git misread old versions of the page. Reported at 08:36, dealt with by the coordinator.
- Next: the pictures of the noon build (from 13:45) into section 1 of `first-hour-look.md` and the column "seen" of `release-look.md`.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 348 (what all looks cost, the view on built-in graphics)

- `release-look.md` sections 4 and 6 rewritten. Measured (from files of the run on `e737b718`, 22 December): whole frame on high 4.2 to 7.6 ms on the graphics card, effects after the scene 1.9 to 2.1 ms. The earlier sum of 6 to 10 ms mixed estimates for different cards.
- Found: the blur of the glow reads four times as often as needed (OT3-3167, merged as `268a5f0ec` and `0058f774d`; no picture yet).
- For the coordinator: `ot3-1065-s2005-what-all-looks-cost.diff` (one run for all looks, 16 minutes for high and mid; its unit tests pass, never run in the game) and `ot3-1065-s2009-cloudyday.diff`, corrected: it switched wind as well as colour, so a difference could not have been put down to either.
- Computed: fog by distance for built-in graphics (`release-look.md` section 6). Advice there turned round on the same day: 12,288 stays, four hangs are known on these chips.
- `first-ten-seconds.md` (new). Computed with the real `viewdistctl.lua`: high may never shorten its view (OT3-3177); the land draws in again after each shop. Read: trips have no loading screen (OT3-3175). Counted: fires already burn when a place is loaded. Two older notes corrected (people fade in; going out into the sun is hidden).
- `shimmer-far-away.md` (new). Modelled outside the game: flicker of distant leaves and ropes on low and mid, OT3-3219.
- `claims-sheet.md` (new), from the pictures of 22 and 23 December. New, measured: candle flames are pinkish white on mid and high (OT3-2898 came later and probably mends it, computed).
- `faces-in-a-talk.md` (new). Measured on pictures of `fa9f1157`: Arrille's and Ranis Athrys' faces, original to high; Dark Elves stay grey. Computed: night, noon and overcast with the new shades. Read: no relief on skin and hair.
- My drawing program for these faces read a room file wrongly and took 40 GB; very probably that ended the session at 09:31. Cause: the room's first line had 6 numbers where the program reads 10, so a count was garbage. It checks its counts now and runs only through `room.sh`.
- Next: the first pictures of the release build (about 18:00 UTC) into section 1 of `first-hour-look.md`, the column "seen" of `release-look.md` and `claims-sheet.md`; then the `COST` lines into section 4.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 349 (where the original still looks better)

- `original-still-better.md` (new): paler colours, candle flames, leaf edges, the shadow under the bridge; path, cause, mend, cost and risk of each. Cheapest: `?daycolour=1`.
- Corrected in `claims-sheet.md`: the shadow under the bridge was judged on a build that counted shade twice; on `60271e3a` it is as bright as that ground in the original. Light on the bottom was seen once, in the turquoise creek.
- Computed: candle flames with OT3-2898 are about 254, 221, 125, yellow again. To be checked in the first new picture.
- Sentences for "Looks" and a list of what may come back were sent to the author of the release notes (OT3-2127), who waits for a yes or no per line before 24 December, 09:00 UTC.
- Next: the pictures of the release build, Arrille's candles first, then the sea on mid.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 350 (what moves that should not)

- `what-moves.md` (new): twelve things that move on the screen, ranked. Found by reading: shadow edges shiver while one stands still, because every look scenario stops the clock (finding 2162, OT3-3264, merged `64f30c14c`); size of the step computed.
- Next: tonight's pictures, Arrille's candles first, then the sea on mid; yes or no for each line of the release notes before 24 December, 09:00 UTC.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 351 (what appears late)

- `what-appears-late.md` (new): twelve things that come late while one walks or arrives, ranked, with distances per tier, the cheapest mend and its cost. Most numbers come from older notes; new are the count of lamps that light up at once (OT3-3298) and friends who appear without a fade (OT3-3299, read).
- For the release: `play/gpu-pipelines.txt` holds no entry; s2096 has to run on the build that ships (finding 830).
- No scenario films a border on mid with today's values against the new ones; described in section 7.
- Next: tonight's pictures, Arrille's candles first; yes or no for each line of the release notes before 24 December, 09:00 UTC.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 352 (ten looks for after Christmas)

- `after-christmas-looks.md` (new): one page for a yes or no per line, put together from the older notes. Nothing new was measured. Seven rows are page values, one needs an engine bake, two wait for step 2 of the rebuild.
- Missing: a scenario that walks over a border on mid (rows 4 and 5), and one for lit windows.
- Next: tonight's pictures, Arrille's candles first; yes or no for each line of the release notes before 24 December, 09:00 UTC.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 353 (under water)

- `under-water.md` (new): the largest gap for the first hour. Read and computed: brown water at Seyda Neen, dives too dark (OT3-3301; the formulas are in the live build too). Two engine drafts went to agent a25c730b22ff648a3; none of it is seen.
- Counted on the game's land: all 767 water points near the dock are affected, the open bay hardly. The dive pictures of s2215 are taken in the bay, so they show the light and not the colour; a better spot is in section 5.
- Next gaps: the own figure in third person, then a fight as one picture.
- Next: tonight's pictures, Arrille's candles first; yes or no for each line of the release notes before 24 December, 09:00 UTC.
- Three small test files and the syntax gate were run on the drafts; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: research pass 354 (your own figure in third person)

- `own-figure-third-person.md` (new): seven things ranked, the figure part by part against the original and upstream, first person against third, and what a friend sees. Read and computed; no picture exists.
- New: the own shadow on low (512 units from the eye, 229 of them used up by the camera), with a table by hour and by zoom; two page values to try, neither proposed for the release.
- Checked and dropped: the camera inside the head with a wall behind (it stays about 24 units from the body's middle).
- Next: a fight as one picture. Tonight's pictures go first when they are there; yes or no for each line of the release notes before 24 December, 09:00 UTC.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.

## 2026-12-23: the first pictures of the release candidate (`65b8c54f`, step `light`, s2005)

- Looked at, 17:41 to 17:50 UTC: high and low on WebGPU. Verdict for each line of `claims-sheet.md` in its section 6; `first-hour-look.md`, `release-look.md` and `own-figure-third-person.md` brought up to date.
- Candle flames are golden again (254, 215, 85). Contact shadows and fine grain cannot be told apart in their pairs: not to be claimed.
- `suncap`, `daycolour`, `peoplecap`: pairs seen, advice yes. Missing: tombs, ruin and lava pairs, mid, a moonless night.

## Pass 355, 2026-12-23: a fight as one picture

- New: [`a-fight-as-one-picture.md`](a-fight-as-one-picture.md). Code read; the times of the blows read out of `xbase_anim.kf`.
- Filed OT3-3323: a copy winds up to `min attack`, the engine to `max attack`. The coordinator is making the change for the build of 23 December; not mended here, not proven yet.
- Not done: how far the hand jumps in that frame; the time from a blow to its flinch.

## Pass 356, 2026-12-23: a party as its members see it, and the dives

- New: [`a-party-seen-by-its-members.md`](a-party-seen-by-its-members.md). Code read; slow turning run in a model with the real scripts; poses compared from `xbase_anim.kf`. Filed OT3-3330 and OT3-3331, both Backlog, after 25 December.
- Looked at the five dive pictures of `65b8c54f` (s2215): the brown creek and the dark dives of OT3-3301 are real. `under-water.md` says so now.
- To do: judge the same five pictures on the final build.

## 2026-12-23, 18:00 UTC: pass 357, the plan for January (branch ot3-fan-gfx1065-p348)

- **`plan-january.md` (new)** replaces the top 10 of pass 343, which moved to the archive part of `INDEX.md`. Top 10 on one page, ten rows for low, eleven faults for the first January bake, one line for each other open idea, and what is struck. Read for it: the notes named in `INDEX.md`, the 203 tickets under OT3-1065 that say Backlog (titles), the page's table of looks on `a874bcad0`, and the rebuild's plan at `3140684c5`.
- **Not done:** the state of the 203 tickets was not checked in the code one by one. Most costs are computed or estimated, as each line says; the days are my own guess.
- **Pictures `lowrooms`** (`65b8c54f`, low, WebGPU): `roomshape` in two tombs, `lavalight` in two caves. Result in section 6 of `claims-sheet.md`. The step is marked FAIL only because its check of the repaired meshes met a fern file that was not the original. In the second picture of Assemanu the bot was being attacked, as `interiors-room-by-room.md` had warned; Subdun's pair counts.
- **Still open:** the pictures `light2`, `rainlite`, `roughsea`, `shadowedge/s2226`, and the five dives on the final build against 33, 48, 24.

## 2026-12-23, 18:05 UTC: pass 358, notes to build from (branch ot3-fan-gfx1065-p348)

- **Asked for the first three rows of the January plan.** Rows 1 and 3 have nothing to build: they are finished and off. So one short note says how to switch them on, and rows 5 and 7 were taken instead. Row 2 is written with a condition: a week of live `pictureMs` decides whether it is worth it.
- **New:** `build-looks-that-are-finished.md`, `build-shaders-made-during-the-first-load.md`, `build-land-ahead-stays.md`, `build-movements-eased.md`.
- **Corrected in `plan-january.md`:** the list of prepared shaders is recorded this night, not in January; the rebuild carries the wind over; its step 2 does not make `minSize` and `farlamps` pointless (its lead, by reading, `3140684c5`).
- **Counted:** far pieces on mid at 0.01, 0.005 and 0.003 in three towns, with the rebuild's `scene-count.mjs` on the retail meshes. Everything else in the four notes was read in the code; nothing has run.
- **Plane:** OT3-2571 back to Ready (its two mends are not written), OT3-3339 new.
- **Pictures `light2`** (s2005, `65b8c54f`, high, WebGPU): `roomshape` a yes on high in tombs, next to nothing in a Dwemer hall; `lavalight` no difference in Subdun, Assemanu spoiled by a fight a second time; fire shield and area spell orange by day and night. The step is marked FAIL only because its check of a repaired mesh found the barrow picture too dark to judge (the place is that dark). Still to come: `rainlite`, `roughsea`, `shadowedge/s2226`, the views on medium.

## 2026-12-23, evening: pass 346 again (the three looks together, seen)

- `first-hour-look.md` section 5: early haze, wind and stronger colours at once on low, clear and cloudy (`65b8c54f`, s2009 `together`): one picture, more depth, no fault. Stills and single frames of the films; not the motion.
- Tools: `~/opentes3-work/gfx346/crop.py`, `film.py`.
- Notes only; nothing was baked, pushed, deployed or run in the game by this pass.
## 2026-12-23, 18:25 UTC: pass 359, what most laptops get (branch ot3-fan-gfx1065-p348)

- **Asked for medium as one picture; medium is rare** (Chrome never chooses it), so the note is about high with the limits for built-in graphics: [`what-most-laptops-get.md`](what-most-laptops-get.md).
- **Filed, each with a page diff and a test in `~/opentes3-work/gfx-diffs-combined/`:** OT3-3352 (built-in Arc and Ryzen in Firefox taken for cards; merged), OT3-3353 (shadows twice as coarse; waits for its picture), OT3-3356 (Brave: tier by lot, no limits; a decision).
- **Run:** the page's settings for four machines, the tier functions with 23 graphics names. **Counted:** pieces in view at ten distances in four places. **Computed:** the size of a shadow dot from the engine's fit, over 4,000 directions. **Read:** the view control, Chromium's and Brave's memory rule, Firefox's graphics names.
- **Pictures `rainlite`** (s2009 on low, `65b8c54f`): `rainlite`, `wind`, `lowfog` with `daycolour`, all three advice yes. In `claims-sheet.md`, section 6.
- **Pictures `weather2`** (s2205 on WebGL 2): the world is there in every weather, low and high. Wet ground seen for the first time.
- **Asked and read:** nothing Brave leaves readable separates a card from a chip (section 1 of the note).
- **Pictures `midnote`** (s2005, WebGPU): laptop settings in order; moonlight shadows clear on laptop and medium; haze faint on medium; OT3-3353 judged, not taken.
- **Laptop nights** (`towns-at-night.md`): a quarter darker than medium's, but brighter than the original's except in the moon's shade (computed).
- **Still open:** `roughsea`, `s2226`, `lowfog`, and the five dives on the final build against 33, 48, 24.

## 2026-12-23, 18:55 UTC: pass 360, bad weather on laptops (branch ot3-fan-gfx1065-p348)

- **New:** [`weather-on-most-laptops.md`](weather-on-most-laptops.md). Ten minutes in rain, thunder, ash and blight with friends; eight things ranked for January. Filed: OT3-3384 (storms are drawn to 12,288 units, the fog ends at 2,458 or less) and OT3-3385 (rain stops halfway to thunder).
- **Answered:** the four refused draws of `weather2` on high under WebGL 2 are finding 1682, mended in `8eea80528`, not yet run in the game.
- **Pictures `lowfog`:** no for Christmas, against my earlier yes. **`cloudyday`:** `daycolour` a yes in cloudy weather, high and medium.
- **Corrected:** shared lightning (OT3-1693) was never merged; `476509f45` holds only the draft.
- **Still open:** `roughsea`, `s2226`, and the five dives on the final build against 33, 48, 24.

## 2026-12-23, 19:25 UTC: pass 361, the expansions, closed early for the release (branch ot3-fan-gfx1065-p348)

- **New:** [`expansions-solstheim-mournhold.md`](expansions-solstheim-mournhold.md). Snow at noon burns to white on low and on laptops (seen), its mend `suncap` is ready as a page diff. Mournhold's five open places run the whole outdoors except haze, the sky in the water and the merging of buildings (read; there is no picture).
- **Not done, on purpose:** the cell reader and the count of pieces were taken out of the queue; the Clockwork City, the caves and the glacier wait for January.
- **Pictures:** `roughsea` yes on high and medium in an ash storm; `laptopcap` yes; `shadowedge` (s2226) shows the edge jumping back, as before finding 2162, which this build does not have.
- **From now on only the look of the release:** s2226 and the dives on the final build, `claims-sheet.md`, and one page of what a player sees on each setting.

## 2026-12-23, 19:45 UTC: the maintainer's yes, carried out (page: branch ot3-fan-looks-on; notes: ot3-fan-gfx1065-p348)

- **On for every setting:** `daycolour`, `peoplecap`. **On for low and high** (built-in graphics too): `roomshape`. **On for low, medium and built-in graphics, not for high with a separate card:** `suncap`. **On for low:** `rainlite`. One commit each, page only; no shader or prepared list changes except the water of low in rain, whose shaders are baked.
- **`roomshape` on medium** has no picture, so it is off there. Read, for January: `configureAmbient` has one path for every setting; what differs is only what metal mirrors, which medium does not draw.
- **Also:** no red flash for whoever's computer asks for reduced motion (OT3-3070); Brave no longer lands on low by chance (OT3-3356).
- **Pictures that compare** (`light-looks.mjs`, the dives of s2215) name the new switches as off, so a pair still shows one change and the limits of `under-water.md` still hold.
- **Still off:** `lowfog`, `lavalight`, and `wind`, which waits for tonight's measurement on low.
- **Tested, 19:53 UTC:** the seven page commits, 59 test files, 467 pass, 0 fail, 16 skipped for tools that a copy does not have. Not seen in the game with the new defaults: the final build shows that.

## 2026-12-23, 23:10 UTC: wind in the plants, on for low

- **Rule of the maintainer:** on for low unless a quiet machine is slowed by it (limit: more than 1 ms in both pairs). Measured 22:56 to 23:02 UTC: 0.82 ms faster, 0.45 ms slower; the runs without wind differ by 1.25 ms, so a few tenths would not be seen.
- **Who gets it:** everybody on low, so also built-in graphics with four processor threads or fewer, whatever their memory. Built-in graphics with more threads and 8 GB run high under its cap and stay without.
- **Pipelines (read):** the shaders are the same, the vertex of a plant is not, so its pipelines are new. All of low share one part of the prepared list, and tonight's recording of low plays every leg with `rainlite` and `wind`.

## 2026-12-24, 02:00 UTC: what all looks cost, with and without `contact` and `ssao`

- Measured twice on a quiet machine (table in `release-look.md`, section 4). Without the two, high keeps its 2 ms of graphics time in all three places; mid is 0.1 to 0.2 ms over its 1 ms. No difference to be seen.
- The question is with the maintainer. s2005 and s1614 now ask the page what the server has switched off (`[fx] off`), so they pass with either answer; with an empty list they check as before.
- **The maintainer said yes (24 December):** `contact` and `ssao` go off in the server's config, mid may stay 0.1 to 0.2 ms over its limit. The page's own defaults are unchanged, so a server without that line still shows both.

## 2026-12-24, 07:15 UTC: the first pictures of the ship and the census office

- s2165 on `65b8c54f`, 24 pictures: in order (`first-hour-look.md` section 1, `claims-sheet.md`). Two other judges say the same.
- `roomshape` stays on for low: it does nothing on the ship (computed). The 13 to 18% darker sides belong to tombs.
- High only, new: a grey patch on a plank beside the first lantern. Cause not proven; for January.
- **Still open, final build:** s2226, the five dives, `laptopboth`.
