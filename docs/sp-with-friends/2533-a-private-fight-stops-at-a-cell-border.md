# 2533: a private fight outdoors breaks at a cell border

- **Where:** `openmw/files/data/scripts/mp/variants.lua` (`besideFight`, `broadcast`, `snapshot`, `travels`), `actors.lua` (`filedWithFight`, `noteCellOf`, `fightsFromHere`), `server/src/core/worldstate.ts` (`toFightCell`), `server/src/net/connection.ts`; the switch: `worldstate.ts` (`besideField`), `server/src/server.ts` (`retagBeside`, `tellAvatarPhase`), `global.lua` (`applyAvatarPhase`).
- **Seen:** not in a run; found by reading (OT3-3543). **The old logs neither show it nor rule it out:** in 2,628 log files there are 268 private fights outdoors, and in none of the 246 real ones did anybody cross a
  border (the other 22 are Rolf Long-Tooth's walk, whom nobody strikes). Our bots stand beside their opponent and do not move. The live build and the Christmas release have the same lines.
- **What the player sees:** a private fight (the first blow on a peaceful person starts one) near a border of two outdoor cells.
  1. The player steps over the border: the opponent goes calm and stands there, blows and arrows pass through.
  2. The opponent steps over it: health, fight and death are no longer heard. A kill does not count, and later the opponent stands at home again.
  3. The first blow is struck across the border: weapons never meet.
- **Who:** everybody, alone too, outdoors only. **Severity:** high for whom it meets; nothing is lost for good. How often is not known.
- **Root cause:** whose world somebody stands in is one key per cell. The opponent's copy has the key of the cell the fight began in, and the player's body only the key of the cell it stands in. A copy that walked into the next
  cell was also filed there, under a key nobody has in that cell, and the server refused every word about it.
- **Fix, the opponent's half:** a fight's copy stays filed under the cell of its fight while it stands in a cell beside it, as shared people with a tag do since OT3-1165. What a page says of it in the cell it sees it in (a spell, a
  script's order, its body's things) goes to the fight's cell. An escort or one at rest is filed where it goes, as before (`roams` in the simulator's row; it goes out with the switch
  below off too, so this half changes what the simulator is sent). With two simulators the copy stays with the one its fight began on, also on the other's ground: its fight, voice and shots are said from there, and it gets no puppet.
- **Fix, the player's half, behind `[rules] fightsOverBorders`, off:** the player's body also carries the keys its own world has in the outdoor cells beside its own. Off until a run in the game has shown it, because it is the part
  that changes play: enemies a quest brought in for this player can see, chase and shoot them from the next cell (as in the original game), its fences and stones are solid at the border, and friends in one story, one on each side,
  are solid to each other. Nobody gets a key that is not of their own world, so nobody meets anything of somebody else's story. Indoors nothing changes. With two simulators both hear it when a party begins or ends.
- **The run it needs:** a player steps over the border in the fight and back, once in a duel and once with an enemy a quest brought in; a second player of another story stands beside and must meet nothing; the times of a frame and of
  the simulator are noted with the switch off and on, since bodies carry more keys; and how many different keys are in use at once (the engine has 256 marks for them; beyond that two keys share one). The simulator says it: `[mp] phase marks in use: <keys> of 256`, when it changes, once a second at most; on a real server only at the debug level. Played by `s2405`.
- **Not covered:**
  - With the switch off: cases 1 and 3, and case 2 while the player stands on the other side too.
  - A hireling or summoned creature that walks with the player gets no key of the cells beside.
  - Two cells away from where it began the fight is over, as before.
  - A conversation with the copy beyond the border is still judged by the cell it stands in.
  - Somebody killed twice by the same player, once in each of two neighbouring cells: the body in the cell the page names is the one that is searched.
  - "Base" is the same word in every cell. A player just over the border can still strike the hidden original at home instead of the copy (that swing is lost), and somebody whose own cell differs does not meet a shared enemy next door
    who is tagged for a stranger's story. Both need a base key for each cell, which touches everything; not proposed until a run shows that it matters.
- **Proof:** `server/test/fightborder2533.test.ts`, `openmw_tests` (`testphases.cpp`), Lua runner "finding 2533". Not run, not played. Server and simulator image, engine image (Lua).
