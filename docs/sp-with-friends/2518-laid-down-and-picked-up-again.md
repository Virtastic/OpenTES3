# 2518: a thing laid down and picked up again right after it had come was not in the record

- **Where:** `server/src/core/takesinflight.ts` (`declaredAhead`), `server/src/server.ts` (`valueMoved`), `server/src/core/worldstate.ts` (`take`, the intake of a take).
- **What the player sees:** something has just come into your pack, you lay it down, pick it up and lay it down again: "you do not have that", and it is back in the pack. If the line, the page or the server goes in the moment after the pickup, the thing is in no place at the next login.
- **Who:** everybody, alone too; the same with a chest instead of the floor, and with a pickup while a window is open. **Severity:** medium, rare: all of it within 30 seconds, and the loss needs the end of the session in the quarter of a second or so before the page tells its pack.
  Live has it too.
- **Cause:** a pack that shows more of a thing than the server can explain is remembered for 30 seconds: the take that brought it may still be on its way, and must not be counted twice. The thing had been laid down since, and the note stood. The next pickup of its kind passed for that
  take: gone from the ground, not written into the pack's record; the page's report of it was then taken for one already counted.
- **Fix (OT3-2722):** when a take is received, the note is cut to what the record still holds: a gain that was this take's would still be there. A thing off the ground that the page asked for is never taken for one the pack has shown already, for it is in no pack before the answer.
- **Known limit:** with several of a kind in the pack, the one that can still be lost is the next one taken out of a chest, or picked up with a window open after a click.
- **Seen:** s2364, part 272201, on 26 December: of three things one was in no place.
- **Proof:** `server/test/pickedagain2518.test.ts`, 12 of 18 red on the old code. Not played with the fix. **Needs:** server only (peer image).
