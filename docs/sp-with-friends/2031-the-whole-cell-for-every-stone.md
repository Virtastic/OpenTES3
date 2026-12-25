# 2031: a stronghold's building site sent the simulator the whole cell once for every stone

- **Where:** `server/src/server.ts` (`changeFact`, `retagCell`), now also `server/src/phase/retagburst.ts`.
- **What:** on a building site every stone has a script that shows or hides it from its player's journal. Each stone is a fact of that
  character, each fact moves their phase key, and for every new key the simulator was sent the whole cell state: every entry of it, and up to 146
  tagged refs in the Hlaalu site (-5,-5).
- **Seen:** in the simulator's log of a harness run (s2217, two players) 253 whole states of -5,-5 within about ten seconds, some 20 a second and 40
  at the peak, each 1.5 to 4 ms of the simulator's frame by the times in the log. That each stone is one fact is read from the code.
- **Who:** everybody on the world for the seconds in which somebody comes near such a place for the first time: the simulator falls behind for all. The live
  build 8093645c has it (read in its code). **Severity:** middling; it grows with the number of players who arrive.
- **Fix (OT3-3222):** the first switch goes at once, as before. More of them in the same cell go together after 100, 200, 400 and then every 500 ms; a
  second without one starts afresh. The cell state is read when it is sent, and the avatars' tags go with it, so the simulator never has a tag without its refs. A
  death, a move, a fork, a party shift, somebody walking in or out go at once and take what waits with them. Only what a script shows or hides waits, and never
  an NPC or a creature (`actor-homes.json`; without that table nothing waits), nor anything in a cell where somebody's own copy walks or fights.
- **Taken back and given again (23 December):** at first an actor's switch waited too, and an order in the script's next line reached the simulator before it (found by a
  second reader). An actor's switch always goes at once now. The second version still parted a player from the copy they fought, whose key goes at once, for 656 ms of a
  645 ms row (same reader): in such a cell each switch goes at once, as before the change. And whoever walks in takes what waits with them. What was wrong with such orders before this change is finding 2157.
- **Left:** for at most half a second in such a row the simulator still holds the player's last world. The server judges them by their own facts in that
  time (finding 1060). In the log the site's actor is written as switched off with every state; that is the value set again, not a body
  switched on and off (read, not run).
- **Proof:** `server/test/retagburst2031.test.ts`: sixty switches in a second were 60 states, now a handful, and the last names all sixty; one switch goes at once;
  a death behind a row goes at once, an actor too; without the table of actors nothing waits; a player and the copy they
  fight stay in one phase; somebody walking in takes the waiting ones along. Red without the change (the first version,
  the same row of sixty). 389 tests that touch phases passed on the first version, 499 around phases and copies on this one. Server rebuild only. No running game yet: the
  count of `[mp] phase refs -5,-5` in the next log of s2217 shows it.
