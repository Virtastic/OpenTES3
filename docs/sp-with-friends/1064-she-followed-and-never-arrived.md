# 1064: she followed, and never arrived

- **Where:** `openmw/files/data/scripts/mp/companion.lua` (`followedPlayer`), `scriptorders.lua` (the follow/escort branch), `actors.lua` (`aimAt`).
- **What the player notices:** the Imperial Legion, Radd Hard-Heart's contract about Jocien Ancois (`IL_RescueHermit`). Assaba-Bentus comes along, but at the
  end of the way nothing happens. Stage 30 never comes, and Zennammu does not give Jocien up: she asks for at least 30.
- **Who:** by the code, everybody, alone or with friends. The live build `8093645c` has the same lines in `companion.lua`. **Severity:** high for this quest; it is no
  main quest, and nothing is lost.
- **How to reproduce:** take the contract, agree with Assaba-Bentus (topic "mabrigash"), walk her to the place. Not played yet.
- **Root cause:** her line gives `AiFollow player 0 85344 -3536 640`. `assabaScript` waits for `GetAIPackageDone`. Its second way asks for `xPos > 84700` and
  `xPos < 83700`, which is never true (a slip in the original). The page tells the simulator that she follows, but not where to: only an Escort carries its place.
  So she never arrives.
- **Seen:** the party trial of 24 December, 07:54 UTC, on `65b8c54f`: the server and the simulator got her as a plain
  follower (`actor.follow_claim ... "escort":false`, `aimAt assaba-bentus ... (escort=false)`).
  Nobody walked her to the place there.
- **Ways on in the game's data (read, not played):**
  - With Zennammu, Mimanu Zeba-Adad and Mamaea Ashun-Idantus all dead, Jocien's greeting writes 70, and Radd pays in full (100).
  - If Jocien is dead, Radd writes 200, disposition -20.
  - Either opens his next contract (Dandsa). Until then his "orders" stay at this one. Promotion does not ask for the contract.
- **Who else (read):** every other script that waits for "done" without ordering a walk itself, and writes a stage, has a second way: the player's cell, or a
  distance. Three of them are main quest, and there the second way works: `A1_7HuleeyaInformant` 20, `B2_AhemmusaSafe` 40 and `B3_ZainabBride` 47
  were each written by their own script for one player alone (`s2238`, 109ab2100, 24 December, 13:21 UTC, `z0walk-on.out` 101 to 103).
- **Fix (January):**
  - **The place goes with the Follow.** The page reads it off the package (`followEnd`, `mwlua/localscripts.cpp`; `AiFollow::getEnd`) and says it with the claim, in
    the table an escort's destination travels in, marked `follow` (they walk behind, nobody is led) and with the room's name for `AiFollowCell`. The server checks
    it (`server/src/phase/walkend.ts`), keeps it with the walk (waits, logins, restarts, another simulator), and the simulator starts the Follow with it
    (`shared.lua walkPackage`). A script's own `AiFollow` (script classes on) loses its place no more either, nor does one that names another NPC as the leader.
  - **"Done" is heard.** The scripts ask `GetCurrentAiPackage == 3` first and `GetAIPackageDone` inside that. The simulator's "done" and "it has no package any more"
    came as two messages, often in one frame, and the inner question was never asked. "Done" now says which package it was, and the first run of a script
    after it hears that one (`mwmp/donepackage.hpp`), as the original has one frame for it.
  - **Whoever has arrived stays.** The simulator took followers through doors by its own list, also after their walk was over (`actors.lua endWalk`).
  - "0 0 0" outdoors is no place: that is how the game's files say "for good". Those lines do as before.
- **What changes for whom.** Every retail line whose follow of the player has a place (Morrowind.esm, unless marked), read out of the files. All of them now stop within
  some 250 units of it, as in the original, and walk behind the player until then. "Writes" is what their script does with "done"; without a stage there, only the stop is new.

  | who | place | writes at "done" |
  |---|---|---|
  | Assaba-Bentus | 85344 -3536 | `IL_RescueHermit` 30 (**nothing else could**) |
  | Dandsa | -52384 23184 | `IL_Damsel` 70 |
  | Ragash gra-Shuzgub | -87568 95360 | `IL_RescueRagash` 70 |
  | Saprius Entius | Ebonheart, Hawkmoth Legion Garrison | `IL_ProtectEntius` 70 |
  | Hides-His-Foot | 34770 -38050 | `HH_TwinLamps3` 70 |
  | Nartise Arobar | 142145 37470 | `HR_ArobarKidnap` 70 |
  | Tenyeminwe | 142145 37470 | `MG_EscortScholar1` 70 |
  | Itermerel | Pelagiad, Halfway Tavern | `MG_EscortScholar2` 70 |
  | Sondaale of Shimmerene | 76432 -52880 | `FG_Telasero` 70 |
  | Huleeya | Vivec, Jobasha's Rare Books | `A1_7HuleeyaInformant` 20 |
  | Falura Llervu | Zainab Camp, Ashkhan's Yurt | `B3_ZainabBride` 47 |
  | Sinnammu Mirpal | Ald Daedroth, Inner Shrine | `B2_AhemmusaSafe` 40 |
  | Rabinna | Balmora, Vorar Helas' House, or Ebonheart, Argonian Mission | - |
  | Reeh-Jah | 12409 48252, or Ebonheart, Argonian Mission | - |
  | Madura Seran | -84592 124240, or Ald Velothi, Outpost | - |
  | Din | Gnisis, Temple | - |
  | Teres Arothan | 2380 -56480 | - |
  | Malexa | -57520 125104 | - |
  | Tul | 35350 -37899 | - |
  | Nevrasa Dralor | 14879 -34134 | - |
  | Drerel Indaren | -20286 57404 | - |
  | Pemenie | 17153 30966 (a sign is wrong in the original: in the north, on nobody's way) | - |
  | Edras Oril | 17153 -30966 | - |
  | Viatrix Petilia | 24454 45500 | - |
  | Tirvel Balen (Bloodmoon) | -178944 153570 | - |

  Two scripts of Bloodmoon (`GaminScript`, `SabinusScript`) follow Gidar Verothan to -198017 160157: the same. `AiEscort` lines had their place already.
- **After a rollback** to a server without this, a stored walk of this kind is a plain follow there, as before the fix. The records keep its end under a name
  of its own (`followTo`; `walkend.ts` `storedEnd`, `readEnd`). Under the old name the older server took it for an escort (from the review): the NPC would have
  walked ahead, and for a room towards a meaningless spot outdoors. The older server drops `followTo` when it writes the walk again. Whoever walked
  on there has an NPC who does not arrive once this version is back, and needs the line again (*read*; not checked for every line).
- **Proof:** `server/test/followgoal1064.test.ts` and the Lua runner's "finding 1064" checks; results on OT3-3457. **Unproven in the game:** nobody has walked her there yet.
  Needs an engine bake and a peer bake. OT3-3457.
- **Later (OT3-3620): the walk that was over in its first second.** Seen on the January test build `d89ed4280` (`s2432`, 26 December): Huleeya agreed to go
  with one of two friends, and a second later the other friend's page wrote the arrival (20), for both. Nobody had left the room.
  - Standing about is a package with an end too, for him one hour of the game (two minutes). The other page kept that "done": only a page's own
    order took it away. Then he followed, and "following" and "done" together read as arrived. Read in the live build `927852c2e` as well: the same lines.
  - Who: friends who take a walk together, if the NPC's hours ended while the other friend's page had them. Nothing is lost: the stage comes too early
    and the way is not walked. Huleeya gives his notes where he stands (his lines ask for the stage, not for the room).
  - Mended: a "done" from before a walk does not count for that walk (`mwmp/donepackage.hpp`). Tests in `followgoal1064.test.ts`. Engine image; not played.
