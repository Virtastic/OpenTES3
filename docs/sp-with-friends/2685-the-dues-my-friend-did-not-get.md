# 2685: a friend was credited with fetching the money of an errand, and never had it

- **Where:** `server/src/core/quests.ts` (`creditMember`), new `server/src/core/carriedgold.ts`; `server/tools/scan-quests.mjs` (`carriedGold`, new field `carried` of `phase-quests.json`).
- **What:** in seven quests one person hands the player money for another. The friend beside the one who fetches it was credited with the step. Credit gives no gold, by rule, and the giver has nothing more
  to say to them. Whoever then handed it in alone paid from their own purse. The other way round, a friend with their own share kept it when the leader handed in his.
- **The seven** (the table of the retail files finds these and no others):

| Quest | Given at | Carried | Handed in at | Nothing is taken when |
|---|---|---|---|---|
| `MG_PayDues` | 50 | 1,000 (Manwe pays 2,000) | 100 | Manwe is dead |
| `IC14_Ponius` | 45 | 1,000 | 50 | |
| `EB_Invisible` | 90 | 400 | 100 | |
| `FG_DeseleDebt` | 70 | 200 | 100 | Helviane Desele is dead |
| `IC9_Argonian_alms` | 10, 20 | 100, 200 | 50, 60 | |
| `HH_RentCollector` | 65, 70 | 100 (Curio pays 500) | 100, 110 | |
| `HR_TaxCollector` | 50 | 60 | 70, 100 | |

- **Not one of them:** the 200 Caius gives along with `A2_1_MeetSulMatuul` 1. They are for the way, and Zabamund can be won over without them. The first run of the test found it in the table; money given with the
  quest's first stage is left out since.
- **In the original:** one player gets the money, carries it and hands it in. This was the open question of finding [1620](1620-paid-with-the-friend-and-again-for-ones-own.md), decided on 25 December 2026: the money
  comes with the credit.
- **Who:** friends in one party who fetch the money together. **Severity:** low (nobody was stuck).
- **Fix:**
  - Credited with the fetching: the friend is given what the hand-in takes, not what the line pays. Once for each quest, and not to somebody who fetched it themselves.
  - That they carry it is noted on the character, whether a friend's step or their own line brought it. The note outlives a login.
  - Credited with the hand-in: the same sum is taken from everybody who has the note. What is spent is not asked for: nobody goes below zero, and the quest is over all the same.
  - Where the giver is dead the leader's line takes nothing, and nothing is taken from the friend.
  - A friend who hands it in themselves pays by their own line, and the note goes. The credit does not close the question that is open on the friend's page, and its answer still takes the money. So the server
    takes nothing while they talk, and looks at what their own page did first (as in finding [2220](2220-same-line-same-moment-two-of-its-item.md)).
  - Gold that is on the table of a trade, or still on its way, is taken soon after the next pack the page declares, or in the next session.
- **What to know:**
  - Ranis Athrys asks for the dues only while the player holds 2,000 gold, though she takes 1,000. A friend who goes to her alone with the 1,000 of the credit still needs 1,000 of their own in the purse.
  - `IC9_Argonian_alms` 60 and other ends that are each one's own answer are not credited, as before: the friend hands in their own money.
  - A friend who carried the full 200 of the alms, or the 60 of the tax, pays all of it when the leader hands in the smaller sum.
  - Whoever pays by their own line and takes in about as much gold in the same talk (sells her something) pays twice. Rare, left so.
  - The same happens to a friend whose own line pays while they get a helper's 40 (or a mentor's 60) for another step in that talk: with the 60 of the tax the server takes them again. Rare, left so.
  - `HR_TaxCollector` 70 has a line for a leader with less than 50 gold, and it takes nothing. The friend hands in their 60 all the same: they came with the errand.
  - `IC14_Promise` (Mossanon's money) and `MV_BanditVictim` are other shapes, left as they are.
  - A character who was credited or fetched the money before this build has no note: nothing is given to them later and nothing is taken.
- **Proof:** `carriedgold2685.test.ts`: the rule and the list of the retail files; two and three friends, together and apart, spent, fetched oneself, the giver dead; on the server with pages that hold a pack, a login in between, a
  dead line, both at the desk in the same moment, the friend answering three seconds later, and their page paying on a line that dropped. Two errands of `partydrops.ts` are walked without gold put into the friend's purse. `carriedgold2685.test.ts` ran on 25 December: 27 of 27. Not played.
- **Needs:** a peer image (server and tables). No engine rebake. **Ticket:** OT3-3605.
