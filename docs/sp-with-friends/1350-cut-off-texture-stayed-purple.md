# 1350: a texture cut off mid-read stayed purple on everything already placed

- **Where:** `openmw/components/resource/imagemanager.cpp`, `getImage`.
- **What:** when a texture's file is there but its read fails, the purple warning picture is used and the file is read
  again the next time something asks for it. What already wears the purple picture never asks again.
- **What the player sees:** after a connection that was away longer than a read is retried (48 seconds), purple walls,
  clothes or ground, until their cell is loaded again.
- **Live:** no read failed after the boot in 13 days (finding 665). **Severity:** medium, rare.
- **Fix:** each such file has a warning picture of its own. Once a frame the engine asks the page for one of them and,
  when the bytes are there, puts the real picture into it: both renderers upload a picture again when it changed. The
  game never waits for it. A file that is all there and still unreadable is tried three times. A model loaded with
  such a picture is left out of the texture atlas, where the purple would have stayed.
- **Its other half (review, same day):** the warning picture now carries the file's name, so on mid and high the relief of
  that texture was asked for as well: the generator read the file again on the game's own thread (the game stood still while
  the connection was away) and made the relief from the purple squares, kept for the session. It makes none from such a
  picture now and does not read it; the next object that loads the texture asks again.
- **Not covered:** a model whose read failed (the error marker), and distant ground whose blended picture was already
  made with the purple in it. Both are right when they are built again.
- **Proof:** `cutoffimages.test.ts` failed first; it runs the rule on stand-ins for the picture classes and reads the
  call sites. Not run in the game. Needs an engine rebake. OT3-2579.
