# 302: a party summon or group-travel follow moved a member out of a conversation or an arrest

- **Where:** `server/src/core/social.ts` `summonBlocked` (summonRequest, partyFollow, the invite-accept teleport); OT3-1758.
- **What:** the follow/summon card is page DOM, so it can be clicked while the game's dialogue window is
  open. A member answered it in the middle of a talk, or in a guard's arrest window (pay the fine or go
  to jail), and was teleported away. The NPC's lock and park and the arrest were left behind; in vanilla,
  you cannot start a trip from inside a dialogue.
- **Reproduce:** `server/test/partyedges302.test.ts`.
- **Who:** party members using summon or group travel; severity low.
- **Fix:** `summonBlocked` answers `not_allowed` while either end holds a DialogueLock (the new `talking`
  dep, `quests.holdsDialogue`) or is within 120 s of an arrest (`arrestBy`). It is checked at the ask and
  again at the answer. Peer (tier2) rebuild; no engine rebake.
- **Also checked, no defect:** mid-fight invites (findings 196/197 cover the fork); a jailed member (the
  jail is instant, and the arrest window above covers the moment before); a dead or downed member (summon
  and follow already refuse `downed`, and party credit asks for co-presence and recent activity); members
  spread over two interiors (only members in or beside the cell the leader left are offered the trip, by
  design, and finding 151 lands a late follower where the trip ended).
