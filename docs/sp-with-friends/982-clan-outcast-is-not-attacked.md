# 982: a vampire cast out of the clan walks through its lair unharmed

| | |
|---|---|
| Area | vampires, quests (VA_VampHunter 110, VA_VampCountess 70, VA_VampAmulet 50), combat on the sim peer |
| Severity | low: a penalty of the story never comes |
| Who | a vampire who earned the right to feed on the clan's cattle and then killed one |
| Ticket | OT3-2148 |

**Where.** `Vampire_Aundae`, `Vampire_Berne`, `Vampire_Quarra` (Morrowind.esm);
`openmw/apps/openmw/mwmechanics/combat.cpp isAggressive`; `server/src/core/clanout.ts`, `server/src/server.ts pushCalms`.

**What.** The clan's leader says it when she grants the cattle: kill one and "I will no longer be welcome in Ashmelech,
and will be attacked on sight". The clan scripts set Fight 100 at that journal stage. Here nobody in the lair moved.

**How to reproduce.** As an Aundae vampire at VA_VampHunter 100 kill one of the cattle in Ashmelech (journal 110) and
stay among the clan.

**Root cause.** The sim peer decides who an NPC attacks. The rule that makes a clan spare its own members there
(OT3-1454) looks only at the Specials spell, which an outcast still has. The journal is the character's, and the peer
does not know it.

**Fix.** The server tells the peer which clan has cast a character out, with the event that already carries each
character's calms (finding 620), under the clan's script id and with Fight 100. An actor that runs this script then
attacks. It is not shared with the party: a friend who is still welcome stays welcome.

**Proof.** clanoutcast.test.ts: the server half failed without the change and passes with it; the engine half is a
source check. The C++ syntax gate is clean. Not run in the engine.

Needs a peer rebuild (engine and server).
