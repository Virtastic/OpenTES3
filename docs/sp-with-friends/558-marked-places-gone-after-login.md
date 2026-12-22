# 558: "I have marked it on your map" was forgotten at the next login, and never reached a friend

- **Where:** `openmw/apps/openmw/mwscript/guiextensions.cpp` (ShowMap), `openmw/files/data/scripts/mp/world.lua`,
  `server/src/core/m7.ts`, `server/src/core/quests.ts` (party credit), `server/tools/scan-quests.mjs`.
- **What:** 440 dialogue results and two books mark places on the reader's world map with ShowMap (77 places: Ald
  Sotha, Tel Fyr, the Urshilaku camp, Koal Cave Entrance). The engine marked them on that page and told nobody. The
  character's record holds only the cells they walked into, so after a relog, a reload or on another device the marks
  were gone, and the line that made them is mostly said once.
- **With friends:** 74 journal stages are written beside a ShowMap. A friend credited the stage got the journal entry
  and the topics, never the mark.
- **How to reproduce:** take a quest whose giver marks the place (Hlaalu's Uvirith quest, the Pilgrim's Path book), see
  the name on the world map, reload the page, look again.
- **Who:** everyone, alone or with friends. **Severity:** medium (the journal still says where to go in words).
- **Root cause:** never built: no binding, no event and no field for it.
- **Fix (OT3-2133):**
  - Engine: ShowMap notes the name it was given (`mp.takeMapShown()`); `mp.showMap(name)` makes the same marks again.
  - Client: every five seconds new names go to the server through the outbox, so a dropped link or a closed tab does not
    lose them; the restore marks the record's places.
  - Server: `mapShown` in the character's record, lowercase, the newest 512, apart from `explored` (a marked place is
    not one you have been to, and its local map stays black).
  - Party credit: the scanner lists the places a stage's writers mark in the same block (`maps` in
    `phase-quests.json`); a credited member gets them in the record and on the open map. Who is credited is unchanged.
- **Existing characters:** a mark made before this fix does not come back; the topic can be asked again where it is
  still offered.
- **Proof:** `mapshown.test.ts` (kept, given back to that character alone, junk refused, bounded; the scanner),
  `questcredit.test.ts` "finding 558", Lua runner "finding 558" (10 checks); all failed before. The scan of the three
  retail files gives 74 stages and 55 places. The C++ passes the syntax check with both compilers. **Not proved:** no
  engine was built and no browser run.
- **Needs:** an engine rebake and a peer image rebuild (server and phase tables). Either one alone plays as before.
