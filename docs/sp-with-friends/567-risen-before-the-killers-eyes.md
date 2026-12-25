# 567: an NPC a quest had moved stood up again in front of who had just killed them

- **Where:** `server/src/core/worldstate.ts` `restRises`, `variantDeath`, `sweepVariants`, `forkCorpseOf`, `phaseRefused`;
  `server/src/phase/variants.ts` `Variant.owners`.
- **What:** where findings 765 and 1180 meet. An NPC a quest moved is one copy for everybody at that stage. When it is killed, it stands up
  again two seconds later for those whose kill it was not (765). A friend in the party can be one of them: they were away from the
  keyboard, or their own story still needs the dead (1180). If that friend leads the party, the killer stands in the friend's world:
  - the NPC rose before the killer's eyes, two seconds after the blow. In a private fight 1180 takes care that this does not happen;
  - the killer could not search the body at all: the server asked the leader's record whether the NPC was dead;
  - where the quest had moved the NPC to another cell, a bystander could take the quest's item from the body in those two seconds.
- **How to reproduce:** two friends at `HR_Archmaster` 50, the leader idle. The other one kills Venim in the Arena Pit and searches him.
- **Who:** parties at a stage with a moved NPC; the last point also strangers.
- **Severity:** medium: the kill and the quest's item did count for the killer; the rest of the loot was lost.
- **Fix:** the copy remembers whose kill it was. It stays down while one of them looks on and rises within two seconds after they
  left. The body is theirs to search and nobody else's.
- **Left:** as 1180 says: a killer who comes back into that friend's world sees the NPC alive there. In their own it stays dead.
- **Proof:** the tests named "finding 567" in `server/test/questmpcopy765.test.ts` and `server/test/relocatedcorpse.test.ts`; both failed first.
  Not played. Peer image rebuild (server only).
- **Ticket:** OT3-2320.

## The same copy, two more ways (OT3-2463)

- **The duel a friend watched was gone for them.** Vivec's arena script brings Bolvyn Venim (`B5_VenimHort` 30, `HR_Archmaster` 50), Trebonius
  (`MG_Guildmaster` 50), Varus Vatinius (`IL_Grandmaster` 10) and Garding (`HH_BeroSupport` 50) into the pit only while `GetDeadCount` says 0. A
  friend in the party who stood by at the leader's duel, at an earlier point of the story, had the kill on their own count. At home he still stood
  for them, in the pit he never came. For Bolvyn that ends the Redoran Hortator, a step of the main quest: killed at home he only severs the thread
  of prophecy, and with a count of 2 Nibani's line (`Dead = 1`) does not fit either.
  - **Fix** (`server/src/server.ts` `onlyWatches`, `relocatedDeath`; `content-table.ts` `killAhead`): who has not begun a quest with that kill still
    ahead sees him fall and no more, even if they struck a blow. Who has begun one shares the kill as before (party credit moves their journal
    past it), and now he is dead at home for them too; he had stood there alive with the kill counted.
- **Whoever walked in on a body that is kept down met the NPC on its feet,** and so did the killer whose page asked for the cell again: the cell
  state named the place the quest had put it and no death.
  - **Fix** (`worldstate.ts` `withFallenCopies`): a cell state lists every copy of the viewer's world that lies dead.
- **Severity:** high for the first (a main quest step gone for good), low for the second.
- **Left:** characters who already have the count from the live build keep it: nothing in their record says whose duel it was.
- **Proof:** `server/test/watchedduel.test.ts` and the last test of `server/test/questmpcopy765.test.ts`; all failed first. The scripts were read in
  `Morrowind.esm`. Not played. Peer image rebuild (server only).

## A friend one step behind

- **What:** two holes in the rule above, both for a party friend whose quest has begun but does not ask for the duel yet:
  - Trebonius: at `MG_Guildmaster` 10 or 20 it was enough to watch. His script turns back at its top (`if ( GetJournalIndex MG_Guildmaster < 50 )
    Return`), which the scanner did not read, so his death counted as a step of the friend's quest at any stage. 20 more rows of
    `story-kills.json` had the same hole or a stage too low;
  - Venim (`B5_VenimHort` 10 and 20, `HR_Archmaster` 10) and the others: whoever only watched was spared already (finding 1181), but one
    blow struck beside the leader was enough to have him counted dead, and their own duel was gone.
- **Fix:** `tools/scan-quests.mjs` `killStages` reads the early return; `content-table.ts` `killAhead` asks whether the death is of use to them at
  their stage (`from`, `asks`).
- **Proof:** "is a step behind and struck a blow too" in `server/test/watchedduel.test.ts` and "a stage below which the script returns at its top" in
  `server/test/questscan.test.ts`; both failed first. For Trebonius only the table row is tested, not a duel. The changed rows were compared with the
  retail scripts. Not played. Peer image rebuild (server and tables).
- **Ticket:** OT3-2563.
