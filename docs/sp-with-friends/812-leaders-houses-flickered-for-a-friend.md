# 812: in a party, what the leader's story had built or removed flickered for a friend at another stage

- **Where:** `server/src/phase/capture.ts` (`settle`), `server/src/core/worldstate.ts` (`heldFor`, `sendDelta`), the
  engine's `Enable`, `Disable` and `GetDisabled` (`mwscript/miscextensions.cpp`, `mwmp/viewhold.hpp`),
  `openmw/files/data/scripts/mp/objects.lua`.
- **What:** a party member sees the leader's world. At Raven Rock, the three strongholds, the Ghostfence after the main
  quest, Thirsk or Fort Frostmoth, a friend at another stage of that story saw the leader's houses, walls and people blink
  for as long as they stood there, and never properly. Their own quest reports waited behind it, because the page sends at
  most 20 script notes a second.
- **Cause:** 321 scripts show or hide their own object from the character's own journal and globals, on every frame (2,084
  objects in the retail files). The server showed the leader's house. On the next frame the friend's script hid it again
  and reported that. The server filed it as the friend's own and put the leader's back, and so on, as fast as the line
  allowed. The sim peer has a 30 second damper for this; a player had none.
- **Live:** no case in the log (216 h, 42 party views): nobody has yet stood in such a place with a friend at another stage.
- **Reproduce:** `server/test/viewhold812.test.ts`: the server put one object back 42 times in a second.
- **Who:** a party whose members are at different stages of Raven Rock, a stronghold, the main quest or Bloodmoon, and a
  guest in somebody's stronghold. **Severity:** high.
- **Fix:** the server knows how the object stands in both worlds. Where they differ it sends the leader's state with `own`,
  the friend's. The engine then leaves the object as the server says. The friend's scripts read and change `own` alone, and
  a change is reported once, for their own story. When both worlds agree, or the friend sees their own again, the hold ends
  and the object is as their own scripts left it.
- **Kept:** whose world is seen and who is credited (OT3-273), an object that a quest moved elsewhere, a private fight's
  copy, the sim peer, and playing alone: nothing is held there. An old page ignores `own`, and an old server never sends it.
- **Proof:** `viewhold812.test.ts`: the five tests that play a party against the real server failed on the old one and
  pass now; the others cover the new rule and the engine's three calls. The friend's engine is a model in these tests and
  in the Lua runner ("finding 812"). Not played in a browser. Engine rebake and server rebuild, in either order. OT3-2262.
