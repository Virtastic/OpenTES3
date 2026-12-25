# 1286: a friend watched the leader's quest kill before their own quest had begun, and could never do that quest

- **Where:** server `src/core/content-table.ts` `storyGoesOnWith` (the rule of [1180](1180-friend-lost-the-giver-my-quest-killed.md)
  and [1181](1181-friend-a-step-behind-lost-the-quarry.md)).
- **What:** many deaths write a stage from the victim's own script, once, and only from a certain stage of the quest on
  (Ano Vando: VA_VampHunter 60 or 70 from 20 on). 1181 keeps such a victim for a friend who is on the quest but behind. A friend
  who has **not begun** it was not asked about: they stood by, got the death in their own story, and when their quest began there
  was nobody left to kill. The line behind it was closed too.
- **How to reproduce:** two vampires of clan Aundae in a party. One is sent after Ano Vando, the other comes along and strikes no
  blow. Later the other is sent as well: Ano Vando is dead for them, and Dhaunayne has nothing more to say.
- **Who:** friends in a party who come along to a quest they have not begun and leave the fight to the leader. Seen in the walk for
  Ano Vando and Merta (the lines of two vampire clans). By the same rule over the retail files: Staada (Azura's quest), the
  Udyrfrykte (Svenja asks nobody for help once it is dead: no chieftain of Thirsk), the spirit bear, Grandfather Frost, the corprus
  stalker Danar. Those whom the quest itself brings into the world were in part covered already (decision 066).
- **Severity:** high: the quest, and what stands behind it, is lost for that character.
- **Fix (OT3-2594):** when a fighter's quest asked for the kill, a quest the friend has not begun counts like one they are behind on:
  they see the victim die and lie there, and find them alive once they have left the place. Not where a line of the quest asks
  after the death anyway (a Morag Tong writ takes a dead man for done): there the death is shared as before.
- **Unchanged:** who strikes a blow owns the kill; friends on the same step share it.
- **With nobody on the quest** (two people without it kill the Udyrfrykte): who struck a blow has killed it for good, as in the original;
  Svenja tells of the attack only while it lives. Who only stood by finds it alive again, by finding
  [1005](1005-the-giver-asks-that-they-live.md). One gap was left there: it carries the heart, a quest item, and the kill of a carrier
  is shared by friends who are on any quest together (1180), the main quest for example. Whoever a quest needs alive to begin is
  spared now all the same. A victim no such line asks for (Merta) stays shared, as before.
- **Proof:** `sides1180.test.ts` "finding 1286" and "findings 1005 and 1286" on the real server, and `questaudit-sides.test.ts` "finding 1286" over the retail files
  (both failed before). Found by `careerdrops.test.ts`, the walk that plays the late faction lines with a friend who drops at
  each step or comes late. Scenario s2128 (written, never run) has Merta for two players. Not seen on a real peer.
- **Not repaired:** a character who has such a death already keeps it (staff can clear it).
- **Ships with:** a peer image build (server). No engine rebake.
