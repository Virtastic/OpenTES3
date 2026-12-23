# 1709: only the first hundred players could be traded with, blocked or reported

- **Where:** `play/index.html` (the Players tab, `PLAYER_ROWS`).
- **What:** the Players tab listed the first 100 people in the order they had joined, with a line that says so. The tab is the only
  place to trade with somebody, challenge, mute, block or report them, and there is no search. With more than 100 others
  in the world, whoever joined later could not be reached by any of it, even standing beside you and making trouble.
- **How to reproduce:** a world of more than 101 players; look for the last one in. Counted from the code and run on 255 names.
- **Who:** everybody once more than 101 play. The live limit was 30 and becomes 256 with this release.
- **Severity:** high: no way to block or report somebody.
- **Root cause:** a bound on the rows drawn, from when the panel was drawn anew several times a second. It has been
  drawn only on a change for a long time.
- **Fix (OT3-2798):** everybody is listed, and by name, so that one of 255 can be found. A bound of 300 stays against a broken list.
- **Left:** the panel is still drawn anew each time somebody joins or leaves, now with up to 255 rows. How long that takes in a full
  world is not measured. A search field would be a product decision.
- **Proof:** `playerrows1709.test.ts` (failing before: the function and the full list did not exist). Not seen with 200 people.
- **Ships with:** the page (engine image, no rebake of the engine). The live build 8093645c has the fault, hidden by its limit of 30.
