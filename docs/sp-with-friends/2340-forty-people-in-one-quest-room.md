# 2340: forty people on the same quest, in the same small room, in the same minutes

- **What was asked:** the first evening's quests (Caius to Dagoth Gares, the first contracts of the guilds and the Legion) with 10, 24 and 40 people at
  the same place at once. Who is refused what, and do they get it a minute later?
- **Answer:** nobody was refused a talk, a thing or a kill for good. What people wait for is a private fight: 16 run in a cell at once.
- **How it was played:** `server/bots/questrooms.ts` on the real server with the retail tables, script classes on, two of every eight people a
  party. The simulator is a stand-in: no walks, no escorts, no collision, no scripts of the game. Not played in a browser.

## Who waits for what

| what | with 40 people |
|---|---|
| a talk (Caius, Hasphat, Sharn, the informants, Mehra, Zainsubani, Sul-Matuul) | nobody waited; a talk is shared |
| chests, bodies and loose things in Arkngthand, the Andrano tomb, Ulummusa, Soul's Rattle, Caius's house, the mages' and fighters' guild in Balmora | everybody got every one (`questrooms2340.test.ts`, 24 and 40 at once) |
| an enemy who attacks on sight (Dagoth Gares, Nerer Beneran) | they share a fight; for whoever comes after his death he stands again within seconds (finding 1470) |
| an enemy only you fight (Alveleg, the dreamer, the Gnisis deserters) | 16 fights at a time; the others are told so and get theirs when one ends, 1 to 2 minutes later, up to 161 s (finding 2089) |
| a quest person you brought into a room (24 people, one shop; set as facts, not walked) | everybody can talk to theirs; 16 have a copy that is simulated, and a place that is left goes at once to one who waits (`walkedhome2340.test.ts`) |

## The runs

- 40 people, 41 plans, then 48 more, with quest tables of 22 December: 83 of the 89 were ended by all 40. The other six:
  - `fg_alofsfarm` and `mg_apprentice` 35 of 40: the five friends had been given a stage without its kill. That is finding 1800; with the tables of 23 December both
    are 40 of 40.
  - `fg_beneranbounty` 35 of 40: the tool's own fault (it sent the friends to fight in the moment they were given the last stage). Mended: 40 of 40.
  - Two endings of a quest the same characters had already ended another way: 0 of 40, as it should be.
  - `fg_sottilde` 0 of 40 late in a row of 48 contracts by the same characters, all alike; played first, by 24 fresh characters, 24 of 24.
- The main quest again with the tables of 23 December: nine of the ten 40 of 40. Dagoth Gares, 35 of 40, all five of them friends two seconds behind
    their leader:
  - Four were still talking to him when the crowd killed him. In a second run (24 people) the log names such a friend among those the server
    grants his death to, with the leader: in the game his script then gives them Corprus and stage 50. The tool plays no such script outside its own kill step and
    stopped there. By reading, not played.
  - One came in after the kill, while the leader was there: finding 1802 (below).

## Seen, and not new

- A friend who comes after the leader has killed Dagoth Gares finds him dead as long as the leader stays in the room: 3 of 3 friends, for
  five and a half minutes. Finding 1802; `[rules] partyTarget = "needed"` is meant for it, off by default, not run here.
- Dagoth Hlevul (`a1_sleepers_neldris`): the last ones waited four minutes until he stood again (289 s). He is in no quest's list of deaths, so nobody counts as
  waiting for him.

## Not reached

The Camonna Tong in Balmora's Council Club (five private fights for each person), escorts and walks with many people at once.

**Severity:** low. **State:** played and tested, no behaviour changed. OT3-3403.
