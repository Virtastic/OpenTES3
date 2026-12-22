# 803: following someone who was in the air ended in a fall

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`MP_PartyFollowGo`, `MP_InviteAccepted`, `landBeside`,
  `landingTick`), `shared.lua` (`landingZ`), `server/src/net/connection.ts` (`serverMoveExplains`).
- **What:** a Follow and an accepted invite put the friend on the other player's exact live spot. If that player was
  levitating, jumping off the strider platform or falling, the friend appeared in mid-air with no spell of their own
  and dropped, from high enough to die. Vanilla sets every traveller down on the ground.
- **Live:** no case seen. Found by reading the code.
- **Reproduce:** Lua runner "finding 803"; `server/test/stuck.test.ts` "finding 803".
- **Who:** parties with a levitating or jumping leader. **Severity:** medium.
- **Fix:** the friend is placed with the engine's own ground trace, as vanilla travel does. That trace takes the
  seabed for ground, so on the next tick a friend under water is lifted: to the surface when the other player is above
  the water, to their depth when they swim or dive.
  The server took a jump of more than 1024 units inside one cell for a cheat unless it ended near the spot it had
  named. A landing straight below that spot is now explained too.
- **Kept:** on the ground the friend still lands beside the other player (finding 151).
- **Proof:** Lua runner "finding 803": 7 checks failed before and pass after. `stuck.test.ts`: failed before, passes
  after. The ground trace itself is the engine's and was not run here. Not played in a browser. Engine rebake and server
  rebuild. OT3-2088.
