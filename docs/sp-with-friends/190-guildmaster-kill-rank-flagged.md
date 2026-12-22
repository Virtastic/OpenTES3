# 190: Killing a guild master gives two ranks, which the faction check counts as implausible

- **Where:** `server/src/core/quests.ts` `faction()` (OT3-278 plausibility check), `server/src/core/killeffects.ts`.
- **What:** two retail OnDeath scripts raise the killer two ranks with no dialogue and no journal write:
  - `sjoringScript` (Sjoring Hard-Heart, Fighters Guild master): at Fighters Guild rank >= 7, `PCRaiseRank` twice.
    He is the kill target of both FG_KillHardHeart and TG_KillHardHeart.
  - `enoHlaaluScript` (Eno Hlaalu, Morag Tong grandmaster): at Morag Tong rank 7, `PCRaiseRank` twice; at rank 8,
    once.

  The FactionUpdate arrived as a +2 diff with no cause, so it was flagged `multi_step` and `no_cause`.
  (`treboniusScript`, `varusVantiniusScript` and `bolvynScript` write the journal beside their single raise,
  so they were fine.)
- **Who is affected:** an honest player who becomes Fighters Guild master or Morag Tong grandmaster by the kill.
  Under `[limits] factionCheck = "observe"` (live), the player gets a `faction_multi_step` anomaly and the
  nameplate title stays capped at the old rank. Under `enforce`, the promotion is refused.
- **Severity:** low (observe is live), but it is a false positive on an honest player.
- **Shared-world part:** killing the master itself is already per character. Sjoring and Eno are story actors
  (story-kills.json), so a licensed fight forks (OT3-269) and a friend's guild chain keeps its master. Only
  the rank check misfired.
- **Fix (OT3-1680):** `KillEffects.ownKillEffect(player, 'faction')` checks for the character's own kill
  within 15 s, in a cell it can see, of an actor whose OnDeath gives a faction effect. Such a kill is now
  the cause, and it allows two steps. A bystander's report, a rise of three or more steps, and a rise with no
  kill are still marked. With `killEffectCheck = off` no deaths are kept, so there is no cause (as before).
- **Proof:** `server/test/killeffects.test.ts` "finding 190" fails before the fix and passes after it. Server
  only, so it needs a peer image (no engine rebake).
- **Harness scenario (written, unrun):** `s1598-guildmaster-kill-two-ranks-unflagged.mjs`: Fighters Guild PC rank 7 (faction: seam), A kills Sjoring Hard-Heart in Vivec, Guild of Fighters by own blows; the rank rises by exactly 2 and no `quest.faction_implausible` names A. Plan test `server/test/s1598plan.test.ts` (verdicts + the retail sjoringScript lines and ref cell).
