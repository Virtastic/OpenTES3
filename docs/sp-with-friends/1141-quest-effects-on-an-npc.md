# 1141: what a quest can do to an NPC, and what still works afterwards (checked, no defect left)

- **Why:** findings 686, 760 and 763 each found one quest effect after which the NPC could not be fought. This is the whole list, from the
  retail scripts and dialogue results, with what was tried after each.
- **How many NPCs and creatures a quest touches:** 1206, of which 876 are peaceful (Fight below 80).

| Effect | NPCs (peaceful) | Kept as | Theft | Fight, kill, body | Follow |
|---|---|---|---|---|---|
| hidden (Disable) | 619 (396) | fact `disabled` | not there | not there | not there |
| brought in (Enable) | 442 (206) | fact `enabled` | works | works, no copy needed (780) | 762 |
| set against the player (StartCombat) | 318 (283) | private fight | - | works | - |
| follows (AiFollow, AiEscort) | 237 (236) | the player's own copy | works (740) | works (743) | - |
| given something | 220 (158) | fact `invDelta` | works | works (686) | 762 |
| moved (Position, PositionCell) | 113 (113) | fact `moved` | works | same place: works (763); another cell: OT3-678, 765 | 762 |
| something taken | 97 (95) | fact `invDelta` | works | works | 762 |
| sent somewhere (AiTravel) | 32 (29) | order to the sim peer | not tried | not tried | not tried |
| killed by a script | 32 (15) | fact `dead` | - | - | - |
| resurrected | 11 (1) | `dead` taken back (630) | not tried | not tried | not tried |

- Fight, Hello, a spell added or taken, AiWander, a faction's reaction: these change the mood or the skills, not whether the NPC is there. They are
  no fact and refuse nothing (read, not tried one by one).
- **Not in the retail data:** nothing renames an NPC or changes its class, its size or makes it essential.
- **Two and three effects on one NPC:** ten combinations were tried on a real server, each with a theft, a private fight beside a friend, the kill, both
  friends' bodies and a stranger who keeps the shared NPC. All pass.
- **Talk:** no quest effect refuses a talk in the server's code (only opening, taking and script orders ask whether the NPC is there). Read, not
  tried.
- **For a decision:** a friend whose own story has not brought the NPC in (finding 066) helps to kill it, sees it die and cannot open the body.
  Their own quest still has it. Giving them the loot too would let one character collect a boss's unique items once per friend.
- **Proof:** `server/test/questeffectsfight.test.ts`, 10 tests, none ever failed: it guards findings 686, 760, 763 and 780 together. Not played in a
  browser. OT3-2137.
