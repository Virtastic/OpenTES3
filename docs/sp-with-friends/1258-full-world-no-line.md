# 1258: a full world had no line

- **Where:** `server/src/core/worldline.ts`, `connection.ts` (`refuseFull`), `net.lua`, `play/index.html`.
- **What:** three faults. The 31st player of a world for 30 was dialled in again for 45 s under the words "The server
  is restarting", then thrown out with "Could not join the world"; trying again meant starting the whole game again.
  A free place went to whoever happened to dial next. And the limit did not hold: it was judged at the hello and the
  place taken at the login, so many who came together all got in (12 at once into a world for 3: more than 3 in).
- **Who:** everybody who comes while the world is full. **Severity:** high on a full night.
- **Fix (OT3-2407):** the limit is judged in the step that takes the place. Who has to wait stands in line, in the
  order they came, by account: a second tab or more dials win nothing. The page says "Waiting for a place in the
  world: You are number 3 in line", for as long as it takes; the client is heard of every 4 to 8 s. Somebody not heard
  of for 20 s does not hold up the others, and finds their place in the line again for 10 minutes. A login ticket is
  not spent by waiting; one that runs out meanwhile is finding 1259.
- **Not changed:** the number itself (the maintainer's). A party is not let in together: each member has a place in
  line of their own. A tab in the background may be slowed down by the browser and then counts as away.
- **Proof:** `worldline.test.ts`, Lua runner, `ticketinplace.test.ts` (all failed before). The page and client part is
  not seen in a real browser yet: it needs the engine bake. Server rebuild and engine rebake; each helps alone.
