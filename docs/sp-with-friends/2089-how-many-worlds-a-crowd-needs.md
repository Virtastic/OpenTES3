# 2089: how many worlds of their own a crowd needs in one place, what they cost, and the 17th private fight

- **Where:** server `src/phase/budget.ts` (24 worlds in a cell; one that only hides somebody dead may fill 12, one with a
  quest person 18, a private fight or an escort 24) and `src/phase/variants.ts` (16 private copies of people in a cell).
- **What was asked:** 100 to 256 people at different points of the story in one town: do they fit? No behaviour is changed here.

## Counted, on the retail tables (`server/bots/phasecount.ts`)

Worlds asked for in the fullest cell when ALL of them stand in one place (25 / 50 / 100 / 256 people, first evening, median of 8 crowds):

| place | worlds | without a place |
|---|---|---|
| Thirsk (the most of all, quests alone) | 3 / 5 / 7 / 14 | 0; stories of all lengths: 24 worlds and 23 people at 256 |
| Seyda Neen, 20 % have killed 1 to 3 villagers | 3 / 5 / 8 / 14 | 0 / 0 / 0 / 2 |
| Seyda Neen, 40 % (too low when all of them killed out of doors: see below) | 6 / 8 / 13 / 21 | 0 / 0 / 1 / 9 |
| Balmora, 40 % | 3 / 5 / 7 / 9 | 0 |
| Ald-ruhn, 40 % | 4 / 5 / 9 / 15 | 0 |

Spread over the world as people are, 256 ask for 4 in one cell at most and nobody goes without.

### Corrected on 24 December: measured with 256 players, the count is too low for Seyda Neen

`bots/swarm.ts` on 500452f1e, script classes on, a stand-in for the simulator, stories "mixed", 256 model players, one run per line
unless said. Each figure is the highest seen, not all at the same moment:

| where | killers, 1 to 3 victims each | worlds asked for | held | most people without a place |
|---|---|---|---|---|
| Seyda Neen, all in -2,-9 | 40 % | 49 and 52 (two runs) | 12 | 53 and 51 |
| the same, and 30 of 100 fights are with townspeople | 40 % | 65 | 24 | 87 |
| three towns | 30 % | 16 | 12 | 5 |
| three towns, 100 players | 30 % | 8 | 9 | 0 |

- **Why the count said 21:** it draws the victims from the people of the whole town, houses included (about 24 who are in no quest). The bench draws them from
  those who live where the crowd stands, 11 in this cell. The same 100 killers then differ from each other nearly all in one cell. By a rough estimate
  that is about 60 different worlds, before friends in a party share one. The first alert already said 45, when they had only just come in, so the story they
  bring explains most of it. How much the overloaded server (main thread at 93 to 99 % of a core) adds was not looked into.
- **Which is right:** neither is how people play. The table above is for victims all over the town, this one is the worst case: everybody in one
  place, and four in ten have killed only there.
- **What holds:** 12 places for worlds that only hide somebody dead, 24 with fights. In the fight run 11 fights were refused, each time for want of a
  world (`why=budget`), never because of the 16 copies: the worlds of the cell run out first there.
- **What a player without a place notices** is what is said below: the dead villager is still on the simulator, and a private fight may not open.

## Measured

- **The server** (`bots/fanout-bench.ts`, 100 players in one cell, 60 actors at 20 Hz, one run each on a laptop at a load
  of 25 to 30, so the differences count and not the figures):

  | worlds in the cell | Node, ms per s | event loop delay, p99 |
  |---|---|---|
  | 0 | 541, 608 | 11, 15 ms |
  | 12 | 680 | 13 ms |
  | 24 | 713 | 16 ms |
  | 48 | 891, 843 | 40, 60 ms |

- **The simulator's own rules for worlds** (`mwmp/phases.cpp`, compiled alone on the host): to tag a cell again takes 0.04 ms at 12 worlds, 0.15 at
  24, 0.63 at 48, once per change. Who meets whom among 176 actors takes about 0.9 ms with any number of worlds, 0.24 with none.
  Each private copy is one more actor (about 0.17 ms, an estimate from older figures), and 16 is the most in a cell.
- So 48 is not safe: the event loop is late by a whole 50 ms step. What costs is one batch per world and viewer, not the simulator.

## "Only somebody dead" from 12 to 18: tried, and put back

It would help Seyda Neen little (1 person of 100 and 6 of 256, at 40 % killers) and costs what matters more. With it, the test "every kind
of quest step goes through ... among 100 strangers" fails: 18 killers' worlds, four private fights, one escort and the questing player's own world make 24,
and their escort is refused. Without a place somebody "only dead" for you is still in the simulator: you may bump into
them. A fight or an escort without a place does not happen at all. The 12 stay.

## The 17th private fight in one cell

The blow is withheld, the villager is untouched, and the player is told that too many stories unfold here (at most every 10 s). Nothing is left on their record.
A body does not keep its place: as soon as one of the sixteen has killed their man, the 17th blow opens the fight, although the killer
stays beside the body. Pinned on the real server: `crowdquests.test.ts`, finding 2089.

Copies of people a quest has moved share the 16. At 256 people with long stories, ALL in Raven Rock, 14 are taken (counted),
which leaves two fights. On a first evening it is 2 to 5. Quests do not make a crowd fight at once: of 256 at one
place at most 4 have a private kill as their next step (Fort Frostmoth).

## Later (engine and server)

- Tag by person and not by combination: one bit for each person who differs in the cell, and on each player who is not there for them. The
  number then grows with the people (25 in Seyda Neen), not with the combinations.
- Or let a world that only hides somebody use the kept places and give its own up when a fight or an escort needs it.

**Severity:** low. **State:** counted, measured, tested; not played. OT3-3215.
