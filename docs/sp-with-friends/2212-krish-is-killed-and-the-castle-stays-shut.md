# 2212: Krish is killed on the way up, and the castle stays shut for good

- **Where:** `server/src/phase/respawndead.ts` (`needed`, `backFor`), `server/src/server.ts`, `server/src/phase/followerpack.ts` and
  `server/src/core/worldstate.ts` (`stoodUp`). Bloodmoon's main quest, `BM_FrostGiant1` 30 to 85, Castle Karstaag.
- **What:** the door from the caverns opens only beside Krish ([2211](2211-krish-went-through-the-door-without-you.md)). If the trolls killed him on the
  way, if the player had struck him down before, or if he fell in the castle and his player had to leave it, nothing opened the door again for that character.
- **In the original** it is the same, but there one loads a saved game. Here there is none.
- **Who:** whoever goes up with him before the eight trolls are dead (stage 75: "help me fight my way past them"). **Severity:** high for that character, rare.
- **Decision (the maintainer, 2026-12-23):** he comes back after two game hours for whoever has not opened the castle yet.
- **Fix:** whoever is at 30 to 89 and has Krish dead, by whose hand and however long ago, has him alive in the caverns again after two game hours (four real
  minutes). From 75 on he walks with them at once, as before he fell; the lines that make him follow are not said a second time.
  - Dead for good: for whoever has been up there (90 on), for whoever has not been sent there yet (once they are, the two hours begin), and for a
    werewolf on the other way in (`BM_FrostGiant2`), who has to kill him, once that death was counted (finding [2742](2742-krish-died-before-dulk-spoke.md)).
  - His sword and shield are found once. A later body of his has on it only what the player had laid there.
  - Each character has their own: a friend's or a stranger's death of him does not change it.
- **Proof:** `server/test/krishback2212.test.ts` on the real server: killed by nobody, by the player, a friend and a stranger; in the caverns and in the castle; a
  friend at an earlier and at a later stage; a new page and a restart inside the two hours; three bodies searched.
  `krishboth2212.test.ts` with the one everybody shares: alone, a friend and a stranger killing him in turn, script classes on and off. Not played in a browser.
- **If somebody is stuck all the same, staff can help:** `/quest set <player> BM_FrostGiant1 90 live`. Stage 90 is the talk with Dulk behind the door; what
  is left is the report to the Skaal. A row in [PLAYTEST-OPS](../PLAYTEST-OPS.md) says so.
- **Ships with:** a server rebuild only. **Ticket:** OT3-3375.
