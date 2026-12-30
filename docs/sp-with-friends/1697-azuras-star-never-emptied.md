# 1697: Azura's Star filled itself again after every use

- **Where:** `server/src/core/stalestates.ts` (a claim while the simulator reports the body), `playerstate.ts`
  `stampItemStates`, `openmw/files/data/scripts/mp/reconcile.lua` and `avatars.lua` (the body).
- **What:** an ordinary gem is gone when it is used. The Star stays and is only emptied, on the player's page. The server held that
  only the simulator may change a soul, so it kept the soul in the record; the body on the simulator kept it as well, and its
  report, every 2 to 10 seconds, put the soul back into the Star on the page.
- **Result:** one Golden Saint was enough for any number of constant effect items and recharges. For an honest player it is
  also a loss: the Star was full when the next creature died under Soul Trap, so the new soul went to another gem or to none.
- **How to reproduce:** trap a soul in the Star, enchant or recharge with it, wait ten seconds, look at the Star.
- **Who:** everyone who has finished Azura's quest. **Severity:** high (great souls without end). Live build: has it.
- **Fix (OT3-2846):** a page that has heard the simulator's last word on the Star and says it is empty is believed; taking a soul
  away gains nobody anything. The change is stamped as the owner's, and the body empties its Star too. No other gem can be
  emptied this way (OT3-1475 stays).
- **The two seconds after a use (OT3-2846, second commit, server only):** a report that arrived between a recharge and the page's
  next declaration still put the soul back once. The server no longer repeats to a page what its last declaration said (finding 1700).
- **Proof:** `soulstaysinpack.test.ts` "finding 1697" on a running server with a played simulator (fails before), Lua runner for
  the body. Not played with two engines. Server and peer rebuild.
- **Played on 28 December (s2206): still there.** The Star was empty at once, the page said so 1.5 seconds later, and 0.7 seconds
  after that the soul was back. A state that goes was only marked as the owner's change if that stack had been marked before in the
  same session. After a login it had not: the body was never told, and its next report filled the Star. Such a change is always
  marked now (`stampItemStates`). The test had filled the Star in the same session, which hid it; a second test logs in with it full.
  Server only. s2206 is played again on the final build. The repairs and the recharges from ordinary gems (finding 1700) passed.
