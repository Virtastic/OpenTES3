# 744: a pack rat was out of its owner's reach as soon as they joined a friend's party

- **Where:** `server/src/core/worldstate.ts` (`spawnShown`, `petOwner`, `petWorld`, `syncPets`, `reconcileOwnTags`,
  `withoutPrivateSpawns`), `server.ts` (the party shift).
- **What:** the pack rat, rat and scrib Rerlas Mon sells in Mournhold are placed by a script, so each is a private spawn:
  in the world it was asked in and in its buyer's own (findings 278, 704). A party member near the leader stands in the
  leader's world. So a player who already had a pack rat and then joined a friend's party lost it: it was not in their
  cell any more, its share was refused with everything stored in it, and on the sim peer their avatar did not meet it. It
  came back only when they were on their own again. The friends never saw it. Finding 704 named this as not changed.
- **How to reproduce:** buy the pack rat, store something on it, then accept an invite from a friend standing beside you.
- **Who:** anyone with a bought pet who is in a party and not its leader. **Severity:** medium (the goods are not lost, but
  out of reach for as long as the party walks together).
- **Fix:** a private spawn that follows the character it was made for is in the world its owner stands in: the owner always
  sees it, and so does everybody who shares that world with them. It is shown to them and taken away when they meet and
  part, and the sim peer hears its key for the same avatars (`AvatarOwn`). A stranger still does not see it and cannot
  open it. Two friends with a pet each see both.
- **Not changed:** other private spawns (an assassin, a hunter) stay as finding 704 has them. The sim peer knows a pet by
  the key of its buyer's world, not by one of its own: if an assassin sent for the buyer alone is still alive nearby when
  they join a party, the sim peer lets it meet the party's avatars again while no client in the party is shown it.
- **Proof:** `server/test/petparty744.test.ts` (three tests on a real server; two fail before, the third was finding 704's
  part and fails without that one). Not run with an engine. Server rebuild. OT3-2171.
