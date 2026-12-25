# 1003: Almalexia sent the friend back to make the ash storm that was already raging

| | |
|---|---|
| Area | parties, Tribunal main quest, story globals, weather |
| Severity | medium: the friend can pull the lever again on their own, but nothing tells them so |
| Who | a party member beside the one who sets the weather machine in Bamz-Amschend, when they go on without them |
| Ticket | OT3-2385 |

**Where.** `server/tools/scan-quests.mjs` (`NOT_CREDITED_GLOBALS`), read by `server/src/core/quests.ts creditGlobals`.

**What.** One friend pulls the lever: `TR_WeathMachine` sets the sky, `MournWeather` 7 and `TR_ShowPower` 95 in one block. The
other is credited with the stage and (finding 1000) the sky. Their `MournWeather` stays 0, and Almalexia's line that writes
`TR_ShowPower` 100 asks for 7. She tells them to go to the machine, in the middle of the storm. If the one who pulled
the lever reports to her with the friend beside them, the friend is credited with 100 and never notices.

**Root cause.** Finding 087 kept `MournWeather` out of every stage's globals, because the sky was then not handed on either.
Finding 1000 hands on the sky; the number that says which sky it is was left behind.

**Fix.** The scanner keeps `MournWeather` for a stage whose own block gives that sky. In the retail game that is this one stage.

**Proof.** `server/test/mournweather1003.test.ts`, on the retail dialogue and the server's own party credit: failed before,
passes after. Not run in a browser; s2061 lets the friend who did not pull the lever report to her.

**Needs.** A server and tables rebuild (peer image). No engine rebake.
