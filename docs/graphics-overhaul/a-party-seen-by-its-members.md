# What a party looks like to its own members, outside a fight

> **Rebuild (pass 328): stays.** How a copy of a friend moves is not replaced by the new engine; how it is drawn is.

OT3-1065, pass 356, 2026-12-23, notes only. The fight has its own note: [`a-fight-as-one-picture.md`](a-fight-as-one-picture.md).
**How sure.** *Read*: from the code. *Model*: the real `puppet.lua` and `interp.lua` in a small program with the engine's rule for turning. *Computed*: from the code's own numbers. **No picture of two players walking together on a current build has been looked at.** "The original" is what the engine does with a body of its own; there is no party in the original.

## In short

- **By reading, a friend walks, runs, jumps, sneaks, swims and flies as they do on their own screen.** Most of it was mended in December and comes with the Christmas build.
- **New, small: a friend who looks round slowly trembles** (OT3-3330). After 25 December.
- **New, rare: an archer who rises in the air is bent straight up** (OT3-3331). After 25 December.
- **On low a friend has no shadow beyond 7 metres**, and nothing else ties them to the ground.
- **In a crowd of more than twelve, some hop.** Party members come first, so it hits strangers (finding 1912, open).

## 1. What they do

| | on a friend's screen | verdict | how sure |
|---|---|---|---|
| **Walking, running** | about a tenth of a second behind, plus the line; feet in step with the real speed | in order (456, 579, 1405, 1915) | read |
| **Stopping** | stops where the friend stops | in order (579) | read |
| **Turning on the spot** | in steps of 1 to 2 degrees at an ordinary pace; **trembles when slow** | OT3-3330, section 2 | model |
| **Jumping** | the friend's own take-off speed (577); steered in the air with little Acrobatics, so a skilled friend's copy turns less in a long jump | small, known | read |
| **Falling** | no longer falls flat after 7 m (576) | in order | read |
| **Sneaking** | bent and slow; the steps are heard, as the sneaking movement in the game's file has them | in order | read |
| **Swimming, levitating** | rises and sinks with them (380). A diver lies level, as in the original; in the air the legs walk, as in the original | in order | read |
| **...with a drawn bow** | the body leans the way it moves, not where it aims | OT3-3331: straight up is 89 degrees | computed |
| **Stairs, slopes, bridges** | the copy climbs by itself and is set right after 1 s if it is on another floor (458, 572) | in order | read |
| **Doors** | gone at once, there at once, no fade | as with the original's followers; for far friends see OT3-3299 | read |
| **Standing about** | the plain idle movement. No stretching or looking round: that is for NPCs only | as one's own figure | read |
| **Head** | turns to whoever is near, as an NPC's does. Looking up or down is not shown, except with a bow | as one's own figure | read |
| **Sitting** | cannot be done in the original either | - | - |

## 2. The friend who trembles (OT3-3330, P3)

A copy holds back every turn under 0.02 rad (1.1 degrees) until it has added up. The engine leaves the turning step 0.05 s after the last turn. So a slow turn goes: a jerk, the first moment of the step, back to standing, a jerk.

| the friend turns | today: falls back into standing | largest jerk | with the mend |
|---|---|---|---|
| 6 degrees a second | 4.9 times a second | 1.5 degrees | never, 0.5 |
| 11 | 9.0 | 1.3 | never, 0.3 |
| 20 | never | 1.5 | never, 0.5 |
| 46 | never | 2.1 | never, 1.1 |
| 172 | never | 4.0 | the same |

Model, 60 pictures a second; at 30 the drops are the same and the jerks somewhat larger.
**How big is the flip?** The two poses differ by 5 degrees at the worst joint with empty hands, 9 with a one-handed weapon, 14 (the back) with magic ready (from the game's animation file). To be seen at 2 metres, hardly at 10 (my estimate).
**Mend:** hold a small turn back only when the friend's heading stands still. In the model the turning step then ends at most 0.08 s later than today. **Cost:** none. **Risk:** the hold was put in for a worse fault (a friend frozen half-turned, s194), so s194 has to run with it. **Needs:** client Lua, engine bake.

## 3. What they wear and carry

| | verdict | how sure |
|---|---|---|
| **Changing clothes** | the old ones stay on until every new piece is there, so nobody stands naked in between | read |
| **Changing weapons** | put away and drawn as the engine does it; a weapon that was out when you arrive is in the hand at once (1902) | read |
| **Torch** | in the hand and lights the place, on every tier; goes out in water; hidden while both hands hold a weapon, as one's own | read |
| **Torch, up close indoors** | burns out the friend's face and hand, as one's own | `?peoplecap=1` (OT3-2871), pair seen, waits for a yes |
| **Footsteps** | by the boots they wear, bare, light, medium or heavy, also when sneaking or turning; water sounds in water; none in the air | read |

## 4. At 2, 10 and 40 metres

Computed for a figure 128 units tall on a screen 1,080 points high.

| | 2 m | 10 m | 40 m |
|---|---|---|---|
| **Height on the screen** | 860 points | 170 | 43 |
| **Shadow, low** | whole | **none** (fades from 4.4 to 7.3 m) | none |
| **Shadow, mid** | whole | whole | 16% left |
| **Shadow, high** | whole | whole | 58% left |
| **Delay at a run** (a tenth of a second, without the line) | 180 points, when they run across | 37 | 9 |
| **How they are moved** | in every picture | in every picture | in every picture; the server's near band ends at 58 m, and the nearest twelve are walked out to 117 m (457) |

- **Low at 10 metres is the weakest picture of the table**: the same gap as under one's own figure, see row 3 of [`own-figure-third-person.md`](own-figure-third-person.md). One soft dark patch under each person would mend both.
- **The delay cannot be seen by itself**, only when two people run side by side: each sees the other a step behind.

## 5. Ranked

| # | what | tiers | cost | needs | priority |
|---|---|---|---|---|---|
| 1 | Torch burns out faces indoors | all | none | a yes, page value | P1, known |
| 2 | A patch of shade under people | low | one small draw a person, not measured | a design, engine bake | P3, known |
| 3 | The slow turn (OT3-3330) | all | none | engine bake, s194 | P3 |
| 4 | Softer changes between movements (`?animblend=1`, OT3-2571) | all | about 8 µs a person who changes | two engine mends first | P2, known |
| 5 | The thirteenth hops (finding 1912) | all | not measured | see there | known |
| 6 | The archer in the air (OT3-3331) | all | none | client Lua and engine | P3 |

## 6. Pictures that would settle it

Two players, one watches from 2, 10 and 40 metres, on low and high, Seyda Neen at 9:00: the other stands, walks by, sneaks, turns slowly, jumps, changes a shirt, then all of it at night with a torch. Turning and walking need a short film or 16 pictures in a row, not one. s148 (levitating, torch) and s1790 (rising in the air) already check parts of it by numbers.
