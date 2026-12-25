# 2291: A friend's torch went out on your screen when only their copy touched deep water

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`updateEquippedLight`).
- **What:** the engine takes the torch out of the hand of every body that swims. It did so for the copy of another player, and for the simulator's body of them, by where that
  body is. A copy is carried on a little past the last place it heard (about 50 units at a run), and a flooded room's water can stand higher on one screen than on another
  (finding 700). Its owner's torch burned on, their gear had not changed, so nothing was sent and the hand stayed empty until they changed something they wear.
- **Reproduce:** a friend with a torch runs to the edge of deep water and stops.
- **Who:** friends at night by water. **Severity:** low (looks).
- **Live:** yes, 8093645c has it.
- **Fix:** a mirrored body's torch goes out only when its owner's does: their own engine takes it away and the next gear says so.
- **Proof:** by reading; `server/test/friendstorch2291.test.ts` reads the source; syntax gate. Not seen in a game.
- **Needs:** engine rebuild and peer rebuild. **Ticket:** OT3-3326.
