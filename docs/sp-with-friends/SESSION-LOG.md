# OT3-1063 session log

The short summaries the standing agents posted on OT3-1063 as they went, moved here word for word
when the ticket became md-file comments only (2026-12-01). The full detail of each finding is in
its own file (see INDEX.md). New entries are appended at the end, newest last.

## 2026-12-01 03:49 UTC (was comment 5ca5cff9)

Finding 001 (OT3-1031) [gameplay: lycanthropy/rest; high; solo and with friends]: a werewolf that waits several hours in the Wait dialog dies of its hunger. werehungerScript takes 23% of Player->GetHealth each game hour, and the Wait dialog advances an hour per frame. Because the loss was only withheld (OT3-622), every drain in a claim's round trip read the same stale bar, so 10 h took about 230% of it. Vanilla leaves 7%. Fixed in 2d0ee0fe (branch ot3-fan-sp1063): a non-lethal loss is now shown locally as well as claimed, and the peer's stale reports are held for 2 s so they cannot undo it. Lua runner test added. em++ syntax check passes on statsextensions.cpp and puppets.cpp. Needs an engine rebake and a run (s724, or a 10 h wolf wait). Detail: docs/sp-with-friends/001-werewolf-hunger-wait-kills.md.

## 2026-12-01 03:52 UTC (was comment 965e33b2)

Finding 002 [quests, rest and time; high; everyone]: "come back tomorrow" ignored a character's rest. [sharing] personalDayCounters shipped off (OT3-777), so the seven day-counter scripts ran on the peer's shared clock: WaitOneDay on Yagrum Bagarn, Synnolian Tunifus, Iulus Truptor and Kaye; NarisaAdus; Bols Indalen's and Brynjolfr's armour orders. Sleeping a day did nothing until the shared day turned over (up to 48 real minutes). Fixed in bc7d4850: the flag now defaults to on, in the loader, config.default.toml and the configcheck ships value. The mechanism already passed s977 at 0ed264dd. Needs a peer rebuild. To prove the default: run s977 without its serverRules line. Note: this flips a shipped product default under the maintainer's 2026-12-01 single-player bar; the coordinator may drop the commit if it wants the old call. Detail: docs/sp-with-friends/002-come-back-tomorrow-ignores-rest.md.

## 2026-12-01 03:56 UTC (was comment e8d533cf)

Finding 003 [rest and time, quests; high; everyone; DECISION]: under [rules] restSky = "shared" (shipped), a Wait or a Rest cannot bring the night, because only whole days of the offset reach the clock and the clock snaps back. Steps that happen only at certain hours therefore need up to 40 real minutes of waiting: Fargoth's lookout (MS_Lookout, 22-4), Taren Andoren (MS_Adulterer), the Raven Rock conspirators (CO_13a, 20-22), the sleepers' night greetings, and the lycanthrope's change. Three options for the maintainer are in docs/sp-with-friends/003-wait-cannot-bring-night.md (commit b9f0174a).

Finding 004 [anti-cheat on honest players, travel; medium; solo and with friends]: a Recall ring or a scroll of Divine or Almsivi Intervention that lands in the same cell is refused as an unexplained teleport (same_cell_jump) and counted as a cell_jump anomaly. Example: Mark at a dungeon entrance, then Recall from deep inside it. The client said only casts of a selected spell; an item cast left no lastCastAt. Fixed in 03980e14: shared.lua pressedCast names the selected enchanted item, sent as CombatCast kind enchant. Lua runner and server/test/enchantcastjump.test.ts. Needs an engine rebake.

## 2026-12-01 04:00 UTC (was comment e1c09e02)

Finding 005 [anti-cheat on honest players, magic; medium; solo and with friends]: Telekinesis on a loose object (one a friend dropped, a script spawned, or something moved) beyond 512 u was refused as unreachable and noted as an object_reach anomaly. Casting Open at a moved chest failed the same way. The #364 rule had no Telekinesis grading, unlike content refs (REACH_FAR 3000). Fixed in 1d32c16c: a take or lock up to 2500 u is let through and counted, with no moderation note. Delete and Move keep 512 u. The new redteam-client test fails on the old reach. Needs a peer rebuild. Detail: docs/sp-with-friends/005.

## 2026-12-01 04:08 UTC (was comment 36b68fb5)

Finding 006 [gameplay: traps; anti-cheat; high; everyone in held cells]: traps did nothing. A sprung trap's spell lands on the client as a temporary active spell. The #359 source rule refused it as active_spell_unknown, because no book or pack holds trap_fire00, so the avatar never took it and the peer's next report erased the local damage. That covers all 468 trapped doors and chests (86 trap spells). Second fault in the same place: one unknown add dropped the whole diff, so a potion drunk in the same half second was lost too. Fixed in 18db0853. An add whose effects can only hurt its own body is let through: SELF_HARM_EFFECTS is the engine's Harmful table without Absorb, Soultrap and Turn Undead, checked against the content tables. Only unknown adds are dropped now. The new trapselfharm.test.ts fails on the old code. The blessings canary now uses a helpful spell. Needs a peer rebuild. To prove in a run: open a trap_fire00 chest in a held cell and watch the peer's bar drop.

## 2026-12-01 04:11 UTC (was comment 3157537d)

Finding 007 [magic: scrolls; anti-cheat; medium; solo and with friends]: the last scroll of a kind does no damage. Reading it uses it up, and the use is declared at once (usedNow), so the bolt that lands a second later finds no scroll in the doc. knowsSource then drops the hit as 'spell not known to the caster'. A scroll looted and read before the next declaration failed the same way. Fixed in 166c7293: an item that left the pack within the last 10 s, or one still pendingAcquired, is a source. The new trust-audit test fails with the window off. Needs a peer rebuild.

## 2026-12-01 04:13 UTC (was comment 8ce87d52)

Finding 008 [persistence, UI; low; OPEN]: the journal's Topics tab keeps only the newest 2,000 responses across a relog (MAX_TOPIC_LOG). The masters hold 17,015 topic INFOs, so a thorough player loses the oldest text. The cap comes from the one-frame JournalSync, which must stay under the 65,536 LSER nodes; the fix is to chunk JournalSync and then raise the cap. docs/sp-with-friends/008 (9cb42a3d).

Finding 009 [anti-cheat on honest players, trade; high on an open server; DECISION]: probation (24 h in the production example, OT3-535 B) refuses every sale to a merchant, because a sale is a put into the shared stock row, and every drop, for a new account's whole first day. On an open server the first day's selling of loot fails. Two options are proposed: a contained sale, where the seller is paid and the item never joins the shared stock, and a contained drop, visible only to the dropper. Both keep the mule path shut. docs/sp-with-friends/009 (33bc8339).
