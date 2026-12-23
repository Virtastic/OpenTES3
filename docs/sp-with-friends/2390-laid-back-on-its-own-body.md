# 2390: a quest's thing laid back on the body it came from was gone when he stood up for the next player

- **Where:** `server/src/core/worldstate.ts` (`keepKillersBody`).
- **What the player notices:** they take a letter, a key, a ring a quest asks for off somebody they killed, are overladen, lay it back on the body and
  go. When they come back the body is there, with everything else they left on it, and the quest's thing is not. Nobody has another one.
- **How to reproduce:** kill somebody who carries a quest's thing, take it, put it back on him, leave the place; three days of the game's time later
  (sooner in a busy place) somebody else comes in; go back and look.
- **Who:** whoever uses such a body as a store, alone too when others pass by. **Severity:** medium: rare, and it can end a quest.
- **Root cause:** when he stands again for others, his killers keep a body of their own (finding 1720). It is made without the quest things of his
  record, for those are handed to every killer once. The one the killer had already had and laid back went with them, and was not handed out
  again, because they had had it. In the original it lies there for as long as the body does.
- **Fix (OT3-3347):** what this character has already had from him stays on their copy, and so does whatever lies there over his own.
- **Live (8093645c):** everything laid on a body goes with it there (finding 1721), this too (by reading).
- **Proof:** `server/test/laidback2390.test.ts`: the first two were seen failing without the fix; the other two are about a second one. Not played in a browser.
- **Not covered:** somebody who did not kill him, and lays the thing back on him, still loses it when the body goes (by reading).
- **Needs:** the server image.
