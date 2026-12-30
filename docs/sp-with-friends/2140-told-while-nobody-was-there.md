# 2140: "attack him", "be calm", "come on then!": said while the simulator was away, and forgotten

- **Where:** `mwmp/puppets.cpp` (`ordersPuppet`, `dialogueOrdersFight`), `mwscript/miscextensions.cpp` (`noteCastOrder`); `server/src/core/worldstate.ts` (`ActorAI` `combat`).
- **Who:** a player whose quest script or conversation tells an NPC to do something while the simulator restarts after a crash. **Severity:** medium (rare; the step is lost).
- **Ticket:** OT3-3267. What 2001 left out.

## Cause

2001 keeps at the server what a script says while no simulator is up. But the page only sends such an order about somebody marked as the simulator's copy, and with the
simulator away the marks are off. So `StartCombat`, `AiWander`, `SetFight` and the like were carried out on this page alone, and undone when the simulator took the people over again.
Only the seconds before the page had noticed, and those after the return, reached the server.
A fight that a line of talk begins with the player ("then defend yourself") was sent, but the server passed it to a simulator that was not there.

## Fix

- The page orders in the gap too: for people from the game's files, not in the opening. The server keeps it for five minutes at most (2001).
- A fight begun in talk, or by a witness, waits at the server for the next simulator, once, for five minutes at most and only while the player is still near. A crime paid for meanwhile is forgotten.
- A script's or a speaker's **spell** does not wait: it is cast on the page at once, as 1789 has it. Nobody wants a blessing three minutes late.

- "Stop fighting" is sent, and done on the page as well in that time, since the page moves the people itself.
- A walk with the player that was still kept for somebody not marked yet (709) is taken back by a newer word said in the gap.

- A fight that waits is dropped when the player's script or a line of talk ends it before the simulator is back (from the review: it was begun, and ended some two seconds later when the "stop" was told).
  And the other way round: a "stop" from before the line that begins the fight no longer ends it.

- The server keeps 80 such orders for a character, not 64 (a vampire lair says 70 in one frame), and when there are more, a walk or a fight is the last to be forgotten (from the review).

## State

- Written on 23 December (33dab4f7a), held back until after the release, brought over in January; the last two points above are from reading it again.
- **How long the gap is** (worked out, not measured on the live server): 5 to 8 s after a crash of a simulator that had been up for more than 6 minutes, with 867; about 20 s if it was
  younger or on a build without 867 (two harness runs: 19.6 and 19.8 s); 30 to 300 s and more when it dies again and again.
- **With 2004** (a fine paid in the gap): 2004 forgets the fights the server knew of when the simulator went, this one drops a witness's fight that was still waiting; read together,
  they do not touch each other. A fight that began in talk without a crime goes on after a fine in both.
- **Tests:** `server/test/simorders2001.test.ts` "finding 2140" (five cases), `peerfights.test.ts` (2004), Lua runner "finding 2140", the syntax gate; results on the ticket. **Not played.** The
  live build of 9 December has the fault.
- **Needs:** engine rebake and server. It stands on 2138 and 2139.
