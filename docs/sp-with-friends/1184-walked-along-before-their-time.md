# 1184: a friend whose quest had not come to the walk yet lost the NPC you led away

- **Where:** server `src/server.ts` (`onQuest` of the escorts), `src/phase/effectcheck.ts` (`atWalk`, new), against finding
  [496](496-escort-guest-loses-the-quest-giver.md).
- **What:** 496 made a friend without the quest a guest on a walk: the NPC is back at home for them afterwards. Any journal
  entry of the quest counted as having it. IL_RescueRagash has 10, 40 and, with "follow me", 50. A friend still at 10 is not credited 50
  (they would skip 40), but the walk was theirs too. At its end the NPC stood at the destination for them, or was dead, and the quest
  asks them to fetch the NPC from the prison.
- **Who:** parties whose members are more than one step apart in an escort quest (il_rescueragash, il_rescuepilgrim, fg_telasero, fg_dissaplamine,
  hr_finddalobar, hh_odirniran, il_protectentius and others). **Severity:** high for that quest.
- **Fix (OT3-2447):** the walk is a friend's own when their quest is at a stage that has the NPC follow, or just before the first
  one. Otherwise they walk along as a guest. An NPC whom no stage in the tables has follow is judged as before.
- **Proof:** `server/test/sides1182.test.ts` "finding 1184" on the real server with three clients (failed before); the escort tests pass.
  Not seen on a real peer.
- **Ships with:** a peer image build (server only).
