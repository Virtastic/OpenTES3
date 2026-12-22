# 813: no door out of Raven Rock's rooms for a friend whose own colony is not that far

- **Where:** `OpDisable` (`openmw/apps/openmw/mwscript/miscextensions.cpp`), `mwmp/roomexit.hpp`, `keepsWayOut` in
  `mwmp/puppets.cpp`.
- **What:** a friend's invitation, or the party's Follow, can bring a player into Raven Rock's Bar, the Factor's Estate or
  the mine before their own colony has them. While they see the leader's world the door is there (finding 812). When the
  party ends, or the host only invited them, they see their own world, and the only door out was gone. Recall, an
  Intervention or `/stuck` led out; a new character has no such spell.
- **Cause:** the inside of these doors is shown by a script that reads the character's own `ColonyState` (from 10 for the
  Bar, 34 to 36 for the Estate, 1 for the mine). Alone, nobody is in there before the door stands.
- **Live:** no case: nobody was in Raven Rock's rooms in the last 216 h.
- **Reproduce:** `server/test/roomexits.test.ts` with the rule taken out: 3,795 of 5,587 checks fail.
- **Who:** friends at different stages of the East Empire Company's colony. **Severity:** medium.
- **Fix:** online, a script does not hide the last door to the outside of the room the player stands in. It is judged by
  the character's own world, so the Estate keeps one of its three doors when the leader's is gone.
- **Kept:** single player; every other object; doors to other rooms; doors that are locked or barred. In the retail files a
  script hides five doors out of a room, all in Raven Rock, and none of them to keep the player in.
- **Checked:** all 1,328 interiors of the three masters, by the same test. It names each room whose way out is no plain
  door, with the reason, and fails when one is added. By reading only: Karrod's throne room and Barenziah's chambers are
  barred during their fights, and after a death or a relog too; striking Karrod, or the three assassins, opens them.
- **Proof:** `roomexits.test.ts` (the rule compiled on the host and played at every stage in every script order; the retail
  rooms). Not played in a browser. Engine rebake. OT3-2324.
