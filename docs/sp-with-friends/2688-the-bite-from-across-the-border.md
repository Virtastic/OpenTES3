# 2688: a creature across a cell border bites, and two of three bites are never seen

- **Where:** `server/src/core/worldstate.ts` (`handleActorMoveBatch`, `streamReaches`), new `server/src/core/actorparts.ts`; `server/src/net/connection.ts` (`mergeLossy`).
- **What:** outdoors the people and creatures of a neighbouring cell are not sent every time. How often goes by the distance to the middle of their cell, and the middle is never nearer than 4,096 units, the end of
  the near band. So whoever stands a step from the border gets the creature beside them every third time (6.7 times a second instead of 20), and farther off every fifteenth (1.3).
- **Why a bite is lost for good:** a creature's blow is one bit that is up in one message. The page plays the blow when the bit goes up. The server left out the whole message and carried nothing over into the next, as it
  does for players (finding [675](675-carried-jump-lost-its-speed.md)). Two of three bites were not drawn, fourteen of fifteen farther off: health falls, and nobody bit. A person who draws the weapon back longer is seen, late.
- **The second place:** on a line that is behind, the server folds waiting messages into one. There, too, a creature's blow was lost, in one's own cell and indoors as well; a player's was kept.
- **Not lost:** a cast's look, a hit, health, a death. They go out as events of their own and are never thinned.
- **In the original:** no borders in a fight.
- **Who:** everybody who fights at a cell border, and flyers most, which cross borders all the time. **Severity:** medium.
- **Fix, in the server:** a message that is left out for somebody still brings them two things, and only those:
  - whoever's blow began or ended in it (not all the while it is drawn out), up to 4,096 units (58 m) from them;
  - whoever stands within 700 units (10 m) of them, measured to the body. These are now sent every time, as in one's own cell.
  - All others keep the rate they had, and beyond 14,336 units nothing is sent, as before.
  - The fold on a slow line keeps an actor's blow with its kind. When a death is told, the blow of that one is taken out of the messages that still wait: it would arrive behind the death, and when that is more than
    1.5 seconds behind, the page takes the blow of somebody who lies dead for a sign of life and stands the body up. This rests on finding [2689](2689-the-corpse-that-still-draws-back.md): the simulator must not go on sending the blow. For the half second in which it still does, the server leaves it out of the waiting messages itself. Not kept for a hidden tab, whose message waits for minutes.
- **What it costs** (`server/bots/borderbites-bench.ts`, 27 December 2026: the server's own code; people and creatures of the town and round it as the game files place them, the players in the town, one in
  eight of them fighting a creature across the nearest border, all at once, each bitten every 1.2 seconds; bytes and messages of movement alone, to one player in one second; counted, the same at each run):

| | before | this mend | the first form of it (all blows, 1,024 units) |
|---|---|---|---|
| Seyda Neen, 30 players | 9,269 bytes, 54 messages | 9,567 (+3.2%), 59 | +4.4% |
| Seyda Neen, 128 | 16,464, 51 | 17,061 (+3.6%), 57 | +6.5% |
| Balmora, 30 | 10,610, 50 | 10,924 (+3.0%), 54 | +4.5% |
| Balmora, 128 | 16,962, 53 | 17,600 (+3.8%), 60 | +5.8% |

  - Three in ten of the people walk about in these. When all of them do: +1.7 to 3.0%. Nobody fights at a border: next to nothing.
  - The server's time for handing on the poses of actors, with 128 players: 7 to 10 thousandths of a second in each second, 0.3% of a core more. The sockets' own work for the 6 to 7 messages more is not in it.
  - Measuring to the nearest edge of the cell instead of its middle was reckoned at +85% for thirty players round a fight, and is not done.

- **What to know:**
  - A stander-by at 20 or 60 metres across a border still goes in the old rhythm. Only the blows are whole there, and beyond 58 metres not those either: a bite is a few points high there. That is the other half of the note on how friends move, and it costs what the last line says.
  - A friend beyond 117 metres who stands and hops (OT3-3660) is another matter: players are sent by another part of the server, by their real distance, and it is the page that lets them stand. Not mended here.
- **Proof:** `borderbites2688.test.ts`, green on 27 December 2026. Not played: s2474.
- **To film:** two pages; A stands 100 units west of a border, B beside them, a rat 100 units east of it bites A. Every loss of health has its bite on both pages.
- **Needs:** a peer image: the server, and with it the simulator's script of finding 2689 (OT3-3677); the two go together. No engine rebake. **Ticket:** OT3-3658.
