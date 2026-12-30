# 2554: the party parted in the middle of a quest's fight, and he stood calm

- **Where:** `server/src/phase/fork.ts` (`brokenOff`), `server/src/core/calledout.ts`. The third case of finding [1378](1378-quest-fight-over-once-you-left.md), after [2544](2544-calm-after-a-death-in-his-own-room.md).
- **Who:** a player whose quest has set somebody on them, in a party. **Severity:** medium, rare. **Ticket:** OT3-3475. Read in the code, seen by nobody. Not new: the rule is as old as finding 1378, and no switch is needed for it.

## What happens

A quest's script or line says `StartCombat Player` once. The fight is private, in the world the party shares. Now the player is kicked, the leader's line drops, or the leader walks in and has killed him long ago:
the fight is broken off for them (finding [685](685-left-out-of-a-private-fight.md)), and he stands whole and calm in their own story. The server gives such an order again to whoever was away, has a new page or stood up from a death.
These players were none of that. They had to leave the place and come back, or strike a peaceful person, which was an assault with a bounty (mended since: finding [2556](2556-a-blow-at-a-waiting-opponent-was-an-assault.md)).

## Whom it concerns

Only a fight around the shared body: somebody no quest of the player's has set down or switched on. Such a one has a copy of his own already, the quest's fight goes on in that copy, and no private fight is made that could be broken off. A review of
the files counts 96 of 318 in that group, Karrod, Hroldar, Seler and Heart-Fang among them. For them the party's parting is finding [2557](2557-the-body-they-fought-stayed-with-the-party.md). A return, a death and a reload (findings 1378 and 2544) are mended for them as for everybody.

Read in the three games' files: some eighty people and creatures who do not attack on sight are set on the player by a script or by a line that writes a journal entry, and their death is asked for somewhere. Among them: Karrod and the men of the throne room, the opponents
in Vivec's Arena, Raven Rock's fighters and Carnius Magius, Gamin, Sabinus and Gidar (CO_1), Heart-Fang and Carius in the hunt, Hroldar, Eydis and Lorbumol, Gaea Artoria and Saenus Lusius, the Morag Tong's three who answer a writ,
Therana, Salas Valor, Trels Varis, Oritius Maro. Those whose line can be said again are not kept, as in finding [1379](1379-carnius-calm-after-a-broken-off-fight.md).

## Fix

The end of a private fight around somebody who is still there counts as a return: the order is given again two passes (some four seconds) later. While they stand in somebody else's world in which he is dead, gone or set down elsewhere (another cell, or more than some 100 units away; finding [778](778-fight-brought-along-into-the-leaders-story.md)), it waits. If a spell had calmed him before the party parted, no fight was broken off, and he stays calm; after a
return to the place he attacks as before. Whoever has
just fallen has to walk up to him first, as finding 2544 has it. It ends as before: when his script calls him off, when he is dead for them, or when the quest has moved on.

A blow at him in those seconds is no assault any more: finding [2556](2556-a-blow-at-a-waiting-opponent-was-an-assault.md), OT3-3476.
Four rare cases stay as well:

- A spell that lands less than two seconds before the parting: the server had not noted it yet, and he attacks again.
- An opponent who let go because the player lay downed, and a friend whom he does not fight helped them up: he counts as calm when the party then parts.
- Kicked and invited again within about four seconds.
- With three people: a member who stands in a leader's world where he is dead, while the others fight on.

- **Proof:** `questfightleft1378.test.ts`, the nine cases "finding 2554", not run yet. Not played. **Needs:** server only (peer image).
