# 1552: two friends shared a quest's enemies out between them, and the quest never saw them all dead

- **Where:** `server/src/server.ts` (`world.deathPages`, `deathTakers`), `server/src/core/worldstate.ts` (`deathMuteAlt`, `variantDeath`),
  `server/src/core/quests.ts` (`deathIsTheirs`).
- **Only with script classes off** (`[sharing] scriptClasses`), as the live game runs. With them on it was right.
- **What the player notices.** Some quests count their dead: each enemy's own script adds one as it falls. Two friends kill four trolls each in the Caverns of
  Karstaag. All eight are dead for both, the count says four for both, and Krish never opens the castle. None of the eight stands again for them.
  - Tribunal's main quest: Helseth's three assassins in the night (TR_Assassins 85 to 90).
  - Bloodmoon's main quest: the seven werewolves of the attack on the village (BM_SkaalAttack 10 to 20), the eight trolls, with Krish for a werewolf.
  - Also: Aesliip's ten atronachs, the five smugglers of Fort Frostmoth, the rieklings around the bear, the plague rats, the vampires of the clan war.
  - Not a count, the same loss: Raven Rock's second spriggan (it waits for the first one's script), the promotions for a guild master's death, Dagoth Ur's doors.
  - The other way round: a werewolf's hunters. A hunter one friend's script placed, struck by both, came off both counts
    ([637](637-friends-hunt-counts-go-negative.md)): below zero, and BM_Ceremony2 50 and BM_BearHunt2 30 wait for exactly zero.
- **Who:** parties, whenever a friend strikes no blow at one of them. **Severity:** high.
- **Root cause:** a player who has struck no blow at an actor does not run its script (OT3-718: a beaten man speaks to who beat him). With the
  classes on, the server's word that a death is yours (`ActorOnDeath`) ends that. With them off no such word is sent: the script stayed held,
  and later its death was muted. The rules of 637, 890 and 066 (whose hunter, whose world) travel with the same word, so they did nothing either.
- **Fix (OT3-2783):** with the classes off the server asks the same rule before it sends the death. Whoever it belongs to (who fought, and the party sharing the
  kill) is told first that the actor is theirs. For the others the death goes out muted, which the live pages know already: a friend's hunter, the anchor's own
  story, and, for a counted enemy only, a stranger's kill. A stranger who watched got no `dead` for it, so the same troll would have been counted twice.
  What else a stranger's page does with a death stays with `killEffectCheck` (observe).
- **Now different, as with the classes on:** a friend who only stood by gets the dead one's script too, for instance the way back to Tel Fyr when Magas Volar falls.
- **Proof:** `server/test/countedkill1552.test.ts` (real server, fake pages; failed before with the classes off, passed with them on). s2195 plays the trolls,
  four each: written, not run. By reading: what the page does with the two messages (`actors.lua`, OT3-616, OT3-718, OT3-831).
- **Needs:** server rebuild only. In the live build 8093645c: yes.
- **Characters already short of a count:** finding 1553.
