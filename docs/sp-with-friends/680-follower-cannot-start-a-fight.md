# 680: a friend following the leader could not start a fight where the leader has a story of their own

- **Where:** `server/src/phase/fork.ts` (`request`), `server/src/server.ts` (`actsAs`).
- **What:** in a party, everybody near the anchor (the leader, or whom they synced to) stands in the anchor's world.
  A blow on an NPC that is not hostile by default starts a private copy of the fight. The server filed that copy under
  the ATTACKER's own phase key. When the leader's key in that cell differs (they once killed somebody in this town, or a
  quest moved someone), nobody stands under the attacker's key, so the phase was never admitted. The same happened with
  equal keys when the leader was away from the keyboard: they were not counted in, so their key did not move.
- **The player sees:** no blow of theirs ever lands on that NPC, and "too many stories unfolding here" in chat. Only the
  leader can start the fight.
- **Live:** no `phase.fork_capped` in nine days of log (11 forks, all by parties of one or two).
- **Reproduce:** `server/test/groupfork680.test.ts` (three friends).
- **Who:** any party of two or more whose stories differ, and any with an idle leader. **Severity:** high.
- **Fix:** the fight is read from, and filed in, the world the attacker stands in: the anchor always holds the fight's
  fact, and members are compared by the world they see, not by their own facts. A friend who killed the NPC in their own
  story long ago can open the fight for the others and keeps their own record. A stronghold guest is unchanged (the
  host's world is read-only).
- **Consequence:** a leader who is away from the keyboard gets the death too, as every other friend standing in the
  fight's phase already did (finding 196).
- **Proof:** three tests, all fail on the old code. `phasefork`, `partyphase`, `escort`, `questloot`: 105/0. Server
  rebuild only. Not played in a browser. OT3-1923.
