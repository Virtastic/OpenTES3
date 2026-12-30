# Graphics overhaul (OT3-1065): index

Notes only (no code from this ticket). This first screen is the map: status, decisions, then the main
notes by area. The full history (ranked lists, apply orders, conversions, every note in pass order) is below.

## State on the tip `e0c9b8be1` (pass 348, 2026-12-23, 08:55 UTC)

**Everything a player will see on Christmas night, by tier, with switch, cost and what could look worse: [`release-look.md`](release-look.md).** Read that first.

**What most laptops really get (high with limits, not medium), who lands on which tier, and the numbers worth changing: [`what-most-laptops-get.md`](what-most-laptops-get.md)** (pass 359).

**For the release notes, one page: what a player sees on low, a laptop, medium and high: [`what-a-player-sees.md`](what-a-player-sees.md).**
**Solstheim and Mournhold, what is new (closed early for the release): [`expansions-solstheim-mournhold.md`](expansions-solstheim-mournhold.md)** (pass 361).
**Rain, thunder, ash and blight on those laptops, with friends, and what to mend first in January: [`weather-on-most-laptops.md`](weather-on-most-laptops.md)** (pass 360).

**What of it we may say to players, with a picture or a number behind each line, and where the original still looks better: [`claims-sheet.md`](claims-sheet.md)** (15:10 UTC, builds up to `1152f3dc`).

**Faces and hands in a talk: [`faces-in-a-talk.md`](faces-in-a-talk.md).** Nowhere worse than the original, except a torch in the hand indoors: mended by `peoplecap` (OT3-2871), on since 23 December.

**What the original still does better, and the cost of each mend: [`original-still-better.md`](original-still-better.md).** Cheapest: stronger colours by day (`daycolour`, OT3-2529), on since 23 December.

**Live is hotfix 13** (`541aa95e601e`, WebGPU by default); none of what follows is live. "Seen" means: somebody looked at a picture of a build of 22 or 23 December. It does not mean the maintainer has approved it.

### Merged and seen in a picture

| what | ticket | where it was seen |
|---|---|---|
| The small map is no longer white | OT3-2521 | s2003, s2205, `60271e3a` |
| No grey veil over trunks, ropes and leaves in front of the sky | OT3-2522 | s2003 on WebGPU: as dark as WebGL2, which has no bloom (measured in nine places) |
| No surf on the still creek | OT3-2528 | s2003, s2205 |
| Tree crowns are no longer black by day | OT3-1542 | s2003, s2205, s2189 |
| A long room fades into haze on a slow machine | OT3-2729 | s2003, Arena Pit |
| A friend is drawn at 4,600 units on low | OT3-2725 | s2189 |
| Moonlight on mid and high; the sea follows the wind | OT3-1142, OT3-2066 | build of 22 December ([`pictures-2026-12-22.md`](pictures-2026-12-22.md)) |

### Merged and on, not yet seen

| what | ticket | when it can be seen |
|---|---|---|
| Contact shadows (mid, high), with shade counted once and none over fog | OT3-1133, -2420, -2495 | today, step `light` (13:30 on) |
| Fine grain up close (mid, high); repaired meshes; spells no brighter than their texture | OT3-2213, -2480, -2749 | today, step `light` |
| Chimney smoke that follows the hour | OT3-1296 | today, step `outdoor` |
| Smooth edges on high; clean ghosts | OT3-2069, -2475 | today, steps `smaa` and `ghosts` |
| Lamplight gold and not pink | OT3-2898 | today: any torch or lamp on WebGPU high; s1481, picture 11 |
| The murky creek of Seyda Neen again; snowfall clouds that are not magenta | OT3-2984, -2652 | today, step `snow` (`seyda-docks` and the blizzard) |
| The world on WebGL2 in weather without sun | OT3-2909 | tonight, s2205 |
| Calmer walls | OT3-2511 | step `relief`, moved to the spare time (`late`) |
| Gestures of people; the dead, open doors, archers; a friend's magic; ground wet on arrival | OT3-2663; -2679, -2695, -2705; -2680, -2681, -2684; -2850 | tonight, s2571, s2187, s2197, s2198 |
| Moons in the original's size | OT3-2660 | any clear night picture with a moon in view |
| The water's bottom fogged once | OT3-1541 | step `seafog`, only if the card is free |
| The dark rim round the own arms; sun on Mournhold's water; sharper clouds at the horizon; the dry seabed in rain; the figure in the inventory (armour, edges, and `?peoplecap=1` with a torch) | OT3-2942; -2699; -1292; -2556; -2527, -1519, -2871 | s2215, written for them, tonight if there is room |
| The figure in the inventory window on WebGPU (it was missing; mended in `c6f2452cb`). The figure in the row above cannot be judged before this one is seen | OT3-3074 | s1011, today |

### Merged and off, waiting for a yes

**On since the maintainer's yes of 23 December:** `daycolour`, `suncap`, `roomshape`, `peoplecap`, and `rainlite` on low. **Still off:** `lavalight`, `lowfog`, `wind` everywhere but on low, no shadows indoors on low. Each with its switch, picture pair and cost in [`christmas-look-review.md`](christmas-look-review.md), first table. **Not asked before Christmas:** `shore`, `mirror`, `farlamps`, `farhills`, `todease`, `blizzard`, `watercut`, `animblend`, `lampshadow`, grass with `grasstint`, and on low `moonlight`, `stars`, `foam`, `volfog`.

### Open: not on the tip

- **A fault:** WebGL2 without the filmic curve and eye adaptation (OT3-2730, draft, after the release).
- **Drafts and side branches:** files in play order (OT3-2208), things at the cell edge (OT3-2607), ground drawn once (OT3-1073), simpler far objects (`farshape`), cliffs (OT3-1152), rounder pots (OT3-2501), smoke and puddles (OT3-1337, -1250), light through windows (OT3-2476), light that bounces, the new WebGPU engine (`ot3-fan-wgen`).
- **Ideas, nothing built:** windows that glow at night (OT3-1245; only its list), shade with a shape (OT3-2884), pale rock tops (OT3-2885), light through leaves (OT3-1219), clouds without a repeating pattern (OT3-1303), the werewolf's view (OT3-2665).
- **Look decision:** thin dust in ash and blight storms (OT3-2838).

**Dates:** engine and shader changes for Christmas end on 23 December, 12:00 UTC (hand in by 10:45); page changes on 24 December, 08:00. **Decisions:** [`DECISIONS-PENDING.md`](DECISIONS-PENDING.md).

## What the last passes found, newest notes first

- **New in pass 358: four notes to build from.** [`build-looks-that-are-finished.md`](build-looks-that-are-finished.md) (rows 1, 3, 4, 6: only to be switched on), [`build-shaders-made-during-the-first-load.md`](build-shaders-made-during-the-first-load.md) (row 2, OT3-3339, only if live numbers ask for it), [`build-land-ahead-stays.md`](build-land-ahead-stays.md) (row 5, the first part is one page value), [`build-movements-eased.md`](build-movements-eased.md) (row 7, OT3-2571).
- **New in pass 357: the plan for January** ([`plan-january.md`](plan-january.md)), which replaces the old top 10. And the pictures of tombs and lava on low (step `lowrooms`): `roomshape` gives a tomb a lit and a dark side at no cost; `lavalight` changes little.
- **New in pass 356: a party as its members see it** ([`a-party-seen-by-its-members.md`](a-party-seen-by-its-members.md)). Read and modelled, not seen: walking, jumping, sneaking, swimming, flying, clothes, torches and footsteps are in order. New: a friend who turns slowly trembles (OT3-3330), an archer who rises in the air is bent straight up (OT3-3331), both after 25 December. On low a friend has no shadow beyond 7 m
- **New in pass 355: a fight as one picture** ([`a-fight-as-one-picture.md`](a-fight-as-one-picture.md)). Read, not seen. One small clear fault: a friend's or an NPC's weapon stops part of the way back and then jumps into the blow (OT3-3323, one word of client Lua). After it a copy can show weak and strong blows without anything being sent. Open: the wait after your own blow (not measured), the direction of the blood
- **New in pass 354: your own figure in third person** ([`own-figure-third-person.md`](own-figure-third-person.md)). Read and computed, and seen from behind in four pictures on high; no cheap clear fault. The worst is known and has a switch: a torch in the hand burns out the face indoors (`?peoplecap=1`). New: on low the own shadow is cut off for a third of the day and gone when one zooms out to 500; without a sun nothing ties the figure to the ground there. The friend's view of the same figure, part by part.
- **New in pass 353: under water** ([`under-water.md`](under-water.md)). Computed, never seen: at the dock and in the creek of Seyda Neen a swimmer sees rust-brown haze where the original has teal, on every tier; and a dive is darker than the original at every hour but 13:00, in rain as dark as at night. OT3-3301, two drafts for the Christmas build, no cost. Also the three largest gaps in these notes: under water, the own figure in third person, a fight as one picture.
- **New in pass 352, for the maintainer, two minutes: ten looks for after Christmas** ([`after-christmas-looks.md`](after-christmas-looks.md)), a yes or no per line: what one sees, tiers, cost, finished or not, what to look at first, and what to drop because the rebuild does it.
- **New in pass 351: what appears late** ([`what-appears-late.md`](what-appears-late.md)). Everything that comes in, changes shape or sharpness while one walks or arrives, ranked. First: new kinds of things on a first visit, whose prepared list (`play/gpu-pipelines.txt`) is still empty. New: lamps that light up at once (OT3-3298), friends without a fade (OT3-3299).
- **New in pass 350: what moves that should not** ([`what-moves.md`](what-moves.md)). Every sun shadow shivered while one stood still (finding 2162, merged `64f30c14c`); on mid small things and hills jump into place. The rest is as in the original, mended, or waits for the new engine.
- **New in pass 348: the first ten seconds after a door or a journey** ([`first-ten-seconds.md`](first-ten-seconds.md)). Little pops any more. Left, in order: a trip by strider, boat or guide shows no loading screen at all (OT3-3175); the first visit to a house (finding 2074, in work); high can stay at its full view although frames are slow, new with 24,576 units (OT3-3177, merged `87e143453`); after every shop the land draws in again on slow machines; relief only comes with the second visit (OT3-2513, 2514, after Christmas).
- **New in pass 348: flicker far away** ([`shimmer-far-away.md`](shimmer-far-away.md)). The edge smoothing takes a third of it; one number takes another 13% for nothing (OT3-3219, P3); only the soft rim (OT3-1126) does clearly more. Modelled.
- **New in pass 348: what the whole look costs** ([`release-look.md`](release-look.md), sections 4 and 6). The sum of 6 to 10 ms on high was wrong: a whole frame there takes 4.2 to 7.6 ms of graphics time (measured, Arc, `e737b718`). But the effects after the scene take 1.9 to 2.1 ms, nearly the whole limit of high; mid is probably over its own. One mend costs no look: the glow's blur read four times too often (OT3-3167, merged after that measurement). A run of 16 minutes that measures all looks together is ready, with a list of what goes first. Built-in graphics lose the coast across the bay of Seyda Neen, and haze does not hide it: 12,288 as approved on 2026-12-10 because of OT3-1499; question to the maintainer open (OT3-3170), my advice is to keep it for Christmas, because four hangs are known on just these chips.
- **From pass 347: the look of the release on one page** ([`release-look.md`](release-look.md)), read from the code of both versions. The live build has nearly the whole new look switched off, so players get it all at once. Built-in graphics will see **less far** than today (12,288 units instead of 16,384; weak ones start on low). (Its sum of the costs is corrected by pass 348.)
- **New in pass 346: leaves far away, walls at night, windows sooner.** [`leaves-far-away-too-thick.md`](leaves-far-away-too-thick.md): the engine thickens cut-out leaves by 25% a mip level against a thinning the game's textures do not have; distant crowns are up to a quarter too dense and too dark (counted and drawn outside the game). One number, 0 cost, next shader bake, P3. Alpha to coverage is no way for us. [`towns-at-night.md`](towns-at-night.md): lamps light 0 to 9% of the walls, as much as the original's or more, so lamps are not the cure; windows can glow on today's engine, but not Balmora's amber ones.
- **From pass 345: the first hour of a new player, as a picture** ([`first-hour-look.md`](first-hour-look.md)). Place by place on every tier, from the ship to Balmora. **No look had ever been judged in cloudy weather, the commonest at Seyda Neen** (60 of 100); of the open questions only 5b (`lowfog`) can get another answer there, and a little `daycolour` on mid and high. A cloudy pair is booked (`8fd8d9084`). The five that would do most: `lowfog`, `wind`, `daycolour` (page only, before Christmas), lit windows and the shoreline on low (after). Computed: `roomshape` changes next to nothing in the first hour.
- **The WebGPU engine is being rebuilt** (ordered 2026-12-22; plan on `ot3-fan-wgen`, `docs/webgpu-engine/PLAN.md`), after Christmas, in five steps. **Every note it touches has a line "Rebuild (pass 328)" under its title**: obsolete, easier, cheaper or unchanged, and the step. `grep -h "Rebuild (pass 328)" docs/graphics-overhaul/*.md` lists them all.
- **From pass 344: WebGPU held against WebGL2, by reading and by the window pictures** ([`webgpu-against-gl-by-reading.md`](webgpu-against-gl-by-reading.md)). After the missing figure (OT3-3074) every state the engine gives OpenGL was checked against the bridge: no second fault a player can see. **No pair of pictures exists** for the race window, class and birth sign, books, barter, companion, tooltips and the save list. s1011 takes the first three; it has not run since 30 November, is on no list, and would pass with the figure missing.
- **From pass 342: low, almost for free** ([`low-what-is-nearly-free.md`](low-what-is-nearly-free.md)). Three things for under 1 ms together (computed): fog that starts earlier, moonlight, a soft shoreline with foam. The first two have pictures booked for tonight, **the shoreline on low has none**. New idea for every tier, not built: shade that has a shape (OT3-2884). **The pictures of the early build `1152f3dc`** ([`pictures-2026-12-23-early-build.md`](pictures-2026-12-23-early-build.md)): no fault; one look question, pale tops on rocks against a low sun (OT3-2885).
- **From pass 341: distant land and towns at night.** [`distant-land-and-horizon.md`](distant-land-and-horizon.md): on mid and high the hills change shape in front of a walker, by 4 pixels or more in every third cell (computed); `?farhills=1` ends it, merged, off, pictures and frame times on 25 December. Storm fog is thicker than by the original's rule, a look decision. [`towns-at-night.md`](towns-at-night.md): lamps light 1 to 8% of the ground in the larger towns, so what is missing is lit windows (OT3-1245, new engine), not more lamps. Merged for the noon build: ground that is wet on arrival (OT3-2850). Corrected: storms do not start empty after a door.
- **From pass 340: weather, water and the first seconds.** [`weather-against-the-original.md`](weather-against-the-original.md): one new difference, the dust of ash and blight storms is about half as thick as it should be (seen thin, share computed, OT3-2838; a look decision, and the first step needs no code: `?eyefade=0`, `?nosoft=1`). Snow, blizzard, dawn, a moon in the sky and the view under water have no picture. [`first-thirty-seconds-and-doors.md`](first-thirty-seconds-and-doors.md): what comes in late or flashes, with causes. After a door the simulator holds the room within 0.09 s in nine of ten cases (measured, live), so a longer loading screen is not proposed.
- **From pass 339: how many people low can draw** ([`crowds-what-a-person-costs.md`](crowds-what-a-person-costs.md), section 5). Live players of hotfix 13: 0.45 ms of main thread for each person drawn on low (one session), 0.59 on high (17 sessions), five to seven times the old figure. Computed for a small laptop: 10 to 35 people at 30 frames, processor only. Nobody has measured it; the scenario for it (s470) measured the wrong thing and has a draft (OT3-2813, high priority). **The sea in fog** ([`low-against-the-original.md`](low-against-the-original.md), section 2): its bright blue is the double fog that `1b9185b32` mends (computed, not seen).
- **The pictures of 23 December are judged with `~/opentes3-work/picture-checklist.md`** (one page, five questions for 18:00 UTC, one for the evening). It replaces the tables of [`christmas-look-review.md`](christmas-look-review.md).
- **From pass 338: magic, crowds and bodies.** Four drafts, handed over for merging on 23 December, none seen in the game. **Magic** ([`magic-against-the-original.md`](magic-against-the-original.md)): the flat shapes of spells are drawn up to twice as bright as their texture (computed, OT3-2749); every glowing thing loads the same 32 pictures again (OT3-2750); a cast glow that never ends (OT3-2751). **Crowds** ([`crowds-what-a-person-costs.md`](crowds-what-a-person-costs.md)): above 50 people bodies come and go at the edge of what the server sends, about 150 a minute on each screen (counted with made-up people, OT3-2773), and frames in a crowd were last measured in July, on a workstation. **Bodies** ([`faces-hair-clothes-counted.md`](faces-hair-clothes-counted.md)): the game's hair is solid, so nothing is sorted wrongly there. See-through things that count as solid: OT3-2752, after the release.
- **From pass 337: low beside the original, in pictures** ([`low-against-the-original.md`](low-against-the-original.md)). On low the land is clear to 6,144 units and then a white wall (seen, measured). Two drafts, neither merged nor seen in the game: that fog starts earlier (OT3-2742, off until a yes), and the bottom of the water is fogged once (OT3-1541). No missing WebGPU shader in the logs so far.
- **People up close** ([`people-up-close.md`](people-up-close.md)): faces, hands, seams, armour and cloth are as good as the original or better lit, on every tier. One fault: indoors a torch in the hand burns out its holder's face and hand. Vampires, werewolves, creatures and shadow edges on faces are in order (section 5). `?peoplecap=1` (OT3-2871) mends it with one uniform. The figure in the inventory burnt out the same way; the same switch mends it (section 6). Off until a picture is judged; computed, not seen in the game.
- **See-through things indoors** ([`see-through-things-indoors.md`](see-through-things-indoors.md)): ghosts, atronachs, netches, lanterns, cobwebs, glass, kwama eggs. No fault a player would see; lanterns, Dwemer tubes and kwama eggs glow 1.4 to 2.3 times the original's, a matter of taste. Computed and counted, no picture
- **First-person view against the original** ([`first-person-view.md`](first-person-view.md), last section): one new fault, mended: a dark rim along the arms on near walls (OT3-2942, mid and high). The torch in the hand is OT3-2871's. Near plane, seams, sharpness and field of view are in order. Computed, no picture
- **Interiors, kind by kind** ([`interiors-room-by-room.md`](interiors-room-by-room.md)): caves, tombs and ruins are readable but evenly grey, because only their ambient light was lifted. `?roomshape=1` (OT3-2791) gives part of the lift to the light with a direction; no cost on any tier. `?lavalight=1` (OT3-2792) lets the game's own lava lights redden the walls again as in the original. Both off until a picture is judged; computed, not seen in the game.
- **From pass 335: four more faults, merged on 23 December, waiting for the bake** ([`differs-from-the-original.md`](differs-from-the-original.md)). Friends and enemies with bow or crossbow aim level and never reload (OT3-2705); doors left open swing open again before everybody who arrives (OT3-2695); no sun on the water of Mournhold's open-air places (OT3-2699); spells already running are cast again (OT3-2714). Tested, not seen in the game. The run that shows the dead and the doors is s2187, not yet run.
- **From pass 334: four more losses online, merged on 23 December, waiting for the bake** ([`differs-from-the-original.md`](differs-from-the-original.md)). The dead fall and cry out again before everybody who arrives (OT3-2679); summons come and go without their flash (OT3-2680); a friend's potion or healing lands unseen (OT3-2684); no glow on a caster's hands (OT3-2681). Tested, not seen in the game. Other players' bodies, first person, werewolves, sun, moons and blood were read and are in order.
- **From pass 336: the Arena Pit pictures explained** ([`long-rooms-and-webgl2-tone.md`](long-rooms-and-webgl2-tone.md)). WebGL2 never gets the filmic curve and eye adaptation, because the engine asks for float targets at a moment without a context (OT3-2730, **still a draft**: needs one WebGL2 run first); on slow machines a long room ends in a flat patch (OT3-2729, merged).
- **Also from pass 336** ([`differs-from-the-original.md`](differs-from-the-original.md)): friends who die again before whoever arrives (OT3-2718) and the thrown weapon that stays in the hand (OT3-2733), both merged, not seen in the game; script memories, banners, containers and fleeing animals read and in order.
- **From pass 343: what lies over the whole picture** ([`over-the-whole-picture.md`](over-the-whole-picture.md)): hit flash, blindness, black, lightning and the brightness slider are all as in the original, no fault (read). One gap: a player who cannot bear flashes cannot turn the red one off in a browser (OT3-3070, a decision; three lines of the page).
- **From pass 343: wide-gamut and HDR displays** ([`displays-wide-colour-and-hdr.md`](displays-wide-colour-and-hdr.md)): the colours should be right on them today (by the documentation). HDR is possible in Chrome but not worth it now: the flames are painted and end at white, so the wall beside them would outshine them.
- **From pass 343: "wow" for each millisecond** ([`wow-per-millisecond.md`](wow-per-millisecond.md)). First is **wind in the plants** (`?wind=1`, OT3-1253): built, off, on no list until now; its pictures show motion and nothing torn, and films of it are due on 23 December. Three more things are built, off and were on no list: `todease`, `blizzard`, `watercut`. Also there: where we are behind a fresh desktop OpenMW. [`leaves-black-cards-and-soft-rim.md`](leaves-black-cards-and-soft-rim.md): whole leaf cards were black by day, mended by OT3-1542, still so in the live build; and a cheap way to soft leaf edges (modelled, not built).
- **The pictures of the morning build of 23 December** ([`pictures-2026-12-23-morning-build.md`](pictures-2026-12-23-morning-build.md)): the creek of Seyda Neen is turquoise now (OT3-2984, a decision); the Arena Pit is a third darker on WebGL2, which lacks eye adaptation (OT3-2730, known); the party frame writes a friend's place as "-2,-9" (OT3-3023); the rest is in order.
- **From pass 333: what the server's copies of people and creatures lose of the original's life** ([`differs-from-the-original.md`](differs-from-the-original.md)). **Mended, for the bake of 23 December, not yet seen in the game:** nobody made a gesture while standing, and 842 of 1,357 creatures were silent (OT3-2663, `?idlegestures=0`); torches went by the weather and hour at one spot of the world (OT3-2669, peer); Dwemer ghosts were almost solid (OT3-2670). **Left:** a werewolf's wide view (OT3-2665), one colour for all copies of six meshes (OT3-1540). On low the largest difference is that people are drawn only to 43 m: in Balmora more than half of those in reach are missing (counted).
- **From pass 332: four things in `openmw.cfg` were OpenMW's template and not Morrowind** ([`names-that-must-exist.md`](names-that-must-exist.md)). Magenta clouds in every snowfall (OT3-2652), silent blizzards (OT3-2656) and **moons that were too small on every clear night** (OT3-2660) are fixed for the bake of 23 December; night pictures from before are no fair comparison for the sky. **The class questions and level-up texts are not Morrowind's** (OT3-2657, for the maintainer). None has been seen in the game yet.
- **23 December, measured on the release candidate:** outdoors drawing is about 70 % of the main thread and **Lua 17 to 20 % (6.6 to 7.8 ms, twice what pass 332 computed)**; what can stop a frame, one by one; five small savings landed (OT3-2700, -2701, -2702, -2704, -2711): [`perf-main-thread-measured-shares.md`](perf-main-thread-measured-shares.md).
- **January session (24 December): a coarser picture while the graphics card is too slow** (OT3-1127, a switch, off, two steps, waits for the view distance's sake; built, not run): [`perf-coarser-picture-when-the-card-is-slow.md`](perf-coarser-picture-when-the-card-is-slow.md).
- **January session (24 December): the quality by what the card needs, not by its name** (OT3-1134, a switch, off, from the next start; written, not run): [`perf-quality-by-the-cards-own-clock.md`](perf-quality-by-the-cards-own-clock.md).
- **January session (25 December): rooms on an Apple M1** (OT3-1229, notes only): not the lamps; the Christmas looks add 60 percent to the card's time in a room, and Apple's chips get all of them: [`perf-rooms-on-an-apple-m1.md`](perf-rooms-on-an-apple-m1.md).
- **January session (25 December): built-in Intel and AMD graphics** (OT3-1134, OT3-2725, notes only): Christmas is no slower there than live, because live has no limits for them; but friends far away cost 0.3 to 0.6 ms of processor each, up to 24 of them, without a switch, and a few Linux names get every look of high: [`perf-built-in-graphics-before-and-after.md`](perf-built-in-graphics-before-and-after.md).
- **January session (24 December): weak laptops**, what the main thread does each frame by measured numbers, ranked, and the first mends in Lua (OT3-2651, 3484, 2211, 3485, 3487; none has run in the game): [`perf-weak-laptops-january.md`](perf-weak-laptops-january.md).
- **Also from pass 332:** Lua taken apart, about 3.3 ms a frame on every tier (computed), with a stop of 10 ms about once a second (measured on 1 December; OT3-2651, after the release): [`perf-lua-frame-by-part.md`](perf-lua-frame-by-part.md). The run that profiles Balmora and Vivec: [`perf-profile-balmora-vivec-run.md`](perf-profile-balmora-vivec-run.md).
- **From pass 331:** merged pieces of town shared one table of kept draws and were drawn in full every frame, about 1.5 ms on high (computed); landed for the next bake (`5d7a666c6`, OT3-2645, [`perf-kept-draws-what-moves.md`](perf-kept-draws-what-moves.md)). The main thread, ranked for low and mid: [`perf-main-thread-what-is-left.md`](perf-main-thread-what-is-left.md). One page on what a new player sees first: [`first-five-minutes.md`](first-five-minutes.md). **The "Balmora street" of 1 December with 1,762 draws is Seyda Neen.**
- **From pass 330:** step 1 of the rebuild against its own gate ([`webgpu-step1-low-mid.md`](webgpu-step1-low-mid.md)): low probably passes, **mid is a coin toss**; the water's second picture is the cheapest thing to add. On high that picture draws the world again as far as one can see ([`water-refraction-distance.md`](water-refraction-distance.md)).

## 1. The plan for January

**[`plan-january.md`](plan-january.md)** (pass 357, 23 December): the new top 10 on one page, low's own list, the faults to mend first, one line for every other open idea, and what is struck. For each: what a player sees, tier, cost, memory, effort, risk, page or bake, and what the rebuild makes of it.

In one breath: first everything that is finished and costs nothing (stronger day colours, `lowfog`, wind, the land ahead that stays still, the shore), then people who ease from one movement into the next, then with the rebuild's step 2 the new ground, lit windows and soft leaves. The lists of pass 343, for each tier, are in the archive at the end of this page.

## 1a. Live / shipping (no decision left)

| what | commits | state |
|---|---|---|
| Own grain up close (row 67, [`textures-sharper-up-close.md`](textures-sharper-up-close.md)) | `CL (OT3-2213)`, 2026-12-22 | in code, on for mid and high; rebake and shader bake; not seen in the game |
| WebGPU default renderer (row 29) | live config 2026-12-09; OT3-1734 `f13f2f144`, OT3-1730 `9ba6dab1b` | live / hotfix 15 |
| God rays (high) + aerial haze (row 28) | `355639e45` | hotfix 15 |
| Real water, HDR + eye adaptation, SSAO (rows 30-32) | `8be17efb2`; FXC loop fix `4b68e5eb0`, test `920933a34` | hotfix 15 |
| iGPU cap IG1/IG4 + FX1 (row 2, `rank2-all-r2.diff`) | `3cf6baf4a`; s1614 `cdb44dd97` | hotfix 15 |
| materials.yaml warm-up (OT3-1199) | `cd3742f4b` | hotfix 15 |
| AA checks AA1-AA4 (row 18) | `aaacef533` `686f6bdb5` `5337d9aed` `d120f037c` | live; s1068 run left |
| Hotfix 13 set (Group C, OT3-1110 steps 2-4, 1185, 1202/1220, 1538, 1649, 1655, 1676) | engine `541aa95e601e`; HDR `1bd7910d8`, viewmodel `d3330b62e` | live |
| Dither OT3-1104; dark-to-light detectors OT3-1106/1105; actor-draw counter OT3-1108; light cut OT3-1071/1049 | `2167297cd`; `f2116e11d` `a86687cce` `0a770f4b1`; `67bed471d`; `980a6a6b0` | live |
| Harness: boot stamp OT3-1683, s1602, waitFor bound, boot stagger | `4a34c17e9` `ed5ee4a92` `dc9fd7522` `3915c325a` | live (harness) |

Proof plans: [`hotfix13-verdict-guide.md`](hotfix13-verdict-guide.md), `~/opentes3-work/hotfix15-graphics-proof.txt`,
[`hotfix15-shader-portability.md`](hotfix15-shader-portability.md). GPU proofs on 1 lane ([`hotfix13-boot-hang.md`](hotfix13-boot-hang.md)).

## 2. Decisions

**[`DECISIONS-PENDING.md`](DECISIONS-PENDING.md): every open maintainer call on one page. Read this first.**
Older summaries: [`SUMMARY-2026-12.md`](SUMMARY-2026-12.md) (passes 42-75), [`STANDING-INSTRUCTIONS.md`](STANDING-INSTRUCTIONS.md).

## 3. By area (main notes; `archive/` = converted to Plane tickets)

| area | start here | also |
|---|---|---|
| Lighting | [`towns-at-night.md`](towns-at-night.md) (pass 341, 346), [`archive/lighting-dark-to-light-s1280.md`](archive/lighting-dark-to-light-s1280.md), [`archive/lighting-light-limits.md`](archive/lighting-light-limits.md) | `archive/lighting-ambient-interiors-night.md`, `archive/lighting-interior-quality.md`, `archive/lights-exterior-lamps-day-night.md`, `archive/lights-mood-negative-darkness-daylight.md`, `archive/lights-sea-glow-blue-coast-refs.md`, `archive/interior-fog-distance-colour.md`, `archive/windows-daylight-night-glow.md`, [`effects-night-eye-light-spell-vision.md`](effects-night-eye-light-spell-vision.md), [`creatures-eyes-eyeshine-night.md`](creatures-eyes-eyeshine-night.md) |
| Shadows | [`shadows-tier-state-and-cheap-wins.md`](shadows-tier-state-and-cheap-wins.md) (pass 259: per-tier table, SH1-SH6; pass 260: SH2 draft; pass 279: `sw2-pcf-cascade0-r3.diff` (frame-block uniforms, 0 permutations); pass 264: `sw2-pcf-cascade0-r2.diff` rebased onto rank2-all, DECISIONS-PENDING row 25, after IG1), [`perf-integrated-gpu-shadow-cap.md`](perf-integrated-gpu-shadow-cap.md), [`perf-indoor-shadows.md`](perf-indoor-shadows.md) | [`perf-ot3-1187-shadowskip.md`](perf-ot3-1187-shadowskip.md), `archive/shadows-reach-softness.md`, `archive/shadows-night-light-and-band.md`, `archive/shadows-rock-band-mesh-read.md` |
| Water | [`weather-against-the-original.md`](weather-against-the-original.md) (pass 340), [`water-refraction-distance.md`](water-refraction-distance.md) (pass 330), [`upstream-refraction-rtt-removal.md`](upstream-refraction-rtt-removal.md), [`water-interior-fake-sun-glint-lamps.md`](water-interior-fake-sun-glint-lamps.md), [`water-sky-only-reflection-rtt.md`](water-sky-only-reflection-rtt.md) | [`water-ashmire-mud-pools-bubbles.md`](water-ashmire-mud-pools-bubbles.md), `archive/water-reflection-shore.md`, `archive/water-absorption-caustics-regions.md`, `archive/water-ripples-wakes-splashes.md`, `archive/water-falls-fountains-mist.md`, `archive/underwater-view-diving.md` |
| Sky / weather | [`weather-against-the-original.md`](weather-against-the-original.md) (pass 340), [`sky-time-of-day-colour-curves.md`](sky-time-of-day-colour-curves.md), [`renderer-pair-sky-band-decision.md`](renderer-pair-sky-band-decision.md), [`sky-weather-tiers-and-shared-sky.md`](sky-weather-tiers-and-shared-sky.md), [`names-that-must-exist.md`](names-that-must-exist.md) (pass 332: wrong names and numbers in the cfg, clouds read when a storm begins) | [`solstheim-look.md`](solstheim-look.md), `archive/sky-weather-sunglare-particles.md`, `archive/sky-scattering-from-weather-colours.md`, `archive/night-sky-moons-stars.md`, `archive/fog-exterior-aerial-weather.md`, `archive/weather-overcast-light-cloud-shadows.md`, `archive/rain-storm-wet-world-lightning.md`, `archive/storms-ash-blight-particles-veils.md` |
| People and creatures; faults against the original | [`differs-from-the-original.md`](differs-from-the-original.md) (passes 333 to 335), [`harness-the-dead-lie-there.md`](harness-the-dead-lie-there.md) (scenario s2187, unrun), [`animation-smooth-transitions-blending.md`](animation-smooth-transitions-blending.md) | [`actors-low-tier-pop-in.md`](actors-low-tier-pop-in.md), [`actors-translucency-invisibility-chameleon-ghosts.md`](actors-translucency-invisibility-chameleon-ghosts.md) |
| Materials, meshes, terrain, effects | [`leaves-far-away-too-thick.md`](leaves-far-away-too-thick.md) (pass 346), [`distant-land-and-horizon.md`](distant-land-and-horizon.md) (pass 341), [`what-players-see-up-close.md`](what-players-see-up-close.md) (pass 324), [`materials-what-retail-leaves-out.md`](materials-what-retail-leaves-out.md) (every default a path fills in, OT3-2450), [`paging-what-pops-at-the-cell-edge.md`](paging-what-pops-at-the-cell-edge.md) (pass 327), [`terrain-composite-map-lod-border.md`](terrain-composite-map-lod-border.md), [`terrain-texture-transitions-height-blend.md`](terrain-texture-transitions-height-blend.md), [`textures-web-formats-replacers-roadmap.md`](textures-web-formats-replacers-roadmap.md) (pass 265: formats, licences, ranked plan) | [`paging-lamps-banners-beyond-active-grid.md`](paging-lamps-banners-beyond-active-grid.md), [`renderer-msaa-alpha-test-foliage.md`](renderer-msaa-alpha-test-foliage.md), [`renderer-atlas-shared-state-black-holes.md`](renderer-atlas-shared-state-black-holes.md), [`s992-black-land-4af9ae17.md`](s992-black-land-4af9ae17.md), actors (`actors-*.md`, [`animation-smooth-transitions-blending.md`](animation-smooth-transitions-blending.md)), effects (`effects-*.md`), `archive/materials-*.md`, `archive/meshes-*.md`, `archive/textures-*.md`, `archive/particles-lighting-classes-glow-census.md`, look plans `look-OT3-*-plan.md` |
| Post-processing (AA, tone, HDR) | [`pictures-2026-12-22.md`](pictures-2026-12-22.md) (bloom, colour against the original), [`day-paler-than-the-original.md`](day-paler-than-the-original.md) (why our noon is paler, OT3-2529), `archive/post-tonemap-bloom-grading.md`, `archive/post-antialiasing.md` | `archive/post-ssao-sharpen.md`, `archive/aa-release-5-measured.md`, UI sharpness: [`ui-hidpi-gui-scale-text-icons.md`](ui-hidpi-gui-scale-text-icons.md), [`ui-inventory-doll-hidpi-aliasing.md`](ui-inventory-doll-hidpi-aliasing.md), [`ui-world-map-blocky-coast.md`](ui-world-map-blocky-coast.md) |
| Performance / telemetry | [`perf-main-thread-measured-shares.md`](perf-main-thread-measured-shares.md) (23 December), [`perf-lua-frame-by-part.md`](perf-lua-frame-by-part.md), [`scripts-and-physics-cost.md`](scripts-and-physics-cost.md) (OT3-2212: scripts and physics in a town full of players, before and after), [`perf-profile-balmora-vivec-run.md`](perf-profile-balmora-vivec-run.md) (pass 332), [`perf-main-thread-what-is-left.md`](perf-main-thread-what-is-left.md) (pass 331), [`webgpu-step1-low-mid.md`](webgpu-step1-low-mid.md) (pass 330), [`perf-kept-draws-what-moves.md`](perf-kept-draws-what-moves.md) (pass 329), [`perf-s90-draw-attribution.md`](perf-s90-draw-attribution.md), [`live-telemetry-2026-12-04.md`](live-telemetry-2026-12-04.md), [`cell-crossing-hitches.md`](cell-crossing-hitches.md) | per-frame CPU bundle: [`perf-webgl2-uniform-apply-walk.md`](perf-webgl2-uniform-apply-walk.md), [`perf-osg-refcount-mutex-stale-builder.md`](perf-osg-refcount-mutex-stale-builder.md), [`perf-osg-stategraph-light-churn.md`](perf-osg-stategraph-light-churn.md), [`perf-webgpu-bindresources-same-graph.md`](perf-webgpu-bindresources-same-graph.md), [`perf-webgl2-glue-per-call-overhead.md`](perf-webgl2-glue-per-call-overhead.md), [`perf-webgpu-draw-timers-in-production.md`](perf-webgpu-draw-timers-in-production.md), [`perf-ico-flush-deleted-gl-objects.md`](perf-ico-flush-deleted-gl-objects.md), [`perf-osg-patch-bundle-fl1-sg2-ua1b.md`](perf-osg-patch-bundle-fl1-sg2-ua1b.md); [`perf-low-tier-budget-review.md`](perf-low-tier-budget-review.md), [`perf-local-map-rtt-cell-crossing.md`](perf-local-map-rtt-cell-crossing.md), [`perf-webgpu-s994-far-shore-frame.md`](perf-webgpu-s994-far-shore-frame.md), [`upstream-rendering-since-fork.md`](upstream-rendering-since-fork.md), `archive/perf-cpu-draw-calls.md`, `archive/perf-low-tier-laptops.md` |
| Memory / loading | [`first-thirty-seconds-and-doors.md`](first-thirty-seconds-and-doors.md) (pass 340), [`first-boot.md`](first-boot.md) (page load to the Seyda Neen dock, low-end), [`memory-budget.md`](memory-budget.md), [`perf-memory-loading-caches.md`](perf-memory-loading-caches.md), [`loading-cell-travel-transitions.md`](loading-cell-travel-transitions.md) | `archive/perf-memory-gpu-budget.md`, `archive/loading-first-look.md`, [`demo-path.md`](demo-path.md) |
| Audio | [`audio-web.md`](audio-web.md) | [`perf-webaudio-listener-fanout.md`](perf-webaudio-listener-fanout.md) |
| Interface | [`interface-on-real-screens.md`](interface-on-real-screens.md) (23 December: what fits on which screen; OT3-2956, OT3-2957) | [`ui-hidpi-gui-scale-text-icons.md`](ui-hidpi-gui-scale-text-icons.md), [`ui-inventory-doll-hidpi-aliasing.md`](ui-inventory-doll-hidpi-aliasing.md), [`ui-world-map-blocky-coast.md`](ui-world-map-blocky-coast.md) |
| First person | [`first-person-view.md`](first-person-view.md) | `archive/first-person-viewmodel-walls-shadow.md` |
| Compile / shaders / tooling | [`compile-gap.md`](compile-gap.md), [`webgl2-program-link-stalls.md`](webgl2-program-link-stalls.md) | [`webgpu-pipeline-prewarm-plan.md`](webgpu-pipeline-prewarm-plan.md), [`renderer-fxc-shader-compat.md`](renderer-fxc-shader-compat.md), [`renderer-fxc-prototype-shaders.md`](renderer-fxc-prototype-shaders.md), [`renderer-web-fixed-function-state-audit.md`](renderer-web-fixed-function-state-audit.md), [`renderer-webgpu-host-test-ubsan.md`](renderer-webgpu-host-test-ubsan.md), `tools/compile-stalls.py`, `tools/crossing-stalls.py`, `drafts/` (scenario and diff drafts) |
| WebGPU default risks | [`webgpu-default-risks.md`](webgpu-default-risks.md) (pass 271: per-family risks, exclude firefox; the Firefox parity run, OT3-1733, written) | |
| WebGPU readiness audit | [`webgpu-readiness-audit.md`](webgpu-readiness-audit.md) (pass 304: every player-visible WebGPU/WebGL2 gap ranked; must-fix: sync pipelines, telemetry parity counters, wgsl/texture misses, exclude firefox; proposed renderer-policy gate) | |
| WebGPU coverage gaps | [`webgpu-coverage-gaps.md`](webgpu-coverage-gaps.md) (pass 305: shader keys the corpus lacks + texture formats the bridge refuses, ranked with fixes) | notes |
| **WebGPU: what is full** | [`../webgpu-engine/limits.md`](../webgpu-engine/limits.md): read before adding a varying to the object shaders (16 of 16 used) or a value to the frame's block (512 of 512 bytes) | current, 23 December |
| WebGPU permutation scan | [`webgpu-permutation-scan.md`](webgpu-permutation-scan.md) (pass 306: retail NIF material tuples vs `OBJECT_MATERIALS`, missing keys ranked, unit-number bug, corpus cost) | notes |
| WebGPU non-object coverage | [`webgpu-coverage-nonobject.md`](webgpu-coverage-nonobject.md) (pass 307: terrain/water/sky/groundcover/spell VFX/post keys vs permutations.mjs, ranked, exact keys) | notes |
| Next fidelity wins | [`next-fidelity-wins.md (pass 275: now DECISIONS-PENDING rows 33-37)`](next-fidelity-wins.md) (pass 274: top 5 after the hotfix-15 five; PBR-lite + generated maps need the materials call_once warm fix first) | |
| WebGPU float32-filterable | [`webgpu-float32-filterable.md`](webgpu-float32-filterable.md) (pass 273: no shipped 32f texture; latent hole guarded by draft f32filt.diff, P3) | |
| Process | [`first-boot.md`](first-boot.md) (first impression), [`SESSION-LOG.md`](SESSION-LOG.md) (newest passes, queue), [`SESSION-LOG-ARCHIVE.md`](SESSION-LOG-ARCHIVE.md) (passes 1-25) | [`stranded-work-audit.md`](stranded-work-audit.md), [`hotfix13-verdict-guide.md`](hotfix13-verdict-guide.md), [`STANDING-INSTRUCTIONS.md`](STANDING-INSTRUCTIONS.md) |

### Pass summaries 293 to 337, newest first

**Low against the original (pass 337):** [`low-against-the-original.md`](low-against-the-original.md) (new); pass 336 folded into `differs-from-the-original.md`; `cameras-that-are-not-the-eye.md` brought up to date.

**What differs from the original by mistake, third part (pass 335):** [`differs-from-the-original.md`](differs-from-the-original.md) (archers, open doors, Mournhold's water, running spells; the Recall row corrected); [`harness-the-dead-lie-there.md`](harness-the-dead-lie-there.md) (new: a proposal for a run).

**What gets lost online, second half (pass 334):** [`differs-from-the-original.md`](differs-from-the-original.md) (the dead, summons, a friend's own magic, hands; the werewolf's view needs two changes, not one).

**What differs from the original by mistake (pass 333):** [`differs-from-the-original.md`](differs-from-the-original.md) (new: gestures, torches, ghosts, and what is in order); `first-five-minutes.md` and `actors-low-tier-pop-in.md` brought up to date.

**Lua by part, the run for Balmora and Vivec, what the cfg had wrong (pass 332):** [`perf-lua-frame-by-part.md`](perf-lua-frame-by-part.md), [`perf-profile-balmora-vivec-run.md`](perf-profile-balmora-vivec-run.md), [`names-that-must-exist.md`](names-that-must-exist.md) (all new); `solstheim-look.md` and `perf-main-thread-what-is-left.md` corrected.

**The main thread ranked, the 340 draws, the first five minutes (pass 331):** [`perf-main-thread-what-is-left.md`](perf-main-thread-what-is-left.md) (new), [`first-five-minutes.md`](first-five-minutes.md) (new), [`perf-kept-draws-what-moves.md`](perf-kept-draws-what-moves.md) (the cause, OT3-2645).

**The Christmas pictures, step 1 on low and mid, the water's second picture (pass 330):** [`christmas-look-review.md`](christmas-look-review.md), [`webgpu-step1-low-mid.md`](webgpu-step1-low-mid.md), [`water-refraction-distance.md`](water-refraction-distance.md) (all new); pass 329's share for high corrected.

**Kept draws, and what small machines get (pass 329):** [`perf-kept-draws-what-moves.md`](perf-kept-draws-what-moves.md) (new), [`low-tier-looks.md`](low-tier-looks.md) (the live log against the goal), [`hotfix15-webgpu-proof.md`](hotfix15-webgpu-proof.md) section 6 corrected; low's list gets the lower resolution, stars drop out.

**What the rebuild changes, things that appear, where the time goes (pass 328):** a line "Rebuild (pass 328)" in 45 notes; [`paging-what-pops-at-the-cell-edge.md`](paging-what-pops-at-the-cell-edge.md) as a proposal, counted again with hills and the sea in the way; [`hotfix15-webgpu-proof.md`](hotfix15-webgpu-proof.md) section 6 (s2005 on the Arc); a top 10 for each tier.

**The first places, the water cameras' test, what pops (pass 327):** [`first-ten-minutes.md`](first-ten-minutes.md), [`cameras-that-are-not-the-eye.md`](cameras-that-are-not-the-eye.md), [`paging-what-pops-at-the-cell-edge.md`](paging-what-pops-at-the-cell-edge.md).

**The first ten minutes, every other camera, the light judged (pass 326):** [`first-ten-minutes.md`](first-ten-minutes.md) (start page to Balmora, eleven places, what is in time for Christmas), [`cameras-that-are-not-the-eye.md`](cameras-that-are-not-the-eye.md) (map, figure, water, sky, shadows, rain shelter: which look reaches which, and the rule), [`pictures-2026-12-22.md`](pictures-2026-12-22.md) 1a (s2005 on `fa9f1157`), [`animation-smooth-transitions-blending.md`](animation-smooth-transitions-blending.md) (picked up again, with a draft).

**The real pictures judged, the cameras beside the main view (pass 325):** [`pictures-2026-12-22.md`](pictures-2026-12-22.md) (light, outdoors, the original beside ours, five side cameras, next ideas). Found: the white minimap, bloom's grey veil, the dark figure in storms, occlusion over fog, broken grass, surf on still water.

**What players see up close, five drafts, a roadmap (pass 324):** [`what-players-see-up-close.md`](what-players-see-up-close.md) (spells, blood, glow, ghosts, fog of war, fire and smoke, indoor god rays, doll, faces, hands, text: one verdict each), [`roadmap-after-christmas.md`](roadmap-after-christmas.md), [`upstream-rendering-since-fork.md`](upstream-rendering-since-fork.md) (Bullet, file by file), [`loading-archive-order.md`](loading-archive-order.md) step 4 (measured on the bench), [`hitches-streamed-reads-live.md`](hitches-streamed-reads-live.md) (what a long frame waits for), [`hotfix15-webgpu-proof.md`](hotfix15-webgpu-proof.md) section 5 (frame times corrected, s1726 explained).


**One draft order, voices finished, GPU time, moonlight (pass 322):** [`hotfix16-plan.md`](hotfix16-plan.md) section 8 (fourteen drafts, one order, checked on `03ed43bc2`; start with `hf16-0-head-tests.diff`, the branch itself fails three tests), [`hitches-streamed-reads-live.md`](hitches-streamed-reads-live.md) (every blocking read ranked; voice and music drafts finished, late lines decided), [`webgpu-gpu-time.md`](webgpu-gpu-time.md) (OT3-1893 drafted), [`low-tier-looks.md`](low-tier-looks.md) (low interiors drafted; s989 gets two rooms), [`night-light-from-masser.md`](night-light-from-masser.md) (row 65: the best look per millisecond left, and it saves time on moonless nights).

**Wrong numbers, wrong canvas, real hitches (pass 321):** [`canvas-size-one-owner.md`](canvas-size-one-owner.md) (the 36 MP canvas is the DPR applied twice; OT3-1799 hides it from the canvas but not from the engine; draft fix, **land before the hotfix 15 proof**), [`used-memory-rebase.md`](used-memory-rebase.md) (every `usedMb` conclusion: what falls, what stands, how to measure again), [`low-tier-looks.md`](low-tier-looks.md) (what low can afford on WebGPU, three next improvements; rows 63-64), [`hitches-streamed-reads-live.md`](hitches-streamed-reads-live.md) (78% of live hitches hold a blocked streamed read; voice lines lead; draft `v1-voice-no-block.diff`). s1712 rewritten in [`hotfix15-webgpu-proof.md`](hotfix15-webgpu-proof.md).

**Hotfix 16 stack tests fixed (pass 320):** [`hotfix16-plan.md`](hotfix16-plan.md) section 7 — r3-39 (distant land) broke two stale server tests (webgfxsettings composite map, webgpu-accept-sky s1002); `hf16-stack-r2.diff` corrected in place, test edits only; r2 + r5-50..52 apply on `5c64fa402` and add no server test failure (head's own `icu-once` failure remains).

**Grass ground tint draft (pass 319):** [`grass-ground-tint.md`](grass-ground-tint.md) — looks-gap item 2 as `r6-grass-tint.diff` (after r6-sea-wind): each groundcover instance carries the land VCLR colour under it (bilinear, `aTint` at location 5) and the frag multiplies it in like terrain; `[Groundcover] web ground tint`; exactly one new WebGPU program (`groundcoverTint=1`, perm check 211 -> 213 stage keys), syn-hooks 18/18, translate 12/12 (DECISIONS-PENDING row 62).

**Sea wind + far fade draft (pass 318):** [`water-sea-wind-far-fade.md`](water-sea-wind-far-fade.md) — items 1+3 of the looks gap as `r6-sea-wind.diff` (after r5-52): water.frag reads the existing `windSpeed` frame uniform for wave strength/speed/chop and fades the far normal past 6000 u; `[Water] web sea state`, `?seastate=`, `[fx] off seastate`; 0 new WebGPU keys (perm check 211 = 211), syn-hooks ok, 58 server tests ok (DECISIONS-PENDING rows 60-61).

**Looks gap vs modded desktop (pass 317):** [`looks-gap-vs-modded.md`](looks-gap-vs-modded.md) — after checking what notes and hotfix 16 already cover (distant statics, grass, sky packs, genmaps/PBR, MOP, lighting, storms), six gaps left: (1) sea state ignores the weather (water.frag constants; one uniform, no new WebGPU key, P1), (2) grass not tinted by the land's vertex colour (P1 once grass is default; one groundcover key), (3) far-sea normal tiling fade (with 1), (4) rain puddles (after OT3-1692), (5) dust in interior shafts, (6) full-moon shadows; all procedural, no licence needed

**WebGPU plan after hotfix 15 (pass 316):** [`webgpu-plan-after-hf15.md`](webgpu-plan-after-hf15.md) — passes 304-315 merged into 16 items (W1-W16) with dependencies, effort, rebake and proof; hotfix 16 = stability (key checker + missing keys, bloom static, maxBufferSize clamp, prewarm list fixes, RT OOM ladder + tab-kill marker, s1715 GUI probe, ALLOW_HIGHDPI call), hotfix 17 = memory and loading (CPU texture unref, per-cell prewarm, shipped baseline, low-tier memory, WGSL split); maintainer calls: W7 hi-DPI, W5 ladder R8/R10, W2a interim guard, W13/W14 config

**WebGPU per-cell prewarm (pass 315):** [`webgpu-prewarm-per-cell.md`](webgpu-prewarm-per-cell.md) — gaps in OT3-1792: prewarm once per boot only, untagged union, list frozen at 192 with stale keys, keyed by `__ENGINE_VER` (every C++ hotfix starts cold, old lists leak), nothing on a first boot, 1789 async uncapped; design: weak `omw_wgpu_cell_begin(tag)` before the ScopedLoads (tags `i:<cell>` / `x:<region>`), record keys *used* per tag (usedEpoch), v2 list with LRU (256 entries, 64 tags), storage key = WGSL hash, target filter; per-load hold (boot 3 s, known tag min(1.5 s, 60 ms x missing), none if <= 2 missing or unknown, 10 s session budget); one shared priority limiter with 1789; shipped `wgsl/prewarm-baseline.txt` from a per-tier harness tour (s1717), stamped by WGSL hash, verify WARN only; P2 after s1714 data, G3/G4 fixes P1-small

**WebGPU RT out-of-memory step-down (pass 314):** [`webgpu-rt-oom-stepdown.md`](webgpu-rt-oom-stepdown.md) — every render target with its size per tier (shadows T1-T3, post T4-T8, water/sky/ripple T9-T12); a `rt::begin/end` OutOfMemory+Validation scope at 5 call sites, with poisoned-target skip; ladder R1 MSAA off -> R2 shadow res halve -> R3 secondary shadow views off -> R4 scale 0.75 -> R5 water RTT halve/sky-only -> R6 SSAO/normals off -> R7 scale 0.5 -> R8 HDR off (reload) -> R9 shadows off -> R10 WebGL2 this tab only; target-aware start and budget hint; `omwWebGpuRtOom` never sticky, no 14-day lock, rung remembered 3 days per adapter; telemetry `rtOom=n:Rk:target`; boot-pending marker (one = R4+R2, two = WebGL2 this session); host-testable `omwRtChooseRung` + rtoom.test.ts; P1, 1.5-2 days, rebake

**WebGPU key-coverage checker (pass 313):** [`webgpu-key-checker.md`](webgpu-key-checker.md) — static node test (`keycheck.mjs` + `server/test/webgpu-keycheck.test.ts`): page tiers + a classified `?switch` table (lint fails on an unclassified switch) + a committed NIF tuple manifest, enumerated by engine rules (unit rule, alpha funcs, genmaps next-unit RG, enchant lowest unit, FORCE_OPAQUE, UV units) against `permutations()`; allow list that only shrinks; draft in `~/opentes3-work/gfx-diffs-combined/keychecker313/`: 71 sets, 52 missing on `433b19694`, 10 ms; P1, 1-1.5 days

**Generated relief judged on the retail textures (OT3-2510 to 2512, 2580, 2026-12-22):** [`materials-relief-judged.md`](materials-relief-judged.md): what was wrong, what is corrected in code (not baked), cost, `?relief=old`, and a parallax proposal with numbers.

**PBR-lite + generated maps default (pass 312):** [`pbr-genmaps-default.md`](pbr-genmaps-default.md) — the page defaults are already on (d683b2b17); PBR-lite needs no new WebGPU keys, but the stationary generated-normal keys (G1-G9: diffuse0+normal1 rz1, +gloss2, alpha-tested 516/518, dark/detail/glow/env + normal on the next unit, doll FORCE_OPAQUE) are still missing, so WebGPU revisits draw nothing; interim page guard `~/opentes3-work/gfx-diffs-combined/pbr312-wgpu-gennormals-guard.diff` (P1 before hotfix 15 reaches WebGPU clients); cost est. +1.0/+2.0 ms PBR (unmeasured), ~0 ms + 48/96 MB genmaps; s1280 proof poses

**WebGPU CPU memory (pass 311):** [`webgpu-cpu-memory.md`](webgpu-cpu-memory.md) — K1 for WebGPU: the bridge reads `osg::Image` bytes at record time (raw pointers), so release after the WebGPU upload with a refcount guard + reload branch; est. -80..-200 MB wasm (BC), more with replacers; correction: the 256 MiB arenas are GPU buffers (start 16/4/1 MiB), 0 wasm saving, arenas-by-tier drops to P3, clamp max to maxBufferSize (P2)

**WebGPU memory and RT failures (pass 309):** [`webgpu-memory-and-rt-failures.md`](webgpu-memory-and-rt-failures.md) — a live 9144x3936 (36 MP) canvas got past the page's 5.5 MP cap (find the path; clamp at `_omw_set_resolution` + per-target), RT out-of-memory error scopes with a fallback ladder (shadows/water/HDR/scale) not counted as device loss, boot-pending sticky mark for invisible tab kills, K1 for WebGPU + arenas by tier, WGSL split by family (P2)

**Hotfix 15 WebGPU proof plan (pass 308):** [`hotfix15-webgpu-proof.md`](hotfix15-webgpu-proof.md) — per fix OT3-1787..1794 + the permutation batch: proving scenario, probe values/log lines, readiness-audit thresholds; new specs s1711 (wgsl-miss fallback), s1712 (16k canvas), s1713 (quiet join, if s178 lacks it), s1714 (prewarm two boots), s1715 (Options pins), s1716 (flora + spell VFX keys); one lane on the Arc

**WebGPU non-object coverage (pass 307):** [`webgpu-coverage-nonobject.md`](webgpu-coverage-nonobject.md) — terrain (incl. generated normals), water (all tier/realism/blur combos), sky, weather particles and the omwfx chain are covered on the hotfix 15 defaults; gaps: Frost/Lightning Shield VFX (additive+dark, UV `0,1`), Alteration/Mysticism area VFX (additive+env@3 TexMat `0`, additive+dark), bloom's static uniforms (HUD edit drops the chain), groundcover+generated normals (grass off by default); exact keys listed.

**WebGPU permutation scan (pass 306):** [`webgpu-permutation-scan.md`](webgpu-permutation-scan.md) — every retail NIF (7,318 files, 34,762 drawables) against the hand list: 96.8% covered; 10 missing keys led by blend+test GEQUAL flora/trees (1,007 drawables, 72 meshes); the list's `diffuse+glow` (emissive unit 0) and `diffuse+env` (env unit 0) never occur in a NIF (real units 1 and 3); +~0.7-0.95 MB br to add

**WebGPU coverage gaps (pass 305):** [`webgpu-coverage-gaps.md`](webgpu-coverage-gaps.md) — top causes of WebGPU "meshes missing": in-game Options (max lights, Lighting reset to 16, clamp/falloff/PPL/clustered, water toggles) change global defines the corpus never has and persist; generated normal maps have no stationary key; NIF combos outside the hand list; retail texture formats all handled (BC4/5/BC7 mods only)

**Round 5 (pass 302):** [`round5-interior-lighting.md`](round5-interior-lighting.md) — interiors at night: lamp ambient wrap (0 ms, 0 keys) first, `?lightquad` fixed to the bulb form (today's switch burns out more), shadow aimed from the lamps; probes later, point-light shadows no (DECISIONS-PENDING rows 50-54). **Pass 303:** rows 50-52 decided yes for hotfix 16; drafts `r5-50-lampamb`, `r5-51-lightquad-fix`, `r5-52-actorshadow-lamps` stack after `hf16-stack-r2` ([`hotfix16-plan.md`](hotfix16-plan.md) section 7)

**Syntax gate (pass 301):** [`syntax-gate-clang.md`](syntax-gate-clang.md) — `SYN_CLANG=1 syn-hooks.sh` adds a clang 21 pass (unpacked, no install); reproduces the cfa497a37 bake break; hotfix 16 stack + findings 297/298: 56/56 ok, no clang-only error

**Round 4 (pass 296):** [`round4-candidates.md`](round4-candidates.md) — top 4: procedural groundcover from the player's vanilla flora (0 WebGPU keys, licence clean), sun contact shadows, indoor light shafts on mid (godrays interior branch, built), night glow via bloom (DECISIONS-PENDING rows 45-49); water SSR stays later.

**Round 3 (pass 293):** [`round3-candidates.md`](round3-candidates.md) — top 6 after round 2: distant land quality, wind sway, shoreline tint, night sky, SMAA 1x, groundcover spike (DECISIONS-PENDING rows 39-44). **Pass 294:** rows 39-43 decided yes (hotfix 16); ready diffs `r3-39-distantland`, `r3-40-wind`, `r3-41-shore`, `r3-42-stars`, `r3-43-smaa` in `~/opentes3-work/gfx-diffs-combined/` (apply in that order).

### Top 10 of pass 322 (, 2026-12-22, head `03ed43bc2`)

**Where things stand.** Live: hotfix 13 (engine `541aa95e601e`) plus the live-config WebGPU default (row 29).
**Hotfix 15 (built, proof window open):** rank1-all, god rays + haze, real water/HDR/eye adaptation/SSAO, iGPU cap,
materials warm-up, SW2 PCF (`876bad92d`), skin wrap+rim (`2107d6268`), and the WebGPU readiness fixes OT3-1787 (wgsl-miss
falls back to WebGL2), 1788 (sky maskMap default), 1789 (async pipelines, <= 2 sync/frame), 1790 (16k texture limit),
1791 (boot-quiet AI), 1792 (localStorage pipeline prewarm), 1793 (health telemetry), 1794 (Options pins), plus the
permutation batch (pass 305-307 keys). Proof plan: [`hotfix15-webgpu-proof.md`](hotfix15-webgpu-proof.md).
**Hotfix 16 (approved, drafted):** distant land, wind, shore tint, stars, SMAA, contact shadows, interior shafts on mid,
grass default (decision after the 15 trial), lamp ambient, lightquad fix, lamp-aimed actor shadow ([`hotfix16-plan.md`](hotfix16-plan.md)).

**Re-rank rule:** stability on WebGPU first (a failure there is a blank world), then what live data shows players hit most,
then looks. Drafts are in `~/opentes3-work/gfx-diffs-combined/`; all of them wait for review, none is committed.

| # | item | kind | effort | state | source |
|---|---|---|---|---|---|
| 1 | **Prove the WebGPU stability set on one bake**: missing keys (OT3-1800, 1833-1835), out-of-memory ladder (1822), tab-kill marker (1732), prewarm list (1836), kept draws without shadows (1874), smaller start memory (1820), one canvas owner (1892) | stability | one bake and sweep | all merged on ot3-fan-hf15scen, unproven | [`webgpu-plan-after-hf15.md`](webgpu-plan-after-hf15.md) |
| 2 | **Voice lines never freeze the game** (OT3-1124), then music (OT3-1657) | hitches | land two drafts + proof | `v1-voice-no-block-r2.diff`, `v2-music-no-block.diff` | [`hitches-streamed-reads-live.md`](hitches-streamed-reads-live.md) |
| 3 | **GPU time on WebGPU** (OT3-1893) | measurement | land a draft | `g1-gpu-time.diff`; on the same bake as every look below, or their cost stays a guess | [`webgpu-gpu-time.md`](webgpu-gpu-time.md) |
| 4 | **Low tier interiors** | look, saves CPU | land three drafts + s989 pair | `r5-50`, `look-OT3-1672`, `low-interiors` | [`low-tier-looks.md`](low-tier-looks.md) |
| 5 | **Night light from Masser** (OT3-1142, 1331), every tier | look, saves the shadow pass half of the night | land a draft + s1280 pair | `r7-moon-light.diff`, row 65 | [`night-light-from-masser.md`](night-light-from-masser.md) |
| 6 | PBR-lite + generated maps on WebGPU: proof | look | proof only | the missing keys are in (OT3-1800, 1834) | [`pbr-genmaps-default.md`](pbr-genmaps-default.md) |
| 7 | Travel prefetch, which also names actors' skeletons and body parts (OT3-1697) | hitches | land a draft | `t012-travel-prefetch-r3.diff`; measure it after OT3-1677, 1922 and 1951, which take part of its gain | row 24 |
| 8 | Measure memory again, then free the texture copies by default (OT3-1653) and set the budgets | memory | one bake, 3 runs | `?wgunref=1` merged | [`used-memory-rebase.md`](used-memory-rebase.md) |
| 9 | Per-cell prewarm and shipped baseline (W10, W11) | hitches | 2.5-3 days | only 10% of live hitch windows made a new pipeline, before OT3-1789 | [`webgpu-prewarm-per-cell.md`](webgpu-prewarm-per-cell.md) |
| 10 | Local-map redraw off the crossing frame (OT3-1526) | hitches | on ot3-january, wants a bake | est. 1-3 ms; `?mapdraw=4` for the comparison | row 7 |

**Moved since pass 321.** Out: old 1 (the canvas owner landed; its proof is in rank 1). In: 5. Up: GPU time 5 -> 3, because it is drafted
and every look after it needs it on the bake. Voices 3 -> 2 with music added.


The old ranked top 10 (pass 61) stays below as history. Superseded parts: rank 6's OT3-1110 HDR steps are now
applied (hotfix 13, off by default); rank 3's AA pass is live since release 5; rank 1, 4, 7, 8 and 10 patches
moved into `APPROVE-PATCHES.md` / `DECISIONS-PENDING.md`, which are current. Each rank's notes are in its area above.

**Pass 267 audit (2026-12-09, head `9566236db`): shipped vs open** (superseded by section 1a; row 2 landed `3cf6baf4a` since). Every top-10 rank and DECISIONS-PENDING row was checked against `git log OpenTES3` (ticket id) and `git grep` of its page flag. All hashes below predate hotfix 13 (engine `541aa95e601e`), so they are live.
- **Already live, only a proof run left** (list: `~/opentes3-work/gfx-proof-only.txt`): rank 3 / row 18 AA checks (`aaacef533` `686f6bdb5` `5337d9aed` `d120f037c`; s1068); rank 5 dark-to-light detectors OT3-1106/1105 (`f2116e11d` `a86687cce` `0a770f4b1`; s1280 runs A-D); rank 9 actor-draw counter OT3-1108 (`67bed471d`) and stable light cut OT3-1071/1049 (`980a6a6b0`; s990 `MEASURE_LOOK_TICKETS=1108`); rank 4 sizing switch `?norefr=1` (play/index.html since `1c315f56f`; s994 `S994_QUERY=norefr=1` vs empty); rank 10 CM1 switch `?complevel` OT3-917 (`4301e40ad`; s990 `MEASURE_LOOK_TICKETS=955`, variant `high-complevel1`: the plan files it under OT3-955, a filter of 917 selects nothing); textures OT3-1070 mips (s1281 `S1281_PASSES=0,1`, pass 266). Env and verdict bars per run: `~/opentes3-work/gfx-proof-verdicts.md` + `gfx-proof-env.sh` (pass 268).
- **Already live, nothing to run:** rank 6 dither OT3-1104 (`2167297cd`) and OT3-1110 HDR steps (`6ee20c692`, `1bd7910d8`, off by default).
- **Partly on OpenTES3, not the diff:** rank 2 has OT3-1499's hang memory (`712d070bf`) and OT3-1500's WGSL rebake guard (`a0fb5f0a1`), but the IG1/IG4 cap (`?igpucap`) is not in the code: row 2 stays open. Row 23 has its proof scenario s1611 (`b1da83bb4`) and row 24 its s1612 with `pftravel` (on OpenTES3), but neither engine diff: both stay open. Row 20 OT3-1450's three commits (`7bf333b50` `cfb4e2da0` `cd39fe748`) are the pair-keep/query plumbing, not option (b): open. OT3-1269/1188 are only named in `d3330b62e` as left out: row 4 stays open.
- **Confirmed open (no flag in the code):** rank 1 (`glglue`, the six rank1 flags; `wgfastbind`/`lightsets` appear only as harness query strings), rows 3-9, 10-17, 21, 22 (`ws12`), 25, 26 (`pe1`), 27 (`tx1`/`texMb`), rank 4's port itself (OT3-1529), rank 7, rank 8 (`nativeui`), rank 10's LM1/PL1/OT3-1530 S bundle.

**Rank 1 apply status (pass 245, head `c370389b5`):** `rank1-all.diff` (SG1+BR1+UA1+GG1/GG2+AU1+WT1 = OT3-1513, 1514, 1510, 1506, 1502, 1503; `fb4978c9dfe0`) applies clean,
syntax ok on all 9 touched C++ files with and without test hooks; standalone pass-10x diffs are superseded (table in
`perf-osg-patch-bundle-fl1-sg2-ua1b.md`). Ready for the next engine bake; not baked. FL1 (OT3-1505, ICO flush, OSG patch) is **not** in the diff; its own draft OSG hunk is `~/opentes3-work/gfx-diffs-combined/fl1-osg.diff` (pass 248, sha `8eabff04dcaa`, + static test draft), for the builder bundle (rebuild steps in the bundle note). Hotfix-14 proof plan (s989 + s1280, same-bake OFF/ON, 1 lane, rollback per part): [`hotfix14-rank1-proof-plan.md`](hotfix14-rank1-proof-plan.md), ids in `~/opentes3-work/hotfix14-graphics-proof.txt`.

**Rank 2 refresh (pass 249):** `rank2-all.diff` (superseded by `rank2-all-r2.diff`, landed `3cf6baf4a`; `6627337eabc9`, OT3-1499 IG1/IG4 + OT3-1500 FX1) applies clean on HEAD alone and on rank 1; gpu-class.test.ts 4/0 on a scratch apply; AMD APU gap already closed in it. Page/server only, still awaiting the maintainer; not applied. Details: [`perf-integrated-gpu-shadow-cap.md`](perf-integrated-gpu-shadow-cap.md).

**Rank 3 refresh (pass 250, head `5670a9cc4`):** the post-process AA pass is live since release 5 and its s1068 checks AA1-AA4 (OT3-1283/1289/1295/1300) all landed (`aaacef533`, `686f6bdb5`, `5337d9aed`, `d120f037c`); no ready diff is left (the `rank3-aa-checks.pre*.diff` copies are superseded and no longer apply). edgeaa.test.ts 21 pass 0 fail 1 skip on head. No AA shader change since; the last s1068 run is `sweep-bada13b8`, so the OT3-1300 close-NPC and Mages-night views are still unrun: the next s1068 (1 lane) is the only open item. DECISIONS-PENDING.md now carries a per-row status (pass 250).

---

# Full history (chronological)

## Status at a glance (2026-12-04, pass 207): original text

- **Applied on OpenTES3 for hotfix 13 (graphics-related, all awaiting the engine rebake + bake/sweep):** the Group C
  batch (stranded int-gfx work, pass 205/206), OT3-1110 HDR steps 2-4 (`1bd7910d8`, off by default), OT3-1185
  first-person fix (`d3330b62e`), OT3-1202/1220 blood (s1580), OT3-1538 fades/light (s1545, s1581), OT3-1649 WebGPU
  pipeline counters, OT3-1655 page memory watch. Proof list: `~/opentes3-work/hotfix13-graphics-proof.txt`
  (s990 measured looks, s1280 interiors, a default-look sweep). The interior HDR look waits for OT3-1194
  (`rank6-parity.diff`).
- **Waiting on the maintainer:** 8 ready patches plus K34 (low-tier caches) and K1 (unref image), and 7 look
  diffs (one page: `APPROVE-PATCHES.md`; look calls are the tickets named "LOOK CALL:").
- **Plans only (no diff applied):** OT3-1412 eyeshine (`look-OT3-1412-plan.md`), OT3-1649 part 2, the
  loading-screen pipeline prewarm (`webgpu-pipeline-prewarm-plan.md`).

- **Approve the six ready patches (one page, pass 118): `APPROVE-PATCHES.md`**
- **Maintainer summary (Dec 2026, passes 42-75): `SUMMARY-2026-12.md`**

The research notes were converted into Plane tickets twice on 2026-12-01, both times on the maintainer's word
(`STANDING-INSTRUCTIONS.md`): the first batch (OT3-1104 to OT3-1161, 28 notes) and the second batch (OT3-1169 to
OT3-1359, 163 new tickets from 46 notes). Each ticket is a child of OT3-1065 in Backlog and carries its item's
what, why, how-to, cost per tier, risks and rebake needs in full; the second batch is in module "22 Built-in
performance" (OT3-1189 in "25 WebGPU renderer migration"). Look calls the maintainer must judge start with
"LOOK CALL:" in the ticket name. All converted notes are in `archive/`. `SESSION-LOG.md` keeps the newest research
passes and the queue, `SESSION-LOG-ARCHIVE.md` passes 1 to 25. New research goes into new notes in this directory,
each with its own "📎 <file>" comment on OT3-1065, and is listed at the end of this file.

Priorities: P0 = urgent, P1 = high, P2 = medium, P3 = low.

## Ranked top 10 (pass 61; partly superseded, see the note at the top)

Re-ranked by pass 61 (2026-12-04) to place pass 60's upstream ports; ranks 1-3 and the order of the rest from pass 52
stand (perf first, then the look; every item fits [`perf-budget.md`](perf-budget.md)). Reasoning:
- **OT3-1529 at 4:** its estimated saving (1.5-4 ms on water views) is as large as any single rank-1 item and helps
  every tier, but it is effort L with a waterline look call, so it goes after the cheap no-look-change savings
  (1), the integrated-GPU hang (2) and the AA pass already running (3), and ahead of the look-only work. Item 25
  sizes it: under 0.8 ms it drops out of the top 10.
- **OT3-1530 split:** !5509 rides rank 1 with UA1 (same uniform walk, do it first or together); the S bundle joins
  rank 10 (mostly LOD/paging/sky/NIF look fixes, no measured cost, all S, one bake).
- **Textures (old 8) leave the top 10:** OT3-1070/1069 are live; only their runs (pending items 6, 7) are left.

| # | what | tickets |
|---|---|---|
| 1 | Per-frame CPU savings bundle (table below): atomic OSG ref counts, the WebGL2 uniform walk, stable light StateSets, WebGPU bindResources fast path, GL glue, WebGPU timers off, OpenAL listener, ICO flush. About 5.6-7.5 ms a frame on WebGL2, 4.5-6.9 ms on WebGPU, no look change (plus upstream !5509, samplers set once per program, ported with UA1: OT3-1530 part 2). Pass 244 refresh: still unapplied; AU1 shrank (OT3-1166 throttles a still listener), UA1 grew (material-class uniforms) | OT3-1530, OT3-1162, OT3-1507, OT3-1510, OT3-1513, OT3-1514, OT3-1506, OT3-1503, OT3-1502, OT3-1505 |
| 2 | Integrated GPUs safe: cap them at 2048 shadows and vd 12288 (OT3-1499's device hang), adapter class on the telemetry line, a first-frames watchdog; GPU-aware tier and CPU/GPU telemetry; keep every shader FXC-clean | OT3-1499, OT3-1134, OT3-1074, OT3-1500, OT3-1239 |
| 3 | Post-process AA pass: runs since release 5 (31-50% fewer hard steps, cost inside the noise); s1068's detector fixes (spec: pass 54, `archive/aa-release-5-measured.md`) | OT3-1068, OT3-1283, OT3-1289, OT3-1295, OT3-1300, OT3-1214 |
| 4 | Water refraction without the RTT (upstream !5501 + !5678, !5691): one whole scene cull+draw less wherever water is in view, est. 1.5-4 ms on coasts and in Vivec; effort L, LOOK CALL at the waterline; sized by pending item 25 (`?norefr=1`). Spec and 5-step port plan (pass 126): `upstream-refraction-rtt-removal.md` | OT3-1529 |
| 5 | Settle "dark to light": detectors and hooks are in hbada13b8; what is left is s1280 runs A-D and their read (spec: pass 54, `archive/lighting-dark-to-light-s1280.md`) | OT3-1106, OT3-1105 |
| 6 | Night posterization and the tone base: dither (shipped, 2167297cd), then an RGBA16F scene and a filmic curve (in, off: 6ee20c692); dawn/dusk colour curves eased and mixed in linear light (zero frame cost; TD1+TD3 ready patch `rank5-tod.diff`, pass 115; TD2 look call) | OT3-1104, OT3-1110, OT3-1515 |
| 7 | The original's clamps and distances back (free, no new look): interior fog, the exterior lamps' day cap, sea-glow lights, particle lighting, the underwater range, self-lit creature effects; interior water without the fake sun glint (spec pass 55, bundle table in `water-interior-fake-sun-glint-lamps.md`). The six clamps are a ready patch, `rank6-parity.diff` (pass 116, one engine commit, every piece switchable; OT3-1312 summon paths confirmed in the BSAs, pass 117); IW1 is its own ready patch, `rank6b-iw1.diff` (pass 117, `?iwglint=0`) | OT3-1194, OT3-1269, OT3-1171, OT3-1188, OT3-1326, OT3-1312, OT3-1517 |
| 8 | HiDPI sharpness of the vanilla UI: native canvas with the budget moved to the scene render scale, fonts re-rasterised on a scale change, the inventory doll and race preview at device resolution with AA (zero per-frame cost); spec pass 56 in both UI notes, screenshots by the new s1285. HU1 is a ready patch, `rank7-hidpi-hu1-r2.diff` (pass 264, rebuilt on OT3-1698 `omwRenderSize`, `?nativeui=0`) | OT3-1521, OT3-1519 |
| 9 | Actor draws and lights: the counter (OT3-1108) and the stable cut (OT3-1071/1049) are in, never measured; run look-ab 1108 and decide one draw per NPC body (OT3-1114) on it; cut classes so water and negative lights lose first (OT3-1191). Spec: pass 57 in `archive/actors-npc-draws-skinning.md` and `archive/lights-sea-glow-blue-coast-refs.md` | OT3-1108, OT3-1114, OT3-1071, OT3-1049, OT3-1191 |
| 10 | Land and distance: composite map level 1 (CM1, a page default, A/B runnable now) with height-blended terrain transitions; distant lamps paged (PL1); the local-map crossing draw once (LM1+LM4; exact diff `rank10-localmap.diff`, pass 130, eighth approval patch). Spec: pass 57 in `terrain-composite-map-lod-border.md`, `paging-lamps-banners-beyond-active-grid.md`, `perf-local-map-rtt-cell-crossing.md`; plus upstream's small fixes (OT3-1530 S bundle: paging LOD !5470/#9252, NiLODNode overlap !5401, terrain preload !5532/!5554, sky !5636/!5608/!5689, NIF bundle, fog !5739, !5536), one bake, each S effort. Spec: `upstream-rendering-since-fork.md`. Low tier (pass 64, `perf-low-tier-budget-review.md`): HB1 and PL1 default on mid/high only, CM1 per item 17 | OT3-1530, OT3-1394, OT3-1406, OT3-1526, OT3-1391, OT3-917 |

**Pass 266:** missing mips (roadmap rank 1) are already live as OT3-1070, only s1281 is left; TX1 texture-bytes counter drafted (`tx1-texture-bytes.diff`, OT3-1724, DECISIONS-PENDING row 27).

**Pending runs:** every harness run the top 10 asks for (s1280 A-D, s990 A/Bs, s1281, s1283, s1068 gate, s1285 HiDPI, s989 `?norefr=1` item 25)
is one batch with commands, images, expected output and disk in `SESSION-LOG.md`, pass 56.

Also open, not ranked: textures measure-only (OT3-1070 and OT3-1069 are Shipped; their measurements are pending items 6, 7), (the free demo is already out of openmw.data: OT3-1072 in link-openmw.sh, guarded at link; pass 75), the world map (OT3-1520), the
bake order and realism track below.

### Per-frame CPU savings from passes 42-48 (pick an order)

Estimates from the Dec 1 frame profiles (A750 laptop; slower CPUs save more). Every item is cost-saving, so it is
on for every tier ([`perf-budget.md`](perf-budget.md)). The savings overlap a little (all touch cull/draw), so do not add them blindly;
measure each with s989 on both renderers. "Rebake" = engine rebake only; "OSG" = a patch in `deps/src/osg` plus
`build-deps.sh osg`, a builder image rebuild, then the rebake.

| order | ticket | change | WebGL2 ms | WebGPU ms | needs |
|---|---|---|---|---|---|
| 1 | OT3-1162 / OT3-1507 | atomic OSG ref counts (builder already rebuilt, `cf9663efbbce`); add the RC2 guard | 0.7-1.0 | 0.7-1.0 | rebake only (builder done) |
| 2 | OT3-1510 | UA1: WebGL2 uniform walk down to the WebGPU slot path | 2.5-3.0 | 0 | rebake (option b: OSG) |
| 3 | OT3-1513 | SG1: stable per-camera light StateSets (no StateGraph churn; exact diff, pass 100); SG2 +0.3-0.5 | 1.0-1.4 | 1.0-1.4 | rebake (SG2: OSG) |
| 4 | OT3-1514 | BR1: bindResources same-StateGraph fast path (exact diff, pass 101) | 0 | 1.5-2.5 | rebake |
| 5 | OT3-1506 | GG1/GG2: emscripten GL glue (`glBindVertexArray` getParameter, uniform arrays) | 0.6-0.8 | 0 | relink + rebake; exact diff ready (pass 103) |
| 6 | OT3-1503 | WT1: WebGPU per-draw timers off in production (exact diff, pass 100) | 0 | 0.5-0.7 | rebake |
| 7 | OT3-1502 | AU1: OpenAL listener walk over playing sources only | 0.4-0.9 | 0.4-0.9 | relink (`--js-library`) + rebake; exact diff ready (pass 104) |
| 8 | OT3-1505 | FL1: ICO `flushDeletedGLObjects` only when something was deleted | 0.4 | 0.4 | OSG |

**Pass 53: every item above except 1 (done in the builder) and 8 now has an implementation spec** (files and functions
with line numbers, the change, rollback switch, parity check, ms target, risks) in its note's "Implementation spec"
section and as a comment on its ticket. Rank 2's OT3-1499 (IG1+IG4, page only) and OT3-1500 (FX1+FX3, tooling) too.
Suggested first engine bake: WT1 + SG1 + BR1 + IG1 + FX1 (smallest, no relink), then UA1, GG1/GG2 and AU1 (relink).

Totals if all land: about 5.6-7.5 ms on WebGL2 and 4.5-6.9 ms on WebGPU. Items 1, 3, 4, 6 fit one engine bake;
2, 5, 7 the same bake if no OSG option is taken; 8 (and UA1-b, SG2) rides the next builder rebuild, specified as one patch in `perf-osg-patch-bundle-fl1-sg2-ua1b.md`.

## Apply order and combined check (pass 104: WT1, SG1, BR1, GG1/GG2, AU1)

The five exact diffs live in their notes ("Ready-to-apply diff"); copies and the combined WT1+BR1 diff are in
`~/opentes3-work/gfx-diffs-pass104/`. Checked at 963739935 on one `git archive` copy (wasm-build, openmw/apps,
openmw/components, settings-default.cfg, play/index.html):

| diff | ticket | files | conflicts with |
|---|---|---|---|
| WT1 | OT3-1503 | wg_perf.hpp, wgpu_scene.cpp, test/wg_perf_test.cpp | BR1 (same three files) |
| SG1 | OT3-1513 | lightmanager.{hpp,cpp}, shaders.hpp, settings-default.cfg, renderingmanager.cpp, play/index.html | none |
| BR1 | OT3-1514 | wg_perf.hpp, wgpu_scene.{hpp,cpp}, osg_wgpu_bridge.cpp, wg_glquiet.{hpp,cpp}, test/wg_perf_test.cpp | WT1 |
| GG1/GG2 | OT3-1506 | js/omw_gl_glue.js, link-openmw.sh | none (AU1 touches link-openmw.sh in other places) |
| AU1 | OT3-1502 | js/omw_al_glue.js, link-openmw.sh | none |

- **Order:** WT1, then BR1 with `patch -p1 -F3` (not `git apply`: three hunks need fuzz, wg_perf.hpp hunk 1,
  wgpu_scene.cpp hunk 10 and wg_perf_test.cpp hunk 4; the `?wgfastbind` read lands right after WT1's
  `?wgperf` block, both test calls reach `main()`), or apply `wt1+br1.diff` with `git apply`. SG1, GG1/GG2 and AU1
  then apply cleanly with `git apply` in any order (GG1 before or after AU1 both checked).
- **Combined result:** 14 files, +623/-42; `bash -n link-openmw.sh`, `node --check` on both glue files; the
  combined `wg_perf_test.cpp` compiles `-std=c++17 -O1 -Wall -Wextra -Werror` with ASan/UBSan and runs
  **34883 checks, 0 failed**. Not compiled on the host: `wgpu_scene.cpp`, `osg_wgpu_bridge.cpp`, the SG1 OSG files
  and the glue against emcc (the bake is the compile).
- **One bake carries all five:** an engine rebake with the relink (`link-openmw.sh` runs in every engine bake, so
  GG1/AU1 need nothing extra) and `OMW_WEBGPU=1` as today; no peer change, no OSG builder rebuild (SG2, UA1-b and
  FL1 stay for the builder bundle). Every item defaults on and has its own off switch: `?wgperf=0|1`, `?wgfastbind=0`,
  SG1's `?lightsets=0` / `[Shaders] web stable light sets = false`, `?glglue=0|check`, `?alglue=0`; build-time `OMW_GL_GLUE=0`,
  `OMW_AL_GLUE=0`.
- **Parity runs on that bake (before default-on is trusted):** s989/s990 with `?glglue=check` (zero `[gl] glue ibo
  mismatch` lines; load/save, cell change, main menu); the WebGPU visual-parity pair with `?wgfastbind=0` vs default
  and WT1's timers off (no pixel diff beyond the usual noise); SG1's light A/B stills (s1285 set) with the switch
  off vs on; AU1 a Balmora walk plus the Ghostfence hum with `?alglue=0` vs default; then one `frame-profile.mjs`
  2-minute walk per renderer for the ms column above. A failing item is switched off by its URL flag in the page
  defaults, not reverted, so the other four still ship.

### UA1 against the five (pass 108)

UA1 (OT3-1510) steps 1-3 combined (`~/opentes3-work/gfx-diffs-pass108/ua1-step1-3.diff`, 10 files, +549/-135:
`fast_uniforms.{hpp,cpp}`, `osg_gl_fastleaf.cpp`, `osg_wgpu_bridge.cpp`, `link-openmw.sh`, `wg_leaf_test.cpp`,
`play/index.html`, `webgpu-perf`/`webgpu-wgsl` guards, new `glleaf-page.test.ts`), checked at `e3832514f`:

| diff | shared files with UA1 | textual conflict |
|---|---|---|
| WT1+BR1 | `osg_wgpu_bridge.cpp` (BR1 arms its gate in `WgRenderLeaf::render`) | none: `git apply` clean in either order |
| SG1 | `play/index.html` | none |
| GG1/GG2 | `link-openmw.sh` | none |
| AU1 | `link-openmw.sh` | none |

- All six apply with `git apply` with UA1 first or last; `bash -n link-openmw.sh` passes on the result.
- **Measurement overlap, not a conflict:** GG1/GG2 and UA1 both cut WebGL2 `glUniform*` cost (GG1 the glue per
  call, UA1 the number of OSG walks/finds). In one bake, A/B each with its own switch (`?glglue=0`, `?glleaf=0`)
  against both on, or the ms column double counts. UA1's parity uses `?glcount=1`, which GG1's glue does not change.
- UA1 needs an engine rebake only (no builder rebuild), so it can ride the same bake as the five.

### The combined patch (pass 109): the one artefact to approve

`~/opentes3-work/gfx-diffs-combined/rank1-all.diff` (README beside it: off switches, parity runs) holds all six:
WT1+BR1, SG1, GG1/GG2, AU1, UA1 steps 1-3, in that order, at `6d5dd4eb3`; 23 files, +1481/-196, `git apply --check`
clean on a fresh `git archive` copy.
- **Found on the combined tree:** BR1 left 9 static guards in `webgpu-perf.test.ts` stale (7 perf-line format
  regexes without BR1's `fastBinds= fastBlocks= fastGroups=` tail; the OT3-1023/1025 block-loop slices, cut short by
  BR1's `ringBuffer` move and fast-path `++perf.uniformBlocks`; the OT3-1029 leaf regex, broken by BR1's
  `gLastDrawnLeaf = nullptr`). Pass 104 never ran webgpu-perf on the BR1 tree. The patch carries the guard fixes.
- **Checks on the applied copy:** webgpu-logic + webgpu-perf + webgpu-wgsl + renderer-select + glleaf-page +
  webgpu-opaque-depth 143 tests, 135 pass, 0 fail, 8 skip (naga/glslang/host expander not built); wg_perf_test
  34883/0 and wg_leaf_test 1758562/0 (-O1 -Wall -Wextra -Werror, ASan/UBSan); `bash -n link-openmw.sh` rc 0;
  `node --check` both glue files rc 0; host `-fsyntax-only` rc 0 on fast_uniforms.cpp, osg_gl_fastleaf.cpp,
  osg_wgpu_bridge.cpp, wgpu_scene.cpp, wg_glquiet.cpp, lightmanager.cpp. renderingmanager.cpp (SG1's one line) needs
  SDL headers the host lacks (HEAD fails the same); the bake compiles it.

### Rank 2 combined patch (pass 110): integrated-GPU safety + FXC guard

`~/opentes3-work/gfx-diffs-combined/rank2-all.diff` (now `rank2-all-r2.diff`, landed `3cf6baf4a`; README section beside rank 1's): IG1 + IG4 (OT3-1499) and FX1
(OT3-1500) at `016075b9b`, 6 files +307/-4, `git apply --check` clean on HEAD and on top of `rank1-all.diff`.
Page + server + bake tool only, no C++. Off: `?igpucap=0`, `OMW_WGSL_FXC_CHECK=warn`. New tests fail before;
105 tests 0 fail on HEAD+rank2, 187 tests 0 fail on HEAD+rank1+rank2, tsc clean.
- **Finding:** the Arc A750 reports `intel/gen-12hp`, not `xe-hpg`: the spec's classifier would have capped the
  harness. Fixed in the patch (fixture pins it).
- **Finding:** every local WGSL bake (main checkout and 13 worktrees) predates OT3-1498's bloomlinear fix and still
  holds the 3 FXC-broken modules; the next bake must rebake the WGSL. Prototype bakes add ssao +3, volfog +1,
  hdr +2, intgfx +6 hits: FX1 is the guard those tracks need before they land.

### Rank 3 patch (pass 114): s1068's edge-AA checks AA1-AA4, harness only

`~/opentes3-work/gfx-diffs-combined/rank3-aa-checks.diff` (README section): AA1 OT3-1283, AA2 OT3-1289, AA3 OT3-1295,
AA4 OT3-1300 at `ae643d672`, 3 files (`wasm-build/edge-aa.mjs`, `s1068-edge-aa.mjs`, `server/test/edgeaa.test.ts`),
`git apply --check` clean on a `git archive HEAD` copy; no file shared with ranks 1-2. **No bake**: runs on the current
images. Off: `EDGEAA_STILL=0`, `EDGEAA_HUD2=0`, the `sparse` flag, `EDGEAA_VIEWS`. 5 new tests + the plan test fail
before; applied edgeaa.test.ts 19 pass 0 fail 1 skip, tsc clean.
- **AA1 look call (maintainer):** implemented the spec default (fail only over 3% AND over 12 levels); the 4% line is
  `EDGE_ALT_4PCT`, a one-word swap in `doView`.
- **AA4 partial:** coast zoom and `seyda-street-night` (23:00) are in; `seyda-fargoth-close` and `balmora-mages-night`
  need a recorded close pose and an interior entry in s1068: follow-ups on OT3-1300.

## Bake order (from `archive/order-of-work-top10-realism.md`)

- **A (release 5):** `e0a2ba654` (AA actually runs), plus OT3-1069 A1 and A2 (atlas accepts 8 px mip chains; rejection counters). Judged by s1068 on/off per tier with no parse errors, s1283 with A3, and s1281.
- **B (measure first):** budget step 1 (`gpu=`, `px=`, `ss=`, `bound=`), OT3-1134, OT3-1105, OT3-1108, quality preset Q1 and Q2, interior fog F1. Judged by unit tests, s1280 night runs, the preset scenario, and a week of live `bound=` data.
- **C (CPU back):** OT3-1114, OT3-1125, OT3-1127 (after B's `bound=`); WebGPU round 11 runs on its own track. Judged by s989 on both renderers at Seyda Neen, Balmora and Vivec, s1280, and OT3-1108's counter.
- **D (tone base):** OT3-1104, OT3-1110 (RGBA16F on mid/high plus the curve with the E4 rule), F2, NH1, SN1. Judged by s990 look A/B, s1280 night, and s989 cost.
- **E (free realism, every tier):** E1 (OT3-1186; OT3-1119 was its duplicate, Cancelled), S1-S3 (OT3-1141), N1-N3 (OT3-1142), clouds C1, water A1/A2/A4 (OT3-1147), foliage V1/V3a, windows W1/W4, lava L1 and L2, effects S2/S3. Under 1 ms together on the reference integrated GPU, with one WG5 regeneration.
- **F (mid):** OT3-1133 half-res SSAO, OT3-1145, OT3-1157 (look call on stills first), PBR-lite plus glass/metal classes, OT3-1152, skin K1, sway. 3-5 ms on the reference integrated GPU.
- **G (high):** GTAO, OT3-1115, OT3-1107, OT3-1109, OT3-1153, hair K2/K3, clouds C2/C3, F4, OT3-1129 (licence first), OT3-1158 (legal call first). Discrete and M4-class GPUs only.
- **Critical path:** A → B → D → E → F → G, with C beside D and E. Nothing GPU-heavy (F or G) before B: today's tier puts an Intel UHD 630 on high.
- **Effort:** B 4-6 agent-days, C 2-3 weeks, D 1-1.5 weeks, E 1.5-2 weeks, F 3-4 weeks, G 4+ weeks plus the decisions.
- **Waiting on a person:** OT3-1131 (maintainer decision), OT3-1129 (licence or procedural generator), OT3-1158 (legal call), OT3-1157 (look call).

## Realism track (maintainer's direction)

Morrowind's architecture, palette and mood stay; the rendering moves toward modern realism. Dependencies first:
the AA pass (#1), the posterization fix (#4) and the mipmaps (#8).

| item | tickets |
|---|---|
| R1 HDR + filmic tone map, eye adaptation | OT3-1110, OT3-1109, OT3-1234 (eyes-opening reveal) |
| R2 AO, contact shadows, soft PCF, overcast light | OT3-1133, OT3-1145, OT3-1175, OT3-1187, OT3-1192, OT3-1205 |
| R3 aerial perspective, height fog, god rays | OT3-1119, OT3-1115, OT3-1172, OT3-1186, OT3-1197, OT3-1225 |
| R4 water: reflections, depth colour, foam, SSR, ripples, underwater | OT3-1156, OT3-1147, OT3-1153, OT3-1306, OT3-1315, OT3-1174, OT3-1335, OT3-1348 |
| R5 browser-generated normal and gloss maps, material classes | OT3-1157, OT3-1181, OT3-1199, OT3-1208, OT3-1261, OT3-1290 |
| R6 higher-resolution textures (licence-clean upscaling) | OT3-1158 |
| R7 skin and hair shading | OT3-1150, OT3-1173, OT3-1182 |
| R8 sky scattering, clouds, night sky | OT3-1141, OT3-1142, OT3-1209, OT3-1218, OT3-1292, OT3-1303, OT3-1338 |
| R9 grass, groundcover, foliage, wind | OT3-1129, OT3-1219, OT3-1253 |

## Converted 2026-12-01 (second batch): note -> tickets

46 notes, 163 new tickets (OT3-1169 to OT3-1359, not contiguous: other tickets were filed in between), and items
folded as comments into existing tickets where they were the same change. "folded" = a comment on that existing
ticket carries the item; "comment" = measurement numbers added to that ticket.

| note (archive/) | item -> ticket |
|---|---|
| `lights-sea-glow-blue-coast-refs.md` | SG1+SG2 (+MD4): OT3-1171 (P1); SG3: OT3-1183 (P1); SG4 (+MD2): OT3-1191 (P2); SG5: OT3-1200 (P3, LOOK CALL); SG6: OT3-1206 (P3) |
| `lights-mood-negative-darkness-daylight.md` | MD1: OT3-1249 (P1); MD2: OT3-1191 (P2); MD3 (+LE1): OT3-1269 (P1); MD4: OT3-1171 (P1); MD5: OT3-1276 (P3, LOOK CALL); MD6: OT3-1282 (P3, LOOK CALL) |
| `lights-exterior-lamps-day-night.md` | LE1: OT3-1269 (P1); LE2: OT3-1288 (P2, LOOK CALL); LE3: in OT3-1269; HDR part comment OT3-1110 |
| `lighting-interior-quality.md` | I1: OT3-1169 (P2, LOOK CALL); I2: OT3-1176 (P2); I3: OT3-1178 (P2, LOOK CALL); I4: OT3-1179 (P3, LOOK CALL) |
| `interior-fog-distance-colour.md` | F1+F2: OT3-1194 (P1); F3 (with W3): OT3-1236 (P3, LOOK CALL); F4: OT3-1201 (P2, LOOK CALL) |
| `windows-daylight-night-glow.md` | W1: OT3-1217 (P2, LOOK CALL); W2: OT3-1223 (P2, LOOK CALL); W3 (+F3): OT3-1236 (P3, LOOK CALL); W4: OT3-1245 (P2, LOOK CALL); W5: OT3-1251 (P3) |
| `fire-flames-candles-torches.md` | FL1: OT3-1188 (P1); FL2: OT3-1195 (P2; January, off, `?farflame=1`, not run); FL3: OT3-1204 (P2, LOOK CALL); FL4: OT3-1213 (P2); FL5: OT3-1230 (P3); FL6: OT3-1240 (P3) |
| `particles-soft-fade-size-eye.md` | SP1+SP2: OT3-1254 (P2); SP3: OT3-1260 (P1); SP4: OT3-1266 (P3); SP5: OT3-1271 (P3) |
| `particles-lighting-classes-glow-census.md` | GL1: OT3-1312 (P1); GL2: OT3-1320 (P2); GL3: OT3-1328 (P2); spell colour finding: in OT3-1188 (FL1) |
| `smoke-steam-plumes-lit-wind-distance.md` | SM1: OT3-1296, landed 2026-12-22 for the four smoke models outdoors, with a facing that does part of SM2; SM2 proper open; SM3: OT3-1337 (P2); SM4: OT3-1342 (P2); SM5: OT3-1346 (P2); SM6: folded OT3-1149; SM7: OT3-1350 (P3, LOOK CALL) |
| `effects-enchant-glow-lit-or-emissive.md` | G1: OT3-1170 (P1); G2: OT3-1177 (P2); G3: OT3-1184 (P3, LOOK CALL) |
| `effects-blood-hit-splats.md` | BL1: OT3-1202 (P1); BL2: OT3-1210 (P2); BL3: OT3-1220 (P1); BL4: OT3-1226 (P2, LOOK CALL); BL5 (with S4): OT3-1262 (P3, LOOK CALL); BL6: OT3-1233 (P3, LOOK CALL) |
| `effects-spells-in-depth.md` | S2: OT3-1246 (P2, LOOK CALL); S3: OT3-1255 (P2); S4 (+BL5): OT3-1262 (P3, LOOK CALL); S5 bolt contact: OT3-1270 (dup of OT3-1285, shipped rel. 6); S5 mirrored effects, shield loops: OT3-1286 (dup of OT3-1285, shipped rel. 6 via effectfx.lua); S6: folded OT3-1149; S7: OT3-1301 (P3, LOOK CALL); S8: folded OT3-1158; vfx_restore_glow02 no mips: comment OT3-1070 |
| `lava-molten-glow-heat.md` | L1: OT3-1314 (P2, LOOK CALL); L2: OT3-1322 (P2, LOOK CALL); L3: OT3-1334 (P3, LOOK CALL); L4: OT3-1336 (P3, LOOK CALL) |
| `water-ripples-wakes-splashes.md` | WR1: OT3-1174 (P1); WR2: OT3-1180 (P1); WR3: OT3-1196 (P2; January, off, `?ripplebody=1`, not run); WR4: OT3-1198 (P2); WR5: OT3-1207 (P2, LOOK CALL); WR6: OT3-1215 (P3); WR7: OT3-1222 (P3) |
| `water-falls-fountains-mist.md` | WF0: OT3-1242 (P1); WF1: folded OT3-1149; WF2: OT3-1248 (P2; January, off, `?fallripple=1`, not run); WF3: OT3-1257 (P2; January, off, `?fallfoam=1`, not run); WF4: OT3-1264 (P2; January, off, `?whitewater=1`, not run); WF5: OT3-1274 (P3; January, off, `?fallspeed=1`, not run), its WF6: far falls do move (OT3-1402); WF7: OT3-1280 (P3) |
| `water-absorption-caustics-regions.md` | A1: folded OT3-1147; A2+A4: OT3-1306 (P2, LOOK CALL); A3: OT3-1315 (P2, LOOK CALL); underwater fog by region: in OT3-1335 (U2) |
| `look-OT3-1359-plan.md` | OT3-1359 underwater wobble implementation plan (files, shader, `?uwwobble=` flag off by default, cost, risks, static test); pass 150 |
| `look-OT3-1412-plan.md` | OT3-1412 eyeshine implementation plan (CREA/NIF scan of eligible animals and their head/eye nodes, two additive sprites per creature from a per-model table instead of a texture mask, CPU night/facing/torch alpha, no new WGSL, `?eyeshine=` flag off by default, ~2-2.5 days, static test); pass 173 |
| `look-OT3-1233-plan.md` | OT3-1233 blood on the ground implementation plan (24-quad pool in one draw, ray down 150 u, 20 s fade, `groundDecal` vfx option, `?blooddecals=` flag, off on every tier, cost, multiplayer, static test); pass 162 ; pass 167: dependencies re-checked (BL3 in code, BL1 OT3-1202 still open, keep BL1 first); pass 170: BL1 now in code (67a3b7e3a), diff written as `look-OT3-1233.diff` |
| `look-OT3-1202-plan.md` | OT3-1202 (BL1) BUG FIX: blood contact point on the body ellipse (half extents turned by yaw, inset 0.85, 25-85% height) instead of the box plane; projectileHit pulls the physics point onto it; no ray; diff fix-OT3-1202.diff with host test 45/45 (old formula 37 fail); syn rc=0; pass 168 |
| `look-OT3-1220-plan.md` | OT3-1220 blood from friends' hits: BUG FIX (not a look call); puppet.lua MP_Stats bleeds on others' health drops at the body, not on resync or relayed magic; diff fix-OT3-1220.diff +17/-1, static test 4 fail before / pass after; pass 163. Follow-up OT3-1220b: the peer's contact point rides ActorStatsDynamic as `hit` (server bounds it), fix-OT3-1220b.diff +94/-2 with server test (fails before); pass 165 ; pass 167: two-client proof scenario outline (WebGL2 + WebGPU) |
| `demo-path.md` | The ?nomw free demo's graphics path: same tier defaults and Group C switches, retail-keyed data (materials, meshfixes, flora, attach) is a no-op on demo assets, artist `_n` maps beat generated ones; nothing errors, no ticket; never use ?nomw as look/cost evidence; pass 223 |
| `look-OT3-1350-plan.md` | OT3-1350 Dwemer stack steam implementation plan (reuse `ex_volcano_steam.nif` via a meshfix `attach:` on the 41 exterior `ex_dwrv_steamstack00`, WindAffector shared with OT3-1337, `?dwsteam=` off by default, cost, WebGPU, static test); pass 153 |
| `underwater-view-diving.md` | U1: OT3-1326 (P1); U2: OT3-1335 (P1); U3: OT3-1348 (P2, LOOK CALL); U4: OT3-1353 (P2, LOOK CALL); U5: OT3-1356 (P3); U6: OT3-1340 (P1); U7: OT3-1359 (P3, LOOK CALL) |
| `fog-exterior-aerial-weather.md` | E0: OT3-1172 (P1, LOOK CALL); E1: OT3-1186 (P2); E2: OT3-1197 (P2); E3: OT3-1225 (P2, LOOK CALL); E4: folded OT3-1110 |
| `fog-night-moonlit-haze-mournhold.md` | NH1: OT3-1267 (P2, LOOK CALL); NH2: not a ticket (an idea, not proposed); Q1: OT3-1277 (P2); Q2: OT3-1281 (P3) |
| `sky-scattering-from-weather-colours.md` | S1: OT3-1209 (P2, LOOK CALL); S2, S4: folded OT3-1141; S3: OT3-1218 (P2, LOOK CALL) |
| `clouds-filtering-repetition-detail.md` | C1: OT3-1292 (P2); C2: OT3-1303 (P2); C3: OT3-1321 (P3, LOOK CALL); sky-texture mip findings: comment OT3-1070 |
| `night-sky-moons-stars.md` | N1: folded OT3-1142; N2: OT3-1331 (P2); N3: OT3-1338 (P2, LOOK CALL); N4: OT3-1343 (P3, LOOK CALL); N5: OT3-1347 (P3, LOOK CALL); N6: OT3-1351 (P3, LOOK CALL) |
| `weather-overcast-light-cloud-shadows.md` | O1 (+O5): OT3-1175 (P1); O2: OT3-1187 (P1); O3: OT3-1192 (P1); O4: OT3-1205 (P1, LOOK CALL) |
| `rain-storm-wet-world-lightning.md` | rain through roofs: comment OT3-1148; R1: OT3-1228 (P2); R2: OT3-1232 (P2); R3: OT3-1238 (P2); R4: OT3-1250 (P2, LOOK CALL); R5: OT3-1256 (P2); R6: OT3-1263 (P2); R7: not a ticket (do not add: clean HUD) |
| `storms-ash-blight-particles-veils.md` | AS1: OT3-1272 (P2); AS2: OT3-1279 (P2); AS3: OT3-1291 (P2); AS4: OT3-1302 (P2, LOOK CALL); AS5: OT3-1305 (P2); AS6: OT3-1284 (P2); AS7: OT3-1307 (P2, LOOK CALL) |
| `snow-ice-solstheim.md` | SN1: OT3-1317 (+ comment OT3-1110) (P2); SN2: OT3-1323 (P2); SN3: OT3-1330 (P3); SN4: not a ticket (covered by the foliage tickets) |
| `materials-pbr-lite.md` | 1 material classes (materials.yaml): OT3-1181 (P2); 2 normalised highlights + Fresnel: OT3-1199 (P2, LOOK CALL); 3 ambient specular (+ glass G1 reflection): OT3-1208 (P2, LOOK CALL); 4 wet surfaces in rain: OT3-1216 (P2, LOOK CALL) |
| `normals-generated-quality.md` | G1-G5, archive hook, idle-time generation: folded OT3-1157; persistent cache: OT3-1324 (P2); wasm SIMD128 generator: OT3-1333 (P2) |
| `materials-glass-metal-classes.md` | G1 light size + specular AA: OT3-1227 (P2); G2: OT3-1243 (P2, LOOK CALL); G3: OT3-1252 (P2, LOOK CALL); M1: OT3-1261 (P2); M2 (+ painted P1, P2): OT3-1290 (P2); M3: OT3-1313 (P2, LOOK CALL); class table: in OT3-1181 |
| `materials-painted-highlights-by-class.md` | P1+P2 (with M2): OT3-1290 (P2); P3 grit guard: OT3-1299 (P2) |
| `skin-hair-eyes-heads.md` | K1: folded OT3-1150 (P2); K2: folded OT3-1150 (P2); K3: OT3-1173 (P3); K4: OT3-1182 (P3, LOOK CALL); K5: OT3-1190 (P3; January, off, `?cleanhair=1`, not run) |
| `foliage-backlit-leaves-canopy-normals.md` | V1: OT3-1219 (P2); V2: OT3-1224 (P2, LOOK CALL); V3a: OT3-1235 (P3); V3b: OT3-1241 (P3) |
| `vegetation-wind-sway.md` | V1-V4: OT3-1253 (P2, LOOK CALL) |
| `terrain-vertex-colour-baked-shade.md` | V1: OT3-1259 (P2); V2: OT3-1275 (P2); V3: OT3-1278 (P2); exposure finding: comment OT3-1110 |
| `first-person-viewmodel-walls-shadow.md` | FP1: OT3-1185 (P1; fix NOT on OpenTES3, see OT3-1662); FP2: OT3-1211 (P3); FP3: OT3-1212 (P3) |
| `first-person-view.md` | FV1: OT3-1662 (P1, land fe7cd01d8); FV2: note (P3); FV3 = OT3-1212; FV4 = OT3-1211 |
| `loading-first-look.md` | F1: OT3-1231 (P2); F2: OT3-1234 (P2); F3: OT3-1237 (P3, LOOK CALL); F4: OT3-1244 (P2) |
| `options-quality-preset-vanilla.md` | Q1: OT3-1258 (P2, written 24 December, not baked: the choice is kept by the page and is its tier at the next start; no "Custom" row, single options simply stay); Q2: OT3-1268 (P3); Q3: OT3-1273 (P3, LOOK CALL) |
| `aa-release-5-measured.md` | AA1: OT3-1283 (P1, LOOK CALL); AA2: OT3-1289 (P1); AA3: OT3-1295 (P1); AA4: OT3-1300 (P1); AA5: folded OT3-1138; AA6: OT3-1304 (P1, LOOK CALL); measurements: comment OT3-1068 |
| `renderer-parity-measured-overhaul.md` | WP1, WP4: comment OT3-1029; WP2: OT3-1189 (P2); WP3: OT3-1193 (P2) |
| `licences-realism-ports.md` | licence table and asks: comment OT3-1155 |
| `budget-realism-per-tier-combined.md` | step 1, 3, 5: comment OT3-1074; R-1, R-2, R-4, step 2: comment OT3-1134, OT3-1127; step 4 (interior lamp cost): OT3-1229 (P1); vd=/vdWhy= on the telemetry line: OT3-1239 (P2) |
| `frames-release-2c-read.md` | LV1: OT3-1203 (P2); s1068 boot check: OT3-1214 (P2); long-view and shelf poses: OT3-1221 (P2); frame evidence: comment OT3-1068, 1071, 1049, 1048, 1146, 1156 |
| `atlas-retail-mip-chains.md` | A1-A3, A5, A6, live readings: comment OT3-1069; A4: OT3-1247 (P3) |
| `shadows-rock-band-mesh-read.md` | runs A/B/C: comment OT3-1106 |
| `order-of-work-top10-realism.md` | bake plan A-G: not a ticket (plan, in INDEX.md) |

Not converted: R7 lens drops (the note says do not add: clean HUD), SN4 (covered by the foliage tickets), NH2 (an
idea the note does not propose), WF Finding 7 (not proposed), terrain V4 (keep the paint), budget R-3 (a planning
rule, quoted in OT3-1127 and OT3-1156), and `order-of-work-top10-realism.md` (a plan: the bake order above).

## Converted 2026-12-01 (first batch): every ticket

| ticket | pri | title | source note (archive/) |
|---|---|---|---|
| OT3-1106 | P0, Shipped | s1280: see night changes, attribution runs (DRAWUP_QUERY) and the Bitter Coast rock pose | lighting-dark-to-light-s1280.md |
| OT3-1068 (existing) | P1, Shipped | Graphics: a post-process anti-aliasing pass (SMAA or FXAA-style) in the default chain -- the default game has no AA on either renderer | post-antialiasing.md |
| OT3-1069 (existing) | P1, Shipped | Graphics/perf: measure the load-time texture atlas (OT3-211, built, off) on every tier and turn it on by default if it holds | meshes-alpha-atlas-drawcalls.md, perf-cpu-draw-calls.md |
| OT3-1104 | P1 | Night posterization: dither the scene write so dark gradients stop banding | post-tonemap-bloom-grading.md |
| OT3-1105 | P1, Shipped | Engine test hooks __omwLightStats and __omwShadowStats for the draw-up | lighting-dark-to-light-s1280.md |
| OT3-1108 | P1, Shipped | Count the actors' draws (hook, A/B, actorDraws in telemetry) | actors-npc-draws-skinning.md |
| OT3-1110 | P1 | HDR scene (RGBA16F) and a filmic tone curve | post-tonemap-bloom-grading.md, realism-track.md |
| OT3-1114 | P1 | One draw per NPC body: merge rigid body parts per texture and atlas the race's body textures | actors-npc-draws-skinning.md |
| OT3-1120 | P1, Shipped | s1280 anchor stills: black-land and missing-texture detectors | meshes-distant-land-objects.md |
| OT3-1126 | P1 | Alpha test for the soft-alpha flora rows (Bitter Coast trees) | meshes-alpha-atlas-drawcalls.md |
| OT3-1131 | P1 | Serve the Morrowind Optimization Patch through the operator-mod route (maintainer decision) | meshes-mop-served-mod.md |
| OT3-1156 | P1 | Re-judge water reflections on a bake with OT3-1016 (re-run the OT3-957 A/B) | water-reflection-shore.md |
| OT3-1048 (existing) | P2, Shipped | Shadows reach only 7-15 m on the web: a longer reach needs blended cascades (A/B against the single 1024-unit cascade) | perf-memory-gpu-budget.md, shadows-reach-softness.md |
| OT3-1070 (existing) | P2, Shipped | Graphics: ~137 retail world textures (armour, clothes, weapons) ship without mipmaps [the ticket's commit `ddefbcb03` corrected this: 271 single-level DXT files, 31 world textures, 240 GUI] and shimmer at range on the web -- build their mip chains in the browser | textures-missing-mipmaps.md |
| OT3-1071 (existing) | P2, Shipped | Graphics: a stable per-object light cut (distance to the bound, hysteresis) so lamp pools stop popping where more than max lights reach a chunk | lighting-light-limits.md |
| OT3-1072 (existing) | P2, Shipped | Loading: openmw.data carries the free ?nomw demo (fsroot/gamedata, 139 MB) for every player -- move it to a package loaded only for the demo | loading-boot-and-streaming.md |
| OT3-1073 (existing) | P2, Shipped | Graphics/perf: terrain draws each near chunk once per texture layer (2.4-5.6 passes, each fully lit and shadowed) -- single-pass splatting with a texture array | terrain-single-pass-triplanar.md |
| OT3-1074 (existing) | P2, Shipped | Telemetry: draws, program switches and GPU time per frame on WebGL2, so graphics changes are measured on players' machines | perf-cpu-draw-calls.md, perf-low-tier-laptops.md |
| OT3-1075 (existing) | P2, Shipped | Mesh fix list: a texture-remap entry kind, and entries for the 58 vanilla meshes whose texture is in no BSA (checker texture today) | meshes-fixes-smoothing.md |
| OT3-1112 | P2 | GPU skinning (vertex-shader bone palette) | actors-npc-draws-skinning.md |
| OT3-1113 | P2 | Night readability: a night-ambient multiplier instead of more gamma | lighting-ambient-interiors-night.md |
| OT3-1115 | P2 | Height fog and screen-space god rays | realism-track.md |
| OT3-1117 | P2 | Interiors: a lower brightness floor with the tone curve, for contrast | lighting-ambient-interiors-night.md |
| OT3-1118 | P2 | Content-addressed packages that survive releases (ICU, fonts, demo) | loading-boot-and-streaming.md |
| OT3-1119 | P2, Cancelled (dup of OT3-1186) | Aerial perspective: desaturate and tint the far vista toward the horizon | lighting-fog-view-distance.md, realism-track.md |
| OT3-1121 | P2 | Clustered lighting on the WebGPU renderer | lighting-light-limits.md, renderer-webgpu-webgl2.md |
| OT3-1124 | P2 | Loading hitches: pack voice lines, NIF parse off the main thread | loading-boot-and-streaming.md, perf-cpu-draw-calls.md |
| OT3-1125 | P2 | Instanced statics for the most placed meshes (kelp, menhirs, cave plants) | meshes-alpha-atlas-drawcalls.md |
| OT3-1127 | P2 | Dynamic resolution driven by GPU load | perf-low-tier-laptops.md |
| OT3-1128 | P2 | LOD meshes for distant objects, generated at load (meshoptimizer) | meshes-distant-land-objects.md |
| OT3-1130 | P2, Cancelled (dup of OT3-1131) | Next mesh hand-fix batches, guided by MOP's defect list | meshes-fixes-smoothing.md |
| OT3-1132 | P2 | Small-feature culling per tier | perf-cpu-draw-calls.md |
| OT3-1133 | P2 | Ambient occlusion (depth-only SSAO/GTAO) and contact shadows | post-ssao-sharpen.md, realism-track.md |
| OT3-1134 | P2 | A GPU-aware quality tier (integrated GPUs capped at mid shadows) | perf-low-tier-laptops.md |
| OT3-1136 | P2 | Keep the night light off the horizon (20:00 and 06:00) | shadows-night-light-and-band.md |
| OT3-1137 | P2 | GPU memory estimate and context-loss count in telemetry | perf-memory-gpu-budget.md |
| OT3-1138 | P2 | SSAA 1.5x by default on high where the GPU has room | post-antialiasing.md |
| OT3-1139 | P2 | Contrast-adaptive sharpening (CAS) | post-ssao-sharpen.md |
| OT3-1145 | P2 | Soft shadow edges (4-tap rotated PCF) | realism-track.md, shadows-night-light-and-band.md, shadows-reach-softness.md |
| OT3-1146 | P2 | A night shadow floor so night shadows read as shade, not black | shadows-night-light-and-band.md, shadows-reach-softness.md |
| OT3-1147 | P2 | Water: depth colour and shore foam | realism-track.md, water-reflection-shore.md |
| OT3-1148 | P2 | Weather particle occlusion on (rain stays out from under roofs) | sky-weather-sunglare-particles.md |
| OT3-1149 | P3 | Spell and hit effects: merge an effect's shapes and cut distant ones. **Counted 25 December, not built: 0.6 to 1.4 ms for four casters, for seconds** | particles-emitter-lod-draw-cost-mp.md |
| OT3-1150 | P2 | Skin wrap lighting and an anisotropic hair highlight | realism-track.md |
| OT3-1152 | P2 | Triplanar terrain mapping on steep slopes | terrain-single-pass-triplanar.md |
| OT3-1157 | P2 | Normal and gloss maps generated in the browser from the player's own textures | realism-track.md, upstream-openmw-community.md |
| OT3-1158 | P2 | Higher-resolution textures by licence-clean upscaling (server for verified owners, or in the browser) | realism-track.md, upstream-openmw-community.md |
| OT3-1049 (existing) | P3, Shipped | Light-list StateSet cache is keyed by light ids only: RTT cameras with another view (interior water reflection, local map) get the main view's light positions | lighting-light-limits.md |
| OT3-1107 | P3 | Subtle bloom on the high tier | post-tonemap-bloom-grading.md |
| OT3-1109 | P3 | Eye adaptation between interiors and exteriors | post-tonemap-bloom-grading.md, realism-track.md |
| OT3-1111 | P3 | Faces: head and hair texture sharpening at load | actors-npc-draws-skinning.md |
| OT3-1116 | P3 | A very-high tier with a 24576-unit vista | lighting-fog-view-distance.md |
| OT3-1122 | P3 | Clustered lighting on WebGL2 through data textures | lighting-light-limits.md |
| OT3-1123 | P3 | Load-time normal smoothing (crease angle): in code, off, `?meshsmooth=1`; hardly visible, retail normals are smooth already | [`geometry-smoothness.md`](geometry-smoothness.md) |
| OT3-2501 | P2 | Rounder outlines near the camera (pots, barrels, posts, trunks): in code, off, `?meshround=1`, for high | [`geometry-smoothness.md`](geometry-smoothness.md) |
| OT3-2609 | P1 | Buildings: walls shade flat, bevelled edges catch the light (normals weighed by face size, no triangle more): in code, off, `?meshflat=1`, for every tier; finer rock meshes tried and left out | [`world-shape.md`](world-shape.md) |
| OT3-2612 | P3 | Real edges and round hafts for the weapon in your own hands: in code, off, `?weaponclose=1`, never run in the engine; armour and creatures counted, hardly visible with their textures on | [`gear-and-creature-shapes.md`](gear-and-creature-shapes.md) |
| OT3-1129 | P3 | Grass and groundcover (licensed mod or procedural) | meshes-distant-land-objects.md, realism-track.md |
| OT3-1135 | P3 | A very-low tier for weak integrated GPUs | perf-low-tier-laptops.md |
| OT3-1140 | P3 | Pass normals on WebGL2 | post-ssao-sharpen.md |
| OT3-1141 | P3 | Sky: horizon scattering tint and cloud parallax | realism-track.md, sky-weather-sunglare-particles.md |
| OT3-1142 | P3 | Moonlit nights: scale the night light by the moons' phase | shadows-night-light-and-band.md |
| OT3-1143 | P3 | Terrain detail texture up close | terrain-single-pass-triplanar.md |
| OT3-1144 | P3 | Torch and sconce particle cost. **Counted 25 December, not built: 10 to 20 draws for ten torches** | particles-emitter-lod-draw-cost-mp.md |
| OT3-1151 | P3 | Clients without S3TC: count them, then a software decode if needed | textures-compression-ktx2-basis.md |
| OT3-1153 | P3 | Water: screen-space reflections | water-reflection-shore.md |
| OT3-1154 | P3 | BC7 or KTX2 for textures we make ourselves | textures-compression-ktx2-basis.md |
| OT3-1155 | P3 | Port permissively licensed community post shaders (wareya, Apache-2.0) and ask the others | upstream-openmw-community.md |
| OT3-1159 | P3 | WebGPU render bundles for static paging chunks (after OT3-1029 parity) | perf-cpu-draw-calls.md, renderer-webgpu-webgl2.md |
| OT3-1160 | P3 | WebGPU compute particle simulation (after OT3-1029 parity) | effects-spell-vfx.md, renderer-webgpu-webgl2.md |
| OT3-260 (existing) | P3, Cancelled | MSAA under post-processing on WebGL2 (refiled from WG10) | post-antialiasing.md |

Not converted (nothing to do, by the notes' own reading): torch flicker (leave the vanilla 15 fps), interior
point-light shadows (not Morrowind's look), and the renderer note's procedures (they are how-to steps reused by
every ticket, kept in `archive/renderer-webgpu-webgl2.md`). OT3-1093 (melee hit rolls) and OT3-1094 (ICU twice in
openmw.data) are not graphics improvements from these notes and were left as they are; OT3-1094 is related to
the demo split (OT3-1072).


## New notes since the second conversion

| note | pri | what | related tickets |
|---|---|---|---|
| `terrain-texture-transitions-height-blend.md` (pass 38) | P2 (HB1, HB2), P3 (HB3, HB4) | Land textures meet in a 7.3 m linear crossfade on a 512-unit grid: height-weighted blending in `terrain_layers.frag` (HB1), a world-space warp of the blendmap lookup to break the staircase (HB2), softness per texture pair (HB3), adjacent layers in one pass group (HB4). Ship with CM1 or CM2: on a slope facing the player the composite's crossfade is about 29 px wide, not 2-4 px (corrected in pass 40) | OT3-1073, OT3-1143, OT3-1152, OT3-1157 |
| `drafts/s1545-friend-fade-ab.mjs` (pass 74, draft scenario) | proof | Hotfix 9 visual proof for OT3-1538: B sees friend A solid, at Chameleon 50 (`skillmephala_sp`) and invisible; opacity over the plate/solid mask must drop to <= 0.80 / <= 0.25 and come back to >= 0.85, with a steady control box. Not in a sweep until copied to mp-scenarios | OT3-1538 |
| `effects-forcefields-ghostfence-akulakhan-crater.md` (pass 39) | P2 (FF1, FF2, AK1), P3 (AK2, RC1) | The Ghostfence and other force-field sheets: an emissive, edge-dense membrane material (FF1) and a shader-time scroll that survives paging (FF2); Akulakhan's Death1 bursts capped per tier (AK1, about 18 screens of fill down to 6 on low); occluding chamber smoke (AK2, look call); no frozen alpha-controlled shapes in paged copies, the crater cloud's still cylinders (RC1) | OT3-1110 |
| `terrain-composite-map-lod-border.md` (pass 39) | P2 (CM1), P3 (CM2, CM3) | The first composite ring is 8 times coarser (16 units a texel) and keeps the linear crossfade: `composite map level = 1` on every tier takes it out of view on low and mid (CM1), composites rendered with the near land's shader where they stay (CM2), normal maps faded out before any LOD border (CM3) | OT3-917, OT3-955, OT3-1116, OT3-1157 |
| `water-ashmire-mud-pools-bubbles.md` (pass 39) | P3 (MP1-MP4) | The ashmire mud flows one way, matte and with winking bubbles: a heave instead of a scroll (MP1), wet gloss (MP2), bubbles that swell and burst with a ring (MP3), half self-lit grotto bubbles and the marker box dropped (MP4) | OT3-1157 |
| `effects-on-strike-enchantment-hits.md` (pass 41) | P2 (OS1, OS4), P3 (OS2, OS3) | Cast-on-strike enchantments: stacked hit bursts, no mark where the blade lands, unseen by friends (OT3-1270/1286 it cites are duplicates of OT3-1285, shipped in release 6). |
| `paging-lamps-banners-beyond-active-grid.md` (pass 40) | P2 (PL1, PL2), P3 (PL3, PL4) | Distant drawing never shows lamps: all 731 outdoor lamp meshes vanish beyond the 3x3 cells, and 246 banners and 9 animated striders freeze. Page the lamp meshes (PL1), night glints for distant lamps (PL2), banners past the grid (PL3), the striders' swap (PL4) | OT3-1110 |
| `effects-rockslide-sotha-sil-steam-jets.md` (pass 40) | P3 (RS1-RS3, SJ1-SJ3, MB1) | The rockslide trap's dust is self-lit (emission 0.94) and too small: lit dust, a cloud at the impacts, darkening behind (RS1-RS3); the Sotha Sil steam jets fly as a 14 m spear at 600 u/s: a cone, drag, a fade at the end (SJ1-SJ3); hide the visible marker boxes (MB1, check first) | |
| `creatures-eyes-eyeshine-night.md` (pass 40) | P3 (EY1-EY3) | 80 of 89 creatures have painted eyes and only the durzogs glow: an eye mask (EY1), wet specular (EY2), eyeshine at night (EY3) | OT3-1110, OT3-1150 |
| `perf-integrated-gpu-shadow-cap.md` (pass 42) | P1 (IG1, IG4), P2 (IG2, IG3, IG5) | OT3-1499's DXGI device hang: the tier never asks the GPU, so an 8 GB Intel UHD laptop gets 4096x2 shadows at 1080p and a 2 s first frame. Cap integrated adapters at 2048 shadows and vd 12288 (IG1), adapter class on the telemetry line (IG4), render scale 0.75 (IG2, look call), a first-frames watchdog (IG3), a separate shadow submit (IG5); measurement plan | OT3-1134 (comment), OT3-1499, OT3-1074, OT3-1127 |
| `renderer-fxc-shader-compat.md` (pass 42) | P1 (FX1), P2 (FX2, FX3), P3 (FX4) | OT3-1498 follow-up: the baked WGSL corpus (165 fragment modules) has implicit samples in loops only in bloomlinear and edge-AA (both fixed); no shadow compare sits in a loop. Guard the baked corpus (FX1), compile it with real FXC before a release (FX2), count FXC clients (FX3), report what the derivative-uniformity switch hides (FX4) | OT3-1500 (new), OT3-1498, OT3-1145, OT3-1133, OT3-1157 |
| `renderer-fxc-prototype-shaders.md` (pass 112) | P1 before each track merges | Pass 110's 12 prototype FX1 hits are 6 modules (intgfx = union): ssao ao/blurh/blurv, godrays rays, eyeadapt lumgrid/lumadapt; exact level-0 GLSL fix per shader (fxDepth0/fxLinearDepth0/fxLastShader0 helpers, textureLod on mipless targets, texelFetch option for lumadapt), same picture; proof steps | OT3-1500, OT3-1192, OT3-1115, OT3-1110 |
| `perf-s90-draw-attribution.md` (pass 42, 122, 123) | P2 (DA1, DA2, DA3) | OT3-1450's +64 draws: pass 122 names b342a04af (OT3-1048: 2 shadow cascades, shadow distance 1024 -> 4096 on high) from the logs, intended cost; confirm with `?shadowmaps=1&shadowdist=1024` on s90 then rebaseline (DA3; pass 123: batch item 41 + reader, `drafts/s90-query-knob.diff`, rebaseline diff drafted; `OMW_PERF_REBASELINE` is not forwarded by run-harness.sh). `?pp=0` puts it in scene geometry; a one-cascade A/B tells new shadow casters from new visible meshes without a rebake (DA2), then a per-category draw counter (DA1) | OT3-1450 (comment), OT3-1105, OT3-1108 |
| `loading-cell-travel-transitions.md` (pass 256) | P1 (T0-T2), P2 (T3, T4), P3 (T5, T6) | Doors, travel services and exterior crossings load synchronously on the main thread; live telemetry: 493 of 500 slow reads were never named by the prefetch (BSA members, icons, music); travel destinations are never prefetched; ICO compiles a whole cell in the first frame; 5 s cache expiry re-parses a cell on the way back. Top: T0 per-transition timing + T1 prefetch travel/spell destinations on window open + T2 name actor models (one rebake). Filed **OT3-1697** (pass 257): draft `t012-travel-prefetch.diff` (superseded by `t012-travel-prefetch-r2.diff`, pass 258), proof s1612 |
| `perf-local-map-rtt-cell-crossing.md` (pass 43; spec pass 57; exact diff pass 130: `rank10-localmap.diff`) | P2 (LM1, LM2), P3 (LM3, LM4) | The minimap renders each new cell top-down four times (a blind `mFramesLeft(3)` countdown), with small-feature culling off and an MSAA intermediate, and all of a crossing's 3 to 8 segments in the same frames as the cell load: 12 to 32 full-cell draws in 4 frames. Draw once after a confirmed draw (LM1), at most N segments a frame (LM2), cull small features in the map camera (LM3), no MSAA target for it (LM4). All cost-saving; measure the crossing frame first | OT3-1526, OT3-1049, OT3-982, OT3-1074, OT3-1132 |
| `perf-webaudio-listener-fanout.md` (pass 44) | P2 (AU1, AU2), P3 (AU3, AU4) | Not graphics but main-thread frame time on both renderers: emscripten's OpenAL walks all 256 sources (idle panners too) on each of the 3 listener calls a frame, 0.4-0.9 ms. Walk only playing sources once a frame (AU1), skip idle Doppler (AU2), 64 sources on the web (AU3), drop idle panners (AU4). Cost-saving | OT3-1502 (new) |
| `perf-webgpu-draw-timers-in-production.md` (pass 44) | P2 (WT1), P3 (WT2, WT3) | GC is not a frame cost (under 0.05 ms), but the WebGPU per-draw timers still cost 0.6-0.8 ms a frame after OT3-1023's sampling (~0.55 us a `performance.now()` read in Chrome), always on in production. Timers only behind a perf switch (WT1), sample by frame (WT2), fewer reads (WT3). Pass 99: ready-to-apply WT1 diff (`?wgperf=1`, TEST_HOOKS default on, release off) plus tests. Cost-saving | OT3-1503 (new), OT3-1023, OT3-983 |
| `perf-webgpu-s994-far-shore-frame.md` (pass 141) | P1 (verdict) | OT3-986: the s994 far-shore WebGPU frame (25-26 ms high, 2 lanes) is fixed per-frame CPU, not distance (12288 -> 8192 bought < 1 ms, "futile"); rank1 (BR1+WT1+SG1+AU1) est. -2.7 to -4.4 ms, rank6/rank10 ~0; 1-lane idle high predicted ~20-22 ms: the 22 ms line is reachable, high marginal |
| `perf-ico-flush-deleted-gl-objects.md` (pass 45) | P2 (FL1), P3 (FL2, FL3) | The incremental compile operation calls OSG's `flushDeletedGLObjects` every frame, which walks one buffer-object set per exact buffer size and locks each set's mutex to delete nothing: 0.37-0.46 ms a frame on both renderers. Return early when nothing is orphaned (FL1), a pool maximum (FL2), flush every Nth frame (FL3). Cost-saving | OT3-1505 (new) |
| `perf-webgl2-glue-per-call-overhead.md` (pass 45) | P2 (GG1, GG2), P3 (GG3, GG4) | WebGL2 only: emscripten's FULL_ES3 `glBindVertexArray` does a `getParameter` after every bind (0.37-0.51 ms a frame) and `glUniformMatrix3fv` calls `growMemViews` nine times per matrix (~0.23 ms). Track the index buffer per VAO in JS (GG1), hoist the heap view (GG2), drop FULL_ES3 if unused (GG3), fewer BigInt conversions (GG4). Cost-saving | OT3-1506; exact diff pass 103 |
| `perf-osg-refcount-mutex-stale-builder.md` (pass 46; superseded in part by pass 48: builder rebuilt, OT3-1162 rides the next bake) | P1 (RC1, RC2), P3 (RC3) | Pass 45's 0.8-1.1 ms/frame of mutex time: OT3-1162's atomic OSG ref counts never reached an engine image, because `openmw-builder64:1` (2026-11-15) still bakes `_OPENTHREADS_ATOMIC_USE_MUTEX` and production's `CullVisitor::reset` does a virtual lock/unlock for each unref. Rebuild the builder image and rebake (RC1), guard the Dockerfile and verify-images (RC2), then the global-mutex addParent/removeParent if a residue is measured (RC3). Cost-saving, every tier | OT3-1507 (new), OT3-1162 |
| `perf-webgl2-uniform-apply-walk.md` (pass 47) | P1 (UA1), P2 (UA2), P3 (UA3) | WebGL2's largest CPU cost: for every leaf, OSG walks the whole uniform stack (keyed by string) and does two `std::map` searches per uniform. That is 3.6-4.4 ms of a ~30 ms frame, against 0.9-1.2 ms on WebGPU, where OT3-1029's `wg_leaf.hpp` slot path replaced the walk. Port the slot path to WebGL2 to save about 2.5-3 ms a frame. OT3-1510. |
| `perf-osg-stategraph-light-churn.md` (pass 48) | P1 (SG1), P2 (SG2), P3 (SG3) | Both renderers: the cull's StateGraph costs 2.1-2.7 ms a frame, because `getLightListStateSet` makes new light StateSets every frame (cache cleared, view bits in the key), so every lit object's StateGraph subtree is rebuilt and pruned each frame. Stable per-camera light StateSets rewritten in place (SG1, ~1.0-1.4 ms), a flat child list (SG2, OSG patch), clean only used nodes (SG3). Cost-saving | OT3-1513 (new) |
| `perf-webgpu-bindresources-same-graph.md` (pass 48) | P2 (BR1), P3 (BR2) | WebGPU: bindResources is 3.3-4.6 ms a frame (1.7-2.4 self), mostly checking memos that hit. 63% of leaves draw under the previous leaf's StateGraph; a same-state fast path redoes only the matrices block (~1.5-2.5 ms), with the osg-bench block sum as parity. Cost-saving. Pass 101: exact `git apply`-clean diff (7 files, per-block LastBind + SameStateGate on gUniformApplies/gTextureBinds, ?wgfastbind=0), wg_perf_test 31924 checks 0 failed | OT3-1514 (new) |
| `sky-time-of-day-colour-curves.md` (pass 49) | P2 (TD1), P3 (TD2 LOOK CALL, TD3, TD4) | Dawn and dusk: every time-of-day colour is two straight segments per window in 8-bit sRGB, so the light's rate of change jumps at each edge and peak, and dusk fog goes brown (132,100,84 vs 188,138,115 in linear light); smoothstep easing (TD1), linear-light mixing (TD2), sun disc fade (TD3; already fades, pass 115 only eases it). TD1+TD3: ready patch `rank5-tod.diff` (pass 115, `?todease=0`). Zero frame cost, engine rebake only | OT3-1515 |
| `water-interior-fake-sun-glint-lamps.md` (pass 50) | P2 (IW1), P3 (IW2, IW3) | Interior water: a hard glint from Morrowind's fixed interior "sun" (north-west, 32 degrees up) shows on cave pools facing one way only, lamps never glint on water (`doSpecularLighting` is clustered-only, impossible on the web), and interiors redraw every static into the reflection (clamp 2) unmeasured. No sun on interior water, 4 nearest lamps instead (IW1, under 0.1 ms GPU); measure the interior reflection pass and tier it (IW2) | OT3-1517 (new), OT3-1049 |
| `ui-inventory-doll-hidpi-aliasing.md` | the inventory doll is a fixed 512x1024 RTT with a fixed aspect, magnified and stretched on HiDPI and never anti-aliased (web MSAA 0, post AA misses the RTT). Size it to widget x scale (ID1), 4x MSAA on this RTT only (ID2), same for the race preview (ID3); zero per-frame cost | OT3-1519 (new) |
| `ui-world-map-blocky-coast.md` | the world map samples the nearest WNAM vertex (2x2 flat blocks), thresholds the coast hard and has no mips. Bilinear + smoothstep alpha (WM1), CPU mips (WM2), cell size 36 on high (WM3); map-creation CPU only | OT3-1520 (new) |
| `ui-hidpi-gui-scale-text-icons.md` (pass 52) | P2 (HU1, HU2), P3 (HU3-HU5) | **Judged 2026-12-22: HU1 waits (world edges get harder, `rank7-hidpi-hu1-r4.diff`).** The 4 MP canvas cap makes the browser upscale the whole frame, GUI included, on common HiDPI laptops (MacBook Air: 0.88, GUI scale 1.75); TTF fonts are rasterised once at boot and go soft after an SSAA, monitor or zoom change; GUI textures have no mips below scale 1. Native canvas with the budget as internal render scale (HU1), fonts follow the scale (HU2), pixel-snapped GUI (HU3), GUI mips (HU4), 2x cursor (HU5). Look stays vanilla | OT3-1521 (new), OT3-1519 |
- `perf-osg-patch-bundle-fl1-sg2-ua1b.md`: FL1 (OT3-1505), SG2 (OT3-1513) and UA1-b (OT3-1510) as one OSG patch and one builder rebuild, with the staging steps (pass 54). P2.
- `animation-smooth-transitions-blending.md` (pass 58) | P2 (AB1), P3 (AB2) | Actors snap between poses: OpenMW's blend rules (`animation-config.yaml`) and code ship in `openmw.data` but `smooth animation transitions` is off. The switch is in, off by default (`?animblend=1`, OT3-2570), films by s2570, measured natively, two engine fixes before it is on for all (OT3-2571); then hysteresis for puppet group changes.
- `actors-low-tier-pop-in.md` (pass 58) | P2 (AP1), P3 (AP2) | Low tier draws NPCs only inside 3072 units (actors processing range also gates drawing), so crowds pop in 43 m away while land runs to 8192; a longer unanimated draw range on low (`?actordraw=0`), then a dithered fade on every tier.
- `upstream-rendering-since-fork.md` (pass 60) | P1 (!5509), P2 (S bundle) | What upstream OpenMW merged into master since our 2026-07-02 fork, ranked for the web: sampler uniforms once per program (!5509, feeds UA1; OT3-1530), empty post uniform stacks (!5536), terrain preload lead time (!5532/!5554), LOD fixes (!5470, !5401), NIF alpha/UV/particle fixes, the vanilla sky bundle (!5636, !5608, !5689), the AMD fog div-by-zero (!5739). !5515 (shared light-list StateSets) we already have. Corrects the archive's "0.52, already have" list: those are 0.53 and not in our tree.
- `water-sky-only-reflection-rtt.md` (pass 251) | P2 | Outdoors the reflection RTT holds only the sky (detail 0, every tier) yet renders at the full rtt size (1024 on mid/high, 8 MB) and every water pixel reads it 5 times for an edge-AA blur meant for geometry: one tap when detail 0 (WS1) and a 256 sky-only reflection target split from the refraction size (WS2), no look change; half-size refraction (WS3) is a look call behind OT3-1529. Ticket OT3-1692 (WS1+WS2), draft `~/opentes3-work/gfx-diffs-combined/ws12-water.diff` (pass 252), DECISIONS-PENDING row 22.
- `water-refraction-from-a-copy.md` (January session, 25 December) | P1 | The page for OT3-1529, newer than the port plan below: the water's second drawing costs about 0.3 to 1.0 ms on low, 0.5 to 1.4 on mid, 1.0 to 2.7 on high (computed); a copy costs card time that grows with the picture. **No code now:** time `?norefr=1`, wait for the rebuild's gate, port from 1.5 ms for both renderers, leave it below 0.8. OT3-1529.
- `upstream-refraction-rtt-removal.md` (pass 60) | P1 | Upstream !5501 drops the water refraction RTT (a whole second scene cull + draw, on for every web tier) for an opaque colour/depth copy and a sandwich-sorted transparent bin; fixes five water bugs. WebGL2 direct, WebGPU needs a copy in the pass sequence; effort L, LOOK CALL screenshots, `?norefr=1` rollback. OT3-1529.
- `perf-low-tier-budget-review.md` (pass 64) | P1 | The ranked top 10 against [`perf-budget.md`](perf-budget.md) (low +0): HB1 (+0.05-0.10 ms on low) and PL1 (more paged draws on low) raise the low tier's cost as specced and go mid/high-only by default; CM1 is conditional on batch item 17 (needs a low s989 pair); AP1 beyond the top 10 raises low by design. Everything else is zero or saving. |
- `effects-night-eye-light-spell-vision.md` (pass 66) | P2 (NE1), P3 (LS1, LS2) | Night Eye is a flat 0.7 grey ambient add (renderingmanager.cpp:1333), per viewer; on top of our gamma 1.2 it is flatter than desktop, and OT3-1113/1117 must apply before the add, never to the sum. The Light spell is an ambient-only point light (animation.cpp:1966), a shapeless bubble (LOOK CALL: a small diffuse share), relayed to friends' screens; party glows vs the light cut (OT3-1191 class).
- `actors-translucency-invisibility-chameleon-ghosts.md` (pass 67) | P2 (TR1, TR2), P3 (TR3, LOOK CALL) | Every see-through actor (phase ghosts OT3-274/1080, invisible/chameleoned friends, the range-edge fade) goes through `Animation::setAlpha`: one blend pass with depth write on (self-overlap seams, hollow torsos), an override material that drops NIF/vertex colours while fading, a shadow that snaps off at 0.5. TR1 alpha-only uniform, TR2 depth pre-pass for faded actors (< 0.1 ms), TR3 dithered range-edge fade with shadow (look call). Batch item 28 (pass 92): ghost and range-edge stills with spread/tint baselines, draft s1550, no new hook; s1545 covers Chameleon/Invisibility. TR1 and TR2 are built for ghosts only (OT3-2475); Chameleon, Invisibility and the range edge are as before.
- `actors-invisible-after-cell-reload-ot3-1453.md` (pass 68) | P1 if confirmed, else P3 (correctness, OT3-1453) | Every way into `Animation::setAlpha` and the node mask, followed across a load screen. The cull-only TransparencyUpdater, the per-frame range fade and the ghost Chameleon (copies only) are ruled out. Relayed visible magic (`MP_ActorEffects`) is diff-only with no snapshot on arrival, and a remove sent while you are away is dropped after `MP_Detach`, so the solid copy keeps an Invisibility modifier and is drawn at alpha 0.05. Has a repro recipe and a fix direction. Pass 69 (Part 2): WebGPU kept draws cleared by code read (records live on the drawable's own callback, a miss always draws in full, geometry caches are delete-observed); new W3: on the web the runtime `osg::Material` alpha (TransparencyUpdater, AlphaController) may never reach the `osg_FrontMaterial_*` uniforms, which would make D draw solid (verify with one frame). Pass 70 (Part 3): W3 CONFIRMED by code read on both renderers. Only MaterialColorController pushes its uniform; TransparencyUpdater and AlphaController do not, so Invisibility, Chameleon, ghost and range fades and NiAlphaController fades draw solid on the web. P1 ticket OT3-1538 (fix spec, one-frame s990 proof).
- `effects-s1546-shared-fade-root-cause.md` (pass 240) | P2 (proof blocked, OT3-1538) | Why s1546 fails every run: by code read the fade is per instance (controllers deep-cloned, per-instance uniform in both update buffers and per cull visitor, own EffectAnimationTime); the likely cause is A's burst spilling into C's half (180 u apart, additive). Plan: pairX discriminator with a different mesh, then spread casters + per-region solo masks; engine probe only if pairX says shared.
- `effects-s1581-npc-light-root-cause.md` (pass 242) | P2 (proof blocked, OT3-1538) | Why s1581's light leg fails: retail `light` is a Target spell (area 30), so Fargoth's ordered cast fires a bolt away from himself and he never has Light even on the peer; the invisibility legs pass on both watchers, so NPC effect replication works. Plan: add Light on the peer via activeSpells:add, peer-side discriminator line, static pin on spell ranges.
- `renderer-web-fixed-function-state-audit.md` (pass 71; pass 73: OT3-1538 merge reviewed, no regression) | P2 (F2), P3 (F1, F3, F4) | Every runtime fixed-function state checked against the web shader path (both renderers). Sky material, glow, TexMat (UV, clouds, terrain), scene and local-map fog and the GL raster state are OK. Breaks: MaterialColorController writes the template's shared uniform, so all instances of a NIF show one colour (F2, OT3-1540, and the same trap for OT3-1538's fix); the refraction RTT is fogged because its fog-off attribute is inert (F1, OT3-1541); material-less drawables get 0.8/0.2, not the scene root's 1/1, and shadow casters ignore the texture matrix (F3/F4, OT3-1542). Weather AlphaFader and NiFogProperty: no vanilla impact (BSA scan). Nothing new is P1. Pass 72: implementation specs MC1/RF1/DM1/SC1 with rollback switches and harness items 29-31. |
- `look-calls.md` (2026-12-04) | decision sheet | Every open ticket whose title starts with "LOOK CALL", checked in Plane: **68** (not "about 40"), grouped by area (sky 13, water 11, lighting 18, actors 2, UI/post 4, terrain 5, effects 15), each with the one question the maintainer answers. Stills exist for 3 (OT3-1283, 1288, 1304); 65 wait on implementation and the s990/s1280 batch.
- `perf-memory-loading-caches.md` (pass 83): memory per tier is unmeasurable (heapMb pinned at the 1.5 GiB initial), the 5 s resource cache expiry re-loads at crossings while preloading is off, cold boot dominated by fetch+compile. OT3-1547 (P1), OT3-1548, OT3-1549 (P2).
- `renderer-webgpu-host-test-ubsan.md` (pass 102) | P3 (test only) | The scene_logic_test UBSan abort from pass 101 is in the test itself. A relative-path build loses the ripples .reflect sidecars (paths come from `__FILE__`), and line 1064 then indexes `r.blocks[0]` on an empty vector after a non-fatal CHECK_EQ. webgpu-logic.test.ts compiles with an absolute path and the same ASan/UBSan flags, so it passes (8018/0), and the shipped scene_logic.cpp shows no UB. Has an exact guard diff. | OT3-1570 (new) |
- `renderer-msaa-alpha-test-foliage.md` (pass 120) | P2 (correctness, MSAA only) | Why MSAA breaks foliage (OT3-1601): the dual engine turns alpha test into alpha-to-coverage on both renderers. WebGL2 renders the scene single-sample on the web, so the coverage alpha never cuts and the leaf cards draw opaque (dark quads); WebGPU has no baked `alphaToCoverage=1` module for retail's GREATER alpha func, so the leaves are a `[gpu] wgsl miss` and not drawn (confirmed in the wg-b7c67860 MSAA client logs). MERGED as c15bc2b0f (no A2C on any web build), rides hotfix 10. | OT3-1601 |
- `renderer-atlas-shared-state-black-holes.md` (pass 121) | P1 (regression, both renderers) | s992's black holes (OT3-1450): every texture atlas is named "atlas", and `osg::Image::compare` calls two images with one non-empty name and one layout equal without reading the data, so the shared state manager gives one mesh another mesh's atlas; its remapped UVs land on a zero-filled (black) area or a wrong tile. **Merged as 281a3556c** (pass 122; rides hotfix 10). The s90 +25% draws are a separate cause (b342a04af, see perf-s90-draw-attribution.md). | OT3-1450 |
- `s992-black-land-4af9ae17.md` (pass 155) | P2 (harness false positive) | s992 region-watch/south "black land" 0.6%/0.5% on 4af9ae17 webgl2 at hour 23: isolated night-canopy speckle (0 black pixels with a black 3x3), not land; the renderer is fine. Fix: blackLand counts solid 3x3 patches only (`gfx-diffs-combined/harness-blackland-solid-patch.diff`). | OT3-811 |
- `renderer-pair-sky-band-decision.md` (pass 134) | maintainer call (harness only) | WebGL2-vs-WebGPU pair verdicts include the sky, shot minutes apart (OT3-1450). Fixture on kept s1010 frames: sky band 9.5-12.8% differ vs ground 2.8-8.1%; masking moves a pair <= 1.4 points, so it would not have saved the 17.1% fail. Ready diff (report bands apart, optional ground-only judge); recommended: report apart.
- `sky-weather-tiers-and-shared-sky.md` (pass 253, LT1 filed OT3-1693 + draft `sw1-lightning.diff` pass 254) | P2 | Nothing in sky/weather is tiered; lightning is rolled per client (friends see different strikes). LT1 lightning from a hash of region + server clock (all tiers, CPU nil), SW2 low-tier rain density 0.6x (measure first), SW3 dithered cloud crossfade (look call), SW4 sun disc in HDR (behind OT3-1110).
- `particles-emitter-lod-draw-cost-mp.md` (pass 261) | P2 | **PE1 written 24 December (OT3-1720), not baked: what no camera sees is stepped five times a second, `?restparticles=0`.** No particle LOD anywhere: every system simulates, sorts, re-uploads and draws every frame on or off screen, both renderers (WebGPU dynamic draws break the bundle path); PE1 freeze ambient systems on cull, PE2 tier/distance emission scale, PE3 batch additive unsorted systems, PE4 cull sub-pixel systems; MP rule: particle LOD local only, spell VFX/blood excluded. Pass 262: PE1 drafted, OT3-1720, `pe1-freeze-offscreen.diff`, DECISIONS-PENDING row 26 |
- `live-telemetry-2026-12-04.md` (pass 174) | P1 (players stalling live) | How to read the live `[telemetry]` line (fps = rAF, worstFrameMs = longest rAF gap, pumps/frameMs = engine CPU, gpuMs absent on WebGPU, hidden=1 excluded, sent only while Joined) and how to tell streaming, cell load, compile/hang, CPU-bound and GPU-bound windows apart; which ready patch fits Intel Xe-LPG (rank 2), Apple (rank 1, not capped) and AMD RDNA3 (**gap: rank 2 classes every WebGPU `amd` as dgpu, so a 780M iGPU is not capped**); a read-only per-adapter bucketing query for the box. | OT3-1499, OT3-1074 |
- `webgpu-pipeline-prewarm-plan.md` (pass 176) | P1 (counter), P1/P2 (prewarm, after data) | WebGPU creates every pipeline lazily with the sync `wgpuDeviceCreateRenderPipeline` on first draw (no async API in use); harness logs show 13-70 pipelines at warm-up, up to 87 total, up to 45 in one frame. Counter written as `webgpu-pipeline-telemetry.diff` (`pipelinesNew= pipelineMs=` on the WebGPU [telemetry] line, tests fail before); prewarm plan via `createRenderPipelineAsync` on the loading screen from a baked key set.
- `webgl2-program-link-stalls.md (pass 184: counter diff ready, page-only, no OSG rebuild: webgl2-link-telemetry.diff)` (pass 183) | P2 (counter), P2/P3 (parallel link, prewarm) | WebGL2 links each OSG program synchronously (`glLinkProgram` + immediate `LINK_STATUS`). `KHR_parallel_shader_compile` is enabled by emscripten but never polled. The ICO pre-links programs on preloaded cells during the loading screen; the rest link on first draw. The shaderlog captures show about 30-35 programs from boot to the first cell (25 before any cell), and +2-6 for each new cell, against WebGPU's 14-70 pipelines. Proposes `programsNew=`/`linkMs=` on `[telemetry]`, parallel to OT3-1649, then a COMPLETION_STATUS parallel link if the data shows windows over 50 ms.
- `solstheim-look.md` (pass 187) | P3 | Solstheim look check: snow 2,000 / blizzard 2,600 particles, data all present, cost estimated 0.3-0.8 ms CPU; blizzard lacks wrap-around (OT3-1651); snow through roofs is OT3-1148; sea-ice z-fight unchecked (no Solstheim frame exists)
- `memory-budget.md` (pass 191): what fills usedMb/jsMb, browser per-tab limits on low-RAM devices, low-tier cuts K1-K8. Tickets OT3-1653 (K1 unref texture copies, P1), OT3-1654 (K3+K4 page caps), OT3-1655 (K5 memory watch on usedMb+jsMb), OT3-1656 (K2 top-mip drop: counted 25 December, not built, at most 12 MB in Balmora or Vivec). Pass 193: K1 exact diff `K1-unref-image.diff` (the SceneManager unref flag was a dead store; GL2 only, low tier), OT3-1655 applied as ba3f4fead. Pass 194: K3+K4 exact page-only diff `K34-lowtier-caches.diff` (ninth candidate, low only; composite 256 is a look call).

- `audio-web.md` (pass 196): web audio (OpenAL glue, stream pump on the main thread, music StreamFS misses, float32 cache cost, autoplay); AU5 OT3-1657, AU6 OT3-1658 (Backlog).
- [stranded-work-audit.md](stranded-work-audit.md) -- pass 205: 50 tickets marked done whose code is only on ot3-int-gfx / topic branches (46 to land, 4 superseded).
- [perf-ot3-1187-shadowskip.md](perf-ot3-1187-shadowskip.md) -- pass 208: the sunless-weather shadow skip saves ~0.3-0.6 ms (low) to ~2-3.6 ms (high) while on, in 34.8% of exterior weather (cell-weighted; Ascadian Isles 10%, Red Mountain 100%), interiors unaffected (indoor shadows stay on); ~0.06-0.45 ms on average. WebGPU honours it (no cascade pass recorded; arrays stay allocated). Risk: the per-cull dummy StateSet may defeat WebGPU kept draws -> OT3-1670 (P2).
- [perf-indoor-shadows.md](perf-indoor-shadows.md) -- pass 212: indoors only actors cast shadows, from the fixed AMBI direction; vanilla and default OpenMW have none. Cost est. low 0.2-0.4 ms, mid/high 0.5-1.2 ms per interior frame (1.5-3 ms high iGPU). Recommend off on low now (page line, `?indoorshadow=`), mid/high decided with OT3-1178. OT3-1672 (LOOK CALL).
- [compile-gap.md](compile-gap.md) -- pass 219: what passes the host checks (syn-hooks g++, emasm-args) but fails under em++ (__EMSCRIPTEN__ branches never compiled in 93 files, EM_ASM/EM_JS types, clang vs gcc, libc++ includes, wasm64, link exports); proposal ~/opentes3-work/bin/em-syn.sh (host clang++ from the emsdk image, --target=wasm64-unknown-emscripten -fsyntax-only, 2-8 s/file); OT3-1674 (P1, Backlog).
- [`cell-change-part-by-part.md`](cell-change-part-by-part.md) (23 December): a border on foot makes two stops, the first a second before the border and unseen by the timer (spread now, OT3-3248); 74 to 131 ms of every grid load had no name (four more parts in the log line, OT3-3249); four drafts for after Christmas. Not measured on foot.
- [`cell-crossing-hitches.md`](cell-crossing-hitches.md) (pass 221): what a cell crossing costs on the live site (11% of crossing windows hold a >= 1 s frame, about half StreamFS wait; s1549 never run) and five cheap fixes: X1 per-crossing timing OT3-1676, X2 texture prefetch in one pass OT3-1677, X3 early cell state OT3-1678, X4/X5 sliced pre-parse and speed reach OT3-1679. Pass 222: `tools/crossing-stalls.py` (per adapter/tier phase shares, crossMs p90) and the X2-X5 decision rule.
- [`hitches-firefox-first-run.md`](hitches-firefox-first-run.md) (25 December, OT3-3548): Firefox's extra short stops in a town: part is our test display (39 Hz, mended), the rest is not known; `S2093_WHY=1` names the cause of each, not run.
- [hotfix13-verdict-guide.md](hotfix13-verdict-guide.md) -- pass 224: how to read the hotfix 13 graphics proof (s990, s1280, s989, s1545/s1580/s1581, s992/s1002/s1010/s1013): output dirs, what PASS/FAIL/SEAM mean with OT3-1175/1187 on by default, numbers to paste per ticket, and the default-look check against hotfix 12.
- [hotfix13-boot-hang.md](hotfix13-boot-hang.md) -- the hotfix 13 boot hang: the verdict is GPU contention between harness lanes (1 lane joins in ~17 s, 2 lanes on the Arc hung a client 9+ min). Players with one tab are unaffected; two tabs are unmeasured. Use 1 lane for GPU proof runs, and the draft cross-lane boot stagger `harness-stagger.diff`. Ranked code suspects kept as the bisect order.
- [boot-shader-variants.md](boot-shader-variants.md) -- hotfix 12 vs 13 boot programs from code: 0 new on default settings (0-3 with glowing enchanted gear; weatherLight/pbrLite are global, viewmodelDepth a uniform), only larger lit programs (+10-40 ms A750, +50-150 ms iGPU est.). Cheapest shrink: fold the 8 shadowcasting alphaFunc programs into one (OT3-1688), then KHR_parallel_shader_compile.
- [characters-up-close.md](characters-up-close.md) -- pass 276: faces and bodies. Now: vanilla heads, CPU skinning (RigGeometry::cull), PPL forced on all, 32 lights, no skin rim/spec, hair A2C idle without MSAA, interior actor shadows off (OT3-1178 row 21). Top: actor-only skin wrap + rim on mid/high (`?skin=0`); time CPU skinning before GPU skinning; exclude heads from gen-normals; Better Heads/Bodies not hostable, player-local folder is a product call. Pass 277: C1 drafted as `skin1-wrap-rim.diff` (6fed9714a877), OT3-1736, DECISIONS-PENDING row 38. Pass 279: r2 `skin1-wrap-rim-r2.diff` (a1a289207500), uniform branch, no define, 0 WebGPU permutations.
- [webgpu-permutation-budget.md](webgpu-permutation-budget.md) -- pass 278: WGSL corpus measured: head 533 sources / 683 files / 2.92 MB br / ~157 s serial bake; hotfix-15 (+sceneDither, uncommitted) 826 / ~4.9 MB / ~247 s; all pending rows as defines ~2,200 / ~13-14 MB in every player's openmw.data. Global defines add download, not runtime pipelines. SH2 PCF diff misses permutations.mjs (every shadowed WebGPU shader would miss): make pcf taps + texel and skin frame-block uniforms; PBR keeps its define (override spike later); budget test + parallel bake. Pass 279: rows 38/25 redrafted as uniforms (skin r2, SH2 r3), corpus key list unchanged (195 keys / 533 sources).

---

# Archive (moved here in pass 287)

### Former section 1 (pass 287 open top 10, superseded in pass 310)

#### Open top 10 (pass 287, 2026-12-10, head `ab11ebed6`; after hotfix 15)

Ranked for what is still **open** once hotfix 15 ships. Each line names its [`DECISIONS-PENDING.md`](DECISIONS-PENDING.md) row
(group B = ready for a yes, C = measure first) and its current diff in `~/opentes3-work/gfx-diffs-combined/`.

| # | item | row | diff / flip | why this rank |
|---|---|---|---|---|
| 1 | rank1-all: draw/bind/glue savings (OT3-1503/1514/1513/1506/1502/1510) | 1 | `rank1-all.diff` | -5.6..-7.5 ms GL2, -4.5..-6.9 ms WebGPU; pays for everything below |
| 2 | Water sky-only reflection RTT (OT3-1692) | 22 = 37 | `ws12-water.diff` | frees 0.2-1 ms and 7.5 MB on coasts; goes first in any bake |
| 3 | PBR-lite materials by default (OT3-1199) | 33 | `PBR_TIER_DEFAULTS = true` | biggest look gain left; warm fix `cd3742f4b` landed |
| 4 | Generated normal + gloss maps (OT3-1157) | 34 | `TIER.genNormals` default | relief on flat vanilla walls at ~0 ms |
| 5 | Local-map redraw off the crossing frame (OT3-1526) | 7 | `rank10-localmap.diff` | removes the 1-3 ms cell-crossing hitch |
| 6 | Travel prefetch (OT3-1697) | 24 | `t012-travel-prefetch-r2.diff` | warm arrivals after strider/boat/Recall |
| 7 | Vanilla interior parity + indoor-pool glint (OT3-1194 etc., OT3-1517) | 4, 5 | `rank6-parity.diff`, `rank6b-iw1.diff` | fixes interior fog/lamps; needed for HDR interiors |
| 8 | Bloom on the HDR scene | 35 | TIER `bloom` | needs HDR (hotfix 15) proven first |
| 9 | Low-tier memory: K34 + K1 | 8, 9 | `K34-lowtier-caches.diff`, `K1-unref-image.diff` | measure `[mem]` first |
| 10 | Actor skin wrap + rim (OT3-1736) | 38 | `skin1-wrap-rim-r2.diff` | faces stop reading as clay indoors |

Next after these: SH2 PCF (row 25, `sw2-pcf-cascade0-r3.diff`), HiDPI HUD (6, `rank7-hidpi-hu1-r2.diff`), PE1 (26),
TX1 (27), view distance 24576 (36), lightning (23, peer rebuild), tod ease (3), opt-in looks (10-17).
"Textures and meshes do not load", the causes and how to read the live log after the release: [`missing-textures-checklist.md`](missing-textures-checklist.md). Post-ship telemetry: [`hotfix15-watch.md`](hotfix15-watch.md); release note: [`hotfix15-whats-new.md`](hotfix15-whats-new.md).

**Pass 289: rank 1 ships in hotfix 15** (coordinator landing it with the look defaults, iGPU cap, served `[fx] off`, fx=/fam=). Merged proof window, order and wall time (~6 h 45 min, 1 lane): [`hotfix15-proof-window.md`](hotfix15-proof-window.md). Row 1 of the open top 10 is now "shipping, unproven".
**Pass 297:** rows 46 (sun contact shadows) and 47 (interior shafts on mid) decided yes for hotfix 16 and drafted as ready diffs (`r4-46-contactshadows.diff`, `r4-47-shafts-mid.diff` in `~/opentes3-work/gfx-diffs-combined`), stacked after the round-3 stack (rebased onto `216774677` as `r3-stack-rebased-216774677.diff`); both internal techniques before adjustments, chain string and 195 scene keys unchanged; see [`hotfix16-plan.md`](hotfix16-plan.md).
**Pass 295:** [`hotfix16-plan.md`](hotfix16-plan.md): hotfix 16 = round 3 rows 39-43 + round-2 carry-overs SW2 (25) and skin (38), proof window additions; the head `-D__EMSCRIPTEN__` syn-hooks FAIL was the host stub (no `MAIN_THREAD_ASYNC_EM_ASM`), not a build defect.

**Rank 1 recheck (pass 288, head `196f37d2b`, after hotfix 15):** `rank1-all.diff` (sha `fb4978c9dfe0`) still passes
`git apply --check` clean (the `pre171/182/204` copies do not; use only `rank1-all.diff`). Same-bake estimate on high,
Arc A750: hotfix 15 is allowed up to +2.0/+3.0 ms p50/p95 ([`perf-budget.md`](perf-budget.md)); rank1's estimated saving
is -5.6..-7.5 ms WebGL2, -4.5..-6.9 ms WebGPU, so net frame time against live would still fall by about 2.5-5.5 ms on
high even if hotfix 15 used its whole budget. Two limits: (1) the savings are CPU-side (draw/bind/glue), the new effects
are GPU post passes, so on a GPU-bound player (iGPU interiors, `gpuMs` near `frameMs`) the offset is much smaller than
the sum; (2) the budget rule is per feature, ON minus OFF on the same bake, so rank1 does not create budget headroom for
the effects; it only offsets what players feel against today. Shipping both in one bake also blurs attribution: keep the
hotfix-15 OFF/ON pairs with rank1 held fixed (both legs on), plus rank1's own `?glglue=0 ?wgfastbind=0` A/B.


### Former section 1: status at pass 258-286

#### Status (2026-12-09, pass 258; hotfix 13 live, hotfix 14 queued)

| | what |
|---|---|
| **Live since hotfix 13 (`541aa95e601e`, ~23:05 UTC 2026-12-09)** | Group C batch (passes 205/206), OT3-1110 HDR steps 2-4 (`1bd7910d8`, off by default), OT3-1185 first-person viewmodel depth (`d3330b62e`), OT3-1202/1220 blood (s1580), OT3-1538 fades/light (s1545, s1581), OT3-1649 WebGPU pipeline counters, OT3-1655 page memory watch, OT3-1676 crossing timers. Proof reading: [`hotfix13-verdict-guide.md`](hotfix13-verdict-guide.md). Interior HDR look still waits for OT3-1194 (`rank6-parity.diff`). GPU proofs stay on **1 lane** ([`hotfix13-boot-hang.md`](hotfix13-boot-hang.md)). |
| **Queued for hotfix 14** | No graphics engine item applied. Proof list: gameplay s1598-s1601 (OT3-1063). Harness-only, from this ticket: OT3-1683 boot-set stamp (`4a34c17e9`), s1602 boot bisect (`ed5ee4a92`), waitFor hang bound (`dc9fd7522`), cross-lane boot stagger (`3915c325a`); no rebake. Engine candidates if the maintainer says yes (DECISIONS-PENDING rows 1, 22-24): rank1-all, OT3-1692 water sky-only reflection, OT3-1693 shared lightning, OT3-1697 travel prefetch (now `t012-travel-prefetch-r2.diff`, pass 258). |
| **Waiting on the maintainer** | 8 ready patches plus K34 and K1, and 7 look diffs: [`APPROVE-PATCHES.md`](APPROVE-PATCHES.md); look calls: [`look-calls.md`](look-calls.md) and the tickets named "LOOK CALL:". |
| **Plans only (no diff)** | OT3-1412 eyeshine ([`look-OT3-1412-plan.md`](look-OT3-1412-plan.md)), OT3-1649 part 2, loading-screen pipeline prewarm ([`webgpu-pipeline-prewarm-plan.md`](webgpu-pipeline-prewarm-plan.md)). |

**Pass 286:** [`hotfix15-watch.md`](hotfix15-watch.md): hotfix-15 post-ship watch (what [telemetry] reaches the server, the VPS greps at 1 h/24 h/3 d, cut thresholds per tier/renderer/GPU class, fallback-by-family reading, one-line rollbacks; gaps: no fx=, no browser family, no renderer on frame-time metrics).
**Pass 289:** [`hotfix15-proof-window.md`](hotfix15-proof-window.md): rank1-all merged into the hotfix 15 proof (rank1 on in both look legs; own A/B shares the look-on boot), served `[fx] off` check via HARNESS_EXTRA_CONFIG, ordered 19 runs, ~6 h 45 min on 1 lane.
**Pass 285:** [`hotfix15-whats-new.md`](hotfix15-whats-new.md): hotfix-15 release note (players: what changes per tier/GPU, every URL off switch, weak-machine order; maintainer: commits, gates, rollback). Publish only after the proof and deploy.

**Pass 283:** [`hotfix15-shader-portability.md`](hotfix15-shader-portability.md): godrays and SSAO also sample with implicit derivatives in loops (same class as eyeadapt; omwfx-fxc.test.ts fails on head for all three); everything else the hotfix-15 defaults reach is clean.

### Former section 1 (pass 343, superseded by `plan-january.md` in pass 357)

**How far each line is proven (pass 343): the few that have been seen say so in their row; none has been timed on a laptop.** *Counted* = from the game's files or a saved run; *computed* = from a model; the rest is a guess. **In the release build, switched off:** see "Merged and off" above (checked on `46ba4f8fb`; `stars` is on for mid and high). **Built, but only on side branches, so not in the release:** play order, things at the cell edge, ground drawn once, simpler far objects (`farshape`), cliffs, rounder pots, smoke and puddles, light through windows. **Merged and taken off the lists:** merged pieces kept (OT3-2645, `5d7a666c6`; about 1.5 ms on high, computed; s2009's counters will show it).

**Every row's note can be read here since pass 347.** Seven were on side branches only and are copied, with a line on top that says where their code is: [`windows-at-night.md`](windows-at-night.md), [`light-through-windows.md`](light-through-windows.md), [`wet-ground-and-puddles.md`](wet-ground-and-puddles.md), [`geometry-smoothness.md`](geometry-smoothness.md) (rounder things), [`light-in-rooms-bounce.md`](light-in-rooms-bounce.md), [`grass-made-on-the-gpu.md`](grass-made-on-the-gpu.md), [`ground-in-one-pass.md`](ground-in-one-pass.md). Still only on `ot3-fan-wgen`, because they change with the work there: the plan of the rebuild and its parts (`docs/webgpu-engine/`). **States checked on `e0c9b8be1`** against the code, the branches and Plane.

Ranked by what a player sees for each millisecond it costs, **for each tier by itself**. "Main" is the page's main thread, "GPU" the graphics card. **Nearly every cost is computed or a guess**: no look has been timed on an integrated GPU. "Rebuild n" = comes with that step; do not build it on the old path.

**Before anything else, on every tier:** look at the Christmas build (s2145, s2005, s2009, and s2097 on a small laptop), and let s2581 on an idle machine say what a draw costs. **It is the first build with findings 1320 to 1322**: measure 20 s or more after a load, and take no baseline from an older one. The lists below may change with it.

#### All tiers: costs next to nothing per frame

| # | item | what players get | cost a frame | state |
|---|---|---|---|---|
| A | **Files in play order** (OT3-2208) | the first loads in about a quarter of the time (bench, **before** OT3-3036; that one is on the tip and cut what a first start waits for from 251 to 74 MB, so count this gain again) | 0 | built, `ot3-fan-b6-playorder-pick`, note [`loading-archive-order.md`](loading-archive-order.md); the hosted Morrowind files wait for the maintainer's legal answer (row 66) |
| B | **People ease from one movement into the next** (OT3-2570) | no more snapping | main under 0.1 ms (computed) | in code, off (`?animblend=1`). **First two engine faults (OT3-2571: still not written; the commit under that number mends the dancers of Suran, another thing)**, then the film s2570, then row 72 |
| C | **Stronger colours by day** (OT3-2529) | sky and ground closer to the original | 0 or less (one power instead of three; read) | merged, off (`?daycolour=1`); pair on high today, on low worked out from a finished picture; then the maintainer |
| D | **Wind in the plants** (OT3-1253) | the world moves; trees bend in a storm | GPU 0.1 to 0.15 ms (estimate) | on for low since 23 December (quiet measurement: within the scatter); off elsewhere (`?wind=1`), the maintainer |
| E | **Tombs and ruins keep their shape** (OT3-2791) | walls, steps and ledges stand out in the dark | 0 (two colours when a room loads; read) | merged, off (`?roomshape=1`); pairs today, on high about 15:15 and on low about 15:55; then the maintainer |

#### Low (must not get slower)

Live, integrated graphics are held back by the main thread, not by the graphics card (159 of 176 slow windows on high, 6 of 12 on low; at most six machines). What helps most is in the Christmas build already: draws that are really kept, and weak machines that start on low.

| # | item | what players get | cost a frame | state |
|---|---|---|---|---|
| 1 | **A to E** | as above | - | - |
| 2 | **Lighter rain on water** (`?rainlite=1`, OT3-2503) | steady frames by the sea in rain, and room for the looks below | GPU **-7 ms** with half a screen of sea in rain (computed, UHD 620) | in code, off; pictures |
| 3 | **Rebuild 1 and 2** (solid things, ground). **First the profile of Balmora on low** ([the run](perf-profile-balmora-vivec-run.md)): Lua costs about 3.3 ms here (computed), and the rebuild does not touch it ([parts](perf-lua-frame-by-part.md)) | more frames on machines held back by the main thread | main: about 34% less cull and draw from step 1 (28 to 41, computed; the gate asks for 25); GPU at most +5% | designed |
| 4 | **Lower resolution while the graphics card is the limit** (OT3-1127) | steady frames on the machines whose card is too slow | GPU: about 0.56 of the pixel cost at 0.75 (computed); main 0 | designed, page only, not in the release; first a week of the live `gpuMs=` |
| 5 | **Low's fog starts earlier** (`?lowfog=1`, OT3-2742) | distance instead of a white wall, in every view outdoors in fair weather | 0 (a few additions, read) | merged (`a56f2cf7d`), off. The fault is seen, the mend is not: pictures 23 December, 19:20 (clear and cloudy), then the maintainer. **Moonlight** (`?moonlight=1`, 0 or less, read): in code, off on low; pictures the same evening |
| 6 | **Shoreline, then foam** (`?shore=1`, `?foam=1`) | a sea that meets the land softly | GPU 0.4 + 0.2 ms (computed), paid by `?aniso=8` (0.3 to 0.6) | in code, off; its shaders are baked (read). **No picture on low is booked**: s2009 `shore`, low, about 15 minutes ([note](low-what-is-nearly-free.md)) |
| 7 | **Windows that glow at night** (OT3-1245) | towns that look lived in | GPU: ten operations on panes; at most 52 small draws | rules and list built ([note](windows-at-night.md)); **rebuild 2** |
| 8 | **People seen as far as on mid** | nobody appears at 3,072 units; in Balmora 9 to 11 more people in reach (counted). Other players already are seen, eight at most (OT3-2725, seen) | today about 21 draws and 0.6 ms of main thread a person (measured on a busy desktop, s2189); a few draws in the new path | **rebuild 3** |
| 9 | **Haze** (`?volfog=1`) | depth in the landscape | GPU 0.7 to 1.1 ms (computed), paid only in rain | in code, off; after s2097 |
| 10 | **Shade that has a shape** (OT3-2884; also for mid and high) | eaves, walls and undersides stand out in the shade | GPU about 0.1 ms (computed) | idea, not built; a look decision; **rebuild 2** |

#### Mid

Nobody has played on mid since 10 December (live log), so no number here comes from a player. The order did not change in pass 330.

| # | item | what players get | cost a frame | state |
|---|---|---|---|---|
| 1 | **A to E** | as above | - | - |
| 2 | **Things no longer appear at the cell edge** (OT3-2607) | plants, signposts and barrels are there before one arrives: 5% of the ways into a cell instead of 22%; with 0.003 only 0.4% | main 0.1 to 0.3 ms (computed) | 0.005 built, `0d2b8453e` on `ot3-fan-b6-farshape`; then 0.003, one digit on the page (OT3-2632), after one picture pair |
| 3 | **Ground drawn once** (OT3-1073) | the same picture, faster | saves 60 to 80 draws in view (counted on high) | built, `cd960fb6b` on a side branch, off (`?groundpass=1`), replaced by rebuild 2 later ([design](ground-in-one-pass.md)) |
| 4 | **Rebuild 1 and 2** | more frames in towns, room for the rest | main: about 24% less cull and draw from step 1 (19 to 30, computed); **the gate asks for 25: a coin toss**. With the water's second picture about 34% | designed; count first |
| 5 | **Lamp posts from afar** (OT3-1406) | a town's lamps no longer appear one cell at a time | a few draws a town (guess) | in code, off (`?farlamps=1`); four pictures, then the maintainer |
| 6 | **Windows that glow at night** (OT3-1245) | towns that look lived in | as on low | **rebuild 2** |
| 7 | **Cliffs without drawn-out stone** (OT3-1152) | steep slopes near the player look right | GPU, not measured | built, `789775f4b` on a side branch, off (`?steepground=1`) |
| 8 | **Smoke in the wind, wet ground and puddles** (OT3-1337, OT3-1250) | weather one can feel | GPU, not measured | built on `ot3-fan-b6-weather`, off ([note](wet-ground-and-puddles.md)) |
| 9 | **Light through windows by day** (OT3-2476) | soft patches and beams in 19 houses so far | GPU, not measured | first version on `ot3-fan-b6-windows`, off ([note](light-through-windows.md)) |
| 10 | **Grass** (OT3-2585) | meadows | 258 to 393 clumps, 12,000 to 18,000 triangles (computed) | design ([note](grass-made-on-the-gpu.md)); **rebuild 3**; today's grass stays off |

#### High

| # | item | what players get | cost a frame | state |
|---|---|---|---|---|
| 1 | **A to E** | as above | - | - |
| 2 | **Ground drawn once** (OT3-1073) | the same picture, faster | 123 to 132 ground passes in view become 50 to 56 (counted) | as on mid |
| 3 | **Simpler far objects** (OT3-1128) | the same picture, faster; then true hills far away | GPU: 19 to 30% fewer far triangles (counted), draws unchanged | true hills: merged, off (`?farhills=1`), pictures on 25 December. Simpler objects: side branch only (`?farshape=1`) |
| 4 | **Rebuild 1 and 2** | the room for 7 to 10 | step 1 alone: about 21% of cull and draw in Balmora (17 to 26, computed, pass 330; pass 329 said 27 to 29 with too few draws a frame). High is not judged by the gate | designed |
| 5 | **Cliffs without drawn-out stone** (OT3-1152) | as on mid | GPU, not measured | side branch, off |
| 6 | **Rounder pots, barrels, posts, trunks** (OT3-2501) | no corners on round things | no more draws; triangles up, not measured | built, `4d18e5eab` on a side branch, off (`?meshround=1`, [note](geometry-smoothness.md)); shadows need the rule in the plan |
| 7 | **Windows that glow at night; lamp posts from afar** | towns at night, near and from a hill | small | rebuild 2; in code, off |
| 8 | **Grass** (OT3-2585) | meadows | 834 to 1,270 clumps, 38,000 to 57,000 triangles (computed) | **rebuild 3** |
| 9 | **Light that bounces** (`ot3-fan-b7-bounce`) | rooms and streets that are lit, not only lamps | not known | solver written, nothing uses it ([note](light-in-rooms-bounce.md)); **rebuild 5**; the largest change of all, and the dearest |
| 10 | **Steady lamp shadows** (part shadow) | shadows by lamplight that do not swing | not known | **rebuild 5** |

**What drops out:** the new build looked at and the first places in pictures (now the condition above), sharp letters on 4K (OT3-1521: look again once smooth edges are seen), fog once on the water's bottom (OT3-1541: merged, `1b9185b32`), merged pieces kept (OT3-2645: merged), small plants at the cell edge on low (low has no far objects, so only rebuild 2 helps). **Just below:** a distance limit for the picture under the water (high: 1.2 to 1.6 ms of main thread in Vivec, computed; an engine line, but rebuild 2 makes it pointless: [`water-refraction-distance.md`](water-refraction-distance.md)), stars on low (`?stars=1`, up to 1.5 ms, computed), clouds without a repeating pattern (OT3-1303), light through leaves (OT3-1219, step 2).

**The order across the tiers:** A to E first, since everyone gets them and they cost nothing. Then what is built and only waits for pictures. The rebuild is the largest single gain in frame time, but nobody sees it by itself; what it makes possible starts with step 2.
