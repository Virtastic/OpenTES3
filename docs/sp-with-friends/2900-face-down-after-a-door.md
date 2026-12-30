# 2900: after a door the player looked at the floor

- **Where:** `openmw/components/sdlutil/sdlinputwrapper.cpp` `capture`, `openmw/apps/openmw/mwinput/mousemanager.cpp` `mouseMoved`; in small part
  `openmw/apps/openmw/mwclass/door.cpp`.
- **What:** a player reported on 25 December that coming into or out of a house often turns the view to the floor.
  The loading screen lets the pointer go. While it stands, the mouse moves a free cursor, and the browser hands those movements over only
  after the load, when the game already takes movements for a turn of the view. The first of them says no distance but a place on the page.
  The distance was then counted from where the engine believed the cursor to be, and on a screen with more canvas pixels than page pixels (a
  dense screen, or 2x edge smoothing) that is always too far up and to the left. So the view always jumped down and to the right.
  Finding 604 had mended the same for Esc only.
- **A second cause, small:** 6 of the 3,619 doors of the original files set the player down looking straight at the floor (the Lonesome
  Shipwreck twice, Hrothmund's Barrow, the Old Mournhold Manor District, two trapdoors outdoors).
- **How to reproduce:** a dense screen, walk through a door and keep the hand on the mouse. The load must take long enough for the loading screen.
- **Who is affected:** everybody on such a screen, at any door, alone or with friends. With one canvas pixel for one of the page hardly at all.
- **Severity:** high: at many doors, every session.
- **Fix (OT3-3823):** each movement is marked, as the browser reports it, with whether the pointer was held; one of a free cursor moves the cursor and
  never turns the view. A door that ends within 10 degrees of straight up or down sets the player down looking level (`mwworld/doorview.hpp`).
- **Proof:** `loadedlook.test.ts` runs the real input wrapper against a small model of the browser: without the fix 649 to the right and
  362 down at one door (about 80 degrees), with it nothing. Its second test reads all doors of the original files. The scenario s2490 is written, not played.
- **Not proven:** that this is what that player saw; nothing was measured in a browser.
- **Ships with:** an engine bake. The live version (update 1, 25 December) has the fault, by reading.
