# Crowds: what 100 to 200 people cost and what is cut first (passes 338 and 339, OT3-1065)

> **Rebuild (pass 328): easier, step 3.** People become a few draws each there. Section 3 is the server's and stands by itself.

**Priority: P1** for the measuring run, **P2** for section 3. Read in the code, and counted in live telemetry of 21 and 22 December.
**One crowd has been measured, long ago:** in July 2026, on a workstation, 64 people in one cell ran at 48 frames, 0.086 ms for each
further person (`server/README.md`, "Client cost per avatar"). That was the old renderer and the old look. Nothing since: s470 (frames
against people) and s742 (memory) skip unless `MEASURE_ON=1`. No crowd has been measured on low, or on a slow machine.

## 1. What one person costs

| | low | high | how known |
|---|---|---|---|
| draws in the picture | 20 to 22; **17** with 5 to 10 in view | 20; 15 to 20 with 10 or more | live telemetry, 994 and 848 lines |
| draws in the shadow map | 13 to 14; 4 to 6 with 5 or more in view | 22 to 36 | the same |
| share of all draws | 15 to 17 % at 3 to 4 people | 14 to 15 % | the same |
| skinning | on the processor, every part, once a frame | the same | read; 1.5 to 2 ms at 30 people (older note) |
| name | text, 20 at most, the nearest, within 3,500 units | the same | read |

The live lines never had more than 13 people in view; **above that the draws are computed.** Low draws 493 things in a typical
frame (median), and 50 people at 17 draws are 850 more: nearly three times as many. **In time: section 5.** The 4 ms for 50 people that stood here
came from July's figure and were about five times too low.

There are no blob shadows; the names cost at most two sight tests a frame and were timed at 1.5 ms before they were mended (OT3-1040).

## 2. What is cut first, in order

1. **The server sends the 50 nearest** (`limits.maxVisiblePlayers`), the own party always. All tiers get the same 50.
2. **Distance:** low draws people to 3,584 units, mid and high to 7,168. Beyond it, 8 on low, 24 on mid, all on high
   (finding 1512), own party first.
3. **Full movement:** only the 12 nearest are fully simulated; the others are put where they belong, and their poses come less often.
4. **Shadows:** on low only within 512 units.
5. **Names:** the 20 nearest; they fade with distance and stack instead of overlapping.

## 3. What flickers: the edge of the 50 (OT3-2773, draft)

- **Outdoors** the 50 nearest are chosen anew 15 times a second, with no margin. The radius around a player has one, the far
  places on low have one, this has none. Counted in the server's own code, 120 made-up people in a square of 4,000 units, a third
  walking: **about 150 bodies a minute vanish on each screen, and as many are built.** Building a body is the dearest thing a
  person does to a frame, and with section 2 of [`magic-against-the-original.md`](magic-against-the-original.md) each glowing
  piece loads its 32 pictures again.

  | whoever is in view counts nearer by | bodies taken away a minute, 70 people | 120 | 200 |
  |---|---|---|---|
  | nothing (now) | 67 | 153 | 214 |
  | a tenth | 42 | 105 | 149 |
  | **a fifth (draft)** | 33 | 91 | 128 |
  | three tenths | 26 | 80 | 108 |

  What is left is people really walking in and out of the nearest 50. The price: a newcomer shows a little later.
- **In a room** everybody counts as equally far, so whoever joined first is sent. With more than 50 in one room the person next to
  you can be missing. The draft goes by the real distance.
- **On low past the range** a body that gains or loses one of the 8 places comes or goes without a fade (known, 1512).

## 4. The one change that would help low most

**Send low fewer than 50 people**, own party first. It is the only lever that cuts all three costs together (draws, skinning, scripts), and it
needs no new look. The server is not told the viewer's tier today, except in the text of the log lines. It hides people who are really there,
so it is the maintainer's decision; section 5 has what is known and the run that settles it.

Not worth doing on the old path: joining the parts of a body into one draw. They have different textures; it is step 3 of the rebuild.

Tool: `people.py` in `~/opentes3-work/gfx-diffs-combined/tools-pass338/`.

## 5. How many people can a low computer draw at 30 frames? (pass 339)

**Not known. The best estimate is 10 to 35 on a small laptop, for the processor alone.** It rests on one low session, so it is no ground for a decision yet.

**What one more person costs the main thread, from live players** (hotfix 13, WebGPU, 13 to 22 December; the frame time against the number of people
drawn, compared only within one session and one cell, other draws taken out). NPCs count as people.

| | sessions | ms for each person drawn | most people ever in view |
|---|---|---|---|
| low | **1** | 0.45 (0.33 to 0.60) | 10 |
| high | 17 | median 0.59, the middle half 0.47 to 1.02 | 15 |

- That is five to seven times July's 0.086 ms. July counted people *around*, also behind the camera, and its bots send no face and no clothes, so
  the page drew the bare template body. The two are not the same thing.
- **It is a figure for the live build.** Since then several costs of a person have fallen, none measured in a crowd: the draw tree rebuilt in every
  frame (finding 1320), shadow casters (715), the script of a friend who stands (OT3-2536, 680 to 40 instructions), the page's list of people (OT3-2763).
- The one low computer needs about 7 ms with nobody in view. It is a fast one; most laptops are not.

**What follows for 33 ms a frame** (computed: 7 ms and 0.45 ms, both times the slowness; nobody else in the frame, graphics card not counted):

| computer, against that one | people that fit | with 0.60 to 0.33 ms |
|---|---|---|
| the same | 58 | 44 to 80 |
| 1.5 times slower | 34 | 25 to 46 |
| 2 times | 21 | 16 to 29 |
| 2.5 times | 14 | 11 to 19 |
| 3 times | 9 | 7 to 12 |

Town NPCs are in these numbers. In the live lines 4 to 5 people were in view in Seyda Neen and Balmora (median, players and NPCs), 8 to 9 in one line of ten:
that many places are taken before the first stranger comes. Sending 25 instead of 50 saves 11 ms a frame on that computer
and 22 ms on one half as fast.

**What is missing**

1. Any frame with more than 15 people in it, on any tier.
2. A low session on a slow computer: two low sessions in nine days, both quick. How slow the players' laptops are is unknown.
3. The graphics card's share: low, 1080p, integrated. The live lines had no GPU time.
4. The new build.

**The run that settles it: s470, after the draft `ot3-2813-s470-low-dressed-crowd.diff` (OT3-2813).** Without the draft the run answers another question: it let the page
choose the tier (high on the Arc), sent undressed bodies, and counted people behind the camera. (Pass 338 recommended it as it was; that was wrong.)
With it: low, 1080p, clothes and armour, a quarter turn after every sample, and the cost split into *in the picture* and *around*.

`MEASURE_ON=1 MEASURE_THROTTLE=2 HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS="s470" SRC=$PWD HOST_SRC=$PWD bash ci/jenkins/run-harness.sh`

- About 20 minutes a run (six steps of two minutes, and the start; an estimate), on an idle machine. Once with 2, once with 4: together they cover the middle and the bad laptop.
- It answers the processor's half: a line `S470 around=.. drawn=.. p50=.. bound=cpu|gpu` for each number of people, and `recommended`.
- **The graphics card's half needs a real small laptop** with `MEASURE_THROTTLE=1`: the same computer that s2097 waits for.
- **What it tells the maintainer:** at 50 or more nobody has to be hidden on such a computer; below that, `recommended` is the number to weigh against hiding real players.

Tool: `people-in-frame.py` in `~/opentes3-work/gfx-diffs-combined/tools-pass339/`.

## 6. A wedding: 60 to 128 people in one place, 30 of them shown (OT3-3714, read in the code on 25 December; nothing measured)

`[limits] maxVisiblePlayers` is 30 on the live box (50 where the config names none). The party and whoever you trade, duel, fight or whisper with come first. "Grows with" says what one page gets more of.

**For everybody who is NOT shown**

| what | how much | limit |
|---|---|---|
| body, poses, name, steps, sounds, script | none | - |
| **their summons, pack animals and companions** | not drawn, but walked and animated, with physics and a script each, and up to 20 poses a second of 28 bytes | **none for the page**: 16 followers a person, and the summons on top. Mended by OT3-3714: only the poses on the line are left. Until then they were also heard, steps and cries of creatures nobody saw; now they are not |
| health, magicka and fatigue bars | one message every 3 s from somebody who stands; within 1,000 units up to 4 a second while they change, farther off 1 | by the person: 98 people are about 33 messages a second at rest and about 390 at worst |
| look, gear, effects | one message each at the meeting and at every change; the page only stores them | by the person |
| spells and shots | up to 4 a second; without a body the page plays nothing. A summoning spell still fetches the creature's files (4 to 14 MB, once for each kind) | by the kinds of summons |
| list of players, titles | the page writes the whole list anew when anybody comes or goes; the titles come whole when any of them changes | 128 rows |
| marks on the map | friends and party only | the party |

**For each of the 30 who are**

| what | how much | limit |
|---|---|---|
| draws | 17 to 22 each, the shadows apart (section 1) | 30 people |
| full movement and steering | the nearest 12; the others are put where they belong | 12 |
| names | 20, within 3,500 units | 20 |
| **their servants** | drawn, walked and animated like any creature | **none** |

**Whoever is there, shown or not:** things on the ground; each is drawn. Dropped by players: 500 in an outdoor cell (100 an account), so 4,500 in the nine cells around. What scripts and the simulator put there comes on top, up to 2,000 rows in a cell. In a room 2,000 rows in all; with OT3-3676 (its own branch, not in this tree) 1,200 of them laid down by hand. Town NPCs as always.

**What follows**

- After OT3-3714 the largest thing without a limit is the servants of the 30 who are shown. A limit there hides something that is there, so it needs a number first.
- Of what is bounded, the things on the ground come next: 500 in one square are more draws than 20 people.
- 1.10 ms for each shown person on a processor slowed to half (24 December) is the only fresh figure, and nobody in that run had a servant.
