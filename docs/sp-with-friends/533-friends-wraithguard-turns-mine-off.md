# 533: a friend's Wraithguard turned mine off, and my own Sunder killed me

- **Where:** `openmw/apps/openmw/engine.cpp` (`executeLocalScripts`), on the player's own client.
- **What:** Sunder and Keening take 50 to 125 health a second from a wielder without Wraithguard. Beside a friend
  who also wears Wraithguard, they could do that to a player who was wearing it.
- **Reproduce:** a friend beside you wears Wraithguard. Put on yours after getting Sunder, then draw Sunder.
  Whether it hurts depends on the order in which the items reached your game.
- **Who:** friends who finish the main quest together. **Severity:** high (death at the Heart, comes and goes).
- **Evidence:** s446 failed this way on bada13b8 (2026-12-03) and on 4af9ae17 (2026-12-04). B had 635 health and
  died about 5 s after drawing Sunder. Dagoth Ur's logged blows explain 300 and 284 of it. In both runs B's log
  shows the friend's Wraithguard arriving first, then B's Sunder, Keening and Wraithguard, an order in which Sunder
  always reads "not worn". Five seconds of Sunder is 250 to 625 health, which covers the rest. The log does not
  record a script's damage, so this is inferred from the order, the time and the size.
- **Root cause:** items on a client's copy of another player ran their scripts there. `wraithguardScript` sets
  `wraithguardEquipped` every frame, to 1 if the local player wears that item and to 0 if not. A friend's copy is
  never worn by the local player, so it wrote 0 over the player's own 1. The original game has one Wraithguard.
- **Also affected (retail scripts read, not reproduced):**
  - Trueflame: a friend's blade removes the light yours gives.
  - The Bal Molagmer glove (`TGglove`) and the bonemold helm of the Redoran council job (`WearingHelmHHDA`):
    dialogue could say you are not wearing yours.
- **Fix (OT3-1936):** a client no longer runs the script of an item another player carries
  (`mwmp/itemscript.hpp`, `MWMP::isOthersItem`). That player's own client runs it.
- **Proof:** `server/test/frienditemscript.test.ts`, compiled on the host, runs the three retail scripts in the
  engine's order. Three item orders lost 250 health in 5.5 s before the fix and none after. That the engine asks the
  rule is checked in the source only. Engine rebake needed. Scenario s1781 is written and has not run.
- **Left:**
  - A Wraithguard a friend drops, or leaves in a chest in the same cell, still writes 0.
  - Why s446's retries passed with the friend present is not known.
