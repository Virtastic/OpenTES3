# 2094: a friend killed Toralf and his men, and my road to the end of Raven Rock was gone

- **Where:** `server/tools/scan-quests.mjs` (`story-kills.json`, field `from`), read by `storyGoesOnWith` in `server/src/core/content-table.ts`.
- **What:** on Carnius's road the player arms Toralf and five other Nords (CO_13a 10 to 25), hears from Toralf that Carnius wants them dead (30) and kills all six (40).
  Each of the six scripts writes 40 at its own `OnDeath`, only at stage 30, and counts the other five with `GetDeadCount`. The table had the six without "only at 30":
  the scanner met each of them in the others' scripts as well, where the count alone names no stage. So the server took their deaths for deaths that a friend at 10, 20 or 25 had
  a use for, and shared them.
- **How to reproduce:** two friends in a party work for Carnius. One is at CO_13a 30, the other at 10, 20 or 25. The first kills the six with the second beside them.
  They are dead for both. The second can no longer hand out the weapons (25), hear Toralf (30) or get 40, and credit for 40 is refused because 30 lies between.
- **Who:** the friend beside the killer, also one who has not begun CO_13a. A friend elsewhere in the world and a stranger keep their own six.
  **Severity:** medium (the last quest of that road, for good; only on Carnius's side, and only when one is a step ahead: the fight begins as Toralf stops speaking).
- **Fix (OT3-3197):** a stage that the last of a group to fall writes keeps the stage its `OnDeath` asks for, for everyone in the group. In the retail files these six are the only rows that change.
  The rule of finding [1181](1181-friend-a-step-behind-lost-the-quarry.md) then keeps them alive for the friend. The rule's code is unchanged.
- **Proof:** `questaudit-sides.test.ts` "finding 2094" on the retail files; failed before, passes now. At 30 the two still share one fight. Not played.
- **Ships with:** a peer image build (tables). No engine rebake. In the live build 8093645c every such death is shared (1180 and 1181 are not live).
