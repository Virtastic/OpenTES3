# 784: the friend beside the finder could not pick up Rigmor's letter

**Where:** the Skaal Test of Wisdom (BM_Trial), Engar Ice-Mane's hut. `openmw/files/data/scripts/mp/quests.lua`
(`releaseClicks`), `mwworld/refdata.cpp` (`releaseActivation`), `mwmp/luabindings.cpp` (`releaseItemActivations`).
Plane OT3-2151.

**What a player sees.** Two friends search the hut. One takes the letter, both journals move on. The other clicks their
own copy of the letter and nothing happens, until they relog. Rigmor only talks to somebody who carries the letter, and
it is a bound quest item, so the finder cannot hand it over.

**Who is affected:** a friend who wants to finish this quest away from the finder. Medium: beside the finder they are
credited with the next steps as well.

**Cause.** The letter's script takes the click only while the journal is between 20 and 49, and picking the letter up
writes 50. In single player nothing else can write 50. Here the friend is credited with it, so the script stops asking
for the click, but the engine goes on holding clicks for a script that has once asked.

**Fix.** Shortly after a stage arrives from the server, the client lets go of the clicks that loose scripted items hold.
A script that still wants the click has it back on its next frame. A click a script has already read is left alone: the
Bitter Cup asks "drink or pick up?" first.

**Proof.** `server/test/heldclick784.test.ts`: the engine's own click functions, compiled and played; on the retail data
this is the only quest item with such a script, and the friend is credited with 50. Lua runner "finding 784", which failed
before. Not played.

**Needs:** an engine rebake (C++ and client Lua). An engine without it behaves as before.
