# 704: what a party follower's script placed was the leader's, and left with the leader

- **Where:** `server/src/core/worldstate.ts` (`privateSpawnSweep`, `spawnInWorld`, `restoreOwedSpawns`,
  `reconcileOwnTags`, the repeat rule of a script's actor spawn), `global.lua` (`MP_AvatarOwn`).
- **What:** three fixes met here. A follower's private spawn stands in the leader's world (finding 120); a kill
  target a quest needs is owed to a character until they kill it (481); a counted hunter belongs to the friend whose
  script placed it (637). Only 637 kept who asked. So:
  1. the owed target of a follower's script was written down for the **leader**, who then got a Ranes Ienith they had
     never asked for, while the follower, whose script places it once, was owed nothing;
  2. a friend whose script asked within the same five seconds got no body of their own and was owed nothing either;
  3. when the leader logged out or walked away, everything the follower's script had placed was gone or unseen for the
     follower: the Skaal hunters their own `huntercount` waits for (OT3-2099), an assassin, a pet bought from Rerlas Mon
     with what was stored on it;
  4. such a pet was not the buyer's: their follow claim was refused and it was swept after 15 minutes.
- **Who:** the members of a party who are not its leader. MT_WritNavil 75-100, TG_KillIenith 100, TR_DBAttack 10,
  MS_BadPets, BM_Ceremony2 50, BM_BearHunt1/2. **Severity:** high (the quest stops for that character).
- **Fix:** a private spawn is in the world it was asked in **and** in its asker's own world. The asker's record is owed
  the target, a friend whose ask was merged into the first is owed it too, and one body in the world they see is enough
  for everybody owed one. It is swept when neither the leader nor the asker is there. A pet is its buyer's. The sim
  peer hears a list of keys when a world has spawns under more than one (`AvatarOwn.own`).
- **Not changed:** a player who joins another party sees that party's world, so what their own script placed before is
  out of sight until they are on their own again. A pet that follows its buyer is the exception since finding
  [744](744-pet-lost-when-its-owner-joins-a-party.md).
- **Proof:** `server/test/owedspawn-party.test.ts` (the first two seen failing before the fix), `privatepet.test.ts`,
  Lua runner (finding 704). Not played. Needs a peer rebuild (server) and an engine rebake for the peer's Lua.
- **Ticket:** OT3-2099.
