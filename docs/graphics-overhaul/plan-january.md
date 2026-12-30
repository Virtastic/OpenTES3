# The plan for January (pass 357)

OT3-1065, notes only, 2026-12-23. It replaces every older top 10. Read against the tip `a874bcad0` and the rebuild's plan (`docs/webgpu-engine/PLAN.md` on `ot3-fan-wgen-join`, `3140684c5`). Original textures only: no packs, no upscales, nothing redrawn, no third-party models. No additions to the HUD.

**How to read it.** Cost is per frame: "card" = graphics time, "main" = the page's main thread. **m** measured, **c** computed, **e** estimated, **?** nobody has counted. Measured means the test card (Arc A750) on a busy machine; **nothing has been timed on built-in graphics.** Days are one agent's, with tests, without bake and runs, and they are my estimates. **Page** = one page value, no bake. **Bake** = engine bake, **+S** = shader bake too. "Step n" = the rebuild's step. Risk for multiplayer is **none** unless a line names one: these things change one player's picture and nothing the server decides.

**Notes to build from (pass 358):** rows 1, 3, 4 and 6 are finished and only have to be switched on: [`build-looks-that-are-finished.md`](build-looks-that-are-finished.md). Row 2: [`build-shaders-made-during-the-first-load.md`](build-shaders-made-during-the-first-load.md). Row 5: [`build-land-ahead-stays.md`](build-land-ahead-stays.md). Row 7: [`build-movements-eased.md`](build-movements-eased.md).

## 1. The top 10

Ranked by what a player sees, against what it costs and risks.

| # | what the player sees | tier | cost a frame | memory, download | days, needs | risk in the browser | the rebuild |
|---|---|---|---|---|---|---|---|
| 1 | **Bluer sky, greener moss, snow that is not burnt white, a torch that does not bleach its holder, dark tombs with edges** (`daycolour`, `suncap`, `peoplecap`, `roomshape`) | all | 0 (m, within the scatter) | 0 | 0, page. The first three are with the maintainer now | none; taste | same; the numbers go along |
| 2 | **On the first evening nothing is missing for a moment when it first comes into view** (list of prepared shaders, OT3-2302). **The list is built and its recording is booked for 24 December, 00:20.** Left for January: make it while the first area loads | all, WebGPU | 0 a frame; the start waits 1 s at most (design) | a few KB (e) | 1.5, bake: [`build-shaders-made-during-the-first-load.md`](build-shaders-made-during-the-first-load.md). **Only if a week of live `pictureMs` says so.** Record again after every release | an old list helps less, it breaks nothing | step 1 needs nothing in it; the new path needs a line kind of its own later |
| 3 | **Distance instead of a white wall** (`lowfog`, OT3-2742) | low | 0 (read) | 0 | half a day, page and engine: it must never start nearer than 3,072 units; then new pairs | **seen on 23 December: in cloudy weather the village turns milky**, so not as it is | same |
| 4 | **Trees and reeds move in the wind** (`wind`, OT3-1253) | mid, high; low after a timing | card 0.1 to 0.15 (e), 19 to 40 draws (counted, high) | 4 bytes a plant vertex | 0, page; films | shadows must sway along | same: the sway is carried over (the rebuild's lead, by reading) |
| 5 | **The land ahead stays as it is while one walks:** no grass, posts, lamps or hills that jump into place (`minSize` straight to 0.003; `farhills`; `farlamps`; `complevel=1`) | mid; hills and lamps high too | main 0.1 to 0.3 (c); far ground's card 0.1 to 0.3 (e); hills: far triangles times four, time ? | +2 MB, -17 MB (c) | 1, page; one walk on mid judges all four | more draws on mid | step 2 takes over the two of the ground (`farhills`, `complevel`). **`minSize` and `farlamps` stay useful after it** |
| 6 | **Water that meets the land softly, sandy where it is shallow** (`shore`, on low with `foam`) | all | low: card 0.6 (c), paid by `aniso=8`; mid, high 0.02 (e) | 0 | 0, page; pair s2009 `shore`, low too | must not glow at dusk | same |
| 7 | **People ease from one movement into the next** (`animblend`, OT3-2570) | all | main about 8 µs a person who changes movement (c) | 0 | 2, bake: two faults first (OT3-2571) | none known. **Multiplayer:** the simulator must not ease, or arrows leave from another place; it is told so already | same |
| 8 | **Roads bend instead of running in steps of 7 m, stones stand in the grass, the ground is sharp to the horizon** (OT3-2602) | mid, high; low keeps today's look | saves draws: 102 to 132 passes become one (counted) | 16 MB for 84 cells, today's 17 MB go (c) | 10+, bake +S | new shader, many textures in one array | **step 2 must come first**: it is that step's ground |
| 9 | **Towns with lit windows at night** (OT3-1245) | all | card: ten operations on panes, at most 52 small draws (c) | the list only | 3 after step 2, bake +S | none known | **step 2 must come first**; today's way leaves Balmora's panes dark |
| 10 | **Leaves with soft edges**, and distant trees that flicker less (OT3-1126) | mid, high | leaves drawn twice: 10 to 42 draws, 5 to 7% of the picture again (c); time ? | 0 | 4, bake +S | a rim that flickers if the two do not lie on each other | **step 2 must come first**: it holds the list of leaves |

**Beside the list: the rebuild itself.** Nobody sees it, but it pays for 8 to 10 and for low. Step 1: about 34% less cull and draw on low, 24% on mid (c). Its gate asks for 25% on both, so mid is a coin toss. **It does not help a graphics card that is too slow, and it does not touch Lua**, 17 to 20% of an outdoor frame (m).

**First of all, one evening of measuring** (nothing in rows 4 to 10 should be decided without it): s2005 with `S2005_LOOKS=all-high,all-mid` (is mid over its 1.0 ms? my estimate is 1.3 to 1.6), s2097 on a small laptop, and a week of live `gpuMs=`. If mid is over its limit, rows 4 and 5 there have to be paid for by a look that is on already; the same run says which one is worth its time (`contact` is the one nobody can see on dry ground).

**Order.** Week 1: the evening of measuring, then rows 1 to 6; all are page values and wait only for pictures and a yes. Week 2: row 7 with the faults of section 3. Rows 8 to 10 when step 2 stands.

## 2. Low: its own short list

Low may not get slower. The rows marked *saves* come first and pay for the others.

| # | what the player sees | cost a frame | needs | the rebuild |
|---|---|---|---|---|
| 1 | Distance instead of a white wall (`lowfog`) | 0 | page | same |
| 2 | *Saves:* no people's shadows in rooms, no loss seen in two rooms (`indoorshadow=0`) | card -0.1 (m); main -0.2 to -0.4 (e) | page; pair `indoorshadow` ready | step 3 may bring them back |
| 3 | *Saves:* steady frames by the sea in rain, calmer drops (`rainlite`) | card -7 on a small laptop with half a screen of sea (c) | **on for low since 2026-12-23** (`ce9ad8de0`), measured 9 to 13% less card time in rain by the sea; it pays for nothing more | same |
| 4 | **People keep their shadow beyond 7 m:** to 11 m (`shadowdist=768`), and a wider fade costs nothing (`shadowfade=0.8`) | main 0.05 to 0.15, 25 to 50 draws (e); two to three times that on a weak processor. Paid by row 2 | page; pair `lowfarshadow` ready, with a slope | step 3 draws a person in a few steps, then farther still |
| 5 | **People stand on the ground in cloudy weather and in rooms:** one soft dark patch under each | one draw for all, if made so; ? | 2 days, bake +S; stairs and slopes need a design | cheaper with step 3 (the list of people is there); needed even then, as there is no sun |
| 6 | A soft shoreline with foam (`shore`, `foam`) | card 0.6 (c), paid by `aniso=8`, -0.3 to -0.6 (c) | page; pairs `lowshore`, `lowaniso` ready | same |
| 7 | Nights lit from where the moon stands (`moonlight`) | 0 or less (read) | page; pair `lowmoon` | same |
| 8 | Nobody comes out of nothing at 43 m | main 0.45 to 0.6 a person (m) | - | **step 3 must come first** |
| 9 | Steady frames where the card is too slow: a coarser picture while it lasts (OT3-1127) | card about 0.56 of the pixel cost at 0.75 (c) | **built, not run, off for everybody**: page and engine; `?dynres=1`, or `[fx] on = ["dynres"]` for low; before that pictures at 0.75 and 0.6 and a timing on a built-in card ([note](perf-coarser-picture-when-the-card-is-slow.md)) | same; steps 1 to 3 do not help such a card |
| 10 | A machine at 28 ms no longer gives up half its land for 4 ms (OT3-2295) | - | half a day, page; a yes | less often needed |

**How rows 2, 4 and 6 are judged** (all are switches in the address, none is on). Pictures and times side by side, seven boots, on the harness machine:

`MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_RENDERER=webgpu S2005_LOOKS=lowfarshadow,lowshore,lowaniso,lowplan,indoorshadow SCENARIOS="s2005"`

`lowplan` is rows 2, 4 and 6 at once against low as it is: no view may be slower. That machine's card is far stronger than a laptop's, so its processor times and draws count, its card times only show the direction. The times that decide come from a laptop with built-in graphics, each run with and without (off, on, on, off), s2097:

| row | `MEASURE_AB_QUERY=` | expected a frame (c, e: not measured) | where in s2097 |
|---|---|---|---|
| 2 | `indoorshadow=0` | main -0.2 to -0.4 ms | Arrille's Tradehouse only |
| 3 | `rainlite=0` with `MEASURE_LOW_WEATHER=rain` | the old way, slower by the sea | Seyda Neen, Vivec |
| 4 | `shadowdist=768&shadowfade=0.8` | main +0.05 to +0.15 ms, 25 to 50 draws more in a crowd | Balmora, turning |
| 6 | `shore=1&foam=1` | card +0.6 ms by the sea | Seyda Neen, Vivec |
| 6, its saving | `aniso=8` | card -0.3 to -0.6 ms | everywhere outdoors |
| 2, 4 and 6 | `indoorshadow=0&shadowdist=768&shadowfade=0.8&shore=1&foam=1&aniso=8` | 0 or less | every view |

Row 2 saves in rooms and row 4 costs outdoors, so row 2 does not pay for row 4 in the same frame. If row 4 is slower in Balmora on the laptop, take the wider fade alone (`shadowfade=0.8`), which costs nothing. Row 4 also spreads the same 2048 texels over 768 units, not 512, so the edge of a shadow close by is 1.5 times as coarse: look at that too.

**Not for low:** haze (0.7 to 1.1 ms, c), stars (up to 1.5 ms, c), shadows of houses (hundreds of draws). **Under water** low mirrors the bright sky from below where it should be dark: one line, with the next shader bake.

## 3. Faults, not looks: do them with the first January bake

| what the player sees | tier | cost | needs | the rebuild |
|---|---|---|---|---|
| Shadow edges near one's feet still step once or twice a second round noon (OT3-3283) | all | 0 | 1 to 2 days, bake | same |
| A friend who turns slowly trembles (OT3-3330) | all | 0 | half a day, bake; s194 with it | same |
| An archer who rises in air or water is bent straight up (OT3-3331) | all | 0 | half a day, bake | same |
| A friend appears whole in the distance instead of fading in (OT3-3299) | mid, high | 0 | half a day, bake | same |
| Lamps ahead light up all at once at night (OT3-3298) | all | 0 | page, but **s64 first**: a lower value once broke key presses | same |
| Running guars and rats slide over the ground (OT3-3165) | all | 0 | 2 days, bake of **page and simulator**: multiplayer | same |
| WebGL2 has no film curve and no eyes that adapt, so bright rooms look different there (OT3-2730) | mid, high on WebGL2 | card 0.2 to 0.5 (e) | draft; one WebGL2 run first, bake | not touched, it is the fallback |
| Recall and Intervention: the picture stands still with no loading screen (OT3-3272) | all | 0 | 1 day, bake | same |
| A stop at a border crossed on foot: one new cell a frame instead of three to five (OT3-3253) | all | the same work, spread | built, off (`?gridsteps=1`), unmeasured; bake, then s2227 | step 1 has its own spreading |
| Storm dust half as thick as the original's (OT3-2838, a look decision) | all | 0 (c) | page to try, `eyefade=0`, `nosoft=1` | same |
| Glows and colours of one copy of a thing show on all copies (OT3-1540) | all | 0 | 1 day, bake; check first that it is still so | step 3 gives each its own |

## 4. The rest, one line each

Not checked in the code again: the state is that of the notes and tickets. Effort: S up to a day, M two to four, L more. Tier is mid and high, needs are bake +S, cost is ? and the rebuild changes nothing, **unless the line says otherwise**.

**Light and rooms**
- Rooms softly lit by what the lamps shine on (with OT3-1179, the bounce in screen space). High. L. **Step 5**; the solver is written. The largest change of all and the dearest.
- Lamp shadows that hold still (`lampshadow`, OT3-2576). High. L. **Step 5.**
- Beams of daylight through windows, brighter panes by day (OT3-2476, with 1217, 1223, 1236). 220 rooms have windows. First version on a branch, two villages. M. Cheaper after step 2.
- Shade that has a shape: eaves and undersides darker (OT3-2884). All tiers. Card 0.1 (c). S. **Step 2**, one shared light function. Away from the original's flat light: taste.
- Lava lights the rock (`lavalight`, OT3-2792, with 1322). All, 47 rooms. Card 0.1 (m). Page. Small in one of two rooms seen; the other pair was spoiled by a fight.
- Lamps no longer shine through walls (OT3-1176). All. M, no shader. Cheaper with steps 2 and 5.
- Dark lights that make black holes become soft shade (OT3-1249); glow in mines keeps its contrast (OT3-1282). All. S each.
- Wider reach of street lamps (OT3-1288): lamps light 1 to 9% of a town today. All. S. Lit windows first.
- Halos round lamps in mist and round flames (OT3-1201, 1204). High. M.
- Flames and braziers: tiny far flames no longer crawl (OT3-1195), the flame breathes with its light (OT3-1240). All. S each.
- Night horizon a little lighter than the land, moonlit haze (`nightlift`, OT3-1351, 1267). All, 0, page. A picture after the moon's own light (on already).

**Shadows**
- The own shadow and mirror image in first person (OT3-1211). High. M. Cheaper with step 3.
- Painted shade under trees does not lie beside the real shadow or mirror the sky when wet (OT3-1275, 1278, 1259). M. **Step 2.**

**Trees, plants, ground**
- Meadows (OT3-2585). 834 to 1,270 clumps on high (c). L. **Step 3, thick in step 5.** Today's `?grass=1` stays off.
- Light through leaves against the sun, crowns that shade as a body (OT3-1219, 1224). Changes 1 to 2% of leaf pixels at noon (modelled). S. With row 10.
- Distant crowns less thick and dark (OT3-3153, with 1235, 1241). All, 0, S. Carry into step 2.
- Distant leaves flicker 13% less (OT3-3219). Low, mid. 0, S. Pointless on mid once row 10 is there.
- Steep cliffs without drawn-out stone (OT3-1152). On a branch. M. **Step 2**, with the new ground.
- Pale rock tops as in the original (OT3-2885). Idea. S.
- Rocks that meet the ground softly. Idea. M. **Step 2.**
- Rounder pots, barrels and trunks (`meshround`, OT3-2501). High. More triangles. Built on a branch. S to land. Same in step 1 and later.
- Rounder heads up close (OT3-1182). High. M. Faces were judged no worse than the original: last.
- Doubled, floating and sunk furniture put right (OT3-2623). All, 0. Data, needs a decision. **Multiplayer: everybody must get the same places.**

**Water**
- Land and houses mirrored in the water (`mirror`, OT3-2417, with 1153). High. 2.5 to 5 ms (m, old, wrong clip plane). Page. Ask again after **step 2**.
- The bottom's light pattern stays when one dives (OT3-1353); red fades with depth (OT3-1348); a gentle sway (OT3-1359). Card 0.1, 0.2 to 0.3 (e), only under water. M together, one pass, written once for the new engine.
- Ripples that fit the body, at one's own feet, farther off, with splashes and a wake (OT3-1196, 1198, 1207, 1215, 1222). M. Friends' ripples come from the same places.
- Waterfalls: white water, churn at the foot, faster as they fall, moving from afar (OT3-1248, 1257, 1264, 1274, 1280). M. Far ones are cheaper with step 2.
- Ashmire mud that looks wet and heaves (OT3-1396 to 1399). M.
- Lights in the sea stay in the sea and never take a lamp's place (OT3-1183, 1191, 1200, 1206). All. S. The place question is pointless after step 2 (many lights).
- Rooms' water without a tint, as in the original (`under-water.md`, section 4). All, 0, S. A decision.

**Sky and weather**
- Wet ground that stays under the open sky only, dries, and leaves puddles (OT3-1250, with 1238). On a branch. M. Cheaper in step 2's ground.
- Smoke that leans in the wind, spreads and is seen from afar (OT3-1337, 1342, 1346). On a branch in part. M. Far smoke with step 3.
- Rain seen beyond 4 m, lit by lamps, with splashes on the ground (OT3-1228, 1232, 1256). High. M. Cheaper with step 3.
- **Solstheim and Mournhold, ranked: [`expansions-solstheim-mournhold.md`](expansions-solstheim-mournhold.md) (pass 361).** First pictures of Mournhold, then a count of the pieces drawn there.
- **Bad weather on laptops, ranked: [`weather-on-most-laptops.md`](weather-on-most-laptops.md) (pass 360).** First in one engine bake: the picture ends where the storm's fog ends (OT3-3384, saves a third to half of the objects), dust that stays in the world (OT3-1272, 1279), rain that does not stop before thunder (OT3-3385). Then roofs that keep the rain out (OT3-1148).
- Storms: puffs that stay in the world, fade in, take the light, keep out from under roofs; veils in the air (OT3-1272, 1279, 1284, 1291, 1302, 1305, 1307, 1148, 1197). M to L. After the decision on OT3-2838.
- Snow that stays in place in a blizzard (`blizzard`), gentler dawn and dusk (`todease`). All, 0, page. One run of 25 minutes (e).
- Clouds without a repeating pattern, with finer edges and bright rims, their shadows on the land (OT3-1303, 1321, 1218, 1205). High. M.
- Sky colours that bend towards the horizon and match the haze (OT3-1209, 1225, 1141, 1172). M. Away from the original: taste.
- Moon halos (OT3-1347), stars that are sharper and twinkle (OT3-1338, 1343). High. S.
- Lightning that lights the sky and not one's shadow (OT3-1263); the same flash for friends (OT3-1693, **needs the simulator**). M.
- Glittering snow, ice that looks like ice (OT3-1323, 1330). High. S. After `suncap`.

**People, fights, magic**
- Blood that flies from the blow, sparks from Dwemer metal, drops on the ground (OT3-1210, 1226, 1233). All. S each; drops are a decision.
- Weak and strong blows look different on a friend's copy (no ticket). All, 0, client Lua. S. After s194 with OT3-3323.
- Spells that light the wall they hit and glow (OT3-1246, 1262, 1184), without hard cuts in the floor (OT3-1255). M. **Many lights: step 2.**
- A werewolf's wide view (OT3-2665). All, 0. S.
- Eyes that catch the light, animals' eyes at night (OT3-1173, 1411, 1412). S to M.
- The own head hidden when the camera is pressed against it; hair edges (OT3-1190); a sheen on hair (OT3-1150). S each.
- Bodies as few draws, bones that carry nothing skipped (OT3-1114, 2646). Main 0.4 to 0.7 on high (c). **Step 3 makes both pointless.**

**Places**
- Ghostfence: a thin glowing skin, moving and visible from afar, with light in the air (OT3-1276, 1328, 1401, 1402). M. Far part with step 2.
- Red Mountain and Akulakhan: smoke that darkens, cheaper bursts, the crater's cloud (OT3-1403 to 1405); cracks that glow (OT3-1336). S to M. Glowing cracks with step 2's ground.
- Lava that glows past white, heat above fire, lava and falls (OT3-1314, 1334, 1230, 1301). High. M.
- Sotha Sil's steam, the rockslide, Dwemer chimneys, glass, cobwebs, underwater bubbles, Mournhold's haze (OT3-1410, 1409, 1350, 1252, 1251, 1266, 1277, 1281). S each. When somebody is there anyway.
- Banners and striders do not jump as their cell arrives (OT3-1408). All. S. Step 3 does it anyway.

**Sharpness and interface**
- Smooth edges as on high for mid (`smaa`). Card 0.3, 17 MB (e). Page. Only if mid is under its limit.
- Relief on walls at the first visit, kept on the player's disk (OT3-2513, 2514, with 1324, 1333). M, written. Disk instead of time.
- World map without blocks (OT3-1520), sharp letters on dense screens (OT3-1521, judged once, little gain), a quality choice in the game's own menu (OT3-1258: written 24 December, not baked; Auto, Low, Medium or High at the top of Options, Video, Detail Level; it is the page's tier from the next start on, what a player set option by option stays, and a built-in card keeps its cap under High; a choice above Auto that the browser killed a run on is left out for one start, and dropped the second time within a week; OT3-1273 open), its words in the player's language (OT3-1268, done). All, 0. S to M.
- Finer picture or sharpening where the card has room (OT3-1138, 1139). High. Page or S. After a week of `gpuMs=`.
- HDR screens: not worth it now (`displays-wide-colour-and-hdr.md`). No red flash for those who cannot bear it (OT3-3070): all, 0, page, a decision.

**Loading and speed** (nobody sees them as a look)
- Files in play order: first loads in about a quarter of the time on a bench, before OT3-3036 (OT3-2208). All. Built. **Waits for the maintainer's legal answer.**
- First start in smaller pieces, figures of Seyda Neen fetched early (OT3-1684, 1685); the next cell's meshes and server data read before the border (OT3-1678 **needs the server**, 1679). M.
- 49 MB less memory for shader texts, 7 instead (OT3-1865). All. S.
- Minimap drawn once a cell (OT3-1526): -1 to -3 ms at a border (e). S. Counters for waits on files (OT3-2210), telemetry by pass (OT3-1161). S.
- Smaller locks and an empty walk in OSG (OT3-1505, 1507): 0.4 and 0.8 to 1.1 ms of main thread (m, old build). New toolchain image. The second goes away with OSG in steps 1 to 3.
- Smaller textures on low where memory is short (OT3-1656). Low. Page. A decision.
- No sky under the water (`watercut`). All. Saves 0.1 (c). Page. Pointless after step 2.
- A very low tier (OT3-1135). Only if s2097 and rows 1 to 10 of section 2 are not enough.

## 5. Struck

- **Done** (in the Christmas build or before): the 24,576-unit view (OT3-1116), smaller shadows and view for built-in graphics (OT3-1134), softer shadow edges (OT3-1145), grain up close (OT3-1143), skin (first half of OT3-1150), the night light at the horizon (OT3-1136, moonlight), flames that stay yellow (OT3-1213, by OT3-2898), snow that keeps its texture (OT3-1317, by `suncap`), merged pieces kept (OT3-2645), warm glow of lamps, bloom, haze, film curve. **The tickets still say Backlog;** each needs a second look before it is closed.
- **The rebuild does it, do not build on the old path:** ground in one pass (OT3-1073) and its borders (OT3-1391 to 1395), simpler far objects (`farshape`) and any fade for far things, small things left out by size (OT3-1132), recorded and repeated draws (OT3-1159, 1125, 1247), many lights (OT3-1121, 1122), particles on the card (OT3-1160), a distance limit for the picture under water, OpenMW's water without its extra picture (OT3-1529).
- **Against the order "original textures only", or pointless with it:** higher-resolution textures (OT3-1158), their packing (OT3-1154), step 12 of `roadmap-after-christmas.md`, licensed grass (first half of OT3-1129).
- **Looked at and dropped:** finer rocks and caves (hardly seen at 20 to 80 times the triangles), smooth normals alone (OT3-1123, hardly seen), a sun shining through every shadow, alpha to coverage, sun rays indoors on mid, less light in rooms (OT3-1117, `roomshape` instead), more gamma at night (OT3-1113, 1146), linear sky mixing.
