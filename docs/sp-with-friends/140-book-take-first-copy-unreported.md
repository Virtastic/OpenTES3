# 140: a book taken with the Book window's Take was never reported when it was the first copy

- **Where:** `openmw/files/data/scripts/mp/objects.lua`, `objects.pollBookReads` (OT3-600; OT3-1610).
- **What:** a loose book read in the world and taken with the Book window's Take button reached the
  pack, but the take was never asked of the server. The server logged an unexplained increase and
  the book stayed in the world for the character (and, for a dropped book, for everybody). A Take onto
  a copy already in the pack was reported.
- **How to reproduce:** open a loose book you do not carry yet (s1554: `bookskill_unarmored1` in the
  Seyda Neen lighthouse) and press Take. No `ObjectTakeRequest` is sent; the watch lets go after 600 s.
- **Who:** every player taking a book they do not already hold. Likely the root cause of finding 073's
  open book lead (live uncredited loose-book takes).
- **Severity:** medium (books duplicate, stolen books are never credited or refused).
- **Root cause:** `ActionTake::executeImp` -> `ContainerStore::add` -> `addNewStack` copies the
  LiveCellRef with its RefNum, and `registerPtr` points the Lua object at the copy in the pack. The
  watched object therefore stays `isValid()` with `count` 1 and gains a `parentContainer`; only a
  stacked take leaves the old world ref at count 0. The poll read "gone" only as count 0 or invalid.
  The Lua runner mock set the book's count to 0, which the engine never does in this case (the
  mock-vs-engine class of finding 139).
- **Fix:** a watched book with a `parentContainer` counts as gone from the world.
- **Proof:** Lua runner "finding 140: a Take that moved the book itself into the pack (same ref,
  count 1) is asked for" fails on the old code (4281/1), passes now (4282/0). Harness: s1554 on the
  next bake (client Lua: needs an engine rebake).
