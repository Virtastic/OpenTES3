# 1585: when many leave the census office in one minute, some are put inside it

- **Where:** `server/src/core/arrivals.ts` (OT3-147), called at every cell change (`connection.ts`).
- **What:** whoever comes out of the census office less than 60 s after somebody else is moved to one of 24 places on three rings
  round the spot where they landed, so that a crowd does not stand on one doorstep. Two things were wrong:
  1. The office has **three** doors into the same outdoor cell. Two lead into its walled courtyard, and every new character walks
     through it in the middle of creation. They were moved there too, and counted. In creation you are alone in your own view, so
     there was nobody to make room for. Places 13 to 16 and 20 to 24 there lie over the wall or in the houses round it.
  2. Round the door into the **town**, places 13, 14, 20 and 21 lie inside the office's own shell and 22 on its roof: a new
     player's first step into the game ends in a closed box.
- **Reproduce:** 14 crossings in one minute (every new player makes two). `arrivals.test.ts` "finding 1585" asks the retail meshes.
  The browser runs of s630 had seen it: at places 13, 14 and 20 the player could walk 16 to 19 units and no more, and the
  scenario's limit was 15.
- **Who:** new players on a busy evening. **Severity:** high (the first minute of the game; /stuck helps, a newcomer does not know it).
- **Fix (OT3-2759):** the centre is the town door's own landing; a landing elsewhere is left alone and not counted; the five
  places are not used (19 are left, enough for 20 people a minute). s630 checks the 19 and asks for 40 units of walking.
- **On the live server (8093645c):** yes, by its source.
- **Proof:** arrivals.test.ts 5 of 5; with the five places put back the mesh test names all five. Server rebuild. s630 has not run
  since the change.
