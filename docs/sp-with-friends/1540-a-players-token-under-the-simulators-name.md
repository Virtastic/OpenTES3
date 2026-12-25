# 1540: a player's own session, taken up again under the simulator's name, was the simulator

- **Where:** `server/src/net/connection.ts` (`handleResume`), `server/src/core/resume.ts`.
- **What:** a connection may say in its hello that it is the simulator. The password behind that word is asked at a login. Taking up a session again (`SessionResume`) asked for
  nothing but the token: a player's own token, sent by a connection that called itself the simulator, gave a session with the simulator's rights over every NPC, chest and death.
- **Who could:** the word is believed only from the server's own machine, from an address in `[server] peerAddresses`, or in a test world. Not from the internet. So it needed a
  program on the same machine (the box is shared) or on a listed one, and an account there. **Severity:** low in production, a second lock where there was one.
- **Found:** reading 1875 to 1877 (larger messages for the simulator): is there a way to be the simulator without its password?
- **Fix:** a parked session knows whether it was a simulator's. It is taken up again as what it was; anything else is refused like an unknown token, and nobody who still plays is put
  out for it. The simulator comes back on its own token as before.
- **Proof:** `server/test/systemclaim.test.ts` ("finding 1540"): welcomed as the simulator before, refused now, with the session still open and after it has ended; the simulator's own
  return. Not played.
- **Needs:** a server rebuild only. In the live build 8093645c: yes, by reading.
- **Ticket:** OT3-3122.
