# 1568: two friends rent a room at the same inn, and the second one loses it with the leader's day

- **Where:** engine `openmw/apps/openmw/mwscript/miscextensions.cpp` (`OpUnlock`).
- **What happens:** the leader of a party pays the publican, and the door stands open for a friend beside them too. The friend pays as well.
  When the leader's day is over, or the party ends, the door is locked for the friend, whose own day is not over.
- **Cause:** the page reports a script's `Unlock` only where the door is locked on that screen. Beside the leader it is open already, so
  nothing tells the server that the friend has paid too. (`Lock` is always reported; `Enable` and `Disable` were mended with
  [812](812-leaders-houses-flickered-for-a-friend.md); a friend who pays first or alone is [1567](1567-the-room-a-friend-paid-for-stays-locked.md).)
- **Who:** two friends in a party at one of the 14 inns whose rooms have a locked door. **Severity:** low: the price of one night. Whoever
  is in the room can stay in it, and the next day the publican lets it again.
- **Checked:** on the real server with a model of the page's rule: the friend is locked out in both endings. Not played.
- **Fix (OT3-3300, `mwmp/unlocknews.hpp`):** a script's `Unlock` of a door that stands open already is told to the server as well, once for each door,
  and once more after a `Lock` of the script (their day is over). A script that says `Unlock` on every frame still says it once. The server needed
  nothing new: since 1567 a door their own story has opened stays open for a friend in anybody's world.
- **What changes besides:** next to nothing. The game's scripts say `Unlock` only for the rented rooms, the door of the Velas manor and the first door of character
  creation, and for no chest. The manor's door, open on the screen already, is the character's own then, as if it had been locked. Nobody else's world changes.
- **Proof:** `server/test/secondrent1568.test.ts`: the rule compiled, where the engine asks it, and both payments on a real server. Not run yet.
  **Not played: unproven.**
- **Needs:** an engine rebake.
