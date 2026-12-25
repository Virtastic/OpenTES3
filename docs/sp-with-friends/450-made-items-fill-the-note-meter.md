# 450: items put into a pack or chest held the scripts' own notes back

**Where:** `openmw/files/data/scripts/mp/objects.lua` `claimEnableNote`; the note comes from `World::disable`
(`mwworld/worldimp.cpp`), called by the Lua `moveInto` (`mwlua/objectbindings.cpp`).

**What:** what a script does on a player's engine or on the sim peer (a spawn, a dialogue result, an Enable) goes
out through a meter of 20 notes a second, first in first out. Every item Lua makes and puts into an inventory also
wrote a note, "disabled", as it left the engine's draft cell. Nothing can address such an item, so the note was
dropped at the send, after it had used a slot. A restored pack of 60 stacks held every other note back 3 seconds.

**Evidence (live, nine days, peer log):** 2,073 of the 3,248 logged enable notes are made items (`cell=0,0`,
`script=nil`), up to 67 in one second.

**The worst case, seen live 2026-12-21 18:50 to 19:25:** finding 417's chest (the Balmora Mages Guild supply chest)
was rewritten every frame, one new item a frame. This is very likely the flood behind finding 435:

- the player opened the chest at 18:50:00 and the frame time rose from about 11 ms to 50 ms over the next 25 minutes;
  a reload cured it. A container never drops the entries of removed items, and each rewrite walks them all;
- at 18:58:38, two cells away, taking a soul gem from another chest was also reported as a take from that chest
  (`object.out_of_reach`): the rewrite had removed its gems within the same 50 ms;
- a dialogue's RemoveItem left 6.5 minutes late, and the assassin of a rest 13 minutes late, from another cell, where
  the server refused it (`object.actor_spawn_refused`).

Finding 435 merges waiting notes by object, which does not help here: every made item is a new object.

**Root cause:** the engine notes every disable, also that of an item on its way into an inventory.

**Fix (OT3-1881):** `claimEnableNote` drops, before the meter, a "disabled" note about an object with no content id and
no net id that is in an inventory or has a count of 0. A placed object still waiting for its net id is reported as before.

**Proof:** Lua runner block "finding 450" (3 checks; the first failed before the fix). Not seen in a running game. The
link to the live session is read from the log and the code, not reproduced.

**Severity:** medium. **Who:** everyone; the peer dresses an avatar for every player. **Ships with:** an engine rebake
(clients) and a peer rebuild (the peer's own meter).
