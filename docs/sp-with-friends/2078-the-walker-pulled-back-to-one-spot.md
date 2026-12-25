# 2078: the server's clock was set back, and whoever walked was pulled back to one spot for as long as the step

- **Where:** `server/src/net/connection.ts` (`handleMove`, `cellLoadRefused`).
- **What the player notices:** they walk, and after some 2400 units they stand where they were again, over and over; for a clock set back by half a minute, half a minute long. Whoever had been in
  some rooms in the ten seconds before is let into fewer new ones: the server keeps them in the room before (its people stand still, blows and takes there count for nothing), and after enough
  tries they are thrown out.
- **Who:** everybody who walks on in that moment. **Severity:** middle; as rare as [2077](2077-the-clock-set-back-throws-everybody-out.md), which threw most of them out first and so hid it.
- **Root cause:** the pace is reckoned from a spot with a time on it. That time lay in the future, so no time had passed since, and the spot is only moved on when time has passed.
  The list of rooms "of the last ten seconds" kept everything whose time lay in the future.
- **Fix (OT3-3312):** a spot whose time lies in the future counts from now. "In the last ten seconds" is only what lies before now (`inLast`, `core/clock.ts`).
- **Proof:** `server/test/clockback2078.test.ts`, a real server: a walker over 24 steps after a step of 30 seconds, and seven rooms after a step of an hour: both red before; the cap on rooms still holds
  when the clock runs on. Not played.
- **Needs:** a server build. **Live:** the same code there (read).
