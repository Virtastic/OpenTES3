# The first ten minutes, as a new player sees them (pass 326)

**One page for the maintainer, only what still looks poor: [`first-five-minutes.md`](first-five-minutes.md) (pass 331).**

OT3-1065, notes only, 2026-12-22. From the start page to Balmora: what looks poor, what it takes, who sees it, and whether it can
be in the Christmas release. Engine and shader changes end on **23 December, 12:00 UTC**. How long the loading takes is in
[`first-boot.md`](first-boot.md) and finding 1214; what the loading screen shows is in `archive/loading-first-look.md`.

**How sure.** *Seen*: in a picture. The start page and the bare loading screen were drawn tonight in a plain Chromium, without a server. The
dock, the creek, the shop and Balmora are s2145's pictures of build `fa9f1157`. *Counted*: from the retail files. **There is no
recent picture of the prison ship, character creation or the census office**, so nothing here judges how they look.

## The path

| # | place | what looks poor | who sees it | what it takes | for Christmas? |
|---|---|---|---|---|---|
| 1 | **start page** | text on near-black, no picture; at 1080p the lower third is empty. In a window 3840 wide at scale 1 the column is 500 pixels wide. The specks behind it repeat every 720 pixels (*seen*) | everybody, some seconds | page only. Larger type in wide windows and specks that do not repeat: an hour or two. A picture behind it is taste, and a question of rights if it shows the game | could, needs no bake; not worth a risk now |
| 2 | **loading screen** | the same black with one bar and one line of text, for as long as 277 MB take: 22 s at 100 Mbit/s, 3 min 40 s at 10 (*measured, 4 December*) | every new player | fewer bytes, not a nicer screen: archives in play order, a quarter of the time on a bench | waits for the maintainer's word on row 66 |
| 3 | **prison ship** | small textures close to the eye: at least 30 of its 42 are 128 pixels or less on their longer side (*counted*) | everybody, some minutes | fine grain (OT3-2213) | **on in the next build** for mid and high, not on integrated graphics (corrected, pass 331); not seen in a picture |
| 4 | **character creation** | the figure had stairs for edges, and took on the weather's haze and wetness | everybody | nothing more | **landed** (`cd592e78a`, `255912d8a`), waits for a bake |
| 5 | **the hatch** | **the picture stands still for 1 to 13 s** (*measured live, 15 sessions*) | every new player, once | finding 1214: two of three parts are fixed on the branch | partly; s905 measures it on the new build |
| 6 | **the dock** | almost white minimap; grey sails and ropes before the sky; paler sky than the original's (*seen*) | everybody on mid and high; the paler sky on every tier | map and grey veil have **landed** (OT3-2521, OT3-2522). Sky: `?daycolour=1` (OT3-2529) | the first two yes; the sky needs the maintainer's yes |
| 7 | **the creek** | white surf along still water (*seen*) | mid and high | nothing more | **landed** (OT3-2528, `757042ae3`), waits for a bake |
| 8 | the same | the shadow under the bridge is nearly black with a sharp edge: the bank in shade is 20 of 255, against 23 in the original and 46 on low (*seen*) | mid and high | shade was counted twice (`2b6d0d6ff`), not in this build. Look again before doing more | landed; judge on the new build |
| 9 | **Arrille's shop** | fine upright stripes on near walls (*seen*) | mid and high | nothing more | **landed** (`9db1760be`) |
| 10 | **people, everywhere** | they snap from one movement into the next: standing to walking, walking to fighting | **everybody, all the time, every tier** | OpenMW can ease them, and the code and its rules are already in our build. Switched off. One line on the page: [`animation-smooth-transitions-blending.md`](animation-smooth-transitions-blending.md) | the switch, yes; on by default only after two engine faults are repaired (OT3-2571) and somebody has seen it move: not for Christmas |
| 11 | **Balmora** | low shows fewer far hills; paler ground than the original's (*seen*) | low; every tier | the low agent; `?daycolour=1` | as 6 |

## What is good already

- **The shop:** the same mood as the original, but one can see into the corners. Arrille's face is brighter (115 against 63, red channel).
- **The dock on high:** the far shore and its trees, where the original ends in fog.
- **Balmora on high:** hills behind the town.

## In what order

1. **The hatch** (5). It is the only place here that makes people leave. Finding 1214 names what is still open.
2. **People's movements** (10). The only item that is seen everywhere and that nobody had picked up since pass 58.
3. **The loading time** (2), by the answer to row 66.
4. **A picture of what we have never looked at** (3, 4, and the census office): s2165, below. **P2.**
5. The start page (1), after Christmas.

## The pictures still to take (pass 327)

I searched the saved runs for stills of the ship, character creation or the office and found none. The scenarios that walk there
(s1290, s905, s241 and others) take no pictures.

**s2165** takes them: a tested draft, `~/opentes3-work/gfx-diffs-combined/first-ten-minutes-sheet.diff`, never run in the harness. One new
character per boot, twelve views in play order: waking, Jiub, the hold, the face window, the middle deck, off the boat, the dock,
the yard, the first street, the office, its desk, the captain. The boots are s2145's: our engine imitating the original, high, mid, low. It
judges nothing; somebody looks at the sheet. Expected: 30 to 40 minutes for four boots.

    MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_RENDERER=webgpu S2165_BOOTS=retail,high,low SCENARIOS=s2165 \
      ENGINE_TAG=<engine> PEER_TAG=<peer> SRC=$PWD HOST_SRC=$PWD LOG=<file> bash ci/jenkins/run-harness.sh

**What to look for,** from the light the files give these rooms (*counted*). Every lamp in both is warm (245, 140, 40).

| room | ambient light | its "sun" | the question |
|---|---|---|---|
| prison ship | 80, 61, 41 | 66, 51, 34 | everything is brown on brown: do Jiub and the crates stand out from the wall? |
| census office | 55, 45, 45 | 87, 58, 13 | a strong yellow light from one side: does it burn the walls, or turn faces yellow? |
