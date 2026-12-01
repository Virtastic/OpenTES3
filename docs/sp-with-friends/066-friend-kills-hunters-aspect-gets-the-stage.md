# 066: A friend who helped kill your Hircine's aspect got BM_WildHunt 92 written into their own journal

| | |
|---|---|
| Category | per-character world, parties, quests (Bloodmoon, Hircine's Hunt), kill effects |
| Severity | medium once the script-class table is on: the friend's own Wild Hunt jumps to "the aspect is dead" without the hunt, and their later hunt (82, the choice, the prize) cannot run as written |
| Who | a party member who fights beside the hunter in the Huntsman's Hall (and, generally, any party follower credited with the death of an actor that stands only in the anchor's world) |
| Status | fixed, unbaked (aa2b7b532: peer, server TS) |
| Ticket | OT3-1063 (pass 28, queue item 3: Hircine's hunt with two players) |

## Where

- Bloodmoon.esm `aspect1Script` / `aspect2Script` / `aspect3Script` (client class, on the three aspects):
  `if ( OnDeath == 1 ) if ( GetJournalIndex BM_WildHunt < 92 ) Journal BM_WildHunt 92`. The only gate is `< 92`:
  in vanilla only the hunter ever meets an aspect (hircine2Script enables the one chosen at 87/88/89).
- `server/src/server.ts` `world.onDeathCredit` -> `quests.sendOnDeath` (OT3-292): a client-class OnDeath runs on the
  engines the server grants it to, the death's owners (`killeffects.deathOwners`: the fighters and the party sharing
  their kill).
- `server/src/phase/partyphase.ts` (OT3-273): a party member co-present with the anchor sees the ANCHOR's world, so
  B stands in A's hall with A's aspect in it and can fight it.

## What goes wrong

A and B in a party, A anchor, A at BM_WildHunt 87 with the Strength aspect enabled by A's own fact. B (on BM_WildHunt
0, or 30, or anywhere) fights beside A. The aspect dies: B is a fighter, so B's engine is granted OnDeath, B's
aspect1Script reads its own journal (< 92) and writes `Journal BM_WildHunt 92`. The server takes it: the kill-effect
judge accepts a journal stage linked to a death the reporter fought (`allowJournal`), and nothing checks a stage
against the character's earlier stages. B's journal now says the aspect is dead; hircine2Script waits for exactly 82,
so B's own hunt never offers the choice.

## How to reproduce

1. `[sharing] scriptClasses = true`. A at BM_WildHunt 82 in "Solstheim, Mortrag Glacier: Huntsman's Hall" (s726's
   setup); B in A's party beside A, no BM_WildHunt.
2. A chooses Strength (87). Both hit the aspect (B lands the kill).
3. B's journal reads BM_WildHunt 92 (`quest.ondeath_grant` names both).

## Root cause

OT3-292 grants OnDeath to the death's owners, and OT3-273 lets a follower fight in the anchor's world; nothing asked
whether the dead actor was in the follower's OWN world. A script written for one player then applies the anchor's
story beat to the helper's.

## Fix

`WorldState.ownWorldAgrees(p, cellKey, refKey)`: true when `p` sees their own world; for a party follower (or a
stronghold guest) true only when their own character's fact about the actor is of the same kind as the one of the
character whose world they see (both none, or both `enabled`, `dead` ...). `onDeathCredit` grants OnDeath to the
owners whose own world agrees; the others are named as bystanders and logged once
(`quest.ondeath_not_own_world {cellKey, refKey, recordId, members}`). The anchor keeps the grant; an actor neither
has a fact about (a bandit, a bounty target in the base world) is granted to both as before.

## Decision (2026-12-01, delegated)

A friend's help counts for the kill (blows, party credit, the kill tally are unchanged) but the dead actor's own
script runs for a character only when the actor was in that character's own world. Recorded in DECISIONS-V2.

## Proof

`server/test/partyphase.test.ts` "finding 066": A's `enabled` fact on the actor, B following A: `ownWorldAgrees` is
false for B (true alone, true for A, true for an actor neither has a fact about); `onDeathCredit` with B as the killer
leaves B out (`members: ['Brannoc']`) and keeps A; a shared actor leaves nobody out. Fails on the old code (no check,
no line). ondeathcredit, phasefork and partyphase pass. Needs the peer image (server TS). Scenario s1344 (written, not
run) plays it in the hall.

## Also read for queue item 3 (no other defect found by reading)

- The Karrod duel (TR_Champion, karrodScript, karrodfightstopScript, karrodDoorScript, KarrodMovement, helsethScript):
  the guards' and the King's calm during the duel are AI-setting orders (ordered since OT3-291), Karrod's yield
  (`resurrect`, `StopCombat`, `SetHealth`) is ordered, the door's barring reads the character's own globals. The bribe
  was finding 065. s714 plays the duel; s1343 the bribe.
- Hircine's hall: hircine2Script's Say / MessageBox / Disable/EnablePlayerControls run on the hunter's client; the
  aspect's `Enable` is the hunter's fact (s726); mazegate3Script's iceberg and Falx Carius toggles are the hunter's
  facts. The `PlaceItem BM_wereeffect3` only for a holder of key_hircine3.

## Pass 28's live log read (release 6, `docker logs --since 6h opentes3-mp`, read-only)

No new kind of defect. `item.unexplained_increase` (census-office loot, bread, Tarhiel's journal) and
`world.confiscated_refused not_stolen` are findings 058-060 and 062, fixed, unbaked. 117 `contain.put_refused` lines
are one burst (SaintJiub, 16:27:13, 14 items in 30 ms): the same census-office loot put into a container; the server
holds no record of those items (058's unexplained increase), so the put is refused. 058's fix (60ec12da7) records the
chargen cells' loot and with it the put. Watch for `contain.put_refused` after the next release.

## Release 8 proof (s1344 failed): the owner's own OnDeath was held, not blocked by this fix

On 63759b64 the server did what this finding asks: `quest.ondeath_grant` credited A only (B, the follower, not named).
A's engine stored the grant (`OnDeath grant stored`, `grant=1`, the body dead, `hasDied=1` for 8 s) and never read it:
`[mp] local script held: a bystander of the fight with 0x3007abf`. B landed every blow, so the fight's owners
(GreetOwners: blow landers only) were B, A was told `{mine:false}` and its copy of aspect1Script was held (OT3-718).
Not this finding's server change, and older than release 8: before it the same hold stopped A, while B wrongly ran it.
**Fix** (`actors.lua` `actors.ownDeathGranted`): the OnDeath grant is the server's word that the death is this
character's, so it lifts the hold (never muting the OnDeath it brings) and a later `{mine:false}` for that actor does
not hold it again until the fight is over (`{mine:true}`). Lua runner "finding 066" (4 checks) fails on the old
actors.lua. Engine + peer bake (client Lua).
