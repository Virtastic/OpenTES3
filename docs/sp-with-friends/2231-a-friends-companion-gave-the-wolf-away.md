# 2231: a friend's companion saw the change and made the friend a known werewolf

- **Where:** `openmw/apps/openmw/mwmechanics/mechanicsmanagerimp.cpp` `setWerewolf` (the witnesses of the change).
- **What:** you turn into a werewolf at night, in camp, beside a friend who travels with a hired guard or another companion. The companion stands
  there and sees it. A message says so, and from then on you are a known werewolf: guards and townspeople attack
  you by day as well, in every town, until you are cured. If the companion is one who reports crimes there is a bounty too.
- **Who:** every werewolf in a party where a friend has a person as companion. The original has no friends, so it has no rule for theirs.
  **Severity:** medium: nothing on the screen says the companion is a danger, and only a cure takes the name away.
- **Root cause:** the witnesses are every person within earshot who sees the player. The bodies of other players (796) and figures from somebody else's
  story (1300) were taken out, the companions of the party were not. The witnesses of a crime leave them out since finding 022.
- **Fix (OT3-3327):** the same rule as 022: whoever follows a member of the party is no witness of the change.
- **Your own companion:** in the online world spared as well, in a party or alone. The simulator tells your page whom a companion serves (1146), and
  `addPartyFollowers` takes yours out before it asks about a party. That is milder than the original, where your own companion is a witness; the
  game without the online world keeps the original's rule.
- **Kept as in the original:** a stranger's companion is a witness.
- **Proof:** by reading, a source check in `werewolfwitness.test.ts` that fails on the old code, the C++ syntax gate. Not played.
- **Ships with:** an engine rebake. The live build 8093645c has the fault.
