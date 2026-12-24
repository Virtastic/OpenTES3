# 2205: at the end of Tribunal, the friend who stood a few steps further off never had Almalexia

- **Where:** Tribunal's script `Sotha_Alma`; mend in `server/src/phase/effectcheck.ts` (`buildEffectTables`).
- **What the players notice.** Two friends walk into the Dome of Sotha Sil. One goes up to the middle, Almalexia appears and speaks; the other stays at the door and listens. They beat her together. The leader has the Mazed Band from her body and
  can leave the city. For the friend there is no body and no band, and when they come back alone nobody is there. The journal says that she is dead.
- **Why.** The script shows her to a player who comes within 240 units, and only as long as that player's journal is below TR_SothaSil 70. It writes 70 itself when her speech ends. The friend is credited with 70 by the leader's step, and
  from then on their own copy of the script returns at its first line. In their own world she stays hidden, so her death is the leader's alone (finding [066](066-friend-kills-hunters-aspect-gets-the-stage.md)). The 100 comes by party credit all the same.
- **Who:** parties at the end of Tribunal's main quest. **Severity:** high: her body has the only way out of the city, and the ring the rest of the quest is about.
- **Fix (OT3-3414, server):** stage 70 gives her to whoever holds it, below 100, as finding [1001](1001-almalexia-hidden-from-the-friend.md) did it for her in the High Chapel. She then stands in the friend's own world too, so her death, the body and the band are theirs.
- **Second commit, from its reading:** a friend's page that comes in below 70 may draw her and report her hidden just after the 70. The server took that, and she was gone for them until the next login. Such a report is now refused while the gate holds, and the page is
  told to show her again. Played on the server's side; that a page does it is by reading.
- **Who stands at 70 without her from an older build** has her at the next login. **Not mended:** a character who is past 100 without the band. None is known.
- **Proof:** `server/test/almalexia2200.test.ts` ("2205"), real server and model pages: a friend further off who strikes her or only watches, one near her, one who was elsewhere (not credited, and has all of it when they come), the leader leaving in the middle,
  a new login at 70; one band each, nothing for a stranger; and the retail files, read. **Played:** s2235 VERDICT 2205, PASS on the release head 36aaf16f6 (24 December, 16:22 UTC): the friend 542 units off has her, her body and the band, and both leave.
