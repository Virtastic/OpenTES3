# 1890: reported before it was taken, and there twice when the line died in between

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`objects.takesFirst`), `global.lua` (`mpItemAcquiredOut`, `mpInventoryOut`).
- **What the player notices:** they take a ring out of a chest, the connection drops in that quarter of a second, and after the reconnect they have two.
- **Who:** whoever loses the line, or closes the page, within 0.25 s of taking something. **Severity:** high (things out of nothing in a shared world), rare.
- **Root cause:** the player script sees a gain on a beat of 0.25 s of its own, the global script looks into the open chest on another. About every second
  report therefore went out before the take. The server cannot tell such a report from a gain of another kind: heard alone it goes into the record, and the take
  said again in the next session brings the thing a second time.
- **Fix (OT3-2932):** before a gain or the pack is reported, every armed chest is looked into, once a frame at most. Not a chest whose contents the server is just
  replacing. The next regular look moves a full beat on, so it is mostly the same look, earlier.
- **Cost:** none to speak of. It runs only when a gain or a changed pack goes out, never on an idle beat, and it stands in for the next regular look. Counted on the
  real functions with a stubbed engine, 10 fps, a stack taken every second for 30 s: 100 looks with and without it, 1 ms each in host Lua for a chest of 200
  stacks and a pack of 100, 2.7 ms for 500 and 200. In the browser a look costs more, but there are not more of them. Not measured there.
- **To measure after Christmas:** the early look goes into every watched chest in one frame, and the next regular looks then fall due together. There are not more
  looks, but with several big chests open around a player they land in one frame. Take the longest frame on a slow machine with 1 and with 5 such chests.
- **Left open, on purpose:** the first 0.2 s after a chest was opened, or a plant picked: the page does not watch it yet, the report still goes first, and a line that
  dies in just that moment can still double the thing, as today. Holding the report back instead would break picking something up and dropping it at once.
- **Proof:** Lua runner, "finding 1890". On the wire `OMW_FIRST=report` (`everyplace1500.test.ts`) plays a page that always reports first: 12 of 20 random stories
  end with too much or too little, with and without the fix of 1500. Not played.
- **Needs:** an engine rebake (client Lua). It does not need 1500's server part, nor that this one.
