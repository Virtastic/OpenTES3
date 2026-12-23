# Crowds: what 100 to 200 people cost and what is cut first (pass 338, OT3-1065)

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
frame (median), and 50 people at 17 draws are 850 more: nearly three times as many. In time, the figure of July gives 4 ms for 50
people on a workstation, so about 17 ms on a laptop four times slower (computed): half of the 33 ms that 30 frames allow.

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

**Send low fewer than 50 people**, about 25, own party first. It is the only lever that cuts all three costs together (draws, skinning,
scripts), and it needs no new look. The server would need to know the viewer's tier, which I did not find it is told today. It hides
people who are really there, so it is a decision for the maintainer, **and it needs the number first**:

`MEASURE_ON=1 MEASURE_THROTTLE=4 SCENARIOS="s470" SRC=$PWD HOST_SRC=$PWD bash ci/jenkins/run-harness.sh`, with the client on low.
It fills a square step by step and says how many people keep 30 frames. The same run answers whether 50 is right for mid and high.

Not worth doing on the old path: joining the parts of a body into one draw. They have different textures; it is step 3 of the rebuild.

Tool: `people.py` in `~/opentes3-work/gfx-diffs-combined/tools-pass338/`.
