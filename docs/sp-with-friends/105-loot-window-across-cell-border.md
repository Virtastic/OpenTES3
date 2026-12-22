# 105: the loot binding's party window skipped a friend just across an exterior cell border

- **Where:** `server/src/server.ts` (`world.setBinding` lootParty), helper `phase/partyphase.ts` `partyAround`.
- **What:** OT3-178 lets the party standing with the looter share a notable item's trade window. "Standing with" was
  the looter's exact cellKey, so a friend a step across an exterior border was left out of the window, while the same
  friend was credited for the fight (party credit and fork sharers use `partyNear`).
- **Reproduce:** A in -2,-9 loots a notable item from a kill; B, in the party, stands in -1,-9 beside A: B is not in the
  item's lootWindow.
- **Who:** parties looting outdoors near a border. **Severity:** low.
- **Root cause:** same-cell used as the proxy for together, unlike the rest of the party code.
- **Fix (OT3-1561):** `partyAround(p, accounts, active)`: members in the world and `partyNear` p (THE party co-presence
  predicate). Server only.
- **Proof:** `server/test/lootpartyborder.test.ts`.
