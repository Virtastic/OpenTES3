# 2000: the leader's trip was told once, and on a dead line the friends never got the card

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`mpSocial`), `outbox.lua`; `server/src/core/social.ts` `partyTravel`.
- **What:** the leader takes a strider, a boat or a guide. Their page says so once (`PartyTravel`), and the friends get the
  card "Follow" from that. A line that is dead at that moment, and the load at the far end is when slow lines die, takes the word
  with it. The leader comes back at the far end (finding 1441 keeps their place), and nobody at the port is offered anything.
- **Why:** it went straight into the socket. Telling it again was not enough: the server believes a trip only within 15 s of a
  move out of that very cell, and a session that has just come back has made no move.
- **Who:** parties whose leader has a slow line. **Severity:** medium. Live build: not compared.
- **Fix (OT3-3069):**
  - The page tells it through the outbox, which keeps it until the server has it and tells it once.
  - The server remembers which cell a character left last, across a dropped line, and takes a trip told within 15 s of coming back
    and 2 minutes of the move.
  - A page reloaded after the trip marks it `stored`. If the server never heard of the move, the leader stands at the port again,
    and their next step over the edge of the cell is no trip.
- **Proof:** `server/test/triptold2000.test.ts` cuts the line before the move is heard, between the move and the trip, and after both:
  one card each time. The second and the last case failed before. Lua runner, "finding 2000". Not played.
- **Left:** the server restarting in those seconds forgets the move.
- **Needs:** engine rebake (client Lua) and the server image. Either alone does no harm.
