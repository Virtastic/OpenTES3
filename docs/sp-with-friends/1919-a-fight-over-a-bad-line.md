# 1919: A fight over a bad line: which blows land, against what you see

- **Question:** the simulator strikes your blow where the enemy is, and you strike where its picture is. How often does a blow that is in reach on your screen miss, and the other way round? Is it worse than on the live build,
  now that copies stand a little further behind (finding 1917)?
- **Answer:** no, it is the same as live to within two points in every case. But at an enemy that runs away over a bad line you strike in vain, on live too.
- **How it was measured:** the Lua model (`slowfriends.lua`'s stream of an NPC, the three lines, 60 and 15 frames a second, three runs of 90 s), a sword's reach (128 u), both bodies' half widths together 58 u, vanilla's arc and
  the slack of `openmw/apps/openmw/mwmp/meleelag.hpp`: 24 u and the enemy's speed times 0.25 s, at most 64 u. Reach and arc only; the dice are not in it. Not seen in a running game.

Your blow, in reach on your screen; how many are in reach on the simulator (live, now):

| the enemy | good line, 60 and 15 frames | 250 ms there and back, 3 % lost, 60 frames | 250 ms each way, 3 % lost, 60 frames | the same, 15 frames |
|---|---|---|---|---|
| circles you | all | all | all | all |
| walks past you (150 u/s) | all | all | 94 %, 95 % | 87 %, 89 % |
| flees at 80 u/s, you keep 100 u from its picture | all | all | all | all |
| flees at 150 u/s, the same | all | all | 85 %, 86 % | 72 %, 74 % |
| flees at 300 u/s, the same | all | 67 %, 65 % | none, none | none, none |

- **The other way round:** an enemy that comes after you while you back off at 150 u/s stands 209 u off on your screen over the worst line (live 208 u) when it is 110 u from you on the simulator. It strikes you from where its picture
  cannot reach, and your own blow at it lands although the picture is out of reach. At a run it is 390 u (live 392 u). In a fight where you stand, picture and truth are within 4 u.
- **Its blow and your loss of health** belong together: the swing is shown when its message comes, not when the picture gets there, and your own bars come over the same connection. This is only read, not measured.
- **Not mended.** How much a swing may forgive is a choice about play (a longer reach against whoever runs, duels too), and it is C++ on the simulator. Beyond its reach by, for the runner over the worst line: 194 u in the middle.

What more slack would give (reach on the simulator, build as now):

| slack | flees at 150, each way 250 ms, 60 / 15 frames | flees at 300, 250 ms there and back | flees at 300, each way 250 ms, 60 / 15 frames |
|---|---|---|---|
| now: 24 + speed x 0.25 s, at most 64 u | 86 / 74 % | 65 % | 0 / 0 % |
| 24 + speed x 0.7 s, at most 128 u | 100 / 100 % | 100 % | 21 / 3 % |
| 24 + speed x 0.9 s, at most 192 u | 100 / 100 % | 100 % | 49 / 29 % |

- **If it is wanted:** take the time from each player's own measured round trip, not one number for all, so that nobody on a good line gets a longer reach. Not before Christmas.
- **Who:** players with a round trip of 250 ms and more. **Severity:** medium. **Ticket:** OT3-3089.
