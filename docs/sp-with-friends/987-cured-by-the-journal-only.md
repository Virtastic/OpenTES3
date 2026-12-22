# 987: a page closed in the second after a cure kept the stage and lost the spells

| | |
|---|---|
| Area | reload, reconnects, vampirism, corprus, spells given by quests |
| Severity | high: rare, but the character is stuck between two states for good |
| Who | whoever closes or reloads the page, or loses the connection, in the second after a line that gives or takes spells |
| Ticket | OT3-2284 |

**Where.** `Vampire_Cure_PC`, `Vampire_<Clan>_PC`, Divayth Fyr's potion (`A2_3_CorprusCure 50`), every quest line with an
`AddSpell`; `identity.lua` (`spellbookTick`, `applyPhase2`), `outbox.lua`, `net.lua`, `quests.lua`;
`server/src/core/playerstate.ts` (`transformationRemoval`).

**What.** Three ways to end between two states:

- cured: the journal says so and `PCVampire` is -1, but the vampire's spells, points and sun damage stay. Molag Bal
  does not help a second time;
- made a vampire: `PCVampire` is 1, but there are no powers, and the blood disease is still in the book;
- corprus cured by the journal, with Corprus still on the character.

**How to reproduce.** Take Molag Bal's cure and press reload as the message comes up.

**Root cause.** The stage and the globals go out in their own frame, wait in the outbox and survive a closed page
(findings 405, 1156, 1157). The spells were looked at once a second, were not stored, and the next page built the
character from the server's older book. A cure told later than 20 seconds after its journal entry was also refused by
the server, which handed the spells back.

**Fix.** A stage, or a change of `PCVampire` or `PCWerewolf`, asks for the spells and the numbers at once, and again
for a second (the script a line starts runs a frame later). The spells are stored with the tail, without ids that only
one page knows. The next page builds the character with them, and takes the vampire's points off, or puts them on,
exactly once. The server takes a late cure when the character's own record holds it: `PCVampire` -1 for the vampire's
spells, `A2_3_CorprusCure` 50 for Corprus.

**Proof.** Lua runner, "finding 987": the checks on the stored book, the numbers and the timing failed before and pass
after. `server/test/curecauses.test.ts`, "finding 987 wire": failed before, passes after; it also shows that a vampire
who was not cured still gets the spells back. Not run in a browser.

Needs an engine rebake (client Lua) and a server rebuild. The three frames that were
still open between a stage and its spells are closed on the server: finding 1261. Characters who are already stuck are
repaired at their next login: finding 1260.
