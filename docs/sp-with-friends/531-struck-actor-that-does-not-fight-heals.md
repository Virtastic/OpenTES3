# 531: an actor that does not fight back healed to full after every blow

- **Where:** `openmw/apps/openmw/mwmechanics/threat.cpp` (`idle`), `mwmp/aggro.{hpp,cpp}`, on the sim peer.
- **What:** when everyone leaves a fight, the actor forgives and heals to full (OT3-1077). The same reset ran on an
  actor that had been struck and was not in combat at all, on its next AI frame. An actor that takes a blow
  without fighting back could only be killed by one blow.
- **Reproduce:** strike vampire cattle twice.
- **Who:** anyone attacking an actor with Fight 0 and an OnPCHitMe script: 25 retail records, 19 of them vampire
  cattle, the others in Tribunal and Bloodmoon. **Severity:** medium (few actors, but they cannot be killed).
- **Evidence:** live, 2026-12-18: a player died to a bear while their spark enchantment still burned it. The bear
  was reset 15 times in 0.7 s, healing each time. Nobody in the log struck a Fight 0 actor.
- **Root cause:** `idle` took any threat table for a fight that had ended. A blow, or an effect over time, makes a
  table without a fight.
- **Fix (OT3-1898):** a table remembers whether the actor fought a player's side (`noteFight`). Only such a fight
  resets it when it ends (`Registry::endFight`).
- **Proof:** `server/test/aggro.test.ts` with `mwmp/test/aggro_test.cpp`: with the old rule four checks failed. The
  engine's two calls are pinned by source only. Peer rebuild needed. No scenario has run.
- **Left:** a player who dies while their follower fights on. See the open question in the OT3-1898 comments.
