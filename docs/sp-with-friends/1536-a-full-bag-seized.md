# 1536: a thief arrested with a full bag got only part of it back out of the evidence chest

- **Where:** `openmw/files/data/scripts/mp/avatars.lua` `scriptNotesTick`, `objects.lua` `noteConfiscated`, `identity.lua` `stolenList`;
  `server/src/core/worldstate.ts` `confiscated`.
- **What the player notices:** in the original an arrest moves every stolen thing into the evidence chest of the nearest prison, where a thief can
  break in and take it back. Here, whoever was arrested with more than 64 different stolen things found 64 of them in the chest. The others were nowhere:
  gone for good.
- **Who:** every thief who has robbed more than a shop or two before the first arrest, alone or with friends. **Severity:** high for them: lost for good.
- **Root cause, three limits on one road:**
  1. The page told the server one stack a message, and the server took 64 such messages a minute. The rest was dropped with a line in the log.
     The engine had already moved the goods out of the pack.
  2. The messages went out behind the meter all script notes share (20 a second). The server counts goods as held for five seconds after a pack
     was declared without them (OT3-591), so raising the first limit alone would have helped up to 100 stacks or a little more.
  3. It files only what the character's list of stolen marks names, 256 at most. The engine keeps a mark for good, also for goods long sold, and
     lists them by name, so after a long career the marks of the goods in the bag could be the ones cut off.
- **Fix:** the page says all that one arrest took at once, in the frame it happened, up to 100 stacks a message. The server files the whole message in one
  go, each stack checked as before (stolen, held, an evidence chest). When there are more than 256 marks, those of the goods in the pack come first.
  One message is one write to disk (it was one a stack: 100 stacks took 430 ms on the loaded test machine and held up everybody; now 13 ms).
- **Not changed:** the server still understands one stack a message.
- **Proof:** the code without the fix, on the real server: 100 stacks seized, 64 in the chest. `server/test/confiscate.test.ts` "finding 1536": 200 stacks,
  the pack declared without them right after, all in the chest, two writes; a list is no way round the checks. Lua runner "finding 1536": 60 stacks handed on
  in the frame they were seized, 230 in three messages, the mark of a thing in the pack kept among 301. The second and third limit are read
  from the code and covered by the new tests, not seen in play. Not played in a browser.
- **Status:** fixed (OT3-2882). Engine rebake (client Lua) and server rebuild, both of the same build. The live build (8093645c) has the fault.
