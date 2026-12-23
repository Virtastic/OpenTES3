# 1495: after a reconnect, what lay in the next room you entered counted as dropped by you, and went into the pack

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`onItemActive`).
- **What:** you or a friend laid things down in a house, and you were there. You go out, the connection drops for a moment and is back. You walk
  into the house: what lies within 600 units of the door is told to the server as your drop. You do not own it, so the drop is refused, and a
  refused drop goes back into the pack: the shield is in your pack, and a moment later on the floor again as well. If you own as many of that thing
  (gold, potions), the server takes them from your record and lays a second pile beside the first.
- **Why:** a reconnect forgets which things the server had named (`reset`), and keeps a list to recognise them by (OT3-611). A room's things come into the
  scene before the server's list of the room is here, and `onItemActive` did not ask that list.
- **Who:** whoever has a home or a camp with things on the floor and a line that drops. **Severity:** high (things twice, and an `unowned_drop` mark
  against an honest player). Finding 1529 made it reach further: also what lies deep below the place where you come in.
- **Reproduce:** `wasm-build/lua-tests/run.lua` "finding 1495".
- **Fix:** what the list of the old session holds is not our drop; the room's list names it again, or it goes.
- **On the live server (8093645c):** yes, by its source.
- **Proof:** the runner's check failed before and passes now. What the server does with such a drop is read, not played. Needs an engine rebake.
