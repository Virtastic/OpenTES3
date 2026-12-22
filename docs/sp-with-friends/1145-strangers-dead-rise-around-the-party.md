# 1145: the enemies strangers had killed rose around a party already in the cave

- **Where:** `server/src/core/worldstate.ts` (`liveDeaths`, new `somebodyBeside`), `shared.lua` (`fell`).
- **What:** a place other players have cleared comes back after 12 to 72 hours of the game's time (24 minutes to 2.4 hours), sooner the
  more characters use it. Whether an enemy is due is asked whenever anybody is sent the place, and one more visitor makes the wait shorter.
  So a friend who came in late, came back from a death or reloaded the page stood up everything the strangers had killed, all at once,
  beside those already inside: out of the body they were searching, or in the room they rested in. Only somebody who had killed the
  enemy themselves was spared this. The original brings a place back as you enter it, never while you are in it.
- **Reproduce:** strangers clear a cave and leave. Eighty minutes later one player goes in and stands by a body; two friends follow.
- **Live:** not looked for.
- **Who:** every party that goes where others have been. **Severity:** medium.
- **Fix:** what is due waits while somebody stands within 1,500 units (about a room) of the body, or
  of the enemy's own place, where it will rise (finding 529), unless they came in less than 10 s
  ago. It is asked again at the next entry. The wait ends after `[respawn] killerHoldHours` (24 hours of the game's time, 48 minutes),
  counted from the first time it had to wait, so nobody can keep a cave empty by standing in it. Creatures outdoors follow the same rule.
- **Not covered:** a quest's own target still stands up in sight of who waits for it, on purpose (finding 483). After a restart of the
  server the places of the bodies are forgotten, and the old rule holds for those.
- **Proof:** `server/test/clearedcave1145.test.ts`, failed before. Not played in a harness: `s1936` is written and unrun. OT3-2523.
- **Needs:** server rebuild and peer rebuild (its Lua): the sim peer says where the body lies and where its own place is.
