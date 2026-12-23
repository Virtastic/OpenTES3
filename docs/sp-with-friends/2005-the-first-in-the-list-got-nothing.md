# 2005: whoever killed him was not handed the quest thing, because two clocks differed by a millisecond

- **Where:** `server/src/core/questloot.ts` (`settle`).
- **What the player notices:** somebody a quest needs dead carried a thing the quest asks for. Who has not taken it off the body is handed it three minutes
  after the kill (`questCorpseLootSeconds`). After about one kill in six the first of the killers is not. They get it ten seconds after they next join, and nothing tells them so.
- **Who:** the first of the killers' list, so also somebody who killed him alone. Whoever takes the thing off the body is not affected. **Severity:** high for a quest
  that waits for it. A private fight is paid at once and is not affected.
- **How often:** counted with the class itself and real timers, a grace of one second: 329 of 2000 kills by one player and 78 of 500 by seventy left somebody
  without. On a laptop with Node 26; the server's image runs Node 22, not counted there.
- **How it was found:** one red run in nine of finding 1847's test, on a loaded machine: 69 of 70 were handed it. The first payment stands in the log in the very
  millisecond in which it fell due; the one before it in the list was asked just ahead of that.
- **Root cause:** a timer wakes the payment, and the payment then asks the clock whether it is due. These are two clocks, and the timer can be a
  little ahead. Whoever was asked in that moment was "not due yet", was skipped without a word, and nobody asked again before their next join.
- **The same hole after a restart of the server:** the timers are gone, and the join asks once, after ten seconds. Whoever was back before the three minutes were over
  was not due then either, and had to join once more.
- **Fix (OT3-3295):** who is asked and has something owed that is not due yet is asked again when it is. One timer a player.
- **Proof:** `server/test/questloot.test.ts` "finding 2005" (the early timer, the restart, forty bodies without a pile of timers) and `server/test/bossbody1720.test.ts`
  "finding 2005" (real server, the clock set back behind the timer): each red before.
  The same count with the fix: 0 of 2000 and 0 of 500. The seventy, four runs at once, three times over: twelve of twelve right. Not played.
- **Finding 1847's test** counted after a fixed second and a half; it waits for the seventy now, says who is missing, and still fails when one never gets it.
- **Needs:** a server build. **Live:** the code is the same there (read).
