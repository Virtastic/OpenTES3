# 1764: a trader who walked with you has no new goods for you, ever

- **Where:** server `src/core/worldstate.ts` (`containerOpen`, a follower's pack; `followerPackAnswered`).
- **What happens:** Huleeya is taken to the bookshop on Caius's errand in the main quest and stays there. He sells journeyman picks and probes, which
  a trader has again every day in the single-player game. Whoever opened his trade window during the walk or after it could buy them once.
- **Cause:** an NPC who walked with a player trades from a pack kept on that player's record
  (finding 740), as long as they stay where the walk ended. The daily restock was only done for the shared shelf.
- **Who:** counted in the game files, three of the NPCs who can walk with a player have goods that return: Huleeya, Sinnammu Mirpal (five
  potions) and Ralen Tilvur (arrows, repair tools). The last two are put back into their own cell by a script; by the code they keep the pack
  there as well (read, not tested). **Severity:** low: other traders sell the same things, and no quest needs them.
- **Not affected:** the purse, which returns after a day on the player's own clock. A hired companion gets nothing new from this: none of them has goods
  marked as returning.
- **Fix (OT3-3329):** the pack remembers which goods return, by the same rule as the shared shelf, and fills up the shortfall a day of world
  time later, when it is opened. The friends on the same walk are told, and
  the body on the simulator while the NPC still walks (as for everything else put into or taken from the pack). What a player gave the NPC stays. A pack
  made by an earlier build does not know its returning goods and stays as it is.
- **Proof:** `server/test/packrestock1764.test.ts`, red before; the companion, escort and trader tests beside it. Real server, not played.
- **Ships with:** a peer image build (server only). The live build (8093645c) has no such packs, so it does not have the fault.
