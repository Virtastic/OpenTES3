# 2760: the stage door falls shut on the player's cue

- **Where:** "The Horror of Castle Xyr", the play in Mournhold's Great Bazaar (`MS_Performers` 30). Retail script `playScript`.
- **What:** as the play begins, the script opens the stage door for the player, and from then on there are 15 seconds to walk to the mark. The script only turns the door once; it does not look how it stands.
  A door here is everybody's, and the server keeps it as the last hand left it. If somebody left it open, it falls shut instead. One click opens it again.
- **In the original:** the same, if the player had opened the door before. Here a stranger can have done it, days ago.
- **Who:** everybody on this quest. **How often:** whenever the door was left open. **Severity:** low: a click on the door, or the cue is missed and the fee lost.
- **All others looked at:** no other script of the three files uses a thing for its player.
- **Fix:** `openmw/files/data/scripts/mp/quests.lua`, `countStageDoor`, beside [2690](2690-the-door-that-counted-clicks.md)'s `countClickDoors`: until the play begins the script's own "the door is open" follows the door as it stands. Then a door
  found open stays open. Once the play has begun nothing is touched.
- **Limit:** the door is looked at every half second, and only while it stands still. Somebody who turns it in the last half second before the cue can still make it fall shut.
- **Proof:** read, from the retail script and the pages' code. Lua runner, "finding 2760": written, not run. **Not played.**
- **Needs:** engine image (Lua), together with 2690. OT3-3700.
