# 1471: a target killed away from home: in the first minutes, and on the page, the body could still be lost to its killer

- **Where:** `server/src/core/worldstate.ts` (`farBodiesOf`), `openmw/files/data/scripts/mp/objects.lua` (`homeUnlessFiled`).
- **What the player sees:** somebody your quest wanted dead has followed you into the next cell or out of a house, and died there. You go to where they
  lived, or log in there, and come back: no body lies in the place. Or you come home and the body lies on their doorstep.
- **Who:** the killer, alone or with friends. **Severity:** medium (loot out of reach). It came with finding 1468, which is not live.
- **What was mended already:** finding 1723, found by another agent in the same hour, has the place name the body with its home, and the home say "it is over there". It does so
  once the dead one has stood up again for the others, from four minutes after the kill until six hours later. This finding is the rest:
  - **Before that**, while the death is still everybody's, the place did not say whose home is elsewhere. A page that had been told "not here" by the home had switched its one object off, and
    nothing switched it on again.
  - **After it**, the home does not name anybody as away any more. The page then sent the body to the home, like a companion who has walked back.
- **Fix:** the place names the body to its killer from the moment of the death. The page leaves a body alone whose home says it is elsewhere.
- **Proof:** `server/test/diedaway1468.test.ts`, "finding 1471", three cases (the next cell, a far one, an interior): the killer goes to the target's home and back, before and
  after the others have theirs again, and then takes the rest from the body; all three fail with 1723 alone. Lua runner, "finding 1471": the page with these messages; the one on the
  body carried home fails before. Not played in a browser. Server and engine (page scripts) rebuild.
- **Checked, no defect:** a killer who stays beside the body does not see it get up and walk home with the others' one.
- **Ticket:** OT3-2930.
