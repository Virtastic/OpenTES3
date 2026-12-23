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
- **Mend, after the release (OT3-3300, engine rebake):** report the `Unlock` also where only the leader's world has the door open, once for
  each door, as 812 does for `Enable`. A script that calls `Unlock` on every frame must not report on every frame.
