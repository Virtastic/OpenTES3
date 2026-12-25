# 1481: a quest kill counted as seen to its end, although the victim had stood up again on the killer's screen

- **Where:** `server/src/core/deathscene.ts` (`watch`), `server/src/core/worldstate.ts` (`livesInTheirWorld`), `server/src/server.ts`.
- **What:** finding 1430 plays a quest kill again for a killer who had left before the victim's script could read the death. Whoever joined a friend's party
  in those seconds had not left the place: they stood in the friend's world, where the victim is alive, and he got up again on their screen. The server
  counted the death as seen after 8 seconds, and it was never played again. The victim is dead for the killer, so the stage was out of reach.
- **How to reproduce:** B kills a quest target whose own script writes the stage and joins, within the 2 to 4 seconds of the death animation, the party of a
  friend who has not killed him.
- **Who:** friends on one quest at different steps. Rare. **Severity:** medium (it does not mend itself, but it takes a join within seconds).
- **Since when:** the gap is in 1430's own watch; neither is live yet. On the live build the stage is lost as well (1430 itself; read, not run).
- **Fix:** while the killer looks at a friend's world in which the victim lives, the death does not count as seen. It is played once they see their own
  world again.
- **Proof:** `server/test/questmpfell1480.test.ts`, the two cases named 1481 (a fight with two, and with one alone); both failed before the fix.
  Server rebuild only. Not run in a browser.
- **Ticket:** OT3-2678.
