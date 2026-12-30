# 2513: a chest's first opening over a dropped line

- **Where:** `server/src/core/worldstate.ts` (`seedAsks`, `packAsks`, `endParked`), `server/src/net/connection.ts` (the end of a session).
- **What the player notices:** after a dropped line, what they had just taken from a chest or put into one was not always counted right. A thing put away could be gone.
- **Who:** rare; it needs the line to fail in the moment (up to 2.5 seconds, 10 at the most) in which the server learns what lies in a chest nobody has opened yet. **Severity:** medium.
- **Root cause:** what waits for a container's first contents was decided for nobody when the session ended.
- **Mend (OT3-3514):** the end of a session decides it: the thing stays where the character's record has it, and the page takes that count when it is back.
- **Not covered:** a server killed in that very moment (a stopped one is), and the goods of a trade (they are paid for; as before).
- **Proof:** `server/test/parkedend2513.test.ts`. Found by reading. Not run yet, not played. The same for a companion's pack goes through the same lines and has no test of its own.
- **Needs:** the server image. **Related:** 656, 740, 1500, 2168.
