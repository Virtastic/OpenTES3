# 727: Mehra Milo told every later visitor to follow her, at every visit

- **Where:** `server/src/core/quests.ts` (the peer's write of an NPC local, `memberCauser`); `server/tools/scan-quests.mjs`
  (`selfKept`); retail script `MehraMiloScript`.
- **What:** Mehra (Vivec, the Hall of Wisdom's library) walks to the back of the room and asks you to follow. The end of
  the walk is seen by the sim peer alone; her script notes it once (`travelDone`), and her lines ask for it. If
  the player spoke to her again on the way, which is what an impatient player does, the note reached the server within
  3 s of that touch and was filed as that player's own. Nobody else ever got it: the peer's script is done and
  never says it again, so every later visitor was told "follow me" at each visit by somebody who stood still.
- **Consequence:** the greeting that writes `A1_10_MehraMilo` 20 and adds the topic "Progress of Truth" is not heard.
  The quest itself can go on: her other topics answer, and stage 50 does not need 20.
- **How to reproduce:** two characters sent by Caius. The first speaks to Mehra, follows and speaks to her again just
  before she stops. The second goes to her afterwards.
- **Who:** strangers and friends who come second, until the sim peer restarts (then she walks once more). **Severity:** low.
- **Root cause:** OT3-319 takes a peer script's write right after a touch as the script's answer to that character. That is
  right for a script that answers something the character said. No line and no other script sets a local
  of Mehra's, so hers cannot be an answer to anybody.
- **Fix (OT3-2321):** the scanner marks a world-class script `self-kept` when its actor's lines ask about a local it sets and
  nothing outside it sets any of its locals; what the peer notes there is filed in the cell for everybody.
- **The other walking NPCs:** of the scripts that run on the peer only two watch a walk and keep a local: this one and
  `thendasTravel` (Arnsa Thendas), whose locals no line and no other script reads. The rest already run on the player's client.
- **Proof:** `crossleak319.test.ts` "finding 727" (the second player hears nothing before the fix), and
  `peermemberwrites.test.ts` "finding 727 on retail": in the three files the mark falls on Mehra's script and no other. Not
  played; no browser run.
- **Needs:** a peer image rebuild (server and tables).
