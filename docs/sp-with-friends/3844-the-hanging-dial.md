# 3844: on a bad line the way back waited for one hanging dial

(Numbered by its ticket, OT3-3844.)

**Where.** `openmw/files/data/scripts/mp/net.lua` (`dial`, `net.tick`, `net.onClose`), `server/src/gateway/directory.ts` (the held dial).

**What.** A player far away lost the line four times in half an hour and was back 18 to 47 s later each time. The page
noticed after 12 s of silence, as it should, and dialled again. That dial fell into the outage too. Nothing answered it, and
what the browser sends again it sends after 1, 2, 4, 8 and 16 s, so a line that was back was noticed much later.

**Who.** Everybody whose line is out for longer than the first redial. Live has it.

**A second dial beside the first does not work.** A browser opens one WebSocket at a time to an address (RFC 6455, 4.1).
Tried on 27 December in Chromium and Firefox against a small server: the second dial, made 1.5 s after a hanging one,
reached the server only when the page closed the first, 5.5 s later, and was open 20 ms after that.

**Mend.** The hanging dial is hung up and a new one takes its place.
- Only on the way back (after a first join), and only while the socket has not opened or its hello has no answer. Neither
  token nor ticket has been sent then, so nothing is used up and the server has taken nobody over. Once the credential is out,
  the answer is waited for, as before.
- It gets 8 s, then 12, 18, 20 s, each up to a quarter longer by lot; the next dial follows within 2 s, by lot. A refused dial
  backs off up to 30 s as before.
- Waiting is counted in ticks of at most a second: a page that stood still does not hang up a dial.
- The gateway holds a dial while the world starts, and did not read it meanwhile, so it never saw one being hung up and gave
  all of them to the world when it was up, each counting against the 8 connections of an address. It reads them now.

**Proof.** The Lua runner (block OT3-3844): among others 128 players dropped at once by a server that answers nobody for a
minute dial at most 6 times each and not in step; with outages of 2 to 40 s the wait from "the line is back" to "a dial is
heard" goes from 10.6 s on average (31.5 at worst) to about 2.4 (8.5), by calculation with lost SYNs. `hungdial3844.test.ts`,
`gatewayboothold.test.ts`. Not played in a browser on a bad line.

**Open.** A line that goes down again between the credential and the welcome is still waited for: the token may be used up by
then, and hanging up on a server that is busy letting everybody in would double its work.
