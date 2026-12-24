# 746: a pack rat told to stay, or killed, was deleted with everything stored on it

- **Where:** `server/src/core/worldstate.ts` (`privateSpawnSweep`, `notePet`, `petOwner`, `followClaim`),
  `server/src/persist/cellstore.ts` (`owner.pet`).
- **What:** the pack rat and the rat Rerlas Mon sells in Mournhold answer "Stay" and "Come". A script-placed creature is
  private to its buyer and swept when the buyer leaves, or after 15 minutes; findings 270, 705 and 903 spare it while it
  follows its buyer. So:
  1. told to **stay**, it was deleted with all it carried: at the buyer's next logout, or at once when it had been bought
     more than 15 minutes ago;
  2. **killed**, it follows nobody either: its body, with the goods on it, was gone two seconds later, or at the logout;
  3. told to stay while its buyer walked with a party leader, it was out of the buyer's sight and reach (finding 744
     went by the follow claim too).
- **How to reproduce:** buy the pack rat, store something on it, say "Stay", and log out.
- **Who:** everybody with a bought pet. **Severity:** high (stored goods lost).
- **Root cause:** "it follows its buyer now" stood for "it is the buyer's pet".
- **Fix:** a private spawn that has once followed the character it was made for is marked as their pet, in its row, so also
  after a restart. A pet is not swept: it waits where it was told to (60 days after it was last told anything), and its
  body lies as long as any other (72 game hours).
- **Not changed:** what was on a pet's body goes with it after those 72 hours. The scrib has no such lines: it only follows.
- **Not restored:** pets and goods already lost.
- **Proof:** `server/test/petstay746.test.ts`, five tests on a real server; four fail before, the fifth keeps the old rule
  for a creature that never followed. In a browser: s2033, passed on `65b8c54f`, 24 December, 11:42 UTC. Server rebuild. OT3-2280.
