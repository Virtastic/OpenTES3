# 1530: a thing found in the world and laid down again was seen by nobody else, and was lost

- **Where:** `openmw/apps/openmw/mwgui/worlditemmodel.hpp` (`dropItemImpl`), `openmw/files/data/scripts/mp/objects.lua`.
- **What:** you take a sword from a table in a cave, a book from a shelf, a plate, and lay it down for your friend. You see it
  lying there, the friend does not. When you leave the place and come back it is gone for you too; your pack is short of it.
- **Why:** the engine's pack keeps the number of the world reference a thing was taken from (seen on the live server, see the
  note at `inWorld` in `objects.lua`). A whole stack that is laid down is moved, not copied, so it still carries that number.
  The page passes over everything with a content file's number: that is what always lay there. So nobody was told. And the
  server's list of what this character took names that same number: the next look at the cell removes it.
- **Not affected:** a part of a stack (a copy with its own number), what came out of a chest, a body or a shop, and what
  was in the pack at the login.
- **The same for a friend's thing** taken with the inventory open, or a book by its window's Take: it kept its mark "came from
  the net", and laid down again it was told to nobody.
- **Reproduce:** Lua runner "finding 1530" for the friend's thing. For the found thing the test reads the engine source
  (`server/test/laiddown1530.test.ts`), the cause was found by reading. In the game: take a loose sword that lies in the
  world, drag it out of the pack onto the ground, look with a second player.
- **Who:** everybody who shares what they find by laying it down. **Severity:** high (things lost for good).
- **Fix (OT3-2758):** what a player lays down on a server is a new object, as a part of a stack always was; wear, charge, soul
  and script variables go with it. The mark is taken off after a take with a window open. Single player is unchanged.
- **On the live server (8093645c):** yes, by its source.
- **Proof:** the runner's check fails without the fix; C++ syntax gate. Engine rebake. No game has run, and this one should be
  played before the release: A takes a loose sword and lays it down, B picks it up.
