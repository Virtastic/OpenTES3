# 077: a death resend landing after the respawn counted as death_unconfirmed

- **Where:** `server/src/core/playerstate.ts` `handleStateEvent` PlayerDeath.
- **What:** the client resends PlayerDeath every 5 s until it is stood up. Live on 2026-12-03, `deathwait.end` and `respawn.sent` were followed 1 s later by `state.death_unconfirmed` at hp 55, which was the respawn's refill. The hp > 0 refusal ran before deathwait's and downed's "again" handling. It counted an anomaly against an honest player, and a second resend within 15 s sent a needless stand-up `PlayerResurrect`.
- **Who:** any player who dies with the death wait on. **Severity:** low (moderation noise, a spurious resurrect).
- **Fix:** `Player.deathTakenSeq` holds the number of the last death the server took. If a resend carries the same number while the peer reports the body alive, the server drops it quietly. A new number is still judged. OT3-1512.
- **Proof:** `avatarstats.test.ts` "OT3-1512" fails on the old code and passes now. Peer (tier2) rebuild only.
- **Open: closed (pass 7).** All seven live `death_unconfirmed` lines (12-01 to 12-03) land 0.2 to 13 s after a `respawn.sent` that follows a 60 s death wait, and their hp (40, 37.75, 37.98, 55) is the respawn's refill. The fight and the fall seen before them were before the death, not disagreements. Every one is this resend case; none needs a further fix.
