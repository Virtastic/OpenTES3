# 2684: two Redoran friends brought Varvur Sarethi home, and only the one who spoke first was raised

- **Where:** `server/tools/scan-quests.mjs` (`standing` and `pick` of `phase-quests.json`), read by the party credit in `server/src/core/quests.ts`.
- **What:** Athyn Sarethi has several lines that end `HR_RescueSarethi` (100). A member of House Redoran who asks after his son is raised by one rank and gets 5 with the House. A stranger is only thanked, and
  so is who asks him to be named Hortator. Party credit hands on the least any of the lines gives (finding [086](086-party-credit-without-faction-standing.md)), and here that is nothing. The friend in the
  room was moved to the ending, and past it the line is gone.
- **What the player notices:** both freed him, one is sponsored, and the other, whose journal says the same, is still at the old rank.
- **Can the friend still earn it?** Not this rank and not these points. Later ranks come in the ordinary way, for standing and skill.
- **The same shape:** `HR_OldFlame` 110 (Hlaren Ramoran's 10 with Redoran), left open in finding [1855](1855-no-standing-for-the-friend.md). A friend at 50 is no longer credited and takes the 10 themselves.
- **In the original:** one player alone gets what the line they hear gives.
- **Who:** friends in one party, in the room when the first speaks. **Severity:** medium (a reward lost for good).
- **Live:** yes, in 40fbfa0f6, by reading its tables.
- **How to see it:** two members of House Redoran in one party bring Varvur to his father. One asks after him; look at the rank of the other, then ask with the other.
- **Fix:** an ending where one line gives standing and another gives none is each friend's own to take, as where the lines give different things (finding [504](504-friend-past-a-picked-reward.md)). The friend asks
  Athyn Sarethi and hears the line that is theirs. Lines that give more or less of it (`HH_TheExterminator` 100: 10 or 5) are credited with the least as before.
- **How it was looked for:** every stage of the three games whose lines give unlike standing, rank or reputation was listed: 13. These two were the only endings where the least is no standing with a faction at all and the friend was credited all the same; a third, `HR_HlaanoSlanders` 100, was each friend's own already, by its shield (504).
- **Left:** `B7_TelvanniHort` 70. Aryon adds 4 to the player's own reputation when his is the last vote, and none when the title came first. A friend credited from before the title goes without the 4 (low).
- **Proof:** `questscan.test.ts` "finding 2684"; `sarethi2684.test.ts` on the retail files through the server's credit code; the count in `questaudit-sides.test.ts`. Written, not run. Not played.
- **Not repaired:** who already ended it without the rank does not get it.
- **Needs:** a peer image (tables). No engine rebake. **Ticket:** OT3-3597.
