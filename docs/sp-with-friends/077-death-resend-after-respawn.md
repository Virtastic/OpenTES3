# 077: a death resend landing after the respawn counted as death_unconfirmed

- **Where:** `server/src/core/playerstate.ts` `handleStateEvent` PlayerDeath.
- **What:** the client resends PlayerDeath every 5 s until it is stood up. Live on 2026-12-03, `deathwait.end` and `respawn.sent` were followed 1 s later by `state.death_unconfirmed` at hp 55, which was the respawn's refill. The hp > 0 refusal ran before deathwait's and downed's "again" handling. It counted an anomaly against an honest player, and a second resend within 15 s sent a needless stand-up `PlayerResurrect`.
- **Who:** any player who dies with the death wait on. **Severity:** low (moderation noise, a spurious resurrect).
- **Fix:** `Player.deathTakenSeq` holds the number of the last death the server took. If a resend carries the same number while the peer reports the body alive, the server drops it quietly. A new number is still judged. OT3-1512.
- **Proof:** `avatarstats.test.ts` "OT3-1512" fails on the old code and passes now. Peer (tier2) rebuild only.
- **Open:** the other live cases (12-01 and 12-02, hp 37-40 in a fight or after a 64-unit fall) are real disagreements between the client and the peer: the client died, the peer's body did not. They are the remaining lead (b).
