# 781: the next character's kill of an actor that had just stood up again did not count

**Where:** `server/src/phase/capture.ts` (`risen`), `server/src/core/worldstate.ts` (`ActorRevive`). Plane OT3-2086.

**What a player sees.** Two players who are not in a party each need to kill the same quest-enabled creature. The first
kills it and it stands up again for the second. The second kills it within a few seconds: they get no death, no kill for
their own quest world and no body.

**Who is affected:** strangers on the same quest in the same room, with an actor weak enough to die in seconds. Medium.

**Cause.** When a script kills an actor, the sim peer reports the same death a moment later, and the server drops that
echo for a few seconds. A quest-enabled actor's own death opened the same window, so the next real death of the
stood-up actor was dropped as an echo of the first.

**Fix.** When the sim peer says the actor stands again, the window for its death is closed. A script's own Resurrect
already did this (finding 630).

**Proof.** "finding 781" in `server/test/phasecopyloot.test.ts`; failed before. Not played in a harness.

**Needs:** a server rebuild (the peer image).
