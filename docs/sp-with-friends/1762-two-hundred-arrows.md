# 1762: two hundred arrows were taken for a forgery

- **Where:** `server/src/core/worldstate.ts` (`containerOpen`, the first open).
- **Who:** the first player to open one of 19 merchants, chests and barrels while the simulator does not answer in time, and everybody who trades there
  later. **Severity:** low: rare, but it stays.

The simulator says what is in a container. When it is late, the first page that opens it is believed, up to 100 of one thing. More was cut to
100, the gold was thrown away and the player got a mark (`container_first_open`). The game itself holds more than that: 500 chitin arrows in two
chests of Vivec, 246 Dwemer coins in the Corprusarium, 250 iron arrows in a barrel, 200 bonemold arrows with Missun Akin. He then had half his
arrows and no money.

- **Fix:** a stack up to the largest in the game (500), and worth no more than 15,000 (the dearest, the coins, is worth 12,300), is believed. Gold
  could already be 50,000, so a forger gains nothing. Everything else is cut and marked as before, also a thing whose value the server does not know.
- **Proof:** `server/test/bigstacks1762.test.ts` on a real server, and a count over the three game files that no stack is past those two numbers.
- **Needs:** server. **Ticket:** OT3-3082.
