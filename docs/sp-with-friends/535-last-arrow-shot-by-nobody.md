# 535: one shot could cost two arrows on the server, and the last arrow hit nothing

- **Where:** `openmw/files/data/scripts/mp/avatars.lua` and `reconcile.lua`, on the sim peer.
- **What:** both your own game and your body on the sim peer shoot each arrow, and each takes one from its own
  quiver. Now and then the peer's body lost two for one shot. It then stayed one arrow short, so when you shot
  your last arrow it had none: you saw it fly and it hit nothing. Bolts and throwing weapons work the same way.
- **Reproduce:** shoot a whole quiver and watch the last arrow. It needs your inventory report, sent every 2 s, to
  arrive just before the peer's copy of the same shot.
- **Who:** archers. **Severity:** medium (one lost shot per quiver, once it has happened).
- **Evidence:** live, 2026-12-13 12:31:55. The bow was released with 24 arrows, 50 ms later the peer logged "sheds
  1 x iron arrow (doc says 23, had 24)", and the next draw had 22. It happened once in the 23 shots of that log.
- **Root cause:** your record already said 23 when the peer's arrow had not left yet. The peer corrected its quiver
  to 23, and then the shot took another.
- **Fix (OT3-1969):** a lower count of ammunition or thrown weapons waits until your record has not fallen for 2 s
  (`reconcile.spendableCut`). By then the shot has left and nothing needs correcting. Arrows you sold or dropped
  still come off, 2 s later. Higher counts are unchanged.
- **Proof:** Lua runner, "finding 535": the real avatars.lua with a quiver of 25 and one of 10; three checks failed
  first. Peer rebuild needed. No scenario has run.
- **Left (by reading):** your last arrow also empties your ammunition slot, and that is sent within half a second. If
  it reaches the peer before the peer's shot, that shot is still lost.
