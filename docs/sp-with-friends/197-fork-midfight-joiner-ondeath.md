# 197: a writ holder who partied up mid-fight helped kill the fork copy, but its OnDeath never ran for them

- **Where:** `server/src/core/worldstate.ts` `ownWorldAgrees` (finding 066), read by `server.ts`
  `world.onDeathCredit` before `quests.sendOnDeath`.
- **What:** B holds a Morag Tong writ (MT_WritGalasa 10). Galasa Uvayn (Fight 30) carries
  `BILL_MT_WritGalasa` (client class): `if ( OnDeath == 1 ) if ( GetJournalIndex MT_WritGalasa > 0 )
  Player->Journal MT_WritGalasa 80` (seen) or `90` (unseen). A, unpartied and without the writ, strikes
  her: the fight forks into A's phase and A's fact on her is `forked`. B joins A's party mid-fight,
  follows A into the fork (OT3-273) and helps kill the copy. B is a fighter, so an owner of the death,
  but `ownWorldAgrees` compared A's `forked` with B's none, called the actor "only in the anchor's
  world" (finding 066's Hircine-aspect rule), and withheld B's OnDeath (`quest.ondeath_not_own_world`).
  With finding 196's fix B's world now takes the `dead` fact: Galasa is dead for B, and B's writ can
  never reach 80/90. The same holds for every OnDeath-journal kill (all 20 BILL_MT_Writ* targets,
  TT_FalseIncarnate, HR_BillCollect, MV_* pilgrims...; 50+ NPC scripts in Morrowind.esm).
- **Repro:** B takes a writ; A and B unpartied at the target; A hits it; A invites B, B accepts; both
  kill it; B's journal stays at 10 and the target is gone from B's world.
- **Who:** friends who team up after a fight began, on any kill whose stage comes from OnDeath.
  **Severity:** high (a stranded quest; before 196 the target stood again for B, so 196 made it final).
- **Root cause:** a `forked` fact is not a different actor: it is the same actor, alive, in a fight
  copy. The follower's own world holds the untouched original, so both worlds agree it exists.
- **Fix (OT3-1691):** `ownWorldAgrees` reads `forked` as no fact. Finding 066 is unchanged (an
  `enabled`-only actor still disagrees). Server only, no rebake, no peer rebuild.
- **Proof:** `partyphase.test.ts` "finding 197" (fails before); partyphase, phasefork, borrowedusenote,
  questloot 115/0; tsc clean. Browser proof: s1604 covers the joiner's death (196); s1605 (a9503015b, unrun)
  plays the writ itself (MT_WritGalasa 10 by the quest: seam, Galasa Uvayn in the Hlaalu Treasury).
- **Reverse order (checked, no strand):** A, forked, accepts B's invite and follows B: the fork phase
  empties, the copy is retired (`gone`, A's fact cleared), the fight drops (FORK_ENDED_WOUNDED). The
  target stands alive in both worlds, so A's quest kill is still there to make. Not a strand.
