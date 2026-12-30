# The gate of step 1 (Balmora, solid statics)

OT3-2582. Written on 2026-12-22, before anybody has a number of the new path. A change after the first number is a
change of the rule: say so here, with the date and the reason. The maintainer decides go or stop; this page says what
the numbers have to show for the recommendation to be "go".

## What is compared

One build, one tier a run, WebGPU, 1920x1080, noon on a frozen clock, Clear, the view distance pinned at the tier's
ceiling, frame cap off, grass and rounder outlines (OT3-2501) off. **Off** is today's WebGPU path, **on** is `?wgen=1`. The scenario is s2581.

| | |
|---|---|
| judged | milliseconds of the page's main thread per engine frame: OSG's cull + OSG's draw + what the new path spends there outside both (`__omwWgen.cullMs + encodeMs`) |
| where | Balmora: street (decides), river, east bank, roofs. Must not get slower: those, the Balmora Mages Guild, Seyda Neen, Vivec |
| order | four boots, off on on off; the whole thing twice. Four pairs of off and on |
| machine | the harness machine, idle, one lane, no retry. It decides the CPU half |

## Go

All of these:

1. **Clearly lower.** Balmora street, on low and on mid: the median of the four pairs is at least **25 %** lower, and no
   pair is under **15 %**. High is reported, and falls under 3.
2. **Gone, not moved.** `rend` (the engine's whole render phase) and the whole engine frame each fall by at least
   **80 %** of the milliseconds that the judged sum lost.
3. **Nobody slower.** No view on any tier: frame p50 and p95 not higher by more than the larger of 3 % and 0.3 ms. The
   GPU's time on low not higher by more than 5 %.
4. **The same picture**, below.
5. **It really drew.** `__omwWgen.on` is true in every "on" sample, with draws above zero. A fallback is a failed run, and so
   is a boot in which any view was drawn by WebGL2, whatever the address asked for.

A run counts only if its two "off" boots differ by 5 % or less in the judged sum at Balmora street. If not: again, on a
quieter machine. No run is dropped for its result.

The new path draws a group only after the old one has drawn it once. So at every new spot the camera first turns once round,
on both sides, and with the new path the view then waits until `__omwWgen.draws` stands still (at most 30 s).

For 10 to 15 s after a load today's engine records its still draws again, and the draw is too long meanwhile. That would
flatter the new path, so a view waits at least 20 s and until the records a frame stop changing (at most 60 s). A run
whose Balmora street did not get there does not count. The build has findings 1320 to 1322: e737b718 and fa9f1157 are no baseline.

**A build that decides also has finding 1422** (OT3-2645, `5d7a666c6`; on its own branch `66acd1393`). Without it, merged pieces that share a mesh share
one table of kept draws, and today's path draws many of them in full in every frame (about 340 of 1,584 draws at Hla Oad on
high, counted on e737b718; that these are the merged pieces is a conclusion). The new path would win by a fault that is
already mended, and the ceiling below would count the same draws as a saving of step 1. `?wgcount=1` needs it too: the counter keeps a piece's kind in the callback they share. A build without it
still says what the players of that build pay, and nothing about the gate.

Memory (wasm heap in use, JS, GPU) is reported for both sides and is not a condition of step 1: old and new exist
side by side until the old path goes.

## Before more is built

Step 1 can save at most what it takes over: **solid** parts of the merged statics, and of live objects that stand
still, in the **main** view. Three numbers from Balmora street say how much that is:

1. Milliseconds: cull + draw with the statics shown less without (`omw_debug_hide_mask`, OT3-2583), hidden in the main
   view alone. Shadows stay on, as played: the sun's maps go on drawing the statics and keep the range they had, else
   they would be fitted to the emptier view and the number would hold shadow work too.
2. The share of it that is solid: draws by pass, kind and surface (`?wgcount=1`, OT3-2583). The mask holds
   the merged chunks and the live statics, doors and activators, with their cut-out parts, which step 1 leaves alone.
   The milliseconds are scaled by the draws, and that is an estimate: a cut-out is not known to cost what a solid part
   costs. Containers, lamps and loose things (`Mask_Object`) are not in the milliseconds; the count has them as
   `liveObject`.
3. Against cull + draw of the same page with everything, the mean of the row before and the row after. A saving no larger
   than those two are apart says nothing.

**If that is under 25 %, step 1 cannot pass by itself**: then the scope or the number is changed before the work, by
the lead and the maintainer. The same boot also hides the statics in the sun's maps: that is the ceiling if step 1 takes
their static casters too.

`S2581_SIDES=ceiling S2581_STREET=1` measures the milliseconds, then counts on the same page (`omw_debug_wgcount`), and prints the answer ("S2581 decides"): step 1 can reach the
gate as planned, only with the static casters, not at all, or too near to say. The new path's own work is not in it, so a
ceiling just over 25 % is no promise.

**With and without the asset pack** (`openmw-web-assets.bsa`: meshes that put several textures on one sheet; the live site has it, and the maintainer
may take it out). It changes what there is to save, so a saving is compared with the total of its own run only, and the run that matches the release
decides. `S2581_NOPACK=1` measures without it; every boot logs whether it was there. Solid static pieces that step 1 can take, chunks and live objects,
in all directions, computed by `gen/tools/scene-count.mjs` with and without `--pack`:

| | retail meshes | with the pack |
|---|---|---|
| Balmora, low | 967 | 377 |
| Balmora, high | 1973 | 1234 |
| Vivec, low | 1095 | 764 |
| Seyda Neen, low | 850 | 522 |

The right column is too small: 37 to 39 meshes of the pack are not read to the end by the tool, and 131 of Balmora's 1420 near objects are missing with them.
The number of pieces in view that the test page used (615 and 891) is the left column's kind.

An engine without the hook has only a much looser ceiling: the world hidden with `ToggleWorld`, which takes ground,
objects, plants and actors away as well, their shadows with them, and empties the water's passes. If even that is under
25 %, there is no need to wait.

*Changed 2026-12-22, before any run: this was to be read on a page with `?noshadow=1`. That page asks for shaders that
are not baked and falls back to WebGL2 (seen on fa9f1157, low). And the first hook hid the statics in the sun's maps too,
since the shadow cameras take the main view's mask over. No limit changed.*

The counts of the merged chunks (`pagedNear` and `pagedFar`, never the milliseconds) are compared with part world's, computed from the retail files (OT3-2592: Balmora 868 merged parts loaded,
783 of them solid, on mid). Theirs are before the view cuts anything away, so the engine must draw fewer, never more.
They are of the retail meshes: compare them with a run without the asset pack (with it: 381 merged parts, a little too few, see above).
Mid and high are measured apart: on high the distance alone holds more parts than the town.

Ceilings for the solid merged parts in the main view, from part world's model (computed, a wedge on the map, nothing
hidden, never compared with the engine). A count above them means the model is wrong; one below says little:

| view | mid | high |
|---|---|---|
| Balmora street | 614 | 825 |
| Balmora river / east bank / roofs | 702 / 574 / 750 | 1,100 / 1,079 / 997 |
| Seyda Neen street / coast | 636 / 510 | 1,220 / 723 |
| Vivec canton / bridge | 409 / 345 | 1,144 / 871 |

*24 December, before any run:* the column mid was counted with small things left out below 0.01 of their distance. Since OT3-2607 (`09ecc4ef5`) the page
says 0.005 on mid, as on high. All round the player that is 16 merged far parts more in Balmora, 48 in Vivec and 41 in Seyda Neen (counted, retail
meshes), so a count up to that much over the column is no fault. The tools have the new value; the column is counted again before the first run. No limit changed.

`S2581_SIDES=count,countnew` (OT3-2583) also counts the same views with `?wgen=1` and the parts, what the new path drew beside today's leaves, and says
per view where the two differ in triangles; draws are not compared, a leaf is not one draw of the new path. Not part of the gate.

s2581 with `S2581_SIDES=count` prints the share per view: solid merged statics and solid live objects, in the main view
and in each map of the sun, beside all of the frame's draws. If step 1 is widened to the sun's static casters because
of it, this gate stays as it is: it judges the whole frame's cull + draw.

## The first runs: one evening, one script
Nothing has run yet. The first time that the machine is free after the release:
```
git worktree add --detach .claude/worktrees/wgen-evening ot3-jan-wgen        # the commit to be measured, pinned
bash .claude/worktrees/wgen-evening/wasm-build/wgen-evening.sh --dry-run     # what it does
bash .claude/worktrees/wgen-evening/wasm-build/wgen-evening.sh
```
**Before all of that, as the first thing after the release:** `bash wasm-build/wgen-compile.sh`, in the background, in a tree whose HEAD is the commit to be measured. The
switch `?wgen=1` does not protect the build: `link-openmw.sh` compiles the new files in every WebGPU bake, and none of them has been through emscripten.
**The branch does not go onto `ot3-january` before that says "all compiled".** It checks the syntax of every file that the branch changed, headers too, one short
step at a time; nothing is baked, and only its table is kept (`~/opentes3-work/january/after/compile-<commit>.txt`, with the seconds of each file: how long it takes
nobody knows yet). The evening script does not start it, it only asks for its table: a new commit needs a new one. It does not link, so a function that is
declared and nowhere written is not found here. The bake does not stop at it either, it only warns: [`FIRST-RUNS.md`](FIRST-RUNS.md), step 2b, asks the finished loader.

**What is looked at in which order, and what ends the evening early: [`FIRST-RUNS.md`](FIRST-RUNS.md), one page.**

**The build:** engine with test hooks and WebGPU, and the peer, both of the tip of `ot3-jan-wgen`; its shaders are baked anew. An older bake cannot be
used: positions carry `@invariant` since OT3-2593 and `gen-wgsl.mjs` refuses modules without it. The branch holds findings 1320 to 1322 and 1422.
It wants 28 GB of memory, no other work on the machine, and it touches nothing live. **Disk:** 16 GB always stay free (`DISK_FLOOR`); beside them it asks
for 8 GB for the engine and then 6 for the peer (estimated; `disk.txt` tells what it was). So **24 GB have to be free** at the start of the engine's build.
Whatever it started is stopped when the floor is reached, or when the script itself ends. It removes no image and no build layer: it cannot know whose they
are. A peer that January's session baked saves the second build
(`PEER_TAG=`, if only drawing differs since its commit).

| step | time (estimated) | what for | if it goes wrong |
|---|---|---|---|
| inputs, shaders, bake | 45 to 70 min | | the script stops and says what is missing |
| **ceiling**, low, mid, high | 10 min each | the line `S2581 decides`: can step 1 reach 25 % at all, alone or with the sun's casters | "too near to say" is asked once more by itself; CANNOT stops before the gate, not before the pictures |
| **check**, low, mid | 7 min each | today draws, each draw is compared with the material of the new path: `differ=0`, 1000 or more compared | a difference stops everything after it: it is mended first |
| **pictures**, low, mid | 15 min each | "The same picture" below, all places | DIFFERENT is looked at by eye, both surfaces |
| why | 5 min | the test page's second run (`thread.md`) | |
| **casters**, mid, high | 65 min each | Balmora street: off, on, on with the sun's still casters, and back. What the second switch brings; pictures on mid. And the way out of a house (below) | the gate runs without them, unless the ceiling asks for them |
| **gate**, low, mid, twice | 4 hours | the table at the top | a run whose two "off" boots are over 5 % apart is done again |

About five hours (estimated) until the numbers that decide what is built next are there; the gate is for the night. The ceiling uses today's path only, so a
failed check does not make its number wrong. All lines that count stand in `numbers.txt` of the result folder. **They go to the maintainer before the
switch is on for anybody.**

**Out of a house** (`S2581 door`, one line a boot): 45 s in the Mages Guild, then out onto the street. What a player would notice first is a long frame there.
The line has the longest frame and what it held, when the new path drew the street again (`firstMs`, `mostMs` for nine tenths), and `skipped` and `missing` on the
way. On the first boot of each side the same follows **in rain** (`S2581 door rain`; as in other sunless weather and on a night without a moon): the sun's shadows are then off outside
and on in the room, so each door changes the maps that every recording names, and the kept street is recorded anew all the same, at about 1 ms a frame. If `mostMs`
is much longer there than in clear weather, the recordings get a second set for "no shadows"; until then that is a loss of the gain, not a wrong picture.
Compare "on" with "off": a longest frame that is clearly longer with the new path is a fault to mend before the switch is on for anybody. The street's
groups are kept for 5 minutes indoors, up to 64 MB of shapes (`World::kAwaySeconds`, `kAwayBytes`: guesses; textures are not counted). The memory line of each boot
says what that costs.

**With or without the asset pack:** the run that matches the live site decides, today with the pack. `S2581_NOPACK=1` before the script measures the other
kind into a folder of its own.

**Not in these runs:** a storm. Since OT3-3384 the far plane comes nearer in thick weather. The new path takes its planes from the same camera and follows by
reading; the pictures are of clear weather. One picture pair in a storm at Balmora street belongs to the first look by hand (`__omwWgenShow`).

## For whoever tries it by hand

`?wgen=1` (and the switches beside it) **stays in the address**: a reload has it again, and so does the reload that the page makes by itself. So a fault of the new path
that loses the graphics device goes like this (read in `play/index.html`, not tried):

1. First loss: the page comes back **on WebGPU, with `?wgen=1`**.
2. Again within 30 minutes: once more with lighter graphics, if they were not lighter yet; after that **the tab stays on WebGL 2**, where the new path does not exist.
   Then every comparison shows WebGL 2 twice: look at `__omwRenderer.chosen`.
3. When that has happened a second time, or at once when the browser calls it a hang, **the browser remembers it for 14 days** for this engine version, in every tab, also
   without `?wgen=1`. A page opened with `?renderer=webgpu`, or with WebGPU picked in Settings, does not write that down and does not heed it.

**To undo it:** take `?wgen=1` out of the address, then `omwSetRenderer(null)` in the browser's console: it forgets the failures and reloads with the renderer the site
chooses. Picking a renderer in Settings forgets them too, but then that choice is kept. **For tests, open the page with `?renderer=webgpu&wgen=1`.**

## The same picture

From **one** boot of `?wgen=1`, through the live switch, with actors hidden and nothing moving but water, clouds and
flames: old, new, new, old. Two boots cannot do it, they do not stand on the same spot to a pixel.

1. **What moves is left out.** A pixel that differs between the two old frames by more than 2 of 255 in a channel is
   masked, and its neighbours. The masked share is printed; over 20 % the view does not count as compared.
2. **The rest is equal**: at least **99.9 %** of the pixels within 2 of 255 in every channel, against both new frames.
3. **No patch**: no 16 or more joined pixels that are off by more than 16 of 255.
4. **Surfaces that lie on each other** may flip, because the order of drawing changes. Each patch over the limit is cut
   out and listed. It is excused only when the two surfaces are named from the retail files and lie less than 0.5 units
   apart there (part world's list, `close-surfaces.mjs`: 9 such pairs around Balmora street, 13 at the port, 10 in
   Seyda Neen, 2 in Vivec, most of them inside one street light). The list leaves out the ground, cut-outs and blended
   shapes: such a patch is open until somebody has looked at both surfaces. "Looks like it" is not enough, and what flips from frame to frame is a fault either way.

The views: all of the table above, plus two hours at Balmora street (noon, dusk) since light is where a new shader goes wrong.

## What this gate does not say

- Nothing about integrated graphics. The card in the harness machine is a desktop one. Before the switch may be on for
  low, s2581 with `MEASURE_TIER=low` has to run on a laptop with such a chip: GPU time not over today's.
- Little about moving. The turn on the spot is judged like any view, and the longest frame of the turn and of a run over
  a cell border is printed with what it held, because new groups wait on the old path first. The run is not judged: it
  is one crossing a boot, too few for a limit. A longest frame that is clearly longer in every pair goes to the
  maintainer with the numbers.
- Shadow maps are fitted to what the old path culls. If the new path takes statics away from it, the maps change
  (part shadow found this). That shows as a picture difference, and is a fault, not a reason for a wider tolerance.
