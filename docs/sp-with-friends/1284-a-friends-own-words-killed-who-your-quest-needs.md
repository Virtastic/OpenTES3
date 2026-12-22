# 1284: a friend's own words killed the person your quest still needs, and you only stood by

- **Where:** server `src/core/killeffects.ts` (`noteTalkFight`, `wantedBy`, `owns`, `spared`), `src/core/content-table.ts`
  (`storyGoesOnWith`), `src/core/worldstate.ts` (a talker's combat claim), `src/server.ts` (`keepsForStory`).
- **What the player sees:** two friends in a party work for the same person. One picks "Slay him" when Eno Hlaalu offers
  the Morag Tong's place, is attacked by Divayth Fyr ("You have killed someone dear to me") over a death in their own
  story, or kills Sjoring to take his place. The other strikes no blow, and has lost that person for good: Eno takes no
  more threads and gives no more special contracts, Divayth gives no corprus cure.
- **Who:** friends in a party with a quest open at the same person. **Severity:** high: a questline, with Divayth a step
  of the main quest, lost by standing beside a friend.
- **Reproduce:** A and B in a party, both with a thread of the Webspinner open. Eno tells A about the place
  (MT_Grandmaster 20), A picks "Slay him" and kills him; B only watches. B comes back later: no Eno.
- **Root cause:** finding [1180](1180-friend-lost-the-giver-my-quest-killed.md) spares a friend who stood by when a quest of a
  fighter asked for the death, and reads that from the journal stages a death can write. These deaths write none: the
  fight begins in a dialogue result (`StartCombat Player`), and the place comes from the dead's own script
  (`PCRaiseRank`). They passed for kills no quest had asked for, which friends on one quest share.
- **Fix:** a fight that a fighter's own line began counts as asked for, for two hours after the line; so does the death of
  somebody whose script raises the killer in a guild (in the retail game Bolvyn Venim, Eno Hlaalu, Sjoring Hard-Heart,
  Trebonius Artorius, Varus Vatinius). Everything else in 1180 stays: who struck a blow or picked the fight as well has their
  part of it, and somebody both were sent to kill is dead for both.
- **What changes for friends who liked it shared:** a friend of a high enough rank who only watched Eno or Sjoring die was
  raised along with the killer. Now they keep the person and take the place in their own story, by one blow, by the same
  words or later.
- **Proof:** `talkfight1284.test.ts` on a real server with up to three clients: by the line, by murder, a helper, both picking
  the fight at once, two strangers at once with a friend of the second beside them. Its first two cases failed before.
  `questaudit-sides.test.ts` holds Eno, Divayth and Sjoring to it with the retail files. Not seen on a real peer yet.
- **Checked beside it, no fault:** two friends or strangers taking the same place at the same moment through a duel
  (Trebonius, Bolvyn, Varus) or a quest (`HT_Archmagister`, `FG_KillHardHeart`): the rule gives each a fight or a share
  where both are on that quest, and keeps the person for a friend who is not (read with the retail tables).
- **Limits:** the note is kept in memory: after a server restart between the line and the death the kill is shared as before.
- **Needs:** a server rebuild. Plane OT3-2515.
