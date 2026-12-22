# 673: a friend's blow on your companion was withheld, but its enchantment landed

- **Where:** the sim peer, `scripts/mp/combat.lua` (`onHeldStrike`).
- **What:** two fixes of this release contradicted each other.
  - Finding 525: from a friend's 4th blow on, a party member's companion that is a placed, peaceful NPC takes nothing,
    so the friend can neither turn it nor kill it. The leader's own 4th blow starts a private fight with a copy.
  - Finding 532: a weapon's on-strike enchantment waits for the verdict of its blow. For a follower of the striker or
    of the striker's party it did not ask and always landed.
  - Together: B's flame sword kept burning A's companion after its blows were withheld, and could kill it. The
    enchantment of the leader's 4th blow hurt the companion, not the copy that took the blow.
- **Reproduce:** A leads a quest companion, B is in A's party. B hits it six times with a Cast When Strikes weapon.
- **Who:** parties with a companion and an enchanted weapon. Not live yet (live lands every enchantment).
  **Severity:** medium: it can cost the party a quest companion for good.
- **Fix (OT3-2140):** the enchantment asks the blow's own rule: a friend's first three land, later ones are withheld; the
  leader's 4th waits for the copy; in a duel with the leader it forks as before. One function counts friendly spells
  and strikes (`noteFriendly`), in separate counts.
- **Left:** only enchanted strikes are counted here, the victim counts every blow. A friend who first hits three times
  without an enchantment still lands up to three enchantments after that.
- **Proof:** Lua runner, "finding 673": 4 of 6 checks failed before. Peer rebuild. No scenario has run.
