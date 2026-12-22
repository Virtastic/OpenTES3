# 572: a friend who stands still straight above or below their copy was never put on their floor

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` `onUpdate`: the parking of an arrived copy, and finding 458's
  `friend.offFloor`.
- **What:** a friend goes up to a balcony, a deck or onto a table, or down to a cellar, and stands there. If their copy
  missed the way up, it stands straight under them and stays there until they walk again.
- **Who:** whoever looks at that friend. **Severity:** medium.
- **Reproduce:** the friend ends up within 4 u, seen from above, of where their copy stands, more than 48 u higher or
  lower, and does not move.
- **Root cause:** finding 458 puts a copy on its friend's floor after one second on the level. A page sends a pose
  when something changes, once more at the stop, and then nothing. One second after the last pose the copy counts
  as arrived, because that test looks at the flat gap only, and `onUpdate` returns there. The floor check came
  after that return, so its second was never over in time. The check of 458 for a friend standing still kept
  sending poses, so it passed.
- **Fix (OT3-1952):** the floor check comes before the parking. Nothing else about finding 458 changes, its
  longer and longer waits included.
- **Traffic:** no change.
- **Proof:** Lua runner "finding 572", in finding 458's own simulator with the poses a page really sends: 200, 90 and
  55 u above and 180 u below stayed for good before, and are closed with one teleport after. The checks of 458
  (jumping on the spot, a lift that never came) still pass. Needs an engine rebake. Not seen in a browser, and not
  identified in the live log.
