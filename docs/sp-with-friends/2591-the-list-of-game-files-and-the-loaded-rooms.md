# 2591: The list of game files changed, and the loaded rooms kept the old numbers

- **Where:** `server/src/persist/cellstore.ts`, `setContentList`.
- **What:** things in a room's record are named by the number of their game file. When the simulator reports another list of files, every
  record is rewritten to the new numbers. The rooms on disk were rewritten in one transaction; the rooms loaded at that moment waited
  for the next sweep (up to 45 seconds), and the new list was stamped at once, in a write of its own. A server killed in between had
  those rooms with the old numbers under the new stamp, and nobody corrects them any more: their chests, locks, deaths and pickups
  belong to other objects, or to none.
- **Who:** a world whose mods an operator has just changed. A normal deploy keeps the list. The live game and the Christmas build have
  the same code. **Severity:** low.
- **How to reproduce:** change the mods, let the simulator report the new list with a room loaded, kill the server within 45 seconds.
- **Mended (OT3-3532; server image; not run, unproven):** the loaded rooms and the stamp are written in the same transaction as the
  others. If it fails, nothing of it is on disk, and the loaded rooms have their old numbers again.
- **And the second try (OT3-3533; server image; not run, unproven):** the simulator's list was pinned before the world had taken it over
  (`connection.ts`, the hello). After such a failure a running server never tried again and went on with the old numbers in the rooms
  and the new ones from the simulator. Now the world takes the list over first, and it is pinned after. A list that cannot be taken over
  ends that hello, and the simulator's next one tries again. It takes a full or broken disk while the list changes; until the disk has
  room again nothing is simulated.
- **Left over (older, a disk that fills up between two writes):** the characters are taken over before the rooms. If only the rooms fail, the
  characters have the new numbers until the next try, and what is noted for somebody online in that time stands under the wrong number.
- **Test:** `gamelist2591.test.ts` (the last one, with a whole server, is OT3-3533).
