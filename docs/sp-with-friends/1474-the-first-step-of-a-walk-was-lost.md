# 1474: somebody a quest sends on a walk stood still for good: the order came before their copy

- **Where:** `openmw/files/data/scripts/mp/scriptorders.lua` (`copyToCome`, `holdOrder`, `holdWalk`), `variants.lua` (`unknown`), `actors.lua` (`MP_ActorAI`): the simulator.
- **What the player sees:** Uryn Maren does not leave for his hidden ore (CO_6 40), Fargoth does not begin his round at night. The script has given its order and waits
  for an arrival that never comes. Alone or with friends.
- **How to reproduce:** s2065 on 60271e3a, script classes on: he stood 480 s. In its server log `phase.fork ... "walk":true` for player 2 is followed by no
  `script order ai on uryn maren by player 2`. A second agent found the same gap in the saved logs of s184, s2156 and s1481.
- **Who:** everybody at the first step of a walk that makes a copy of their own (finding 1360). **Severity:** high. **Live:** not there: 1360 is not live.
- **Root cause:** the walk's order makes the copy. The server sends the order at once; the copy's row goes out with the cell state, which waits its turn. The simulator
  kept orders only for a copy it was building already (finding 630). For one it had not heard of it did nothing and said nothing. With script classes off, or from a line of
  dialogue, the walk comes as `ActorAI` and was lost in the same way.
- **Fix:** an order for a copy the simulator has no row for waits in the queue of finding 630: at most 10 s, 64 orders, in the order given. The walk that comes as `ActorAI` waits in
  the same queue. An order that is dropped in the end is said in the log ("dropped: no copy ... here").
- **Found in review:** the first form also called a copy unknown while it stood but its original was gone (the shared one dead and cleared, or its home cell unloaded, as on a
  long escort): every order to it would have waited the 10 s. The two are now told apart as `variants.resolve` does, by id alone.
- **What else can come before the copy, read:** every script order (StartCombat, a cast, stats, spells, Drop, the arrows of `arm`) goes through that queue. The fight, whom it
  follows, its first blow, its pack and its bars are in the copy's own row. A teleport is sent only for a body that stands.
- **Proof:** Lua runner, "finding 1474". Not run on a real simulator yet: s2065, s184 and s2156 are to show it. Simulator rebuild (its Lua).
- **Ticket:** OT3-3046.
