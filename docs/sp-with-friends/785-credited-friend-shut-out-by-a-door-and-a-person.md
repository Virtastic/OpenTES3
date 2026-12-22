# 785: the friend beside the leader could not open Golena Sadri's trapdoor or talk to Dovor Oren

**Where:** Mournhold. The trapdoor in Sadri Manor (MS_Thief) and Dovor Oren in the Vacant Manor (MS_Warlords_a).
`openmw/files/data/scripts/mp/quests.lua` (`releaseClicks`, `questMoved`), `mwmp/luabindings.cpp`
(`releaseItemActivations`), `mwmp/heldclick.hpp`, `mwworld/refdata.cpp` (`holdsActivation`). Plane OT3-2263.

**What a player sees.** Two friends follow the thief to Sadri Manor. One opens the trapdoor, both journals move on. The
other clicks the same trapdoor and nothing happens, until they relog. Dovor Oren does the same: whoever clicks second
gets no answer from him, and cannot search him once he is dead.

**Who is affected:** the second of two friends who reach either place together. Medium.

**Cause.** The same as finding 784, on a door and a person. SadriDoor takes the click only while MS_Thief is 40 and
writes 50; WarlordOren only while MS_Warlords_a is 35 and writes 40. The friend is credited with the next stage, the
script stops asking, and the engine goes on holding the click for it. The release that came with 784 is for loose items
only.

**Fix.** The client now says which quests moved, and a door, container or actor whose script reads one of those quests
lets go of its click as well. A script that still wants the click has it back on its next frame. Scripts also keep doors
shut on purpose, so a door whose script does not read the quest that moved is left alone. After a reconnect only the
quests that moved while the link was down are named.

**Proof.** `server/test/heldclick784.test.ts`: the engine's click functions and the name check, compiled and played with
the trapdoor's script; on the retail data the trapdoor and Dovor Oren are the only two of their kind, and the friend is
credited past both. Lua runner "finding 785", which failed before. Not played.

**Needs:** an engine rebake (C++ and client Lua).
