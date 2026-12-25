# 2077: the server's clock was set back by a few seconds, and everybody who said anything was thrown out

- **Where:** `server/src/net/ratelimit.ts`, `core/playerstate.ts` (`spendBucket`, `invSpend`), `core/worldstate.ts` (`resyncBudgeted`), `core/chat.ts`, `core/downed.ts`,
  `core/scriptfx.ts`, `core/ownwater.ts`, `net/http.ts`.
- **What the player notices:** all at once everybody loses the line, for "message rate limit exceeded". Whoever joins again is let in. At a longer step what the
  player had is less after they gained something: twenty arrows picked up, and hundreds of the ones before are gone; a skill that rose by one falls far below what it was.
- **Who:** everybody online in that moment. **Severity:** high when it happens, and it happens rarely: a time service corrects small differences without a step, and sets the
  clock only when it is far off (after a move of the machine, a long sleep, a start with a wrong clock). Whether the live machine ever did is not known: nothing in the log said so.
- **How often:** counted with the classes themselves, 500 pages at 2 to 40 messages a second, 500 packs and skills that had just grown:

  | set back by | thrown out | pack below what it held | skill below what it was |
  |---|---|---|---|
  | up to 3 s | 0 | 0 | 0 |
  | 5 s | 128 | 0 | 0 |
  | 6 s | 493 | 0 | 0 |
  | 8 s, 10 s | 500 | 0 | 0 |
  | 30 s | 500 | 0 | 500 |
  | 60 s | 500 | 500 | 500 |

  With the fix: 0 everywhere, up to 120 s.
- **Root cause:** an allowance fills with the time since it was last used. After the step that time was negative, and the allowance fell far below nothing. A page
  far below nothing is taken for one that floods; a rise that is "granted" less than nothing takes away.
- **What is taken comes back** as the allowance fills (a pack in seconds, a skill in a minute or two), if the player is still there (read).
- **Fix (OT3-3311):** a clock set back is no time passed (`msSince`, `core/clock.ts`), for all of them. The log says `server.clock_set` with the milliseconds, back or ahead,
  from half a second on.
- **Proof:** `server/test/clockback2077.test.ts`: the allowances, a real server with three players set back ten seconds, a pack, a skill, the line in the log: all six red before. Not played.
- **All timers and windows that ask the clock:** [two-clocks-table.md](two-clocks-table.md).
- **Needs:** a server build. **Live:** the message allowance is the same there (read).
