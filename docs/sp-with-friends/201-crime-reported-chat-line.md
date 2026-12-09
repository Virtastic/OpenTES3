# 201: A reported crime printed "Your theft was reported. Bounty +N." in chat

| | |
|---|---|
| Category | crime; clean HUD |
| Severity | low: text only, but an added chat notice against the maintainer's clean-HUD rule (2026-12-01) |
| Who | every player whose crime the sim peer reports (assault, murder, theft and the rest judged on the peer) |
| Status | fixed, unbaked (client Lua, engine rebake; OT3-1706) |
| Ticket | OT3-1706 (child of OT3-1063) |

## What

`global.lua` `MP_PlayerCrime` raises the player's bounty when the peer reports a crime by their
avatar, then sent the chat line `cl.crime.reported`. Vanilla shows nothing when a crime is reported:
the bounty (the HUD's crime level, the guards' greeting) is the whole of the news.

## Fix

The chat line and its `CRIME_KIND` lookup are gone; the bounty raise (F7 idempotent total) and the
guildmate expel stay. The `cl.crime.*` strings stay in `strings.lua`, `server/src/l10n/en.json`,
`play/l10n.js` and `server/web/l10n.js` (unused now; removing them is a catalog cleanup for the coordinator,
the catalogs are generated together).

## Proof

Lua runner, crime-law F7 block: `finding 201: MP_PlayerCrime sends no chat line` (fails on a0f12f248).

## Other cl.* lines the client sends the player

Vanilla has no network, so none of these has a vanilla equivalent; the question is whether each is a
reply to the player's own action (kept: the player asked and must hear the outcome) or unprompted chatter.

| key(s) | file | kind | view |
|---|---|---|---|
| cl.world.joined, cl.world.left | global.lua | connection chatter | **removed** (follow-up, see below) |
| cl.fail.connection | global.lua | disconnect reason | keep: the game stopped working, the player must know why |
| cl.restore.moved_to, cl.restore.start_default | global.lua | unprompted on login | candidate: review (moved without asking; arguably needed) |
| cl.quest.spawn_nearby | global.lua | unprompted | **removed** (follow-up, see below) |
| cl.travel.* (paid, cannot_afford, failed, follow_failed, leader_unknown, where_unknown) | global.lua | reply to a travel/follow action | cannot_afford mirrors vanilla's message box; paid is extra, candidate |
| cl.barter.gold_returned | objects.lua | reply to a refused barter | keep (MP-only refusal) |
| cl.dialogue.absent_in_phase, busy_combat, held, idle | quests.lua | reply to talking | keep (MP-only refusals) |
| cl.quest.curse_lifted | quests.lua | unprompted | candidate: review |
| cl.combat.handover, cl.combat.unsimulated | social.lua | unprompted combat notices | **removed** (follow-up, see below) |
| cl.mail.waiting, waiting_one | social.lua | unprompted on login | review (a social feature, not vanilla) |
| cl.party.finder_nudge | social.lua | unprompted | **removed** (follow-up, see below) |
| cl.social.*, cl.party.invite/follow_ask/summon_ask, cl.fellowship.invite, cl.trade.*, cl.chars.*, cl.profile.*, cl.mail.bound/not_held/unknown, cl.time.refused, cl.admin.* | social.lua, admin.lua | replies to the player's own social action or an invite they must answer | keep |

## Follow-up: the removal candidates removed (OT3-1711)

The six lines marked removed above are no longer sent; behaviour, server state and logs are kept:
- cl.world.joined / cl.world.left (global.lua MP_PlayerJoinWorld/LeaveWorld): the roster, puppets
  and nameplates still update; the client prints `[mp] player joined/left the world: <name>`.
- cl.quest.spawn_nearby (global.lua quest spawn replay): the spawn still happens and is logged
  (`[mp] quest spawn replayed`).
- cl.combat.handover / cl.combat.unsimulated (social.lua MP_CombatRefused): the swing is still
  refused server-side; the client prints `[mp] combat refused: <reason>`.
- cl.party.finder_nudge (social.lua MP_PartyFinder): the nudge is still mirrored
  (`window.omw.state.partyFinder.nudge`) for the O panel; no chat notice.

Proof: Lua runner, "finding 201 -- connection chatter and machinery notices" block plus the
PlayerJoinWorld rename test (6 checks fail before, pass after). No scenario or server test read
these chat lines (s625 reads partyFinder state; only its header comment changed). The catalog
strings in strings.lua/l10n are left for a separate cleanup. Client Lua: engine rebake.
